import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveRefusal, archivesAccount, validateFinancialForm } from '../../src/features/transactions/validation.ts';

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
