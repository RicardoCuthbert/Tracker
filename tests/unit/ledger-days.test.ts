import test from 'node:test';
import assert from 'node:assert/strict';
import { groupByDay, listHref, listQuery, searchText, showingLabel } from '../../src/features/transactions/ledger-days.ts';

const entry = (id: string, economicDate: string, kind: string, amount: string, voided = false) => ({ id, economicDate, kind, amount, voided,
  description: '', version: 1, accountId: 'a', destinationAccountId: null, categoryId: null, paidBy: null, createdAt: '' });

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

test('a shortened list still totals the whole day, and shows no day without a listed entry', () => {
  const list = [entry('1', '2026-12-17', 'expense', '34000'), entry('2', '2026-12-16', 'expense', '84000'),
    entry('3', '2026-12-16', 'expense', '50000'), entry('4', '2026-12-16', 'refund', '1000'), entry('5', '2026-12-15', 'expense', '9000')];
  assert.deepEqual(groupByDay(list, 2).map(d => [d.date, d.items.map(i => i.id), d.spent]), [
    ['2026-12-17', ['1'], '34000'],
    ['2026-12-16', ['2'], '133000'],
  ]);
});

test('page header counts only the entries on this page, never claiming a month total (D3)', () => {
  assert.equal(showingLabel(0), 'Showing 0 entries');
  assert.equal(showingLabel(1), 'Showing 1 entry');
  assert.equal(showingLabel(50), 'Showing 50 entries');
});

test('list URL query: IDs and type only; search comes from the user-bound cookie; cursors keep the exact database timestamp (D4)', () => {
  const range = { start: '2026-12-01', until: '2027-01-01' };
  const id = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
  const created = '2026-12-05T03:04:05.123456+00:00';
  const saved = (value: unknown, user = id) => ({ value: typeof value === 'string' ? value : JSON.stringify(value), user });
  assert.deepEqual(listQuery({}, range, '2026-12-13'), { filters: {}, filtered: false, all: false });
  assert.deepEqual(listQuery({ account: '', category: '', kind: '' }, range, '2026-12-13'), { filters: {}, filtered: false, all: false });
  // A q in the URL (old links) is ignored, never an error and never a search.
  assert.deepEqual(listQuery({ q: 'Grab' }, range, '2026-12-13'), { filters: {}, filtered: false, all: false });
  assert.deepEqual(listQuery({ search: '1', q: ['a', 'b'] }, range, '2026-12-13', saved({ u: id, q: 'meal' })), { filters: { q: 'meal' }, filtered: true, all: false });
  // Opening an account or the Transactions tab has no search flag, so an earlier search never shortens that list.
  assert.deepEqual(listQuery({ account: id }, range, '2026-12-13', saved({ u: id, q: 'meal' })), { filters: { account_id: id }, filtered: true, all: false });
  assert.deepEqual(listQuery({ search: '1', account: id, kind: 'refund', afterDate: '2026-12-05', afterCreated: created, afterId: id }, range, '2026-12-13', saved({ u: id, q: ' Grab ' })),
    { filters: { account_id: id, kind: 'refund', q: 'Grab' }, filtered: true, all: false, cursor: { date: '2026-12-05', createdAt: created, id } });
  for (const cookie of [saved({ u: other, q: 'Grab' }), saved({ u: id, q: 'x'.repeat(101) }), saved({ u: id, q: 5 }), saved('not json'), saved({ u: id, q: '   ' }), { user: id }])
    assert.deepEqual(listQuery({ search: '1' }, range, '2026-12-13', cookie), { filters: {}, filtered: false, all: false }, JSON.stringify(cookie));
  // Every month: a cursor outside the visible month is fine, and links keep the choice.
  assert.deepEqual(listQuery({ all: '1', account: id, afterDate: '2025-01-05', afterCreated: created, afterId: id }, range, '2026-12-13'),
    { filters: { account_id: id }, filtered: true, all: true, cursor: { date: '2025-01-05', createdAt: created, id } });
  assert.equal(listHref('/w/x/transactions', '2026-12', { account_id: id, all: true }), `/w/x/transactions?month=2026-12&account=${id}&all=1`);
  assert.equal(searchText(' 100% grab '), '100% grab');
  assert.equal(searchText('x'.repeat(100)), 'x'.repeat(100));
  assert.equal(searchText('x'.repeat(101)), null);
  for (const bad of [{ account: 'x' }, { category: id.slice(1) }, { kind: 'gift' },
    { afterDate: '2026-12-05', afterId: id }, { afterDate: '2026-11-30', afterCreated: created, afterId: id },
    { afterDate: '2026-12-05', afterCreated: '5 Dec', afterId: id }, { afterDate: '2026-12-14', afterCreated: created, afterId: id }])
    assert.equal(listQuery(bad, range, '2026-12-13'), null, JSON.stringify(bad));
  // Paging links never carry the search text.
  assert.equal(listHref('/w/x/transactions', '2026-12', { account_id: id, q: '100% grab' }, { date: '2026-12-05', createdAt: created, id }),
    `/w/x/transactions?month=2026-12&account=${id}&search=1&afterDate=2026-12-05&afterCreated=2026-12-05T03%3A04%3A05.123456%2B00%3A00&afterId=${id}`);
  assert.equal(listHref('/w/x/transactions', '2026-12', {}), '/w/x/transactions?month=2026-12');
});
