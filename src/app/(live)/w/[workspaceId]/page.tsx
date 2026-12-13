import { ArrowDownLeft, ArrowRight, ArrowUpRight, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/brand/empty-state';
import { formatIDR, monthLabel, percentOf, shortDate } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { LedgerList } from '@/features/transactions/ledger-list';
import { CategoryBreakdown } from '@/features/transactions/category-breakdown';
import { AccountList } from '@/features/workspaces/account-list';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { SharedOverview } from '@/features/workspaces/shared-overview';
import { loadWorkspace, type WorkspaceParams } from './workspace-data';

function greeting(name: string) {
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(new Date()));
  return `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${name}`;
}

export default async function WorkspacePage(request: WorkspaceParams) {
  const result = await loadWorkspace(request);
  if ('view' in result) return result.view;
  if (result.shared) { const { session, ...shared } = result.shared; return <SharedOverview email={session.user.email} {...shared} />; }
  const { session, w, range, today, workspace, accounts, categories, report, transactions, breakdown, colors, formProps, key } = result.data;
  const metadata = session.user.user_metadata as { full_name?: unknown; name?: unknown } | undefined;
  const fullName = typeof metadata?.full_name === 'string' ? metadata.full_name : typeof metadata?.name === 'string' ? metadata.name : '';
  const local = session.user.email?.split('@')[0].split(/[._+-]/)[0] ?? '';
  const name = (fullName.trim().split(/\s+/)[0] || local || 'there').replace(/^./, c => c.toUpperCase());
  const hasSpendingActivity = BigInt(report.grossExpenses) !== 0n || BigInt(report.refunds) !== 0n;
  const top = breakdown[0];
  const topShare = top ? percentOf(top.amount, report.netSpending) : null;
  // The snapshot holds the month's first 50 entries by date; only a complete month can honestly show its latest ones.
  const complete = transactions.length < 50;
  const recent = complete ? transactions.slice(-5).reverse() : transactions.slice(0, 5);
  const all = `/w/${w}/transactions?month=${range.month}`;
  return <LiveShell workspace={workspace} email={session.user.email} current="overview" month={range.month}>
    <div className="page-heading enter">
      <div><p className="eyebrow">{greeting(name)}</p><h1>{monthLabel(range.month)}</h1></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={`/w/${w}`} />
        <FinancialDialog key={key('transaction')} {...formProps} operation="transaction" className="add-transaction" disabled={!accounts.some(a => !a.archived)} /></div>
    </div>
    <section className="summary enter-late" aria-label="Monthly totals">
      <div className="summary-hero"><p className="summary-label"><Wallet size={16} aria-hidden="true" />Closing cash</p>
        <div><p className="hero-amount">{report.closingCash === null ? 'Not available' : formatIDR(report.closingCash)}</p>
          <p className="small">{report.asOf ? `All accounts, as of ${shortDate(report.asOf)}, ${report.asOf.slice(0, 4)}` : 'Shown once the month has started and an account exists'}</p></div></div>
      <div><p className="summary-label"><ArrowDownLeft size={16} aria-hidden="true" />Income</p><p className="stat-amount in">{formatIDR(report.income)}</p><p className="small muted">Recorded this month</p></div>
      <div><p className="summary-label"><ArrowUpRight size={16} aria-hidden="true" />Net spending</p><p className="stat-amount">{formatIDR(report.netSpending)}</p>
        <p className="small muted">{BigInt(report.refunds) === 0n ? 'Expenses this month' : `${formatIDR(report.grossExpenses)} spent, ${formatIDR(report.refunds)} refunded`}</p></div>
    </section>
    {top && topShare !== null && <p className="insight-line">Biggest spend: <strong>{top.name}</strong>, {topShare}% of net spending</p>}
    <div className="overview-grid">
      <section className="panel area-recent" aria-labelledby="recent-heading">
        <div className="panel-heading"><div><h2 id="recent-heading">{complete ? 'Latest transactions' : 'Transactions'}</h2><p className="small muted">{complete ? 'Newest first' : 'The month’s first entries, by date'}</p></div>
          {transactions.length > 0 && <a className="text-link" href={all}>See all<ArrowRight size={16} aria-hidden="true" /></a>}</div>
        {recent.length === 0 ? <EmptyState illustration="transactions" title="Nothing recorded this month" description="Add a transaction, or choose another month." />
          : <LedgerList transactions={recent} accounts={accounts} categories={categories} colors={colors} formProps={formProps} dialogKey={key} />}
      </section>
      <section className="panel area-categories" aria-labelledby="categories-heading">
        <div className="panel-heading"><div><h2 id="categories-heading">Where your money went</h2><p className="small muted">Net spending by category</p></div></div>
        {breakdown.length === 0 ? <EmptyState illustration="pencil" title={hasSpendingActivity ? 'Spending and refunds balance out' : 'No spending to show'}
          description={hasSpendingActivity ? 'Refunds covered every expense this month.' : 'Record an expense to see where your money goes.'} />
          : <CategoryBreakdown data={breakdown} total={report.netSpending} />}
      </section>
      <section className="panel area-accounts" aria-labelledby="accounts-heading">
        <div className="panel-heading"><div><h2 id="accounts-heading">Accounts</h2><p className="small muted">Recorded balances</p></div>
          <FinancialDialog key={key('account')} {...formProps} operation="account" /></div>
        {accounts.length === 0 ? <EmptyState illustration="wallet" title="Add your first account" description="Start with what it holds today. Opening funds aren’t counted as income." />
          : <AccountList accounts={accounts} formProps={formProps} dialogKey={key} />}
      </section>
    </div>
  </LiveShell>;
}
