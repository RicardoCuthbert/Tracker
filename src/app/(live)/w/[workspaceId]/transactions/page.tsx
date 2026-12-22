import { redirect } from 'next/navigation';
import { ChevronDown, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/brand/empty-state';
import { monthLabel } from '@/lib/prototype';
import { AddEntry } from '@/features/transactions/add-entry';
import { LedgerList } from '@/features/transactions/ledger-list';
import { listHref, showingLabel } from '@/features/transactions/ledger-days';
import { NavLink } from '@/features/workspaces/nav-link';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

export default async function TransactionsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request, { paging: true });
  if ('view' in result) return result.view;
  // SV2: the shared workspace has no ledger pages to write to; its monitor is the overview.
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { w, range, today, shell, accounts, categories, transactions, colors, formProps, key, paged, filters } = result.data;
  const filtered = Object.keys(filters).length > 0;
  const last = transactions.at(-1);
  const path = `/w/${w}/transactions`;
  const shown = [filters.q && `“${filters.q}”`, accounts.find(a => a.id === filters.account_id)?.name, categories.find(c => c.id === filters.category_id)?.name,
    filters.kind && filters.kind.charAt(0).toUpperCase() + filters.kind.slice(1), filters.all && 'All months'].filter(Boolean);
  return <LiveShell {...shell} current="transactions">
    <div className="page-heading enter">
      <div><h1>Transactions</h1><p>{[showingLabel(transactions.length), ...shown].join(' · ')}</p></div>
      <div className="heading-actions">{filters.all ? <NavLink className="text-link" href={listHref(path, range.month, { ...filters, all: false })}>Only {monthLabel(range.month)}</NavLink>
        : <MonthNav month={range.month} current={today.slice(0, 7)} path={path} filters={filters} />}
        <AddEntry formProps={formProps} dialogKey={key} /></div>
    </div>
    {/* D4: posts to ./search, which keeps the typed text in a user-bound httpOnly cookie and redirects to a URL with only month and ID/type filters. */}
    <form key={JSON.stringify(filters)} method="post" action={`${path}/search`} className="search-row enter-late" role="search" aria-label="Filter transactions">
      <input type="hidden" name="month" value={range.month} />
      {/* A first search looks through every month; after that the chosen period stays. */}
      <input type="hidden" name="period" value={filters.all ? 'all' : filtered ? 'month' : ''} />
      <div className="search-field"><Search size={18} aria-hidden="true" /><label htmlFor="transaction-search" className="sr-only">Search notes</label>
        <Input id="transaction-search" type="search" name="q" defaultValue={filters.q ?? ''} maxLength={100} placeholder="Search notes" autoComplete="off" enterKeyHint="search" /></div>
      <details className="more"><summary>Filter<ChevronDown size={16} aria-hidden="true" /></summary><div className="filter-fields">
      <label className="sr-only" htmlFor="transaction-account">Account</label>
      <select id="transaction-account" name="account" defaultValue={filters.account_id ?? ''}><option value="">All accounts</option>
        {accounts.map(a => <option key={a.id} value={a.id}>{a.name}{a.archived ? ' (archived)' : ''}</option>)}</select>
      <label className="sr-only" htmlFor="transaction-category">Category</label>
      <select id="transaction-category" name="category" defaultValue={filters.category_id ?? ''}><option value="">All categories</option>
        {categories.map(c => <option key={c.id} value={c.id}>{c.name}{c.archived ? ' (archived)' : ''}</option>)}</select>
      <label className="sr-only" htmlFor="transaction-kind">Type</label>
      <select id="transaction-kind" name="kind" defaultValue={filters.kind ?? ''}><option value="">All types</option>
        {['expense', 'income', 'transfer', 'refund', 'correction'].map(k => <option key={k} value={k}>{k.charAt(0).toUpperCase() + k.slice(1)}</option>)}</select>
      <Button type="submit">Apply</Button>
      </div></details>
      {filtered && <Button type="submit" variant="outline" name="clear" value="all">Clear filters</Button>}
      {filtered && !filters.all && <NavLink className="text-link" href={listHref(path, range.month, { ...filters, all: true })}>All months</NavLink>}
    </form>
    <section className="panel live-transactions enter-late" aria-label={filters.all ? 'Transactions in all months' : `Transactions in ${monthLabel(range.month)}`}>
      {transactions.length === 0 ? <EmptyState illustration="transactions"
        title={paged ? 'No more transactions' : filtered ? 'No matching transactions' : 'Nothing recorded this month'}
        description={filtered ? 'Try other filters, or clear them.' : 'Add a transaction, or choose another month.'} />
        : <LedgerList transactions={transactions} accounts={accounts} categories={categories} colors={colors} formProps={formProps} dialogKey={key} />}
      {(paged || transactions.length === 50) && <div className="ledger-footer"><nav className="flex flex-wrap gap-4" aria-label="Transaction pages">{paged && <NavLink className="text-link" href={listHref(path, range.month, filters)}>First page</NavLink>}
          {transactions.length === 50 && last && <NavLink className="text-link" href={listHref(path, range.month, filters, { date: last.economicDate, createdAt: last.createdAt, id: last.id })}>Next page</NavLink>}</nav></div>}
    </section>
  </LiveShell>;
}
