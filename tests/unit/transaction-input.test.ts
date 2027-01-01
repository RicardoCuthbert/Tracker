import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveRefusal, archivesAccount, reconcileRefusal, validateFinancialForm } from '../../src/features/transactions/validation.ts';

const w = '11111111-1111-4111-8111-111111111111';
const a = '22222222-2222-4222-8222-222222222222';
const b = '33333333-3333-4333-8333-333333333333';
const form = (values: Record<string, string | undefined> = {}) => {
  const f = new FormData();
  for (const [key, value] of Object.entries({ operation: 'transaction', workspace: w, actor: w, op: a, id: b,
    version: '0', account_id: a, amount: '10.000', economic_date: '2026-11-07', ...values })) if (value !== undefined) f.set(key, value);
  return f;
};
test('transaction entry defaults to expense, preserves notes and exact integer money', () => {
  const result = validateFinancialForm(form({ description: 'Lunch' }), '2026-11-07');
  assert.ok(result.ok);
  assert.equal(result.command.name, 'save_transaction');
  if (result.command.name !== 'save_transaction') return;
  assert.deepEqual(result.command.args.p, { id: b, kind: 'expense', amount: '10000', economic_date: '2026-11-07',
    account_id: a, category_id: null, description: 'Lunch' });
});
test('rejects malformed money, future/invalid dates, invalid revisions and transfer destinations', () => {
  for (const values of [{ amount: '0' }, { amount: '1.5' }, { amount: '-1' }, { amount: '1000000000001' },
    { economic_date: '2026-02-30' }, { economic_date: '2026-11-08' }, { version: '1.1' }, { version: '-1' },
    { kind: 'income' }, { kind: 'transfer', destination_account_id: a }, { kind: 'refund' },
    { workspace: 'invalid' }, { op: '' }, { description: 'x'.repeat(2001) }]) {
    assert.equal(validateFinancialForm(form(values), '2026-11-07').ok, false, JSON.stringify(values));
  }
});
test('account openings permit zero and signed whole rupiah; real earlier dates are valid', () => {
  for (const [input, expected] of [['0', '0'], ['-10.000', '-10000'], ['1.000', '1000'], ['Rp -10,000', '-10000'], ['Rp 0', '0']]) {
    const result = validateFinancialForm(form({ operation: 'account', name: 'Cash', kind: 'cash', opening_balance: input, opening_date: '2020-02-29' }), '2026-11-07');
    assert.ok(result.ok);
    if (result.command.name === 'save_financial_record') assert.equal((result.command.args.p as Record<string, unknown>).opening_balance, expected);
  }
  assert.equal(validateFinancialForm(form({ operation: 'account', name: 'Cash', kind: 'cash', opening_balance: '1.5', opening_date: '2026-11-07' }), '2026-11-07').ok, false);
});
test('transfer drops categories; edits carry expected version; void requires reason', () => {
  const result = validateFinancialForm(form({ kind: 'transfer', destination_account_id: b, category_id: a, version: '2' }), '2026-11-07');
  assert.ok(result.ok);
  if (result.command.name === 'save_transaction') {
    assert.equal((result.command.args.p as Record<string, unknown>).destination_account_id, b);
    assert.equal((result.command.args.p as Record<string, unknown>).category_id, undefined);
    assert.equal(result.command.args.expected_version, 2);
  }
  assert.equal(validateFinancialForm(form({ operation: 'void' }), '2026-11-07').ok, false);
  const voided = validateFinancialForm(form({ operation: 'void', version: '1', reason: 'Duplicate' }), '2026-11-07');
  assert.ok(voided.ok); assert.equal(voided.command.name, 'void_transaction');
});

test('editing an attributed shared expense preserves its payer without inventing splits', () => {
  const result = validateFinancialForm(form({ version: '1', paid_by: b }), '2026-11-07');
  assert.ok(result.ok);
  if (result.command.name === 'save_transaction') assert.equal((result.command.args.p as Record<string, unknown>).paid_by, b);
});

test('formatted visible IDR inputs serialize exact integer strings and reject malformed separators', () => {
  const result = validateFinancialForm(form({ amount: 'Rp 2,600,000' }), '2026-11-07');
  assert.ok(result.ok);
  if (result.command.name === 'save_transaction') assert.equal((result.command.args.p as Record<string, unknown>).amount, '2600000');
  for (const amount of ['Rp 2,60', 'Rp 2.60', 'Rp -1', 'Rp 0', 'Rp 1,000,000,000,001']) {
    assert.equal(validateFinancialForm(form({ amount }), '2026-11-07').ok, false);
  }
});
test('split income needs 2–5 parts in different accounts, whole rupiah, adding up exactly to the total', () => {
  const c = '44444444-4444-4444-8444-444444444444', d = '55555555-5555-4555-8555-555555555555';
  const ids = Array.from({ length: 6 }, (_, i) => `6666666${i}-6666-4666-8666-666666666666`);
  const accounts = [a, b, c, d, w, '77777777-7777-4777-8777-777777777777'];
  const split = (amounts: string[], extra: Record<string, string> = {}) => form({ operation: 'split_income', amount: 'Rp7.400.000', category_id: c,
    account_id: undefined, description: 'Gaji', ...Object.fromEntries(amounts.flatMap((amount, i) =>
      [[`split_id_${i}`, ids[i]], [`split_account_${i}`, accounts[i]], [`split_amount_${i}`, amount]])), ...extra });
  const ok = validateFinancialForm(split(['Rp4.000.000', '3400000']), '2026-11-07');
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.equal(ok.command.name, 'save_split_income');
  assert.deepEqual(ok.command.args.p, { economic_date: '2026-11-07', category_id: c, description: 'Gaji', total: '7400000',
    parts: [{ id: ids[0], account_id: a, amount: '4000000' }, { id: ids[1], account_id: b, amount: '3400000' }] });
  assert.ok(validateFinancialForm(split(['1000000', '1000000', '1000000', '1000000', '3400000']), '2026-11-07').ok, 'five parts');
  for (const [label, input] of [
    ['one part', split(['7400000'])],
    ['six parts are ignored beyond five, so the sum differs', split(['1000000', '1000000', '1000000', '1000000', '1400000', '2000000'])],
    ['sum below total', split(['4000000', '3399999'])],
    ['decimal rupiah', split(['4000000', '3400000,5'])],
    ['zero part', split(['7400000', '0'])],
    ['same account twice', split(['4000000', '3400000'], { split_account_1: a })],
    ['missing category', split(['4000000', '3400000'], { category_id: '' })],
  ] as const) {
    const result = validateFinancialForm(input, '2026-11-07');
    assert.equal(result.ok, false, label);
  }
  const mismatch = validateFinancialForm(split(['4000000', '3399999']), '2026-11-07');
  assert.ok(!mismatch.ok && mismatch.errors.split === 'The parts must add up to the total.');
});
test('account visibility is an explicit boolean and lets an existing account change through its revision', () => {
  const account = (values: Record<string, string>) => validateFinancialForm(form({ operation: 'account', name: 'Dompet', kind: 'cash',
    opening_balance: '0', opening_date: '2026-11-01', ...values }), '2026-11-07');
  const created = account({});
  if (!created.ok || created.command.name !== 'save_financial_record') throw new Error('expected an account record');
  assert.ok(!('visible_to_partner' in (created.command.args.p as object)), 'omitted keeps the database default');
  const shown = account({ visible_to_partner: 'true', version: '3', archived: 'false' });
  assert.ok(shown.ok);
  if (shown.command.name !== 'save_financial_record') throw new Error('expected an account record');
  assert.equal((shown.command.args.p as Record<string, unknown>).visible_to_partner, true);
  assert.equal(shown.command.args.expected_version, 3);
  assert.equal(account({ visible_to_partner: 'on' }).ok, false);
});
test('edits must state the archive flag; new records cannot start archived (N1)', () => {
  const edit = (values: Record<string, string | undefined>) => validateFinancialForm(form({ operation: 'account', name: 'Dompet', kind: 'cash',
    opening_balance: '0', opening_date: '2026-11-01', version: '2', ...values }), '2026-11-07');
  assert.equal(edit({}).ok, false);
  assert.equal(edit({ archived: 'yes' }).ok, false);
  const kept = edit({ archived: 'true' });
  assert.ok(kept.ok && archivesAccount(kept.command));
  assert.equal(edit({ archived: 'true', version: '0' }).ok, false);
  const category = validateFinancialForm(form({ operation: 'category', name: 'Makan', kind: 'expense', version: '4', archived: 'false' }), '2026-11-07');
  if (!category.ok || category.command.name !== 'save_financial_record') throw new Error('expected a category record');
  assert.deepEqual(category.command.args.p, { id: b, name: 'Makan', kind: 'expense', archived: false });
  assert.equal(archivesAccount(category.command), false);
  assert.equal(validateFinancialForm(form({ operation: 'category', name: 'Makan', kind: 'expense', version: '4' }), '2026-11-07').ok, false);
});
test('archive needs an exact Rp0 balance; negative and positive balances are refused with the amount (C9)', () => {
  const accounts = [{ id: a, archived: false, balance: '0' }, { id: b, archived: false, balance: '-1' }, { id: w, archived: true, balance: '5000' }];
  assert.equal(archiveRefusal(a, accounts), null);
  assert.equal(archiveRefusal(b, accounts), 'Move or correct the remaining balance first. Balance: −Rp1.');
  assert.match(archiveRefusal(b, [{ id: b, archived: false, balance: '9007199254740993' }]) ?? '', /Rp9\.007\.199\.254\.740\.993/);
  assert.equal(archiveRefusal(w, accounts), null, 'an already archived account can be re-saved');
  assert.match(archiveRefusal('missing', accounts) ?? '', /Reload/);
});

test('budget plans: Rp0 is a real plan, unset is cleared by its revision, never stored as zero (C1, R24)', () => {
  const plan = (values: Record<string, string | undefined>) => validateFinancialForm(form({ operation: 'budget', category_id: a, month: '2027-01-01',
    account_id: undefined, economic_date: undefined, ...values }), '2026-12-13');
  const zero = plan({ amount: 'Rp0' });
  assert.ok(zero.ok);
  assert.deepEqual(zero.command, { name: 'save_financial_record', args: { w, op: a, entity: 'budget', expected_version: 0,
    p: { id: b, category_id: a, month: '2027-01-01', amount: '0' } } });
  const edit = plan({ amount: 'Rp2.000.000', version: '3' });
  assert.ok(edit.ok && edit.command.name === 'save_financial_record');
  assert.deepEqual([edit.command.args.expected_version, (edit.command.args.p as { amount: string }).amount], [3, '2000000']);
  for (const values of [{ amount: '' }, { amount: '-1' }, { amount: '1,5' }, { amount: '1000000000001' }, { month: '2026-12-02' },
    { month: '2026-13-01' }, { month: '' }, { category_id: 'x' }])
    assert.equal(plan(values).ok, false, JSON.stringify(values));
  const cleared = validateFinancialForm(form({ operation: 'clear_budget', version: '2' }), '2026-12-13');
  assert.ok(cleared.ok);
  assert.deepEqual(cleared.command, { name: 'clear_budget', args: { w, op: a, budget: b, expected_version: 2 } });
  assert.equal(validateFinancialForm(form({ operation: 'clear_budget', version: '0' }), '2026-12-13').ok, false);
});

test('deleting an account needs its stored revision', () => {
  const remove = validateFinancialForm(form({ operation: 'delete_account', version: '2' }), '2027-01-01');
  assert.ok(remove.ok);
  assert.deepEqual(remove.command, { name: 'delete_account', args: { w, op: a, account: b, expected_version: 2 } });
  assert.equal(validateFinancialForm(form({ operation: 'delete_account' }), '2027-01-01').ok, false);
});

test('refunds: positive whole rupiah against one expense, as a new record (C3)', () => {
  const refund = validateFinancialForm(form({ operation: 'refund', original_expense_id: b, id: a, version: '4', amount: 'Rp40.000', description: 'Store credit' }), '2026-11-07');
  assert.ok(refund.ok);
  assert.deepEqual(refund.command, { name: 'save_transaction', args: { w, op: a, expected_version: 0,
    p: { id: a, kind: 'refund', amount: '40000', economic_date: '2026-11-07', account_id: a, original_expense_id: b, description: 'Store credit' } } });
  for (const values of [{ amount: '0' }, { amount: '-1' }, { original_expense_id: 'x' }, { economic_date: '2026-11-08' }])
    assert.equal(validateFinancialForm(form({ operation: 'refund', original_expense_id: b, ...values }), '2026-11-07').ok, false, JSON.stringify(values));
});

test('reconcile: the exact signed difference becomes a correction dated today with a reason; zero records nothing (C5)', () => {
  const reconcile = (values: Record<string, string | undefined>) => validateFinancialForm(form({ operation: 'reconcile', expected_balance: '1000000', reason: 'Bank statement',
    amount: undefined, economic_date: undefined, ...values }), '2026-11-07');
  const down = reconcile({ actual_balance: 'Rp987.655' });
  assert.ok(down.ok);
  assert.deepEqual(down.command, { name: 'save_transaction', args: { w, op: a, expected_version: 0,
    p: { id: b, kind: 'correction', amount: '-12345', economic_date: '2026-11-07', account_id: a, description: 'Bank statement' } } });
  const below = reconcile({ actual_balance: '−Rp5.000', expected_balance: '-900000000000' });
  assert.ok(below.ok);
  assert.equal((below.command.args as unknown as { p: { amount: string } }).p.amount, '899999995000');
  for (const values of [{ actual_balance: 'Rp1.000.000' }, { actual_balance: '' }, { actual_balance: '1,5' }, { reason: '  ' },
    { expected_balance: '1.5' }, { actual_balance: '-Rp1.000.000.000.000', expected_balance: '1' }])
    assert.equal(reconcile(values).ok, false, JSON.stringify(values));
  assert.match((reconcile({ actual_balance: 'Rp1.000.000' }) as { errors: Record<string, string> }).errors.actual_balance, /Nothing to record/);
});

test('reconcile is refused when the recorded balance moved since the form opened (C5)', () => {
  const accounts = [{ id: a, archived: false, balance: '1000000' }, { id: b, archived: true, balance: '0' }];
  assert.equal(reconcileRefusal(a, '1000000', accounts), null);
  assert.match(reconcileRefusal(a, '999999', accounts)!, /changed to Rp1\.000\.000/);
  assert.match(reconcileRefusal(b, '0', accounts)!, /Restore/);
  assert.match(reconcileRefusal(w, '0', accounts)!, /no longer available/);
});
