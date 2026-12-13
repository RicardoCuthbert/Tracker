import { redirect } from 'next/navigation';
import { formatIDR, monthLabel, percentOf } from '@/lib/prototype';
import { financeReader } from '@/lib/supabase/finance';
import { FinancialDialog } from '@/features/transactions/forms';
import { categoryIcon } from '@/features/transactions/icons';
import { budgetSummary, trendMonths, trendRows } from '@/features/budgets/trend-data';
import { IncomeTrend } from '@/features/budgets/income-trend';
import { LiveShell } from '@/features/workspaces/live-shell';
import { MonthNav } from '@/features/workspaces/month-nav';
import { FinancialNotice } from '@/features/workspaces/views';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

/** C1 (R24/R25): monthly plan per expense category; remaining is plan minus net spending, never guaranteed cash. */
export default async function BudgetsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request);
  if ('view' in result) return result.view;
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { session, w, range, today, workspace, categories, report, budgets, formProps, key } = result.data;
  // C7: the five earlier months come from the same user-scoped monthly_report, one exact snapshot each.
  const months = trendMonths(range.month);
  const reader = financeReader(session.client);
  const earlier = await Promise.all(months.slice(0, -1).map(m => reader.report(w, `${m}-01`)));
  const failed = earlier.find(r => !r.ok);
  const reports = [...earlier.flatMap(r => r.ok ? [r.data] : []), report];
  const trend = failed ? null : trendRows(months.map((month, i) => ({ month, report: reports[i] })));
  const summary = budgetSummary(report.categories);
  const byId = new Map(categories.map(c => [c.id, c]));
  // Archived categories stay visible read-only only while they still have a plan or spending this month.
  const lines = report.categories.map(line => ({ line, category: byId.get(line.id) }))
    .filter(({ line, category }) => category && (!category.archived || line.budget !== null || line.spent !== '0'));
  return <LiveShell workspace={workspace} email={session.user.email} current="budgets" month={range.month}>
    <div className="page-heading enter">
      <div><h1>Budgets</h1><p>{monthLabel(range.month)} · A plan per spending category</p></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={`/w/${w}/budgets`} /></div>
    </div>
    <section className="summary enter-late" aria-label="Plan totals">
      <div className="summary-hero"><p className="summary-label">{BigInt(summary.remaining) < 0n ? 'Over plan by' : 'Left in plan'}</p>
        <div><p className="hero-amount">{summary.count ? formatIDR(summary.remaining.replace(/^-/, '')) : 'No plans yet'}</p>
          <p className="small">{summary.count ? `Plan minus net spending in ${summary.count} planned ${summary.count === 1 ? 'category' : 'categories'}. Not guaranteed cash.` : 'Set a plan for a category below.'}</p></div></div>
      <div><p className="summary-label">Planned</p><p className="stat-amount">{formatIDR(summary.planned)}</p><p className="small muted">Spent in planned categories: {formatIDR(summary.spent)}</p></div>
      <div><p className="summary-label">Unbudgeted spending</p><p className="stat-amount">{formatIDR(summary.unbudgeted)}</p><p className="small muted">Net spending in categories without a plan</p></div>
    </section>
    <section className="panel enter-late" aria-labelledby="plans-heading">
      <div className="panel-heading"><div><h2 id="plans-heading">Category plans</h2><p className="small muted">Spent is net of refunds. Unset means no plan, which is not Rp0.</p></div></div>
      <ul className="budget-list">{lines.map(({ line, category }) => {
        const c = category!;
        const Icon = categoryIcon(c.name, 'expense');
        const remaining = line.remaining === null ? null : BigInt(line.remaining);
        const share = line.budget === null ? null : percentOf(line.spent, line.budget);
        const plan = { category: c, month: range.start, budget: budgets.find(b => b.categoryId === c.id && b.month === range.start) };
        return <li key={c.id} className="budget-row">
          <div className="budget-row-top"><span className="category-name"><Icon size={16} aria-hidden="true" />{c.name}{c.archived && <span className="badge">Archived</span>}</span>
            <span className="money">{formatIDR(line.spent)} <span className="muted">{line.budget === null ? 'spent · Unset' : `of ${formatIDR(line.budget)}`}</span></span></div>
          {line.budget !== null && <div className="budget-track" aria-hidden="true"><span className={remaining! < 0n ? 'over' : undefined} style={{ width: `${Math.min(share ?? (BigInt(line.spent) > 0n ? 100 : 0), 100)}%` }} /></div>}
          <div className="budget-row-foot"><span className={remaining !== null && remaining < 0n ? 'over-text' : undefined}>
            {remaining === null ? 'No plan' : remaining < 0n ? `Over plan by ${formatIDR((-remaining).toString())}` : `${formatIDR(line.remaining!)} left in plan`}</span>
            {c.archived ? <span>Read-only</span> : <FinancialDialog key={key(`${c.id}:plan`)} {...formProps} operation="budget" plan={plan} className="budget-action"
              label={`${plan.budget ? 'Edit' : 'Set'} plan for ${c.name}`} />}</div>
        </li>;
      })}</ul>
      {lines.length === 0 && <p className="small muted">Add an expense category on the Accounts page to plan for it.</p>}
    </section>
    <section className="panel enter-late monthly-trend" aria-labelledby="trend-heading">
      <div className="panel-heading"><div><h2 id="trend-heading">Income and net spending</h2><p className="small muted">Six months to {monthLabel(range.month)}</p></div></div>
      {failed && !failed.ok ? <FinancialNotice error={failed.error} retry={`/w/${w}/budgets?month=${range.month}`} /> : trend && <IncomeTrend rows={trend} />}
    </section>
  </LiveShell>;
}
