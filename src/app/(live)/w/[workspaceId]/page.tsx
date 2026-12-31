import { ArrowDownLeft, ArrowRight, ArrowUpRight, Check, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/brand/empty-state';
import { formatIDR, shortDate } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { AddEntry } from '@/features/transactions/add-entry';
import { LedgerList } from '@/features/transactions/ledger-list';
import { CategoryBreakdown } from '@/features/transactions/category-breakdown';
import { budgetSummary } from '@/features/budgets/trend-data';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { SharedOverview } from '@/features/workspaces/shared-overview';
import { firstRunSteps, starterCategories } from '@/features/workspaces/first-run';
import { OneTapForm } from '@/features/workspaces/one-tap-form';
import { NavLink } from '@/features/workspaces/nav-link';
import { addStarterCategories } from '@/features/transactions/actions';
import { loadWorkspace, type WorkspaceParams } from './workspace-data';

function greeting(name: string) {
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(new Date()));
  return `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${name}`;
}

export default async function WorkspacePage(request: WorkspaceParams) {
  const result = await loadWorkspace(request);
  if ('view' in result) return result.view;
  if (result.shared) return <SharedOverview {...result.shared} />;
  const { session, w, range, today, shell, accounts, categories, report, transactions, breakdown, colors, formProps, key } = result.data;
  const metadata = session.user.user_metadata as { full_name?: unknown; name?: unknown } | undefined;
  const fullName = typeof metadata?.full_name === 'string' ? metadata.full_name : typeof metadata?.name === 'string' ? metadata.name : '';
  const local = session.user.email?.split('@')[0].split(/[._+-]/)[0] ?? '';
  const name = (fullName.trim().split(/\s+/)[0] || local || 'there').replace(/^./, c => c.toUpperCase());
  const hasSpendingActivity = BigInt(report.grossExpenses) !== 0n || BigInt(report.refunds) !== 0n;
  // D1: the snapshot is the month's newest-first first page, so its first five are the latest.
  // shortcut: day totals see that page only (50 entries), use a server day total if one day can pass 45 entries.
  // Removed entries stay in Transactions; here they would push real ones out of the latest five.
  const recorded = transactions.filter(t => !t.voided);
  const all = `/w/${w}/transactions?month=${range.month}`;
  const plans = budgetSummary(report.categories);
  const over = BigInt(plans.remaining) < 0n;
  const steps = firstRunSteps(accounts, categories, transactions.length > 0);
  const step = (done: boolean, ready: boolean, n: number) => done ? 'Done' : ready ? 'Next' : `After step ${n - 1}`;
  return <LiveShell {...shell} current="overview">
    <div className="page-heading enter">
      <h1>{greeting(name)}</h1>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={`/w/${w}`} />
        <AddEntry formProps={formProps} dialogKey={key} /></div>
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
          {steps.account && !steps.categories && <div className="flex flex-wrap items-start gap-2"><OneTapForm save={addStarterCategories} fields={{ workspace: w, actor: session.user.id }} label="Add starter categories" busy="Adding…" done="Rename or archive any of them on the Accounts page." />
            <FinancialDialog key={key('first-category')} {...formProps} operation="category" label="Add your own" /></div>}</div></li>
        <li data-done={steps.expense}><span className="step-mark" aria-hidden="true">{steps.expense ? <Check size={16} /> : 3}</span><div>
          <p><strong>Record your first expense</strong> · <span className="small">{step(steps.expense, steps.account && steps.categories, 3)}</span></p>
          <p className="small muted">Amount, category and account. It shows up in this month right away.</p>
          {steps.account && steps.categories && !steps.expense && <FinancialDialog key={key('first-expense')} {...formProps} operation="transaction" label="Add first expense" />}</div></li>
      </ol>
    </section>}
    <section className="summary enter-late" aria-label="Monthly totals">
      <div className="summary-hero"><p className="summary-label"><Wallet size={16} aria-hidden="true" />Total balance</p>
        <div><p className="hero-amount">{report.closingCash === null ? 'Not available' : formatIDR(report.closingCash)}</p>
          <p className="small">{report.asOf ? `All accounts, as of ${shortDate(report.asOf)}, ${report.asOf.slice(0, 4)}` : 'Shown once the month has started and an account exists'}</p></div></div>
      <div><p className="summary-label"><ArrowDownLeft size={16} aria-hidden="true" />Income</p><p className="stat-amount in">{formatIDR(report.income)}</p><p className="small muted">Recorded this month</p></div>
      <div><p className="summary-label"><ArrowUpRight size={16} aria-hidden="true" />Spending</p><p className={`stat-amount${BigInt(report.netSpending) > 0n ? ' out' : ''}`}>{formatIDR(report.netSpending)}</p>
        <p className="small muted">{BigInt(report.refunds) === 0n ? 'Recorded this month' : `${formatIDR(report.grossExpenses)} spent, ${formatIDR(report.refunds)} refunded`}</p></div>
    </section>
    {plans.count > 0 && <section className="panel budget-glance enter-late" aria-labelledby="budget-glance-heading">
      <div className="panel-heading"><div><h2 id="budget-glance-heading">Budgets</h2>
        <p className="small muted">{plans.count} budgeted {plans.count === 1 ? 'category' : 'categories'}</p></div>
        <NavLink className="text-link" href={`/w/${w}/budgets?month=${range.month}`}>See budgets<ArrowRight size={16} aria-hidden="true" /></NavLink></div>
      <p><strong className={over ? 'over-text' : undefined}>{over ? `Over budget by ${formatIDR(plans.remaining.slice(1))}` : `${formatIDR(plans.remaining)} left in budget`}</strong>
        <span className="small muted"> · {formatIDR(plans.spent)} of {formatIDR(plans.planned)} spent</span></p>
    </section>}
    <div className="overview-grid">
      <section className="panel" aria-labelledby="recent-heading">
        <div className="panel-heading"><div><h2 id="recent-heading">Latest transactions</h2><p className="small muted">Newest first</p></div>
          {transactions.length > 0 && <NavLink className="text-link" href={all}>See all<ArrowRight size={16} aria-hidden="true" /></NavLink>}</div>
        {recorded.length === 0 ? <EmptyState illustration="transactions" title="Nothing recorded this month" description="Add a transaction, or choose another month." />
          : <LedgerList transactions={recorded} show={5} accounts={accounts} categories={categories} colors={colors} formProps={formProps} dialogKey={key} />}
      </section>
      <section className="panel" aria-labelledby="categories-heading">
        <div className="panel-heading"><div><h2 id="categories-heading">Where your money went</h2><p className="small muted">By category, after refunds</p></div></div>
        {breakdown.length === 0 ? <EmptyState illustration="pencil" title={hasSpendingActivity ? 'Spending and refunds balance out' : 'No spending to show'}
          description={hasSpendingActivity ? 'Refunds covered every expense this month.' : 'Record an expense to see where your money goes.'} />
          : <CategoryBreakdown data={breakdown} total={report.netSpending} />}
      </section>
    </div>
  </LiveShell>;
}
