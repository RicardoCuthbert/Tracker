import test from 'node:test';
import assert from 'node:assert/strict';
import { groupByDay } from '../../src/features/transactions/ledger-days.ts';

const entry = (id: string, economicDate: string, kind: string, amount: string, voided = false) => ({ id, economicDate, kind, amount, voided,
  description: '', version: 1, accountId: 'a', destinationAccountId: null, categoryId: null, paidBy: null });

test('groups listed entries by day; day spending is expenses minus refunds, excluding income, transfers and voided rows', () => {
  const days = groupByDay([
    entry('1', '2026-12-01', 'expense', '35000'), entry('2', '2026-12-01', 'income', '5000000'),
    entry('3', '2026-12-01', 'refund', '5000'), entry('4', '2026-12-01', 'transfer', '200000'),
    entry('5', '2026-12-01', 'expense', '99000', true), entry('6', '2026-12-03', 'expense', '9007199254740993'),
  ]);
  assert.deepEqual(days.map(d => [d.date, d.items.map(i => i.id), d.spent]), [
    ['2026-12-01', ['1', '2', '3', '4', '5'], '30000'],
    ['2026-12-03', ['6'], '9007199254740993'],
  ]);
});
