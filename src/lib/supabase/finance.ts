import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types.ts';
import { financialError, type FinancialResult } from './errors.ts';

export type Workspace = { id: string; name: string; kind: 'personal' | 'shared'; role?: 'owner' | 'member' };
export type Account = { id: string; name: string; kind: string; balance: string; reserved: string; shortfall: string; archived: boolean;
  openingDate: string; openingBalance: string; version: number; visible: boolean };
export type Category = { id: string; name: string; kind: 'income' | 'expense'; archived: boolean; version: number; system: boolean };
export type Transaction = { id: string; kind: string; amount: string; economicDate: string; description: string; voided: boolean;
  version: number; accountId: string; destinationAccountId: string | null; categoryId: string | null; paidBy: string | null;
  createdAt: string; runningBalance?: string };
export type TransactionCursor = { date: string; createdAt: string; id: string };
export type TransactionFilters = { account_id?: string; category_id?: string; kind?: string; q?: string };
export type Report = { income: string; grossExpenses: string; refunds: string; netSpending: string; closingCash: string | null; asOf: string | null;
  categories: { id: string; name: string; spent: string; budget: string | null; remaining: string | null }[] };
/** One monthly plan (R24); an unset plan has no row. */
export type Budget = { id: string; categoryId: string; month: string; amount: string; version: number };
/** M08 (R29/R30): current reservations, not spending; `pools` is the outstanding amount per account (migration 009). */
export type Goal = { id: string; name: string; target: string; deadline: string | null; archived: boolean; version: number; reserved: string;
  pools: { accountId: string; reserved: string }[] };
/** C3: what is left to refund on one expense. */
export type Refundable = { amount: string; refunded: string; remaining: string; economicDate: string; voided: boolean };
/** D11: one audit event of one record; before/after are the stored rows (exact strings). */
export type HistoryEvent = { id: string; actorId: string; createdAt: string; before: Record<string, unknown> | null; after: Record<string, unknown> };
export type SharedTotals = { closingBalance: string | null; income: string; topUp: string; moveOut: string; corrections: string;
  grossExpenses: string; refunds: string; netSpending: string; categories: { name: string; amount: string }[] };
export type SharedEntry = { economicDate: string; type: 'income' | 'expense' | 'refund' | 'correction' | 'top_up' | 'move_out' | 'internal';
  amount: string; category: string | null; description: string; voided: boolean; account: string; toAccount: string | null };
export type SharedMember = { isSelf: boolean; totals: SharedTotals; transactions: SharedEntry[];
  accounts: { name: string; kind: string; openingDate: string; openingBalance: string; closingBalance: string | null }[] };
export type SharedView = { asOf: string | null; members: SharedMember[]; combined: SharedTotals };
export const validWorkspaceId = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response');
  return value as Record<string, unknown>;
}
function text(value: unknown): string { if (typeof value !== 'string') throw new Error('Invalid response'); return value; }
function id(value: unknown): string { const v = text(value); if (!validWorkspaceId(v)) throw new Error('Invalid response'); return v; }
function money(value: unknown): string { const v = text(value); if (!/^-?(0|[1-9][0-9]*)$/.test(v)) throw new Error('Invalid response'); return v; }
function array(value: unknown): unknown[] { if (!Array.isArray(value)) throw new Error('Invalid response'); return value; }
function revision(value: unknown): number {
  const v = text(value);
  if (!/^[1-9][0-9]{0,9}$/.test(v) || Number(v) > 2147483647) throw new Error('Invalid revision');
  return Number(v);
}
function workspace(value: unknown): Workspace {
  const row = object(value);
  if (!['personal', 'shared'].includes(text(row.kind))) throw new Error('Invalid response');
  return { id: id(row.id), name: text(row.name), kind: row.kind as Workspace['kind'] };
}

function decodeWorkspace(w: string, value: unknown) {
  const row = object(value); const info = workspace(row.workspace);
  if (info.id !== w) throw new Error('Invalid response');
  const accounts: Account[] = array(row.accounts).map(value => {
    const a = object(value);
    if (a.workspace_id !== w) throw new Error('Invalid response');
    return { id: id(a.id), name: text(a.name), kind: text(a.kind), balance: money(a.balance), reserved: money(a.reserved), shortfall: money(a.shortfall),
      archived: a.archived_at !== null, openingDate: text(a.opening_date), openingBalance: money(a.opening_balance), version: revision(a.version),
      // Absent before migration 005: private is the safe reading.
      visible: a.visible_to_partner === true };
  });
  const categories: Category[] = array(row.categories).map(value => {
    const c = object(value);
    if (c.workspace_id !== w || !['income', 'expense'].includes(text(c.kind))) throw new Error('Invalid response');
    return { id: id(c.id), name: text(c.name), kind: c.kind as Category['kind'], archived: c.archived_at !== null, version: revision(c.version),
      system: c.is_system === true };
  });
  const budgets: Budget[] = array(row.budgets).map(value => {
    const b = object(value);
    if (b.workspace_id !== w || !/^\d{4}-\d{2}-01$/.test(text(b.month))) throw new Error('Invalid response');
    return { id: id(b.id), categoryId: id(b.category_id), month: text(b.month), amount: money(b.amount), version: revision(b.version) };
  });
  const goals: Goal[] = array(row.goals ?? []).map(value => {
    const g = object(value);
    if (g.workspace_id !== w || (g.deadline !== null && !/^\d{4}-\d{2}-\d{2}$/.test(text(g.deadline)))) throw new Error('Invalid response');
    // Absent before migration 009: no pools known, so nothing can be released from the page.
    const pools = array(g.pools ?? []).map(value => { const p = object(value); return { accountId: id(p.account_id), reserved: money(p.reserved) }; });
    const reserved = money(g.reserved);
    if (g.pools !== undefined && pools.reduce((sum, p) => sum + BigInt(p.reserved), 0n) !== BigInt(reserved)) throw new Error('Invalid reservations');
    return { id: id(g.id), name: text(g.name), target: money(g.target_amount), deadline: g.deadline === null ? null : text(g.deadline),
      archived: g.archived_at !== null, version: revision(g.version), reserved, pools };
  });
  return { workspace: info, accounts, categories, budgets, goals };
}
function decodeTransactions(w: string, value: unknown): Transaction[] {
  return array(value).map(value => {
    const t = object(value);
    if (t.workspace_id !== w || !['income', 'expense', 'transfer', 'refund', 'correction'].includes(text(t.kind)) ||
      (t.voided_at !== null && typeof t.voided_at !== 'string')) throw new Error('Invalid response');
    const postings = array(t.postings).map(value => {
      const p = object(value);
      if (p.workspace_id !== w || p.transaction_id !== t.id) throw new Error('Invalid response');
      return { accountId: id(p.account_id), amount: BigInt(money(p.amount)) };
    });
    const source = t.kind === 'transfer' ? postings.find(p => p.amount < 0n) : postings[0];
    const destination = t.kind === 'transfer' ? postings.find(p => p.amount > 0n) : null;
    if (!source || postings.length !== (t.kind === 'transfer' ? 2 : 1) || (t.kind === 'transfer' && !destination)) throw new Error('Invalid response');
    return { id: id(t.id), kind: text(t.kind), amount: money(t.amount), economicDate: text(t.economic_date), description: text(t.description), voided: t.voided_at !== null,
      version: revision(t.version), accountId: source.accountId, destinationAccountId: destination?.accountId ?? null,
      categoryId: t.effective_category_id === null ? null : id(t.effective_category_id), paidBy: t.paid_by === null ? null : id(t.paid_by),
      createdAt: text(t.created_at), ...(t.running_balance === undefined ? {} : { runningBalance: money(t.running_balance) }) };
  });
}
function decodeReport(value: unknown): Report {
  const r = object(value);
  const categories = array(r.categories).map(value => {
    const c = object(value);
    const spent = money(c.spent), budget = c.budget === null ? null : money(c.budget), remaining = c.remaining === null ? null : money(c.remaining);
    // R24: unset stays null (never Rp0) and remaining is exactly plan minus net spending.
    if ((budget === null) !== (remaining === null) || (budget !== null && BigInt(budget) - BigInt(spent) !== BigInt(remaining!))) throw new Error('Invalid budget');
    return { id: id(c.category_id), name: text(c.name), spent, budget, remaining };
  });
  if (categories.reduce((sum, c) => sum + BigInt(c.spent), 0n) !== BigInt(money(r.net_spending))) throw new Error('Invalid category totals');
  return { income: money(r.income), grossExpenses: money(r.gross_expenses), refunds: money(r.refunds), netSpending: money(r.net_spending),
    closingCash: r.closing_cash === null ? null : money(r.closing_cash), asOf: r.as_of === null ? null : text(r.as_of), categories };
}

const nullable = (value: unknown) => value === null ? null : money(value);
function decodeTotals(value: unknown, categoriesValue: unknown): SharedTotals {
  const t = object(value);
  const categories = array(categoriesValue).map(value => { const c = object(value); return { name: text(c.name), amount: money(c.amount) }; });
  if (categories.reduce((sum, c) => sum + BigInt(c.amount), 0n) !== BigInt(money(t.net_spending))) throw new Error('Invalid category totals');
  return { closingBalance: nullable(t.closing_balance), income: money(t.income), topUp: money(t.top_up), moveOut: money(t.move_out),
    corrections: money(t.corrections), grossExpenses: money(t.gross_expenses), refunds: money(t.refunds), netSpending: money(t.net_spending), categories };
}
const entryTypes = ['income', 'expense', 'refund', 'correction', 'top_up', 'move_out', 'internal'];
function decodeSharedView(value: unknown): SharedView {
  const r = object(value);
  const members = array(r.members).map(value => {
    const m = object(value);
    if (typeof m.is_self !== 'boolean') throw new Error('Invalid response');
    return { isSelf: m.is_self, totals: decodeTotals(m.totals, m.categories),
      accounts: array(m.accounts).map(value => { const a = object(value);
        return { name: text(a.name), kind: text(a.kind), openingDate: text(a.opening_date), openingBalance: money(a.opening_balance), closingBalance: nullable(a.closing_balance) }; }),
      transactions: array(m.transactions).map(value => { const e = object(value);
        if (!entryTypes.includes(text(e.type)) || typeof e.voided !== 'boolean') throw new Error('Invalid response');
        return { economicDate: text(e.economic_date), type: e.type as SharedEntry['type'], amount: money(e.amount), category: e.category === null ? null : text(e.category),
          description: text(e.description), voided: e.voided, account: text(e.account), toAccount: e.to_account === null ? null : text(e.to_account) }; }) };
  });
  const combined = object(r.combined);
  if (members.filter(m => m.isSelf).length !== 1) throw new Error('Invalid response');
  return { asOf: r.as_of === null ? null : text(r.as_of), members, combined: decodeTotals(combined, combined.categories) };
}

async function read<T>(request: PromiseLike<{ data: unknown; error: { code?: string } | null }>, decode: (value: unknown) => T): Promise<FinancialResult<T>> {
  try {
    const { data, error } = await request;
    if (error) return { ok: false, error: financialError(error) };
    try { return { ok: true, data: decode(data) }; }
    catch { return { ok: false, error: { kind: 'invalid_response', message: 'The workspace response could not be verified. Try again.' } }; }
  } catch { return { ok: false, error: financialError(null) }; }
}

// Request-scoped client only. No module cache, privileged client or financial writes.
export function financeReader(client: SupabaseClient<Database>) {
  return {
    provisionPersonal: () => read(client.rpc('ensure_personal_workspace'), id),
    invitations: () => read(client.rpc('list_workspace_invitations'), value => array(value).map(value => {
      const row = object(value);
      return { id: id(row.id), workspace_id: id(row.workspace_id), name: text(row.name),
        recipient_id: id(row.recipient_id), expires_at: text(row.expires_at) };
    })),
    listWorkspaces: () => read(client.rpc('list_workspaces'), value => array(value).map(value => {
      const row = object(value);
      if (!['owner', 'member'].includes(text(row.role))) throw new Error('Invalid response');
      return { ...workspace(row), role: row.role as 'owner' | 'member' };
    })),
    workspace: (w: string) => read(client.rpc('read_workspace', { w }), value => decodeWorkspace(w, value)),
    // Newest first (migration 006); the cursor is the last row of the previous page.
    transactions: (w: string, start: string, until: string, cursor?: TransactionCursor, filters: TransactionFilters = {}) => read(client.rpc('read_transaction_page', {
      w, from_date: start, until_date: until, page_size: 50, filters,
      ...(cursor ? { cursor: { economic_date: cursor.date, created_at: cursor.createdAt, id: cursor.id } } : {}),
    }), value => decodeTransactions(w, value)),
    // D9: the whole ledger oldest first, 200 rows a page; the cursor is the last row of the previous page.
    ledgerPage: (w: string, after?: { date: string; id: string }) => read(client.rpc('read_transactions', {
      w, from_date: '0001-01-01', until_date: '9999-12-31', page_size: 200, ...(after ? { after_date: after.date, after_id: after.id } : {}),
    }), value => decodeTransactions(w, value)),
    report: (w: string, start: string) => read(client.rpc('monthly_report', { w, month_start: start }), decodeReport),
    refundable: (w: string, expense: string) => read(client.rpc('read_refundable', { w, expense }), value => {
      const r = object(value);
      if (r.workspace_id !== w || r.id !== expense || typeof r.voided !== 'boolean') throw new Error('Invalid response');
      const refundable = { amount: money(r.amount), refunded: money(r.refunded), remaining: money(r.remaining), economicDate: text(r.economic_date), voided: r.voided };
      if (BigInt(refundable.amount) - BigInt(refundable.refunded) !== BigInt(refundable.remaining)) throw new Error('Invalid refund total');
      return refundable;
    }),
    history: (w: string, entity: string, item: string, after = '0') => read(client.rpc('read_record_history', { w, entity, item, after_id: after }),
      value => array(value).map((value): HistoryEvent => {
        const e = object(value);
        if (e.workspace_id !== w || e.entity_id !== item || e.entity !== entity || !/^[1-9][0-9]*$/.test(text(e.id))) throw new Error('Invalid response');
        return { id: text(e.id), actorId: id(e.actor_id), createdAt: text(e.created_at), before: e.before_value === null ? null : object(e.before_value), after: object(e.after_value) };
      })),
    overview: (w: string, start: string) => read(client.rpc('read_workspace_overview_v2', { w, month_start: start }), value => {
      const r = object(value);
      return { ...decodeWorkspace(w, r.workspace), report: decodeReport(r.report), transactions: decodeTransactions(w, r.transactions) };
    }),
    sharedView: (w: string, start: string) => read(client.rpc('read_shared_view', { w, month_start: start }), decodeSharedView),
  };
}
