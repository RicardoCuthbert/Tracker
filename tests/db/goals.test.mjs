import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { jakartaDate } from '../../src/lib/prototype.ts';
import { validateFinancialForm } from '../../src/features/transactions/validation.ts';

// REMEDIATION slice 7 (M08 goals; migration 009). Real authenticated role.
test('goals keep their archive state, reserve without spending, release exactly and show underfunding', async t => {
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
  const as = async id => { await db.exec('reset role; set role authenticated'); await q("select set_config('request.jwt.claim.sub',$1,false)", [id]); };
  const denied = (fn, code) => assert.rejects(fn, e => e.code === code, `expected ${code}`);
  const record = (w, entity, data, version = 0) => rpc('save_financial_record', [w, randomUUID(), entity, JSON.stringify(data), version]);
  const tx = (w, data) => rpc('save_transaction', [w, randomUUID(), JSON.stringify(data), 0]);
  const allocate = (w, goal, account, direction, amount) => rpc('allocate_goal', [w, randomUUID(), goal, account, direction, amount]);

  const today = jakartaDate(new Date());
  const month = `${today.slice(0, 7)}-01`;
  const last = new Date(`${month}T00:00:00Z`); last.setUTCMonth(last.getUTCMonth() - 1);
  const opened = last.toISOString().slice(0, 10);

  const [owner, other] = [randomUUID(), randomUUID()];
  await q('insert into auth.users values ($1,now()),($2,now())', [owner, other]);
  await as(other);
  const w2 = await rpc('ensure_personal_workspace');
  const otherCash = await record(w2, 'account', { name: 'Other cash', kind: 'cash', opening_date: opened, opening_balance: '500000' });
  await as(owner);
  const w = await rpc('ensure_personal_workspace');
  const read = () => rpc('read_workspace', [w]);
  const goalRow = async id => (await read()).goals.find(g => g.id === id);
  const account = async id => (await read()).accounts.find(a => a.id === id);

  // DOMAIN_RULES §8 fixture.
  const cash = await record(w, 'account', { name: 'Cash', kind: 'cash', opening_date: opened, opening_balance: '1000000' });
  const savings = await record(w, 'account', { name: 'Savings', kind: 'savings', opening_date: opened, opening_balance: '0' });
  const salary = await record(w, 'category', { name: 'Salary', kind: 'income' });
  const food = await record(w, 'category', { name: 'Groceries', kind: 'expense' });
  await tx(w, { kind: 'income', amount: '2000000', economic_date: today, account_id: cash.id, category_id: salary.id });
  const groceries = await tx(w, { kind: 'expense', amount: '300000', economic_date: today, account_id: cash.id, category_id: food.id });
  await tx(w, { kind: 'transfer', amount: '200000', economic_date: today, account_id: cash.id, destination_account_id: savings.id });
  await tx(w, { kind: 'refund', amount: '50000', economic_date: today, account_id: cash.id, original_expense_id: groceries.id });
  await tx(w, { kind: 'correction', amount: '10000', economic_date: today, account_id: cash.id, description: 'Fixture correction' });

  // The goal dialog's path: validate the form, then call the RPC it names.
  const submit = async values => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ workspace: w, actor: owner, op: randomUUID(), id: randomUUID(), version: '0', ...values }))
      if (value !== undefined) form.set(key, value);
    const input = validateFinancialForm(form, today);
    if (!input.ok) return { refused: input.errors };
    const { name, args } = input.command;
    if (name === 'save_financial_record') return rpc(name, [args.w, args.op, args.entity, JSON.stringify(args.p), args.expected_version]);
    if (name === 'allocate_goal') return rpc(name, [args.w, args.op, args.goal, args.account, args.direction, args.amount]);
    if (name === 'archive_goal') return rpc(name, [args.w, args.op, args.goal, args.expected_version, args.release_reservations]);
    throw new Error(`unexpected ${name}`);
  };
  const edit = (row, values) => submit({ operation: 'goal', id: row.id, version: String(row.version), name: row.name,
    target_amount: row.target_amount, deadline: row.deadline ?? '', archived: String(row.archived_at !== null), ...values });

  await t.test('N1: an omitted archived flag keeps the stored state and archived_at survives later saves', async () => {
    const trip = await submit({ operation: 'goal', name: 'Trip', target_amount: 'Rp500.000', deadline: '2030-12-31', archived: 'false' });
    assert.deepEqual([trip.name, trip.target_amount, trip.deadline, trip.archived_at], ['Trip', '500000', '2030-12-31', null]);
    // The form must state the flag on edits.
    assert.ok((await edit(trip, { archived: undefined })).refused?.archived);
    await edit(await goalRow(trip.id), { archived: 'true' });
    const archivedAt = (await goalRow(trip.id)).archived_at;
    assert.notEqual(archivedAt, null);
    // A raw RPC save without the flag (the old bug) no longer un-archives, and archived_at is not reset.
    const row = await goalRow(trip.id);
    await record(w, 'goal', { id: trip.id, name: 'Trip renamed', target_amount: '600000', deadline: null }, row.version);
    assert.equal((await goalRow(trip.id)).archived_at, archivedAt);
    await edit(await goalRow(trip.id), { name: 'Trip again', archived: 'true' });
    const kept = await goalRow(trip.id);
    assert.deepEqual([kept.name, kept.archived_at, kept.deadline], ['Trip again', archivedAt, null]);
    await edit(kept, { archived: 'false' });
    assert.equal((await goalRow(trip.id)).archived_at, null);
    // Stale revision conflicts.
    await denied(() => record(w, 'goal', { id: trip.id, name: 'Stale', target_amount: '1', archived: false }, kept.version), '40001');
  });

  await t.test('a reservation is not spending: cash Rp2.760.000, unreserved Rp2.660.000, report unchanged', async () => {
    const before = await rpc('monthly_report', [w, month]);
    const goal = await submit({ operation: 'goal', name: 'Emergency', target_amount: '1.000.000', archived: 'false' });
    const reserved = await submit({ operation: 'allocate', goal: goal.id, account_id: savings.id, direction: 'reserve', amount: 'Rp100.000' });
    assert.deepEqual([reserved.goal_id, reserved.account_id, reserved.direction, reserved.amount], [goal.id, savings.id, 'reserve', '100000']);
    const after = await rpc('monthly_report', [w, month]);
    for (const key of ['income', 'gross_expenses', 'refunds', 'net_spending', 'operating_net', 'closing_cash', 'categories']) assert.deepEqual(after[key], before[key], key);
    assert.deepEqual([after.income, after.net_spending, after.closing_cash, after.current_reservations], ['2000000', '250000', '2760000', '100000']);
    const state = await read();
    const cashTotal = state.accounts.reduce((s, a) => s + BigInt(a.balance), 0n), reservedTotal = state.accounts.reduce((s, a) => s + BigInt(a.reserved), 0n);
    assert.equal(cashTotal - reservedTotal, 2660000n);
    assert.deepEqual((await goalRow(goal.id)).pools, [{ account_id: savings.id, reserved: '100000' }]);
    assert.equal((await goalRow(goal.id)).reserved, '100000');
  });

  await t.test('reserve is capped by unreserved balance; release by the goal/account pool; other workspaces are refused', async () => {
    const goal = (await read()).goals.find(g => g.name === 'Emergency');
    // Savings holds 200.000 with 100.000 reserved.
    await denied(() => allocate(w, goal.id, savings.id, 'reserve', '100001'), '23514');
    await denied(() => allocate(w, goal.id, savings.id, 'release', '100001'), '23514');
    await denied(() => allocate(w, goal.id, cash.id, 'release', '1'), '23514');
    await denied(() => allocate(w, goal.id, otherCash.id, 'reserve', '1'), '23514');
    await denied(() => allocate(w, goal.id, savings.id, 'sideways', '1'), '22023');
    assert.ok((await submit({ operation: 'allocate', goal: goal.id, account_id: savings.id, direction: 'reserve', amount: '0' })).refused?.amount);
    await allocate(w, goal.id, savings.id, 'release', '40000');
    assert.equal((await goalRow(goal.id)).reserved, '60000');
    await as(other);
    await denied(() => allocate(w, goal.id, savings.id, 'release', '1'), '42501');
    await as(owner);
  });

  await t.test('a later expense creates a shortfall without changing progress; archive releases atomically', async () => {
    const goal = (await read()).goals.find(g => g.name === 'Emergency');
    await tx(w, { kind: 'expense', amount: '180000', economic_date: today, account_id: savings.id });
    const s = await account(savings.id);
    assert.deepEqual([s.balance, s.reserved, s.shortfall], ['20000', '60000', '40000']);
    assert.equal((await goalRow(goal.id)).reserved, '60000');
    // Saving the goal as archived while it holds reservations is refused; archive_goal needs the explicit release.
    await denied(() => edit(goal, { archived: 'true' }), '23514');
    await denied(() => rpc('archive_goal', [w, randomUUID(), goal.id, goal.version, false]), '23514');
    const archived = await submit({ operation: 'archive_goal', id: goal.id, version: String(goal.version) });
    assert.notEqual(archived.archived_at, null);
    assert.equal(archived.released.length, 1);
    const after = await goalRow(goal.id);
    assert.deepEqual([after.reserved, after.pools, (await account(savings.id)).shortfall], ['0', [], '0']);
    // An archived goal takes no new reservations.
    await denied(() => allocate(w, goal.id, cash.id, 'reserve', '1'), '23514');
  });
});
