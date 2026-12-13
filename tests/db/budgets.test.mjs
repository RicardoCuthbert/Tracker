import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { jakartaDate } from '../../src/lib/prototype.ts';

// REMEDIATION slice 4 (C1): monthly budgets through save_financial_record and clear_budget (migration 007). Real authenticated role.
test('budgets: unset differs from zero, refunds lower spent, stale writes conflict, other workspaces and archived categories are refused', async t => {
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
  const record = (w, entity, data, version = 0, op = randomUUID()) => rpc('save_financial_record', [w, op, entity, JSON.stringify(data), version]);
  const clear = (w, budget, version, op = randomUUID()) => rpc('clear_budget', [w, op, budget, version]);
  const tx = (w, data) => rpc('save_transaction', [w, randomUUID(), JSON.stringify(data), 0]);

  const today = jakartaDate(new Date());
  const month = `${today.slice(0, 7)}-01`;
  const report = async (w, m = month) => await rpc('monthly_report', [w, m]);
  const row = async (w, category) => (await report(w)).categories.find(c => c.category_id === category);

  const [owner, other, stranger] = Array.from({ length: 3 }, () => randomUUID());
  await q('insert into auth.users values ($1,now()),($2,now()),($3,now())', [owner, other, stranger]);
  await as(other);
  const w2 = await rpc('ensure_personal_workspace');
  const otherFood = await record(w2, 'category', { name: 'Other food', kind: 'expense' });
  await as(owner);
  const w = await rpc('ensure_personal_workspace');
  const cash = await record(w, 'account', { name: 'Cash', kind: 'cash', opening_date: month, opening_balance: '5000000' });
  const food = await record(w, 'category', { name: 'Makan', kind: 'expense' });
  const fun = await record(w, 'category', { name: 'Fun', kind: 'expense' });

  await t.test('unset is absent (null), not Rp0; a zero plan is a real plan', async () => {
    assert.deepEqual([(await row(w, food.id)).budget, (await row(w, food.id)).remaining], [null, null]);
    const zero = await record(w, 'budget', { category_id: fun.id, month, amount: '0' });
    assert.equal(zero.amount, '0');
    await tx(w, { kind: 'expense', amount: '15000', economic_date: today, account_id: cash.id, category_id: fun.id });
    assert.deepEqual([(await row(w, fun.id)).budget, (await row(w, fun.id)).remaining], ['0', '-15000']);
    await denied(() => record(w, 'budget', { category_id: food.id, month, amount: '-1' }), '22023');
  });

  await t.test('refunds lower spent (R24 example): plan Rp500.000, expenses Rp600.000, refund Rp50.000 → remaining −Rp50.000', async () => {
    await record(w, 'budget', { category_id: food.id, month, amount: '500000' });
    const meal = await tx(w, { kind: 'expense', amount: '600000', economic_date: today, account_id: cash.id, category_id: food.id });
    await tx(w, { kind: 'refund', amount: '50000', economic_date: today, account_id: cash.id, original_expense_id: meal.id });
    assert.deepEqual({ ...(await row(w, food.id)) }, { category_id: food.id, name: 'Makan', budget: '500000', spent: '550000', remaining: '-50000' });
  });

  await t.test('stale edits, duplicate plans and stale clears conflict; clear is idempotent and audited', async () => {
    const plan = (await rpc('read_workspace', [w])).budgets.find(b => b.category_id === food.id && b.month === month);
    assert.equal(plan.version, '1');
    const edited = await record(w, 'budget', { id: plan.id, category_id: food.id, month, amount: '700000' }, 1);
    assert.equal(edited.version, '2');
    await denied(() => record(w, 'budget', { id: plan.id, category_id: food.id, month, amount: '1' }, 1), '40001');
    // A second plan for the same category and month (stale page) is refused by the unique key.
    await denied(() => record(w, 'budget', { category_id: food.id, month, amount: '1' }), '23505');
    await denied(() => clear(w, plan.id, 1), '40001');
    await denied(() => clear(w, randomUUID(), 1), '40001');
    const op = randomUUID();
    const cleared = await clear(w, plan.id, 2, op);
    assert.deepEqual([cleared.id, cleared.workspace_id, cleared.amount, cleared.version], [plan.id, w, null, '3']);
    assert.deepEqual(await clear(w, plan.id, 2, op), cleared, 'same operation returns the stored result');
    await denied(() => clear(w, plan.id, 3, op), '40001'); // same operation, different payload
    assert.deepEqual([(await row(w, food.id)).budget, (await row(w, food.id)).spent], [null, '550000'], 'spending stays after the plan is cleared');
    const audit = (await rpc('read_audit', [w])).filter(a => a.entity === 'budget' && a.entity_id === plan.id).at(-1);
    assert.equal(audit.before_value.amount, '700000');
    // Setting it again after a clear is a fresh plan.
    assert.equal((await record(w, 'budget', { category_id: food.id, month, amount: '500000' })).version, '1');
  });

  await t.test('other workspaces, strangers, anon and the shared monitor are refused', async () => {
    const plan = (await rpc('read_workspace', [w])).budgets.find(b => b.category_id === food.id && b.month === month);
    await denied(() => record(w, 'budget', { category_id: otherFood.id, month, amount: '1' }), '23514');
    for (const id of [other, stranger]) {
      await as(id);
      await denied(() => record(w, 'budget', { id: plan.id, category_id: food.id, month, amount: '1' }, Number(plan.version)));
      await denied(() => clear(w, plan.id, Number(plan.version)));
      await denied(() => report(w));
    }
    await as(null, 'anon');
    await denied(() => clear(w, plan.id, Number(plan.version)));
    await as(owner);
    const shared = await rpc('create_shared_workspace');
    await denied(() => record(shared, 'budget', { category_id: food.id, month, amount: '1' }));
    await denied(() => clear(shared, plan.id, Number(plan.version)));
    assert.equal((await row(w, food.id)).budget, '500000');
  });

  await t.test('an archived category keeps its plan read-only', async () => {
    const plan = (await rpc('read_workspace', [w])).budgets.find(b => b.category_id === food.id && b.month === month);
    await record(w, 'category', { id: food.id, name: 'Makan', kind: 'expense', archived: true }, 1);
    assert.deepEqual([(await row(w, food.id)).budget, (await row(w, food.id)).spent], ['500000', '550000']);
    await denied(() => record(w, 'budget', { id: plan.id, category_id: food.id, month, amount: '1' }, Number(plan.version)), '23514');
    await denied(() => clear(w, plan.id, Number(plan.version)), '23514');
    const next = new Date(`${month}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1);
    await denied(() => record(w, 'budget', { category_id: food.id, month: next.toISOString().slice(0, 10), amount: '1' }), '23514');
  });
});
