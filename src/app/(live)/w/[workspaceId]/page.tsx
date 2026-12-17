import { ArrowDownLeft, ArrowRight, ArrowUpRight, Check, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/brand/empty-state';
import { formatIDR, monthLabel, percentOf, shortDate } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { LedgerList } from '@/features/transactions/ledger-list';
import { CategoryBreakdown } from '@/features/transactions/category-breakdown';
import { AccountList } from '@/features/workspaces/account-list';
import { budgetSummary } from '@/features/budgets/trend-data';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { SharedOverview } from '@/features/workspaces/shared-overview';
import { firstRunSteps, starterCategories } from '@/features/workspaces/first-run';
import { StarterCategories } from '@/features/workspaces/first-run-form';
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
  // D1: the snapshot is the month's newest-first first page, so its first five are the latest.
  // shortcut: day totals see that page only (50 entries), use a server day total if one day can pass 45 entries.
  const all = `/w/${w}/transactions?month=${range.month}`;
  const plans = budgetSummary(report.categories);
  const over = BigInt(plans.remaining) < 0n;
  const steps = firstRunSteps(accounts, categories, transactions.length > 0);
  const step = (done: boolean, ready: boolean, n: number) => done ? 'Done' : ready ? 'Next' : `After step ${n - 1}`;
  return <LiveShell workspace={workspace} email={session.user.email} current="overview" month={range.month}>
    <div className="page-heading enter">
      <div><p className="eyebrow">{greeting(name)}</p><h1>{monthLabel(range.month)}</h1></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={`/w/${w}`} />
        <FinancialDialog key={key('transaction')} {...formProps} operation="transaction" className="add-transaction" disabled={!accounts.some(a => !a.archived)} /></div>
    </div>
    {steps.show && <section className="panel first-run enter-late" aria-labelledby="first-run-heading">
      <div className="panel-heading"><div><h2 id="first-run-heading">Get started</h2><p className="small muted">Three steps. Nothing here is connected to a bank.</p></div></div>
      <ol className="first-run-steps">
        <li data-done={steps.account}><span className="step-mark" aria-hidden="true">{steps.account ? <Check size={16} /> : 1}</span><div>
          <p><strong>Add your first account</strong> · <span className="small">{step(steps.account, true, 1)}</span></p>
          <p className="small muted">Name it and enter what it holds today. That is its opening balance, not income.</p>
          {!steps.account && <FinancialDialog key={key('first-account')} {...formProps} operation="account" label="Add first account" />}</div></li>
        <li data-done={steps.categories}><span className="step-mark" aria-hidden="true">{steps.categories ? <Check size={16} /> : 2}</span><div>
          <p><strong>Add categories</strong> · <span className="small">{step(steps.categories, steps.account, 2)}</span></p>
          <p className="small muted">Starters: {starterCategories.map(c => c.name).join(', ')} (income). Rename or archive them any time.</p>
          {steps.account && !steps.categories && <div className="flex flex-wrap items-start gap-2"><StarterCategories workspace={w} actor={session.user.id} />
            <FinancialDialog key={key('first-category')} {...formProps} operation="category" label="Add your own" /></div>}</div></li>
        <li data-done={steps.expense}><span className="step-mark" aria-hidden="true">{steps.expense ? <Check size={16} /> : 3}</span><div>
          <p><strong>Record your first expense</strong> · <span className="small">{step(steps.expense, steps.account && steps.categories, 3)}</span></p>
          <p className="small muted">Amount, category and account. It shows up in this month right away.</p>
          {steps.account && steps.categories && !steps.expense && <FinancialDialog key={key('first-expense')} {...formProps} operation="transaction" label="Add first expense" />}</div></li>
      </ol>
    </section>}
    <section className="summary enter-late" aria-label="Monthly totals">
      <div className="summary-hero"><p className="summary-label"><Wallet size={16} aria-hidden="true" />Closing cash</p>
        <div><p className="hero-amount">{report.closingCash === null ? 'Not available' : formatIDR(report.closingCash)}</p>
          <p className="small">{report.asOf ? `All accounts, as of ${shortDate(report.asOf)}, ${report.asOf.slice(0, 4)}` : 'Shown once the month has started and an account exists'}</p></div></div>
      <div><p className="summary-label"><ArrowDownLeft size={16} aria-hidden="true" />Income</p><p className="stat-amount in">{formatIDR(report.income)}</p><p className="small muted">Recorded this month</p></div>
      <div><p className="summary-label"><ArrowUpRight size={16} aria-hidden="true" />Net spending</p><p className="stat-amount">{formatIDR(report.netSpending)}</p>
        <p className="small muted">{BigInt(report.refunds) === 0n ? 'Expenses this month' : `${formatIDR(report.grossExpenses)} spent, ${formatIDR(report.refunds)} refunded`}</p></div>
    </section>
    {top && topShare !== null && <p className="insight-line">Biggest spend: <strong>{top.name}</strong>, {topShare}% of net spending</p>}
    {plans.count > 0 && <section className="panel budget-glance enter-late" aria-labelledby="budget-glance-heading">
      <div className="panel-heading"><div><h2 id="budget-glance-heading">Budgets</h2>
        <p className="small muted">{plans.count} planned {plans.count === 1 ? 'category' : 'categories'} · plan minus net spending, not guaranteed cash</p></div>
        <a className="text-link" href={`/w/${w}/budgets?month=${range.month}`}>See budgets<ArrowRight size={16} aria-hidden="true" /></a></div>
      <p><strong className={over ? 'over-text' : undefined}>{over ? `Over plan by ${formatIDR(plans.remaining.slice(1))}` : `${formatIDR(plans.remaining)} left in plan`}</strong>
        <span className="small muted"> · {formatIDR(plans.spent)} of {formatIDR(plans.planned)} spent</span></p>
    </section>}
    <div className="overview-grid">
      <section className="panel area-recent" aria-labelledby="recent-heading">
        <div className="panel-heading"><div><h2 id="recent-heading">Latest transactions</h2><p className="small muted">Newest first</p></div>
          {transactions.length > 0 && <a className="text-link" href={all}>See all<ArrowRight size={16} aria-hidden="true" /></a>}</div>
        {transactions.length === 0 ? <EmptyState illustration="transactions" title="Nothing recorded this month" description="Add a transaction, or choose another month." />
          : <LedgerList transactions={transactions} show={5} accounts={accounts} categories={categories} colors={colors} formProps={formProps} dialogKey={key} />}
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
          : <AccountList accounts={accounts} formProps={formProps} dialogKey={key} month={range.month} />}
      </section>
    </div>
  </LiveShell>;
}
