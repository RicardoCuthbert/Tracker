import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { jakartaDate } from '../../src/lib/prototype.ts';

// Migration 006 (REMEDIATION slice 3): newest-first pages, filters, overview v2, archive SQL side. Real authenticated role.
test('newest-first transaction pages, filters, overview and archive rules stay workspace-scoped', async t => {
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
  const tx = (w, data) => rpc('save_transaction', [w, randomUUID(), JSON.stringify(data), 0]);
  const page = (w, from, until, cursor = null, size = 50, filters = {}) =>
    rpc('read_transaction_page', [w, from, until, cursor === null ? null : JSON.stringify(cursor), size, JSON.stringify(filters)]);
  const cursorOf = row => ({ economic_date: row.economic_date, created_at: row.created_at, id: row.id });

  const today = jakartaDate(new Date());
  const month = `${today.slice(0, 7)}-01`;
  const next = new Date(`${month}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
  const until = next.toISOString().slice(0, 10);
  const day = n => `${today.slice(0, 8)}${String(Math.min(n, Number(today.slice(8)))).padStart(2, '0')}`;

  const [owner, other, stranger] = Array.from({ length: 3 }, () => randomUUID());
  await q('insert into auth.users values ($1,now()),($2,now()),($3,now())', [owner, other, stranger]);
  await as(other);
  const w2 = await rpc('ensure_personal_workspace');
  const otherCash = await record(w2, 'account', { name: 'Other Cash', kind: 'cash', opening_date: month, opening_balance: '0' });
  await tx(w2, { kind: 'expense', amount: '999', economic_date: day(1), account_id: otherCash.id, description: 'grab other workspace' });

  await as(owner);
  const w = await rpc('ensure_personal_workspace');
  const cash = await record(w, 'account', { name: 'Cash', kind: 'cash', opening_date: month, opening_balance: '1000000' });
  const bank = await record(w, 'account', { name: 'Bank', kind: 'bank', opening_date: month, opening_balance: '0' });
  const food = await record(w, 'category', { name: 'Food', kind: 'expense' });
  // 120 earlier entries spread over the month, then three entries today in a known order.
  for (let i = 0; i < 120; i++) await tx(w, { kind: 'expense', amount: '1', economic_date: day(1 + (i % 27)), account_id: cash.id, description: `bulk ${i}` });
  const todays = [];
  for (const label of ['first today', 'second today', 'third today']) todays.push(await tx(w, { kind: 'expense', amount: '10', economic_date: today, account_id: cash.id, description: label }));

  await t.test('page 1 is newest first; same-day entries come latest-entered first; cursor paging has no gaps or duplicates', async () => {
    const first = await page(w, month, until);
    assert.equal(first.length, 50);
    assert.deepEqual(first.slice(0, 3).map(r => r.description), ['third today', 'second today', 'first today']);
    const seen = [];
    let cursor = null;
    for (;;) {
      const rows = await page(w, month, until, cursor, 50);
      seen.push(...rows);
      if (rows.length < 50) break;
      cursor = cursorOf(rows.at(-1));
    }
    assert.equal(seen.length, 123); assert.equal(new Set(seen.map(r => r.id)).size, 123);
    for (let i = 1; i < seen.length; i++) {
      const [a, b] = [seen[i - 1], seen[i]];
      assert.ok(a.economic_date > b.economic_date || (a.economic_date === b.economic_date &&
        (new Date(a.created_at) > new Date(b.created_at) || (a.created_at === b.created_at && a.id > b.id))), `order at ${i}`);
    }
    // Same row shape as read_transactions, so the existing decoder applies.
    const legacy = await rpc('read_transactions', [w, month, until, null, null, 200]);
    assert.deepEqual(Object.keys(first[0]).sort(), Object.keys(legacy[0]).sort());
    for (const bad of [{ economic_date: today }, { economic_date: today, id: todays[0].id }, { economic_date: today, created_at: 'nope', id: todays[0].id }])
      await denied(() => page(w, month, until, bad), '22023');
    await denied(() => page(w, month, until, null, 0), '22023');
    await denied(() => page(w, until, month), '22023');
  });

  await t.test('filters: account matches both transfer sides, category follows refunds, kind, literal case-insensitive search', async () => {
    const transfer = await tx(w, { kind: 'transfer', amount: '500', economic_date: today, account_id: cash.id, destination_account_id: bank.id, description: 'move' });
    const meal = await tx(w, { kind: 'expense', amount: '300', economic_date: today, account_id: bank.id, category_id: food.id, description: '100% Grab lunch' });
    const refund = await tx(w, { kind: 'refund', amount: '100', economic_date: today, account_id: bank.id, original_expense_id: meal.id });
    await tx(w, { kind: 'expense', amount: '5', economic_date: today, account_id: bank.id, description: 'GRAB_bike' });
    const ids = rows => rows.map(r => r.id);
    const bankRows = await page(w, month, until, null, 50, { account_id: bank.id });
    assert.ok(ids(bankRows).includes(transfer.id) && ids(await page(w, month, until, null, 50, { account_id: cash.id })).includes(transfer.id));
    assert.deepEqual(ids(await page(w, month, until, null, 50, { category_id: food.id })).sort(), [meal.id, refund.id].sort());
    assert.deepEqual(ids(await page(w, month, until, null, 50, { kind: 'refund' })), [refund.id]);
    assert.deepEqual((await page(w, month, until, null, 50, { q: 'grab' })).map(r => r.description).sort(), ['100% Grab lunch', 'GRAB_bike']);
    assert.deepEqual((await page(w, month, until, null, 50, { q: '%' })).map(r => r.description), ['100% Grab lunch'], '% is literal');
    assert.deepEqual((await page(w, month, until, null, 50, { q: '_' })).map(r => r.description), ['GRAB_bike'], '_ is literal');
    assert.deepEqual(await page(w, month, until, null, 50, { q: 'grab', account_id: cash.id }), []);
    // Another workspace's account never leaks rows, and its own entries never appear here.
    assert.deepEqual(await page(w, month, until, null, 50, { account_id: otherCash.id }), []);
    assert.ok(!(await page(w, month, until, null, 50, { q: 'other workspace' })).length);
    for (const bad of [{ q: 'x'.repeat(101) }, { kind: 'gift' }, { colour: 'red' }, { account_id: 'nope' }, { q: 5 }])
      await denied(() => page(w, month, until, null, 50, bad), '22023');
    await denied(() => rpc('read_transaction_page', [w, month, until, null, 50, '[]']), '22023');
  });

  await t.test('account filter carries an exact running balance; voided rows do not move it', async () => {
    const rows = await page(w, month, until, null, 50, { account_id: bank.id });
    // Bank: opening 0; transfer +500, expense −300, refund +100, expense −5, newest first.
    assert.deepEqual(rows.map(r => r.running_balance), ['295', '300', '200', '500']);
    const voided = rows.find(r => r.description === 'GRAB_bike');
    await rpc('void_transaction', [w, randomUUID(), voided.id, Number(voided.version), 'Fixture removal']);
    assert.deepEqual((await page(w, month, until, null, 50, { account_id: bank.id })).map(r => r.running_balance), ['300', '300', '200', '500']);
    assert.ok((await page(w, month, until)).every(r => !('running_balance' in r)), 'only an account view has a running balance');
    const legacy = (await rpc('read_workspace', [w])).accounts.find(a => a.id === bank.id).balance;
    assert.equal(legacy, '300');
  });

  await t.test('overview v2 embeds the newest-first first page', async () => {
    const overview = await rpc('read_workspace_overview_v2', [w, month]);
    assert.deepEqual(overview.transactions.map(r => r.id), (await page(w, month, until)).map(r => r.id));
    assert.equal(overview.workspace.workspace.id, w); assert.equal(typeof overview.report.income, 'string');
    await denied(() => rpc('read_workspace_overview_v2', [w, `${today.slice(0, 7)}-02`]), '22023');
  });

  await t.test('stranger, anon and the shared workspace are denied', async () => {
    const shared = await rpc('create_shared_workspace');
    const invite = await rpc('invite_member', [shared, other]);
    await as(other); await rpc('accept_invite', [invite]);
    for (const user of [owner, other]) {
      await as(user);
      await denied(() => page(shared, month, until));
      await denied(() => rpc('read_workspace_overview_v2', [shared, month]));
    }
    await as(stranger);
    await denied(() => page(w, month, until));
    await denied(() => rpc('read_workspace_overview_v2', [w, month]));
    await as(null, 'anon');
    await denied(() => page(w, month, until));
    await denied(() => rpc('read_workspace_overview_v2', [w, month]));
    await as(owner);
  });

  await t.test('archive keeps its original timestamp on later saves and needs a zero balance in SQL', async () => {
    const empty = await record(w, 'account', { name: 'Old Wallet', kind: 'e-wallet', opening_date: month, opening_balance: '0' });
    const archived = await record(w, 'account', { id: empty.id, name: 'Old Wallet', kind: 'e-wallet', opening_date: month, opening_balance: '0', archived: true }, Number(empty.version));
    assert.notEqual(archived.archived_at, null);
    const renamed = await record(w, 'account', { id: empty.id, name: 'Old Wallet Closed', kind: 'e-wallet', opening_date: month, opening_balance: '0', archived: true }, Number(archived.version));
    assert.equal(renamed.archived_at, archived.archived_at, 'rename keeps archived_at');
    const restored = await record(w, 'account', { id: empty.id, name: 'Old Wallet Closed', kind: 'e-wallet', opening_date: month, opening_balance: '0', archived: false }, Number(renamed.version));
    assert.equal(restored.archived_at, null);
    const bankRow = (await rpc('read_workspace', [w])).accounts.find(a => a.id === bank.id);
    await denied(() => record(w, 'account', { id: bank.id, name: 'Bank', kind: 'bank', opening_date: month, opening_balance: '0', archived: true }, Number(bankRow.version)), '23514');
    const cat = await record(w, 'category', { name: 'Old', kind: 'expense', archived: true });
    const catRenamed = await record(w, 'category', { id: cat.id, name: 'Older', kind: 'expense', archived: true }, Number(cat.version));
    assert.equal(catRenamed.archived_at, cat.archived_at, 'category rename keeps archived_at');
  });
});
