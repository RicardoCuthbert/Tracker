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
