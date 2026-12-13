import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { jakartaDate } from '../../src/lib/prototype.ts';

// docs/OPERATIONS.md §5: the 006 rollback restores 005's save_financial_record, removes only 006's objects and keeps every row.
// Also runs supabase/audit/row_counts.sql (the restore check) so its SQL stays valid against the real schema.
const folder = new URL('../../supabase/migrations/', import.meta.url);
async function database(upTo) {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,anon;
    grant execute on function auth.uid() to authenticated,anon;`);
  for (const file of (await readdir(folder)).filter(f => f.endsWith('.sql') && f <= upTo).sort())
    await db.exec(await readFile(new URL(file, folder), 'utf8'));
  return db;
}
const definition = db => db.query(`select pg_get_functiondef('public.save_financial_record(uuid,uuid,text,jsonb,integer)'::regprocedure) d,
  has_function_privilege('authenticated','public.save_financial_record(uuid,uuid,text,jsonb,integer)','EXECUTE') a,
  has_function_privilege('anon','public.save_financial_record(uuid,uuid,text,jsonb,integer)','EXECUTE') n`).then(r => r.rows[0]);

test('rollback of migration 006 returns save_financial_record to 005 and keeps every row', async t => {
  const before005 = await database('2026121300005_shared_visibility.sql');
  const db = await database('9999');
  t.after(() => Promise.all([before005.close(), db.close()]));
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const rpc = async (name, args) => (await q(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`, args))[0].result;
  const user = randomUUID(), today = jakartaDate(new Date());
  await q('insert into auth.users values ($1,now())', [user]);
  await db.exec('set role authenticated');
  await q("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const w = await rpc('ensure_personal_workspace', []);
  const cash = await rpc('save_financial_record', [w, randomUUID(), 'account', JSON.stringify({ name: 'Cash', kind: 'cash', opening_date: today, opening_balance: '100000' }), 0]);
  await rpc('save_transaction', [w, randomUUID(), JSON.stringify({ kind: 'expense', amount: '2500', account_id: cash.id, economic_date: today }), 0]);
  await db.exec('reset role');
  const check = await readFile(new URL('../../supabase/audit/row_counts.sql', import.meta.url), 'utf8');
  const verify = async () => { const [tables, sequence] = await db.exec(check); return { tables: tables.rows, sequence: sequence.rows[0] }; };
  const before = await verify();
  assert.deepEqual(before.tables.filter(r => ['ledger.transactions', 'ledger.account_postings', 'ledger.accounts'].includes(r.table_name)).map(r => [r.table_name, r.row_count, String(r.money_total)]),
    [['ledger.account_postings', 1, '-2500'], ['ledger.accounts', 1, '100000'], ['ledger.transactions', 1, '2500']]);
  assert.equal(before.sequence.audit_sequence_ok, true);
  await db.exec(await readFile(new URL('../../supabase/rollback/2026121400006_down.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await verify(), before, 'No row changes');
  assert.deepEqual(await definition(db), await definition(before005), 'save_financial_record is exactly 005 again, grants kept');
  assert.deepEqual((await q(`select to_regprocedure('public.read_transaction_page(uuid,date,date,jsonb,integer,jsonb)') p,
    to_regprocedure('public.read_workspace_overview_v2(uuid,date)') o, to_regclass('ledger.transaction_newest') i,
    to_regprocedure('public.clear_budget(uuid,uuid,uuid,integer)') is not null c, to_regprocedure('public.read_refundable(uuid,uuid)') is not null r`))[0],
    { p: null, o: null, i: null, c: true, r: true });
  // The rolled-back app path still works for the owner.
  await db.exec('set role authenticated');
  assert.equal((await rpc('read_workspace', [w])).accounts[0].balance, '97500');
});
