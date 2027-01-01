import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../src/lib/supabase/database.types.ts';
import { writeFinancialCommand } from '../../src/features/transactions/write.ts';
import type { FinancialCommand } from '../../src/features/transactions/validation.ts';

const id = '11111111-1111-4111-8111-111111111111';
const command = { name: 'save_transaction', args: { w: id, op: id, p: { id, amount: '10000' }, expected_version: 0 } } as const;
function transport(response: unknown, status = 200) {
  const calls: unknown[] = [];
  const client = createClient<Database>('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(response), { status, headers: { 'Content-Type': 'application/json' } });
    } },
  });
  return { client, calls };
}
test('writes use exact command and verify confirmed workspace/record/revision', async () => {
  const { client, calls } = transport({ id, workspace_id: id, version: '1' });
  assert.equal((await writeFinancialCommand(client, command)).status, 'saved');
  assert.deepEqual(calls, [{ url: 'https://example.supabase.co/rest/v1/rpc/save_transaction', body: command.args }]);
  assert.equal((await writeFinancialCommand(transport(null).client, command)).status, 'uncertain');
  assert.equal((await writeFinancialCommand(transport({ id, workspace_id: 'other', version: '1' }).client, command)).status, 'uncertain');
});
test('conflicts require reload; uncertain saves require identical retry; raw errors stay private', async () => {
  for (const [code, expected] of [['40001', 'conflict'], ['42501', 'denied'], ['23514', 'invalid'], ['PGRST202', 'invalid'], ['XX000', 'uncertain']]) {
    const result = await writeFinancialCommand(transport({ code, message: 'secret raw record' }, 400).client, command);
    assert.equal(result.status, expected);
    assert.doesNotMatch(JSON.stringify(result), /secret raw record/);
  }
});
test('split income is saved only when every part comes back; ignored visibility is never reported as saved', async () => {
  const other = '22222222-2222-4222-8222-222222222222';
  const split: FinancialCommand = { name: 'save_split_income', args: { w: id, op: id, p: { total: '2', parts: [{ id, amount: '1' }, { id: other, amount: '1' }] } } };
  const row = (rowId: string) => ({ id: rowId, workspace_id: id, kind: 'income', version: '1' });
  assert.equal((await writeFinancialCommand(transport([row(id), row(other)]).client, split)).status, 'saved');
  assert.equal((await writeFinancialCommand(transport([row(id)]).client, split)).status, 'uncertain');
  assert.equal((await writeFinancialCommand(transport([row(other), row(id)]).client, split)).status, 'uncertain');
  const account: FinancialCommand = { name: 'save_financial_record', args: { w: id, op: id, entity: 'account', expected_version: 1, p: { id, visible_to_partner: true } } };
  assert.equal((await writeFinancialCommand(transport({ id, workspace_id: id, version: '2', visible_to_partner: true }).client, account)).status, 'saved');
  assert.equal((await writeFinancialCommand(transport({ id, workspace_id: id, version: '2' }).client, account)).status, 'conflict');
});

test('budget writes: a duplicate plan is a conflict; clearing is confirmed only for the same plan', async () => {
  const plan = { name: 'save_financial_record', args: { w: id, op: id, entity: 'budget', p: { id, category_id: id, month: '2026-12-01', amount: '0' }, expected_version: 0 } } as const;
  assert.equal((await writeFinancialCommand(transport({ code: '23505', message: 'duplicate' }, 409).client, plan)).status, 'conflict');
  const clear = { name: 'clear_budget', args: { w: id, op: id, budget: id, expected_version: 2 } } as const;
  const { client, calls } = transport({ id, workspace_id: id, amount: null, version: '3', cleared: true });
  assert.equal((await writeFinancialCommand(client, clear)).status, 'saved');
  assert.deepEqual(calls, [{ url: 'https://example.supabase.co/rest/v1/rpc/clear_budget', body: clear.args }]);
  assert.equal((await writeFinancialCommand(transport({ id: '22222222-2222-4222-8222-222222222222', workspace_id: id, version: '3' }).client, clear)).status, 'uncertain');
});

test('a goal reservation is saved only when the exact event comes back; refusals name the cap', async () => {
  const goal = '33333333-3333-4333-8333-333333333333';
  const allocate: FinancialCommand = { name: 'allocate_goal', args: { w: id, op: id, goal, account: id, direction: 'reserve', amount: '100000' } };
  const event = { id: goal, workspace_id: id, goal_id: goal, account_id: id, direction: 'reserve', amount: '100000' };
  assert.equal((await writeFinancialCommand(transport(event).client, allocate)).status, 'saved');
  assert.equal((await writeFinancialCommand(transport({ ...event, amount: '10000' }).client, allocate)).status, 'uncertain');
  assert.equal((await writeFinancialCommand(transport({ ...event, direction: 'release' }).client, allocate)).status, 'uncertain');
  const refused = await writeFinancialCommand(transport({ code: '23514', message: 'Insufficient unreserved balance' }, 400).client, allocate);
  assert.deepEqual([refused.status, refused.message], ['invalid', 'Not enough unreserved money in this account, or the account or goal is archived.']);
  const archive: FinancialCommand = { name: 'archive_goal', args: { w: id, op: id, goal, expected_version: 2, release_reservations: true } };
  assert.equal((await writeFinancialCommand(transport({ id: goal, workspace_id: id, version: '3', released: [] }).client, archive)).status, 'saved');
  assert.equal((await writeFinancialCommand(transport({ id, workspace_id: id, version: '3' }).client, archive)).status, 'uncertain');
});

test('an account is deleted only when the same account comes back; a used one points to archiving', async () => {
  const remove: FinancialCommand = { name: 'delete_account', args: { w: id, op: id, account: id, expected_version: 1 } };
  assert.equal((await writeFinancialCommand(transport({ id, workspace_id: id, version: '2', deleted: true }).client, remove)).status, 'saved');
  assert.equal((await writeFinancialCommand(transport({ id: '22222222-2222-4222-8222-222222222222', workspace_id: id, version: '2' }).client, remove)).status, 'uncertain');
  const used = await writeFinancialCommand(transport({ code: '23503', message: 'fk' }, 409).client, remove);
  assert.equal(used.status, 'invalid'); assert.match(used.message, /can’t be deleted.*archive it/);
});
