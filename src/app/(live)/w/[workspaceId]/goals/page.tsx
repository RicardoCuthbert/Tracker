import { redirect } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { EmptyState } from '@/components/brand/empty-state';
import { dayLabel, formatIDR } from '@/lib/prototype';
import { FinancialDialog } from '@/features/transactions/forms';
import { goalStatus, reservationTotals } from '@/features/goals/goal-data';
import { LiveShell } from '@/features/workspaces/live-shell';
import { loadWorkspace, type WorkspaceParams } from '../workspace-data';

/** M08 (R29–R33): goals earmark money already in accounts. Not spending, no transaction, and today's balances, not a report month. */
export default async function GoalsPage(request: WorkspaceParams) {
  const result = await loadWorkspace(request);
  if ('view' in result) return result.view;
  if (result.shared) redirect(`/w/${result.shared.w}?month=${result.shared.range.month}`);
  const { session, workspace, accounts, goals, formProps, key } = result.data;
  const totals = reservationTotals(accounts);
  const active = goals.filter(g => !g.archived), archived = goals.filter(g => g.archived);
  const short = accounts.filter(a => BigInt(a.shortfall) > 0n);
  const name = (id: string) => accounts.find(a => a.id === id)?.name ?? 'Account';
  return <LiveShell workspace={workspace} email={session.user.email} current="goals">
    <div className="page-heading enter">
      <div><h1>Goals</h1><p>Money set aside in your accounts. It isn’t spending and nothing moves.</p></div>
      <div className="heading-actions"><FinancialDialog key={key('goal')} {...formProps} operation="goal" /></div>
    </div>
    <section className="summary enter-late" aria-label="Set aside today">
      <div className="summary-hero"><p className="summary-label">Set aside</p>
        <div><p className="hero-amount">{formatIDR(totals.reserved)}</p><p className="small">Across all goals, as of today. Still counted in your balances.</p></div></div>
      <div><p className="summary-label">Free money</p><p className={`stat-amount${BigInt(totals.unreserved) < 0n ? ' over-text' : ''}`}>{formatIDR(totals.unreserved)}</p>
        <p className="small muted">Balances minus what is set aside</p></div>
      <div><p className="summary-label">Balances today</p><p className="stat-amount">{formatIDR(totals.cash)}</p><p className="small muted">All accounts, archived included</p></div>
    </section>
    {short.length > 0 && <div className="notice enter-late" role="status"><AlertTriangle size={18} aria-hidden="true" />
      <span>Underfunded: {short.map(a => `${a.name} holds ${formatIDR(a.shortfall)} less than is set aside in it`).join('; ')}. Goals that use {short.length === 1 ? 'it are' : 'them are'} marked below. Nothing was changed for you.</span></div>}
    <section className="panel enter-late" aria-labelledby="goals-heading">
      <div className="panel-heading"><div><h2 id="goals-heading">Active goals</h2><p className="small muted">Progress is what is set aside now, over the target.</p></div></div>
      {active.length === 0 ? <EmptyState illustration="goals" title="No goals yet" description="Add a target, then set money aside for it from an account. Setting aside isn’t spending." />
        : <ul className="budget-list">{active.map(goal => {
          const s = goalStatus(goal, accounts);
          return <li key={goal.id} className="budget-row goal-row">
            <div className="budget-row-top"><FinancialDialog key={key(`${goal.id}:edit`)} {...formProps} operation="goal" goal={goal} className="goal-name"
              label={`${goal.name}. Edit goal`}>{goal.name}</FinancialDialog>
              <span className="money">{formatIDR(goal.reserved)} <span className="muted">of {formatIDR(goal.target)} · {s.percent}%</span></span></div>
            <div className="budget-track" aria-hidden="true"><span style={{ width: `${s.bar}%` }} /></div>
            <div className="budget-row-foot"><span>{s.reached ? 'Target reached' : `${formatIDR(s.left)} to go`}{goal.deadline ? ` · by ${dayLabel(goal.deadline)}` : ''}</span>
              <span className="goal-actions"><FinancialDialog key={key(`${goal.id}:reserve`)} {...formProps} operation="allocate" goal={goal} direction="reserve" className="budget-action" label={`Set aside for ${goal.name}`} />
                {goal.pools.length > 0 && <FinancialDialog key={key(`${goal.id}:release`)} {...formProps} operation="allocate" goal={goal} direction="release" className="budget-action" label={`Release from ${goal.name}`} />}</span></div>
            {goal.pools.length > 0 && <p className="small muted">In {goal.pools.map(p => `${name(p.accountId)} ${formatIDR(p.reserved)}`).join(', ')}</p>}
            {s.shortAccounts.length > 0 && <p className="small over-text"><AlertTriangle size={14} aria-hidden="true" className="inline align-[-2px]" /> Underfunded: {s.shortAccounts.join(', ')} holds less than is set aside.</p>}
          </li>;
        })}</ul>}
    </section>
    {archived.length > 0 && <section className="panel enter-late" aria-labelledby="archived-goals-heading">
      <div className="panel-heading"><div><h2 id="archived-goals-heading">Archived goals</h2><p className="small muted">Nothing is set aside for them. Open one to restore it.</p></div></div>
      <ul className="chips">{archived.map(goal => <li key={goal.id}><FinancialDialog key={key(`${goal.id}:edit`)} {...formProps} operation="goal" goal={goal} className="chip"
        label={`${goal.name}, archived. Edit goal`}>{goal.name} · {formatIDR(goal.target)}</FinancialDialog></li>)}</ul>
    </section>}
  </LiveShell>;
}
