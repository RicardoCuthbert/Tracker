import { redirect } from 'next/navigation';
import { formatIDR, monthLabel, percentOf } from '@/lib/prototype';
import { financeReader } from '@/lib/supabase/finance';
import { AddEntry } from '@/features/transactions/add-entry';
import { FinancialDialog } from '@/features/transactions/forms';
import { categoryIcon } from '@/features/transactions/icons';
import { budgetSummary, plansToCopy, trendMonths, trendRows } from '@/features/budgets/trend-data';
import { IncomeTrend } from '@/features/budgets/income-trend';
import { OneTapForm } from '@/features/workspaces/one-tap-form';
import { copyLastPlans } from '@/features/transactions/actions';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { FinancialNotice } from '@/features/workspaces/views';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

/** C1 (R24/R25): monthly plan per expense category; remaining is plan minus net spending, never guaranteed cash. */
export default async function BudgetsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request);
  if ('view' in result) return result.view;
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { session, w, range, today, shell, categories, report, budgets, formProps, key } = result.data;
  // C7: the five earlier months come from the same user-scoped monthly_report, one exact snapshot each.
  const months = trendMonths(range.month);
  const reader = financeReader(session.client);
  const earlier = await Promise.all(months.slice(0, -1).map(m => reader.report(w, `${m}-01`)));
  const failed = earlier.find(r => !r.ok);
  const reports = [...earlier.flatMap(r => r.ok ? [r.data] : []), report];
  const trend = failed ? null : trendRows(months.map((month, i) => ({ month, report: reports[i] })));
  const summary = budgetSummary(report.categories);
  const copyable = plansToCopy(budgets, categories, range.month);
  const byId = new Map(categories.map(c => [c.id, c]));
  // Archived categories stay visible read-only only while they still have a plan or spending this month.
  const lines = report.categories.map(line => ({ line, category: byId.get(line.id) }))
    .filter(({ line, category }) => category && (!category.archived || line.budget !== null || line.spent !== '0'));
  return <LiveShell {...shell} current="budgets">
    <div className="page-heading enter">
      <div><h1>Budgets</h1><p>What you mean to spend per category</p></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={`/w/${w}/budgets`} /><AddEntry formProps={formProps} dialogKey={key} /></div>
    </div>
    <section className="summary enter-late" aria-label="Budget totals">
      <div className="summary-hero"><p className="summary-label">{BigInt(summary.remaining) < 0n ? 'Over budget by' : 'Left in budget'}</p>
        <div><p className="hero-amount">{summary.count ? formatIDR(summary.remaining.replace(/^-/, '')) : 'No budgets yet'}</p>
          <p className="small">{summary.count ? `${formatIDR(summary.spent)} of ${formatIDR(summary.planned)} spent. Not guaranteed cash.` : 'Set a budget for a category below.'}</p>
          {summary.unbudgeted !== '0' && <p className="small">{formatIDR(summary.unbudgeted)} spent in categories without a budget.</p>}</div></div>
    </section>
    <section className="panel enter-late" aria-labelledby="plans-heading">
      <div className="panel-heading"><div><h2 id="plans-heading">By category</h2><p className="small muted">Spent is after refunds.</p></div>
        {copyable.length > 0 && <OneTapForm key={range.month} save={copyLastPlans} fields={{ workspace: w, actor: formProps.actor, month: range.month }}
          label={`Copy ${copyable.length} ${copyable.length === 1 ? 'budget' : 'budgets'} from ${monthLabel(months.at(-2)!).split(' ')[0]}`} busy="Copying…" done="Change any of them below." />}</div>
      <ul className="budget-list">{lines.map(({ line, category }) => {
        const c = category!;
        const Icon = categoryIcon(c.name, 'expense');
        const remaining = line.remaining === null ? null : BigInt(line.remaining);
        const share = line.budget === null ? null : percentOf(line.spent, line.budget);
        const plan = { category: c, month: range.start, budget: budgets.find(b => b.categoryId === c.id && b.month === range.start) };
        return <li key={c.id} className="budget-row">
          <div className="budget-row-top"><span className="category-name"><Icon size={16} aria-hidden="true" />{c.name}{c.archived && <span className="badge">Archived</span>}</span>
            <span className="money">{formatIDR(line.spent)} <span className="muted">{line.budget === null ? 'spent' : `of ${formatIDR(line.budget)}`}</span></span></div>
          {line.budget !== null && <div className="budget-track" aria-hidden="true"><span className={remaining! < 0n ? 'over' : undefined} style={{ width: `${Math.min(share ?? (BigInt(line.spent) > 0n ? 100 : 0), 100)}%` }} /></div>}
          <div className="budget-row-foot"><span className={remaining !== null && remaining < 0n ? 'over-text' : undefined}>
            {remaining === null ? 'No budget' : remaining < 0n ? `Over budget by ${formatIDR((-remaining).toString())}` : `${formatIDR(line.remaining!)} left in budget`}</span>
            {c.archived ? <span>Read-only</span> : <FinancialDialog key={key(`${c.id}:plan`)} {...formProps} operation="budget" plan={plan} className="chip"
              label={`${plan.budget ? 'Edit' : 'Set'} budget for ${c.name}`}>{plan.budget ? 'Edit' : 'Set budget'}</FinancialDialog>}</div>
        </li>;
      })}</ul>
      {lines.length === 0 && <p className="small muted">Add an expense category on the Accounts page to budget for it.</p>}
    </section>
    <section className="panel enter-late monthly-trend" aria-labelledby="trend-heading">
      <div className="panel-heading"><div><h2 id="trend-heading">Income and spending</h2><p className="small muted">Six months to {monthLabel(range.month)}</p></div></div>
      {failed && !failed.ok ? <FinancialNotice error={failed.error} retry={`/w/${w}/budgets?month=${range.month}`} /> : trend && <IncomeTrend rows={trend} />}
    </section>
  </LiveShell>;
}
