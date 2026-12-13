import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeHistory } from '../../src/features/transactions/history.ts';

const me = '11111111-1111-4111-8111-111111111111', partner = '22222222-2222-4222-8222-222222222222';
const cash = '33333333-3333-4333-8333-333333333333', bank = '44444444-4444-4444-8444-444444444444';
const food = '55555555-5555-4555-8555-555555555555';
const context = { self: me, accounts: [{ id: cash, name: 'Cash' }, { id: bank, name: 'Bank' }], categories: [{ id: food, name: 'Food' }] };
const row = { kind: 'expense', amount: '25000', economic_date: '2026-12-13', description: 'Lunch', category_id: null, voided_at: null, void_reason: null };

test('history reads as who, when (Jakarta) and what changed, never raw JSON (D11)', () => {
  const lines = describeHistory([
    { id: '1', actorId: me, createdAt: '2026-12-13T17:30:00.123+00:00', before: null, after: { ...row, account_id: cash } },
    { id: '2', actorId: partner, createdAt: '2026-12-14T01:00:00+00:00', before: { ...row, postings: [{ account_id: cash, amount: '-25000' }] },
      after: { ...row, amount: '27000', economic_date: '2026-12-12', category_id: food, description: 'Lunch with tip', account_id: bank } },
    { id: '3', actorId: me, createdAt: '2026-12-14T02:00:00Z', before: { ...row, amount: '27000', postings: [] },
      after: { ...row, amount: '27000', voided_at: '2026-12-14T02:00:00Z', void_reason: 'Duplicate' } },
    { id: '4', actorId: me, createdAt: '2026-12-14T03:00:00Z', before: { ...row, postings: [{ account_id: cash, amount: '-25000' }] }, after: { ...row, account_id: cash } },
  ], context);
  assert.deepEqual(lines, [
    { id: '1', who: 'You', when: '14 Dec 2026, 00:30 WIB', changes: ['Added expense Rp25.000 on Dec 13'] },
    { id: '2', who: 'Another member', when: '14 Dec 2026, 08:00 WIB', changes: ['Amount Rp25.000 → Rp27.000', 'Date Dec 13 → Dec 12',
      'Category none → Food', 'Account Cash → Bank', 'Notes “Lunch” → “Lunch with tip”'] },
    { id: '3', who: 'You', when: '14 Dec 2026, 09:00 WIB', changes: ['Removed. Reason: Duplicate'] },
    { id: '4', who: 'You', when: '14 Dec 2026, 10:00 WIB', changes: ['Saved with no visible change'] },
  ]);
  assert.doesNotMatch(lines.flatMap(line => line.changes).join(' '), /[{}]|postings|voided_at|null|undefined/);
});
