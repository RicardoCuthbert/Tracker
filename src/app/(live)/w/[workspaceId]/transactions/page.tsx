import { redirect } from 'next/navigation';
import { EmptyState } from '@/components/brand/empty-state';
import { monthLabel } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { LedgerList } from '@/features/transactions/ledger-list';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

export default async function TransactionsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request, { paging: true });
  if ('view' in result) return result.view;
  // SV2: the shared workspace has no ledger pages to write to; its monitor is the overview.
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { session, w, range, today, workspace, accounts, categories, transactions, colors, formProps, key, paged } = result.data;
  const last = transactions.at(-1);
  const path = `/w/${w}/transactions`;
  return <LiveShell workspace={workspace} email={session.user.email} current="transactions" month={range.month}>
    <div className="page-heading enter">
      <div><h1>Transactions</h1><p>{monthLabel(range.month)} · {transactions.length} {transactions.length === 1 ? 'entry' : 'entries'}, by date</p></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={path} />
        <FinancialDialog key={key('transaction')} {...formProps} operation="transaction" className="add-transaction" disabled={!accounts.some(a => !a.archived)} /></div>
    </div>
    <section className="panel live-transactions enter-late" aria-label={`Transactions in ${monthLabel(range.month)}`}>
      {transactions.length === 0 ? <EmptyState illustration="transactions"
        title={paged ? 'No more transactions' : 'Nothing recorded this month'} description="Add a transaction, or choose another month." />
        : <LedgerList transactions={transactions} accounts={accounts} categories={categories} colors={colors} formProps={formProps} dialogKey={key} />}
      <div className="ledger-footer"><p>Transfers aren’t income or spending. Removed entries stay in history.</p>
        <nav className="flex flex-wrap gap-4" aria-label="Transaction pages">{paged && <a className="text-link" href={`${path}?month=${range.month}`}>First page</a>}
          {transactions.length === 50 && last && <a className="text-link" href={`${path}?month=${range.month}&afterDate=${last.economicDate}&afterId=${last.id}`}>Next page</a>}</nav></div>
    </section>
  </LiveShell>;
}
