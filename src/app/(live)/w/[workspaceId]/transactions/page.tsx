import { redirect } from 'next/navigation';
import { ChevronDown, Download, Search } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/brand/empty-state';
import { monthLabel } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { LedgerList } from '@/features/transactions/ledger-list';
import { listHref, showingLabel } from '@/features/transactions/ledger-days';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

export default async function TransactionsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request, { paging: true });
  if ('view' in result) return result.view;
  // SV2: the shared workspace has no ledger pages to write to; its monitor is the overview.
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { session, w, range, today, workspace, accounts, categories, transactions, colors, formProps, key, paged, filters } = result.data;
  const last = transactions.at(-1);
  const path = `/w/${w}/transactions`;
  const shown = [accounts.find(a => a.id === filters.account_id)?.name, categories.find(c => c.id === filters.category_id)?.name,
    filters.kind && filters.kind.charAt(0).toUpperCase() + filters.kind.slice(1)].filter(Boolean);
  return <LiveShell workspace={workspace} email={session.user.email} current="transactions" month={range.month}>
    <div className="page-heading enter">
      <div><h1>Transactions</h1><p>{[showingLabel(transactions.length), ...shown].join(' · ')}</p></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={path} />
        <FinancialDialog key={key('transaction')} {...formProps} operation="transaction" className="add-transaction" disabled={!accounts.some(a => !a.archived)} /></div>
    </div>
    {/* D4: posts to ./search, which keeps the typed text in a user-bound httpOnly cookie and redirects to a URL with only month and ID/type filters. */}
    <form method="post" action={`${path}/search`} className="search-row enter-late" role="search" aria-label="Filter transactions">
      <input type="hidden" name="month" value={range.month} />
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
      {/* D9: every month and every removed entry, oldest first; the file name holds only today's date. */}
      <a href={`${path}/export`} download className={buttonVariants({ variant: 'outline' })}><Download size={16} aria-hidden="true" />Export CSV</a>
      </div></details>
      {filters.q && <Button type="submit" variant="outline" name="clear" value="search">Clear search</Button>}
      {(filters.account_id || filters.category_id || filters.kind) && <a className="text-link" href={listHref(path, range.month, {})}>Clear filters</a>}
    </form>
    <section className="panel live-transactions enter-late" aria-label={`Transactions in ${monthLabel(range.month)}`}>
      {transactions.length === 0 ? <EmptyState illustration="transactions"
        title={paged ? 'No more transactions' : Object.keys(filters).length ? 'No matching transactions' : 'Nothing recorded this month'}
        description={Object.keys(filters).length ? 'Try other filters, or clear them.' : 'Add a transaction, or choose another month.'} />
        : <LedgerList transactions={transactions} accounts={accounts} categories={categories} colors={colors} formProps={formProps} dialogKey={key} />}
      <div className="ledger-footer"><p>Transfers aren’t income or spending. Removed entries stay in history.</p>
        <nav className="flex flex-wrap gap-4" aria-label="Transaction pages">{paged && <a className="text-link" href={listHref(path, range.month, filters)}>First page</a>}
          {transactions.length === 50 && last && <a className="text-link" href={listHref(path, range.month, filters, { date: last.economicDate, createdAt: last.createdAt, id: last.id })}>Next page</a>}</nav></div>
    </section>
  </LiveShell>;
}
