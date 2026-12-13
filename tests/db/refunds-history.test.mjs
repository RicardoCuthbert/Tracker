import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { jakartaDate } from '../../src/lib/prototype.ts';

// REMEDIATION slice 5 (C3 refunds, C5 reconcile corrections, D11 history; migration 008). Real authenticated role.
test('refunds stay within the cap and lower net spending; corrections are exact and outside income/spending; history is workspace-scoped', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated,anon;
    grant execute on function auth.uid() to authenticated,anon;`);
  const folder = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(folder)).filter(f => f.endsWith('.sql')).sort())
    await db.exec(await readFile(new URL(file, folder), 'utf8'));
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  const rpc = async (name, args = []) => (await q(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`, args))[0].result;
  const as = async (id, role = 'authenticated') => { await db.exec(`reset role; set role ${role}`); await q("select set_config('request.jwt.claim.sub',$1,false)", [id ?? '']); };
  const denied = (fn, code = '42501') => assert.rejects(fn, e => e.code === code, `expected ${code}`);
  const record = (w, entity, data, version = 0) => rpc('save_financial_record', [w, randomUUID(), entity, JSON.stringify(data), version]);
  const tx = (w, data, version = 0) => rpc('save_transaction', [w, randomUUID(), JSON.stringify(data), version]);
  const history = (w, item, after = 0) => rpc('read_record_history', [w, 'transaction', item, after]);

  const today = jakartaDate(new Date());
  const month = `${today.slice(0, 7)}-01`;
  const last = new Date(`${month}T00:00:00Z`); last.setUTCMonth(last.getUTCMonth() - 1);
  const lastMonth = last.toISOString().slice(0, 10);
  const report = async (w, m = month) => await rpc('monthly_report', [w, m]);

  const [owner, other, stranger] = Array.from({ length: 3 }, () => randomUUID());
  await q('insert into auth.users values ($1,now()),($2,now()),($3,now())', [owner, other, stranger]);
  await as(other);
  const w2 = await rpc('ensure_personal_workspace');
  const otherCash = await record(w2, 'account', { name: 'Other cash', kind: 'cash', opening_date: lastMonth, opening_balance: '0' });
  const otherExpense = await tx(w2, { kind: 'expense', amount: '5000', economic_date: today, account_id: otherCash.id });
  await as(owner);
  const w = await rpc('ensure_personal_workspace');
  const cash = await record(w, 'account', { name: 'Cash', kind: 'cash', opening_date: lastMonth, opening_balance: '1000000' });
  const salary = await record(w, 'category', { name: 'Salary', kind: 'income' });
  await tx(w, { kind: 'income', amount: '500000', economic_date: today, account_id: cash.id, category_id: salary.id });
  // The expense is last month; its refund lands this month.
  const shoes = await tx(w, { kind: 'expense', amount: '100000', economic_date: lastMonth, account_id: cash.id, description: 'Shoes' });

  await t.test('refunds are capped by what is left to refund; the remaining cap is readable', async () => {
    assert.deepEqual({ ...(await rpc('read_refundable', [w, shoes.id])) },
      { id: shoes.id, workspace_id: w, amount: '100000', economic_date: lastMonth, voided: false, refunded: '0', remaining: '100000' });
    await tx(w, { kind: 'refund', amount: '60000', economic_date: today, account_id: cash.id, original_expense_id: shoes.id });
    assert.equal((await rpc('read_refundable', [w, shoes.id])).remaining, '40000');
    await denied(() => tx(w, { kind: 'refund', amount: '40001', economic_date: today, account_id: cash.id, original_expense_id: shoes.id }), '23514');
    const before = new Date(`${lastMonth}T00:00:00Z`); before.setUTCDate(before.getUTCDate() - 1);
    await denied(() => tx(w, { kind: 'refund', amount: '1', economic_date: before.toISOString().slice(0, 10), account_id: cash.id, original_expense_id: shoes.id }), '23514');
    await denied(() => tx(w, { kind: 'refund', amount: '1', economic_date: today, account_id: cash.id, original_expense_id: otherExpense.id }), '23514');
    await denied(() => rpc('read_refundable', [w, salary.id]), '22023');
    // Voiding an expense that still has refunds keeps today's refusal.
    await denied(() => rpc('void_transaction', [w, randomUUID(), shoes.id, 1, 'Duplicate']), '23514');
  });

  await t.test('a refund lowers net spending in its own month and is not income', async () => {
    const now = await report(w), then = await report(w, lastMonth);
    assert.deepEqual([now.income, now.gross_expenses, now.refunds, now.net_spending], ['500000', '0', '60000', '-60000']);
    assert.deepEqual([then.income, then.net_spending], ['0', '100000']);
  });

  await t.test('reconcile corrections are exact (incl. negative), stay out of income and spending, and zero records nothing', async () => {
    const balance = async () => (await rpc('read_workspace', [w])).accounts.find(a => a.id === cash.id).balance;
    const start = BigInt(await balance());
    const down = await tx(w, { kind: 'correction', amount: '-12345', economic_date: today, account_id: cash.id, description: 'Bank fee' });
    assert.equal(BigInt(await balance()), start - 12345n);
    await tx(w, { kind: 'correction', amount: '345', economic_date: today, account_id: cash.id, description: 'Interest' });
    assert.equal(BigInt(await balance()), start - 12000n);
    const r = await report(w);
    assert.deepEqual([r.income, r.net_spending, r.corrections], ['500000', '-60000', '-12000']);
    await denied(() => tx(w, { kind: 'correction', amount: '0', economic_date: today, account_id: cash.id, description: 'Nothing' }), '22023');
    assert.equal(down.amount, '-12345');
  });

  await t.test('history: oldest first, paged, every change and void reason; never another workspace', async () => {
    const lunch = await tx(w, { kind: 'expense', amount: '25000', economic_date: today, account_id: cash.id, description: 'Lunch' });
    await tx(w, { id: lunch.id, kind: 'expense', amount: '27000', economic_date: today, account_id: cash.id, description: 'Lunch with tip' }, 1);
    await rpc('void_transaction', [w, randomUUID(), lunch.id, 2, 'Duplicate']);
    const events = await history(w, lunch.id);
    assert.equal(events.length, 3);
    assert.ok(events.every(e => e.workspace_id === w && e.entity_id === lunch.id && e.actor_id === owner));
    assert.deepEqual(events.map(e => [e.before_value?.amount ?? null, e.after_value.amount, e.after_value.void_reason]),
      [[null, '25000', null], ['25000', '27000', null], ['27000', '27000', 'Duplicate']]);
    assert.deepEqual((await history(w, lunch.id, Number(events[0].id))).map(e => e.id), events.slice(1).map(e => e.id));
    assert.deepEqual(await history(w, otherExpense.id), [], 'another workspace’s record never appears through this workspace');
    await denied(() => history(w, lunch.id, -1), '22023');
    for (const id of [other, stranger]) {
      await as(id);
      await denied(() => history(w, lunch.id));
      await denied(() => rpc('read_refundable', [w, shoes.id]));
    }
    await as(null, 'anon');
    await denied(() => history(w, lunch.id));
    await denied(() => rpc('read_refundable', [w, shoes.id]));
    await as(owner);
    const shared = await rpc('create_shared_workspace');
    await denied(() => history(shared, lunch.id));
    await denied(() => rpc('read_refundable', [shared, shoes.id]));
  });
});
