import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../src/lib/supabase/database.types.ts';
import { onRequestError } from '../../src/instrumentation.ts';
import { logError } from '../../src/lib/error-line.ts';
import { writeFinancialCommand } from '../../src/features/transactions/write.ts';
import type { FinancialCommand } from '../../src/features/transactions/validation.ts';

const workspace = '7b1f3c2e-9a4d-4e5f-8a6b-1c2d3e4f5a6b';
const record = '0d9e8f7a-6b5c-4d3e-9f2a-1b0c9d8e7f6a';
const secrets = ['Rp2.600.000', '2600000', 'valen.fixture@example.test', 'Sewa kos Desember', workspace, record];
const rpcError = { code: '23514', message: `amount 2600000 for ${workspace}`, details: 'Rp2.600.000 valen.fixture@example.test', hint: 'Sewa kos Desember' };

function capture(t: TestContext) {
  const lines: string[] = [];
  t.mock.method(console, 'error', (line: unknown) => { lines.push(String(line)); });
  return lines;
}
function assertClean(line: string, keys: string[]) {
  for (const secret of secrets) assert.ok(!line.includes(secret), `leaked ${secret}`);
  assert.deepEqual(Object.keys(JSON.parse(line)), keys);
}
const serverKeys = ['event', 'route', 'routeType', 'method', 'digest', 'errorName', 'sqlstate', 'release'];
const saveKeys = ['event', 'operation', 'sqlstate', 'release'];

test('server errors log one allowlisted line; message, stack, cause, extra props, path and headers never reach it', async (t) => {
  const lines = capture(t);
  const error = Object.assign(new Error(`Rp2.600.000 for valen.fixture@example.test: Sewa kos Desember ${record}`), {
    cause: new Error(`2600000 ${workspace}`), digest: '3141592653', code: '23514', amount: '2600000',
    email: 'valen.fixture@example.test', note: 'Sewa kos Desember', workspaceId: workspace,
  });
  await onRequestError(error,
    { path: `/w/${workspace}/transactions?month=2026-12&account=${record}`, method: 'POST', headers: { cookie: `sb=${workspace}`, 'x-note': 'Sewa kos Desember' } },
    { routerKind: 'App Router', routePath: '/(live)/w/[workspaceId]/transactions', routeType: 'action', renderSource: 'server-rendering', revalidateReason: undefined });
  assert.equal(lines.length, 1);
  assertClean(lines[0], serverKeys);
  assert.deepEqual(JSON.parse(lines[0]), { event: 'server_error', route: '/(live)/w/[workspaceId]/transactions', routeType: 'action',
    method: 'POST', digest: '3141592653', errorName: 'Error', sqlstate: '23514', release: process.env.VERCEL_GIT_COMMIT_SHA ?? null });
});

test('free-text fields that fail their pattern become null, and the builder never throws', (t) => {
  const lines = capture(t);
  const sneaky = { name: 'Rp2.600.000 valen.fixture@example.test', digest: `NEXT;${workspace}`, code: 'Sewa kos Desember' };
  const line = logError('server_error', sneaky, { route: '/x', routeType: 'render', method: 'GET' });
  assertClean(line, serverKeys);
  assert.equal(JSON.parse(line).errorName, null);
  assert.equal(JSON.parse(line).digest, null);
  assert.equal(JSON.parse(line).sqlstate, null);
  const hostile = new Proxy({}, { get() { throw new Error('Rp2.600.000'); } });
  assert.doesNotThrow(() => logError('server_error', hostile, {}));
  assert.doesNotThrow(() => logError('server_error', 'Rp2.600.000 valen.fixture@example.test', {}));
  t.mock.method(console, 'error', () => { throw new Error('stdout closed'); });
  assert.doesNotThrow(() => logError('save_failed', rpcError, { operation: 'save_transaction' }));
  for (const logged of lines) assertClean(logged, JSON.parse(logged).event === 'save_failed' ? saveKeys : serverKeys);
});

function transport(response: unknown, status = 400) {
  return createClient<Database>('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async () => new Response(JSON.stringify(response), { status, headers: { 'Content-Type': 'application/json' } }) },
  });
}
const command: FinancialCommand = { name: 'save_transaction', args: { w: workspace, op: record, expected_version: 0,
  p: { id: record, kind: 'expense', amount: '2600000', economic_date: '2026-12-13', account_id: workspace, description: 'Sewa kos Desember valen.fixture@example.test' } } };

test('handled save failures log only the RPC name and SQLSTATE, never the args', async (t) => {
  const lines = capture(t);
  for (const [response, status, sqlstate] of [[rpcError, 400, '23514'], [{ ...rpcError, code: 'XX000' }, 400, 'XX000'],
    [{ ...rpcError, code: 'PGRST202' }, 404, null], [{ id: record, workspace_id: 'other', version: '1' }, 200, null]] as const) {
    lines.length = 0;
    const result = await writeFinancialCommand(transport(response, status), command);
    assert.notEqual(result.status, 'saved');
    assert.equal(lines.length, 1);
    assertClean(lines[0], saveKeys);
    assert.deepEqual(JSON.parse(lines[0]), { event: 'save_failed', operation: 'save_transaction', sqlstate, release: process.env.VERCEL_GIT_COMMIT_SHA ?? null });
  }
  lines.length = 0;
  const thrown = createClient<Database>('https://example.supabase.co', 'sb_publishable_test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async () => { throw Object.assign(new Error('Rp2.600.000 valen.fixture@example.test'), { code: 'ECONNRESET' }); } },
  });
  assert.equal((await writeFinancialCommand(thrown, command)).status, 'uncertain');
  assert.equal(lines.length, 1);
  assertClean(lines[0], saveKeys);
});

test('conflicts and denials are expected outcomes and are not logged', async (t) => {
  const lines = capture(t);
  for (const code of ['40001', '42501']) await writeFinancialCommand(transport({ ...rpcError, code }), command);
  assert.equal(lines.length, 0);
});
