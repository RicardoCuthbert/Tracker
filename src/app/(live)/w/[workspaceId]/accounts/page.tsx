import { redirect } from 'next/navigation';
import { EmptyState } from '@/components/brand/empty-state';
import { formatIDR, shortDate } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { categoryIcon } from '@/features/transactions/icons';
import { AccountList } from '@/features/workspaces/account-list';
import { LiveShell } from '@/features/workspaces/live-shell';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

export default async function AccountsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request);
  if ('view' in result) return result.view;
  // SV2: the shared workspace has no ledger pages to write to; its monitor is the overview.
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { session, workspace, accounts, categories, report, formProps, key } = result.data;
  return <LiveShell workspace={workspace} email={session.user.email} current="accounts">
    <div className="page-heading enter">
      <div><h1>Accounts</h1><p>Recorded by hand. Not connected to a bank.</p></div>
      <div className="heading-actions"><FinancialDialog key={key('account')} {...formProps} operation="account" /></div>
    </div>
    <div className="overview-grid enter-late">
      <section className="panel area-recent" aria-labelledby="balances-heading">
        <div className="panel-heading"><div><h2 id="balances-heading">Balances</h2>
          <p className="small muted">{report.asOf ? `As of ${shortDate(report.asOf)}, ${report.asOf.slice(0, 4)}` : 'Recorded balances'}</p></div>
          {report.closingCash !== null && <div className="text-right"><p className="small muted">All accounts</p><p className="account-total">{formatIDR(report.closingCash)}</p></div>}</div>
        {accounts.length === 0 ? <EmptyState illustration="wallet" title="Add your first account" description="Start with what it holds today. Opening funds aren’t counted as income." />
          : <AccountList accounts={accounts} formProps={formProps} dialogKey={key} />}
      </section>
      <section className="panel area-accounts" aria-labelledby="categories-heading">
        <div className="panel-heading"><div><h2 id="categories-heading">Categories</h2><p className="small muted">Used when you record income and spending</p></div>
          <FinancialDialog key={key('category')} {...formProps} operation="category" /></div>
        {(['expense', 'income'] as const).map(kind => <div key={kind} className="mb-4 last:mb-0">
          <h3 className="small muted mb-2">{kind === 'expense' ? 'Spending' : 'Income'}</h3>
          <ul className="chips">{categories.filter(c => c.kind === kind).map(c => {
            const Icon = categoryIcon(c.name, kind);
            const content = <><Icon size={16} aria-hidden="true" />{c.name}{c.archived && <span className="badge">Archived</span>}</>;
            // D5: Uncategorized is the system fallback; it can't be renamed or archived.
            return <li key={c.id}>{c.system ? <span className="chip">{content}</span>
              : <FinancialDialog key={key(`${c.id}:edit`)} {...formProps} operation="category" category={c} className="chip"
                label={`${c.name}${c.archived ? ', archived' : ''}. Edit category`}>{content}</FinancialDialog>}</li>;
          })}
            {!categories.some(c => c.kind === kind) && <li className="small muted">None yet</li>}</ul>
        </div>)}
      </section>
    </div>
  </LiveShell>;
}
