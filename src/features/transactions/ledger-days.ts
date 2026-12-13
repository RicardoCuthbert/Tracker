import { validWorkspaceId, type Transaction, type TransactionCursor, type TransactionFilters } from '../../lib/supabase/finance.ts';
import { validFinancialDate } from './validation.ts';

/** Listed entries by economic date, in list order. `spent` follows net spending: expenses minus refunds, voided rows excluded. */
export function groupByDay(transactions: Transaction[]) {
  const days = new Map<string, { date: string; items: Transaction[]; total: bigint }>();
  for (const t of transactions) {
    const day = days.get(t.economicDate) ?? { date: t.economicDate, items: [], total: 0n };
    day.items.push(t);
    if (!t.voided) day.total += t.kind === 'expense' ? BigInt(t.amount) : t.kind === 'refund' ? -BigInt(t.amount) : 0n;
    days.set(t.economicDate, day);
  }
  return [...days.values()].map(({ total, ...day }) => ({ ...day, spent: total.toString() }));
}

/** A page holds at most 50 entries; the header counts this page only, never the month (D3). */
export const showingLabel = (count: number) => `Showing ${count} ${count === 1 ? 'entry' : 'entries'}`;

type Search = Record<string, string | string[] | undefined>;
const kinds = ['income', 'expense', 'transfer', 'refund', 'correction'];
// The cursor timestamp goes back to SQL as typed; a Date round trip would drop microseconds and skip or repeat rows.
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:\d{2})?)$/;

/** Transactions URL → filters and keyset cursor (D4). Only IDs, a type and the typed search text; null when anything is malformed. */
export function listQuery(search: Search, range: { start: string; until: string }, today: string):
  { filters: TransactionFilters; filtered: boolean; cursor?: TransactionCursor } | null {
  const get = (key: string) => { const v = search[key]; return v === undefined ? '' : typeof v === 'string' ? v : null; };
  const [account, category, kind, typed, date, created, after] = ['account', 'category', 'kind', 'q', 'afterDate', 'afterCreated', 'afterId'].map(get);
  const q = typed?.trim();
  if ([account, category, kind, typed, date, created, after].some(v => v === null) || (account && !validWorkspaceId(account)) ||
    (category && !validWorkspaceId(category)) || (kind && !kinds.includes(kind)) || q!.length > 100) return null;
  const filters: TransactionFilters = { ...(account ? { account_id: account } : {}), ...(category ? { category_id: category } : {}),
    ...(kind ? { kind } : {}), ...(q ? { q } : {}) };
  const query = { filters, filtered: Object.keys(filters).length > 0 };
  if (!date && !created && !after) return query;
  if (!validWorkspaceId(after!) || !timestamp.test(created!) || Number.isNaN(Date.parse(created!)) ||
    !validFinancialDate(date!, today) || date! < range.start || date! >= range.until) return null;
  return { ...query, cursor: { date: date!, createdAt: created!, id: after! } };
}

export function listHref(path: string, month: string, filters: TransactionFilters, cursor?: TransactionCursor) {
  const params = new URLSearchParams({ month });
  for (const [key, name] of [['account_id', 'account'], ['category_id', 'category'], ['kind', 'kind'], ['q', 'q']] as const)
    if (filters[key]) params.set(name, filters[key]!);
  if (cursor) { params.set('afterDate', cursor.date); params.set('afterCreated', cursor.createdAt); params.set('afterId', cursor.id); }
  return `${path}?${params}`;
}
