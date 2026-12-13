import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../src/lib/supabase/database.types.ts';
import { financeReader } from '../../src/lib/supabase/finance.ts';

const w = '11111111-1111-4111-8111-111111111111';
function reader(response: unknown, status = 200) {
  const calls: { name: string; args: unknown }[] = [];
  const client = createClient<Database>('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, init) => {
      calls.push({ name: new URL(String(url)).pathname, args: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(response), { status, headers: { 'Content-Type': 'application/json' } });
    } },
  });
  return { api: financeReader(client), calls };
}

test('real SDK transport mapping uses the public RPC contract; mock responses are not cloud evidence', async () => {
  const { api, calls } = reader([]);
  assert.deepEqual(await api.transactions(w, '2026-01-01', '2026-02-01'), { ok: true, data: [] });
  assert.deepEqual(calls, [{ name: '/rest/v1/rpc/read_transaction_page', args: { w, from_date: '2026-01-01', until_date: '2026-02-01', page_size: 50, filters: {} } }]);
  const list = reader([{ id: w, name: 'Fixture', kind: 'personal', role: 'owner' }]);
  assert.equal((await list.api.listWorkspaces()).ok, true);
  assert.deepEqual(list.calls[0], { name: '/rest/v1/rpc/list_workspaces', args: {} });
});

test('invitation inbox verifies IDs and exposes only its narrow contract', async () => {
  const row = { id: w, workspace_id: w, name: 'Fixture household', recipient_id: w, expires_at: '2026-11-14T00:00:00Z' };
  const valid = reader([row]);
  assert.deepEqual(await valid.api.invitations(), { ok: true, data: [row] });
  assert.deepEqual(valid.calls[0], { name: '/rest/v1/rpc/list_workspace_invitations', args: {} });
  assert.equal((await reader([{ ...row, recipient_id: 'invalid' }]).api.invitations()).ok, false);
});

test('exact aggregate strings survive SDK and decoder; JSON numbers fail closed', async () => {
  const report = { income: '9010000000999999', gross_expenses: '0', refunds: '0', net_spending: '0', closing_cash: null, as_of: null, categories: [] };
  const good = await reader(report).api.report(w, '2026-01-01');
  assert.ok(good.ok); assert.equal(good.data.income, '9010000000999999');
  const invalid = await reader({ ...report, income: 9010000000999999 }).api.report(w, '2026-01-01');
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.equal(invalid.error.kind, 'invalid_response');
});

test('financial overview uses one RPC snapshot rather than mixing requests', async () => {
  const { api, calls } = reader({ workspace: { workspace: { id: w, kind: 'personal', name: 'Fixture' }, accounts: [], categories: [], budgets: [] },
    transactions: [], report: { income: '0', gross_expenses: '0', refunds: '0', net_spending: '0', closing_cash: null, as_of: null, categories: [] } });
  const result = await api.overview(w, '2026-01-01');
  assert.ok(result.ok);
  assert.deepEqual(calls, [{ name: '/rest/v1/rpc/read_workspace_overview_v2', args: { w, month_start: '2026-01-01' } }]);
});

test('full-month category amounts stay exact, include negative refunds and reconcile before charting', async () => {
  const categories = [{ category_id: w, name: 'Groceries', budget: null, spent: '9007199254741003', remaining: null },
    { category_id: '22222222-2222-4222-8222-222222222222', name: 'Refunds', budget: '0', spent: '-10', remaining: '10' }];
  const report = { income: '0', gross_expenses: '9007199254741003', refunds: '10', net_spending: '9007199254740993',
    closing_cash: null, as_of: null, categories };
  const result = await reader(report).api.report(w, '2026-01-01');
  assert.ok(result.ok);
  assert.deepEqual(result.data.categories, categories.map(c => ({ id: c.category_id, name: c.name, spent: c.spent, budget: c.budget, remaining: c.remaining })));
  // C1: unset (null) is not Rp0, and remaining must be exactly plan minus spending.
  for (const broken of [{ budget: '0' }, { remaining: '0' }, { budget: '5', remaining: '4' }, { budget: 5, remaining: '-9007199254740998' }])
    assert.equal((await reader({ ...report, categories: [{ ...categories[0], ...broken }, categories[1]] }).api.report(w, '2026-01-01')).ok, false, JSON.stringify(broken));
  for (const spent of ['1', 9007199254741003]) {
    assert.equal((await reader({ ...report, categories: [{ ...categories[0], spent }] }).api.report(w, '2026-01-01')).ok, false);
  }
});

test('transaction editor receives exact revision, category and account postings; pagination stays scoped', async () => {
  const row = { id: w, workspace_id: w, kind: 'expense', amount: '10000', economic_date: '2026-01-10',
    description: '', voided_at: null, version: '2', category_id: w, effective_category_id: w, paid_by: w, created_at: '2026-01-10T03:00:00.123456+00:00',
    postings: [{ workspace_id: w, transaction_id: w, account_id: w, amount: '-10000' }] };
  const { api, calls } = reader([row]);
  const result = await api.transactions(w, '2026-01-01', '2026-02-01', { date: '2026-01-09', createdAt: '2026-01-09T01:00:00+00:00', id: w }, { account_id: w, q: 'grab' });
  assert.ok(result.ok);
  assert.equal(result.data[0].version, 2);
  assert.equal(result.data[0].accountId, w);
  assert.equal(result.data[0].categoryId, w);
  assert.equal(result.data[0].paidBy, w);
  assert.equal(result.data[0].createdAt, '2026-01-10T03:00:00.123456+00:00');
  assert.equal(result.data[0].runningBalance, undefined);
  assert.deepEqual(calls[0].args, { w, from_date: '2026-01-01', until_date: '2026-02-01', page_size: 50, filters: { account_id: w, q: 'grab' },
    cursor: { economic_date: '2026-01-09', created_at: '2026-01-09T01:00:00+00:00', id: w } });
  const running = await reader([{ ...row, running_balance: '9007199254740993' }]).api.transactions(w, '2026-01-01', '2026-02-01');
  assert.ok(running.ok); assert.equal(running.data[0].runningBalance, '9007199254740993');
  for (const invalid of [{ version: 'bad' }, { postings: [{ ...row.postings[0], workspace_id: 'other' }] }, { created_at: null }, { running_balance: 1.5 }]) {
    assert.equal((await reader([{ ...row, ...invalid }]).api.transactions(w, '2026-01-01', '2026-02-01')).ok, false);
  }
});

test('denials, missing RPCs and wrong-workspace responses never become empty or successful data', async () => {
  for (const [code, expected] of [['42501', 'denied'], ['PGRST202', 'database_unavailable'], ['40001', 'conflict']]) {
    const result = await reader({ code, message: 'secret fixture error', details: 'private' }, 403).api.listWorkspaces();
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.kind, expected);
    assert.doesNotMatch(JSON.stringify(result), /secret fixture|private/);
  }
  const result = await reader({ workspace: { id: w, kind: 'personal', name: 'Fixture' }, accounts: [{ id: w, workspace_id: 'other', name: 'No', balance: '1', reserved: '0', shortfall: '0' }] }).api.workspace(w);
  assert.equal(result.ok, false);
});

test('shared monitor decodes exact strings and fails closed on mismatched categories, numbers or missing self', async () => {
  const totals = { closing_balance: '800000', income: '0', top_up: '0', move_out: '0', corrections: '0', gross_expenses: '200000', refunds: '0', net_spending: '200000' };
  const member = { is_self: true, totals, categories: [{ name: 'makan', amount: '200000' }],
    accounts: [{ name: 'Harian V', kind: 'cash', opening_date: '2026-12-01', opening_balance: '1000000', closing_balance: '800000' }],
    transactions: [{ economic_date: '2026-12-03', type: 'expense', amount: '200000', category: 'makan', description: '', voided: false, account: 'Harian V', to_account: null }] };
  const view = { month: '2026-12-01', as_of: '2026-12-13', members: [member], combined: { ...totals, categories: member.categories } };
  const { api, calls } = reader(view);
  const result = await api.sharedView(w, '2026-12-01');
  assert.ok(result.ok);
  assert.equal(result.data.combined.closingBalance, '800000');
  assert.deepEqual(calls[0], { name: '/rest/v1/rpc/read_shared_view', args: { w, month_start: '2026-12-01' } });
  for (const invalid of [{ ...view, combined: { ...view.combined, categories: [] } }, { ...view, combined: { ...view.combined, income: 0 } },
    { ...view, members: [{ ...member, is_self: false }] }, { ...view, members: [{ ...member, transactions: [{ ...member.transactions[0], type: 'transfer' }] }] }]) {
    assert.equal((await reader(invalid).api.sharedView(w, '2026-12-01')).ok, false);
  }
});

test('workspace budgets decode exactly with their revision; a plan from another workspace fails closed', async () => {
  const plan = { id: w, workspace_id: w, category_id: w, month: '2026-01-01', amount: '0', version: '2' };
  const snapshot = { workspace: { id: w, kind: 'personal', name: 'Fixture' }, accounts: [], categories: [], budgets: [plan] };
  const result = await reader(snapshot).api.workspace(w);
  assert.ok(result.ok);
  assert.deepEqual(result.data.budgets, [{ id: w, categoryId: w, month: '2026-01-01', amount: '0', version: 2 }]);
  for (const invalid of [{ workspace_id: '22222222-2222-4222-8222-222222222222' }, { amount: 0 }, { month: '2026-01-02' }])
    assert.equal((await reader({ ...snapshot, budgets: [{ ...plan, ...invalid }] }).api.workspace(w)).ok, false, JSON.stringify(invalid));
});

test('refund room and record history decode exactly and fail closed on another workspace or record (C3, D11)', async () => {
  const other = '22222222-2222-4222-8222-222222222222';
  const room = { id: other, workspace_id: w, amount: '100000', refunded: '60000', remaining: '40000', economic_date: '2026-01-01', voided: false };
  const { api, calls } = reader(room);
  assert.deepEqual(await api.refundable(w, other), { ok: true, data: { amount: '100000', refunded: '60000', remaining: '40000', economicDate: '2026-01-01', voided: false } });
  assert.deepEqual(calls, [{ name: '/rest/v1/rpc/read_refundable', args: { w, expense: other } }]);
  for (const bad of [{ workspace_id: other }, { id: w }, { remaining: '40001' }, { remaining: 40000 }])
    assert.equal((await reader({ ...room, ...bad }).api.refundable(w, other)).ok, false, JSON.stringify(bad));
  const event = { id: '7', workspace_id: w, entity: 'transaction', entity_id: other, actor_id: w, created_at: '2026-01-01T00:00:00Z', before_value: null, after_value: { amount: '1' } };
  const history = reader([event]);
  assert.deepEqual(await history.api.history(w, 'transaction', other, '6'), { ok: true, data: [{ id: '7', actorId: w, createdAt: '2026-01-01T00:00:00Z', before: null, after: { amount: '1' } }] });
  assert.deepEqual(history.calls, [{ name: '/rest/v1/rpc/read_record_history', args: { w, entity: 'transaction', item: other, after_id: '6' } }]);
  for (const bad of [{ workspace_id: other }, { entity_id: w }, { entity: 'budget' }, { id: 7 }, { after_value: null }])
    assert.equal((await reader([{ ...event, ...bad }]).api.history(w, 'transaction', other)).ok, false, JSON.stringify(bad));
});

test('goals decode exact reservations and per-account pools; mismatched pools fail closed; pre-009 rows have none', async () => {
  const a = '22222222-2222-4222-8222-222222222222', g = '33333333-3333-4333-8333-333333333333';
  const goal = { id: g, workspace_id: w, name: 'Fixture goal', target_amount: '1000000', deadline: '2030-12-31', archived_at: null, version: '2', reserved: '150000',
    pools: [{ account_id: a, reserved: '100000' }, { account_id: w, reserved: '50000' }] };
  const snapshot = (goals: unknown[]) => ({ workspace: { id: w, name: 'Fixture', kind: 'personal' }, accounts: [], categories: [], budgets: [], goals });
  const good = await reader(snapshot([goal])).api.workspace(w);
  assert.ok(good.ok);
  assert.deepEqual(good.data.goals, [{ id: g, name: 'Fixture goal', target: '1000000', deadline: '2030-12-31', archived: false, version: 2, reserved: '150000',
    pools: [{ accountId: a, reserved: '100000' }, { accountId: w, reserved: '50000' }] }]);
  assert.equal((await reader(snapshot([{ ...goal, reserved: '150001' }])).api.workspace(w)).ok, false);
  assert.equal((await reader(snapshot([{ ...goal, reserved: 150000 }])).api.workspace(w)).ok, false);
  const old: Record<string, unknown> = { ...goal }; delete old.pools;
  const before009 = await reader(snapshot([old])).api.workspace(w);
  assert.ok(before009.ok); assert.deepEqual(before009.data.goals[0].pools, []);
});
