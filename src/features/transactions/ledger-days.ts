import { validWorkspaceId, type Transaction, type TransactionCursor, type TransactionFilters } from '../../lib/supabase/finance.ts';
import { validFinancialDate } from './validation.ts';

/** Listed entries by economic date, in list order. `spent` follows net spending: expenses minus refunds, voided rows excluded.
 * `show` lists only the first entries, but a listed day's `spent` still counts all of its given entries. */
export function groupByDay(transactions: Transaction[], show = transactions.length) {
  const days = new Map<string, { date: string; items: Transaction[]; total: bigint }>();
  for (const [i, t] of transactions.entries()) {
    const day = days.get(t.economicDate) ?? { date: t.economicDate, items: [], total: 0n };
    if (i < show) day.items.push(t);
    else if (!day.items.length) continue;
    if (!t.voided) day.total += t.kind === 'expense' ? BigInt(t.amount) : t.kind === 'refund' ? -BigInt(t.amount) : 0n;
    days.set(t.economicDate, day);
  }
  return [...days.values()].map(({ total, ...day }) => ({ ...day, spent: total.toString() }));
}

/** A page holds at most 50 entries; the header counts this page only, never the month (D3). */
export const showingLabel = (count: number) => `Showing ${count} ${count === 1 ? 'entry' : 'entries'}`;

/** List filters plus the period: one month, or every month when `all` is set. */
export type ListFilters = TransactionFilters & { all?: boolean };
export const allTime = { start: '0001-01-01', until: '9999-12-31' };

type Search = Record<string, string | string[] | undefined>;
const kinds = ['income', 'expense', 'transfer', 'refund', 'correction'];
// The cursor timestamp goes back to SQL as typed; a Date round trip would drop microseconds and skip or repeat rows.
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:\d{2})?)$/;

// D4: search text never enters a URL (history, request logs); it lives in this httpOnly cookie, path-scoped and bound to the user.
// `search=1` in the URL says the page uses it, so links from an account or the menu open the full list.
export const searchCookie = 'fp_search';
/** Typed search text: trimmed, at most 100 characters; null when longer. */
export const searchText = (raw: string) => { const q = raw.trim(); return q.length > 100 ? null : q; };
const savedSearch = (value: string | undefined, user: string) => {
  try { const v = JSON.parse(value ?? ''); return v?.u === user && typeof v.q === 'string' ? searchText(v.q) ?? '' : ''; } catch { return ''; }
};

/** Transactions URL + saved search → filters and keyset cursor (D4). A URL q is ignored; null when anything else is malformed. */
export function listQuery(search: Search, range: { start: string; until: string }, today: string, saved?: { value?: string; user: string }):
  { filters: TransactionFilters; filtered: boolean; all: boolean; cursor?: TransactionCursor } | null {
  const get = (key: string) => { const v = search[key]; return v === undefined ? '' : typeof v === 'string' ? v : null; };
  const [account, category, kind, date, created, after] = ['account', 'category', 'kind', 'afterDate', 'afterCreated', 'afterId'].map(get);
  const q = saved && get('search') === '1' ? savedSearch(saved.value, saved.user) : '';
  if ([account, category, kind, date, created, after].some(v => v === null) || (account && !validWorkspaceId(account)) ||
    (category && !validWorkspaceId(category)) || (kind && !kinds.includes(kind))) return null;
  const filters: TransactionFilters = { ...(account ? { account_id: account } : {}), ...(category ? { category_id: category } : {}),
    ...(kind ? { kind } : {}), ...(q ? { q } : {}) };
  const all = get('all') === '1', period = all ? allTime : range;
  const query = { filters, filtered: Object.keys(filters).length > 0, all };
  if (!date && !created && !after) return query;
  if (!validWorkspaceId(after!) || !timestamp.test(created!) || Number.isNaN(Date.parse(created!)) ||
    !validFinancialDate(date!, today) || date! < period.start || date! >= period.until) return null;
  return { ...query, cursor: { date: date!, createdAt: created!, id: after! } };
}

export function listHref(path: string, month: string, filters: ListFilters, cursor?: TransactionCursor) {
  const params = new URLSearchParams({ month });
  for (const [key, name] of [['account_id', 'account'], ['category_id', 'category'], ['kind', 'kind']] as const)
    if (filters[key]) params.set(name, filters[key]!);
  if (filters.q) params.set('search', '1');
  if (filters.all) params.set('all', '1');
  if (cursor) { params.set('afterDate', cursor.date); params.set('afterCreated', cursor.createdAt); params.set('afterId', cursor.id); }
  return `${path}?${params}`;
}
