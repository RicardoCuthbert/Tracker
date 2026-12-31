import { ArrowDownLeft, ArrowUpRight, ChevronDown, Eye, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/brand/empty-state';
import { categoryColors, dayLabel, formatIDR, monthLabel, shortDate } from '@/lib/prototype';
import type { SharedEntry, SharedMember, SharedTotals, SharedView } from '@/lib/supabase/finance';
import { CategoryBreakdown } from '@/features/transactions/category-breakdown';
import { accountIcon, categoryIcon } from '@/features/transactions/icons';
import { LiveShell, type ShellProps } from './live-shell';
import { MonthNav } from './month-nav';

// English labels for SHARED_VISIBILITY.md's quoted ones (O08 language choice still open).
const scope = 'Only accounts marked visible';
const nothingShown = 'No accounts shown yet. Mark accounts as visible in your personal workspace.';
const typeLabel: Record<SharedEntry['type'], string> = { income: 'Income', expense: 'Expense', refund: 'Refund', correction: 'Correction',
  top_up: 'Top-up', move_out: 'Moved out', internal: 'Transfer' };
const kindLabel = (kind: string) => kind === 'e-wallet' ? 'E-wallet' : kind.charAt(0).toUpperCase() + kind.slice(1);
const add = (...values: string[]) => values.reduce((sum, v) => sum + BigInt(v), 0n).toString();

function Totals({ totals }: { totals: SharedTotals }) {
  const rows: [string, string, boolean?][] = [['Income', totals.income], ['Top-up', totals.topUp], ['Expenses', totals.grossExpenses],
    ['Refunds', totals.refunds], ['Spending', totals.netSpending, true], ['Moved out', totals.moveOut], ['Correction', totals.corrections]];
  return <dl className="shared-totals">{rows.filter(([label, value]) => !['Moved out', 'Correction'].includes(label) || value !== '0')
    .map(([label, value, strong]) => <div key={label} className={strong ? 'strong' : undefined}><dt>{label}</dt><dd>{formatIDR(value)}</dd></div>)}</dl>;
}

function Entries({ entries }: { entries: SharedEntry[] }) {
  if (entries.length === 0) return <p className="small muted">Nothing recorded in these accounts this month.</p>;
  return <ul className="ledger-rows">{entries.map((e, i) => {
    const transfer = e.type === 'top_up' || e.type === 'move_out' || e.type === 'internal';
    const Icon = categoryIcon(e.category ?? undefined, transfer ? 'transfer' : e.type);
    const incoming = e.type === 'income' || e.type === 'refund' || e.type === 'top_up';
    const sign = e.type === 'expense' || e.type === 'move_out' ? '−' : incoming ? '+' : '';
    const title = e.description || e.category || typeLabel[e.type];
    const where = e.type === 'internal' ? `${e.account} → ${e.toAccount}` : e.account;
    const tag = e.voided ? 'Removed' : ['income', 'expense'].includes(e.type) ? null : typeLabel[e.type];
    // Order is fixed by the server snapshot; no row IDs are sent.
    return <li key={i}><div className={`ledger-row${e.voided ? ' is-voided' : ''}`}>
      <span className="entry-icon"><Icon size={18} aria-hidden="true" /></span>
      <span className="entry-main"><span className="entry-title">{title}</span>
        <span className="entry-meta">{[dayLabel(e.economicDate), where, e.description && e.category].filter(Boolean).join(' · ')}</span></span>
      <span className={`entry-amount ${incoming ? 'in' : transfer ? 'transfer' : ''}`}><span className="entry-value">{sign}{formatIDR(e.amount)}</span>
        {tag && <span className="entry-tag">{tag}</span>}</span>
    </div></li>;
  })}</ul>;
}

function Member({ member, index }: { member: SharedMember; index: number }) {
  const heading = `shared-member-${index}`;
  return <section className="panel" aria-labelledby={heading}>
    <div className="panel-heading"><div><h2 id={heading}>{member.isSelf ? 'You' : 'Partner'}</h2>
      <p className="small muted">{member.isSelf ? 'What your partner sees from your accounts' : 'Accounts your partner chose to show'}</p></div>
      {member.accounts.length > 0 && member.totals.closingBalance !== null && <div className="text-right"><p className="small muted">Visible balance</p>
        <p className="account-total">{formatIDR(member.totals.closingBalance)}</p></div>}</div>
    {member.accounts.length === 0 ? <p className="small muted">{nothingShown}</p> : <>
      <ul className="account-list live-account-list">{member.accounts.map((a, i) => {
        const Icon = accountIcon(a.name);
        return <li key={i} className="account-row"><span className="entry-icon"><Icon size={18} aria-hidden="true" /></span>
          <span className="entry-main"><span className="entry-title">{a.name}</span>
            <span className="entry-meta">{kindLabel(a.kind)} · opened {shortDate(a.openingDate)}, {a.openingDate.slice(0, 4)} with {formatIDR(a.openingBalance)}</span></span>
          <span className="account-balance">{a.closingBalance === null ? 'Not available' : formatIDR(a.closingBalance)}</span></li>;
      })}</ul>
      <details className="more"><summary>Monthly totals<ChevronDown size={16} aria-hidden="true" /></summary><Totals totals={member.totals} /></details>
      <h3 className="small muted mb-2">This month</h3>
      <Entries entries={member.transactions} />
    </>}
  </section>;
}

/** Read-only monitor of each active member's visible accounts (SHARED_VISIBILITY SV2–SV9). No write controls. */
export function SharedOverview({ shell, w, range, today, view }: {
  shell: ShellProps; w: string; range: { month: string }; today: string; view: SharedView;
}) {
  const c = view.combined;
  const breakdown = c.categories.map((x, i) => ({ id: x.name.toLowerCase(), name: x.name, amount: x.amount, color: categoryColors[i % categoryColors.length] }));
  const hasSpending = c.grossExpenses !== '0' || c.refunds !== '0';
  return <LiveShell {...shell} current="overview">
    <div className="page-heading enter">
      <div><p className="eyebrow">Shared · view only</p><h1>{monthLabel(range.month)}</h1></div>
      <div className="heading-actions"><MonthNav month={range.month} current={today.slice(0, 7)} path={`/w/${w}`} /></div>
    </div>
    <p className="insight-line shared-scope"><Eye size={16} aria-hidden="true" /><span><strong>{scope}</strong>. Each of you records money in your personal workspace; nothing here can be edited.</span></p>
    {!view.members.some(m => m.accounts.length > 0)
      ? <section className="panel"><EmptyState illustration="shared" heading="h2" title="No accounts shown yet." description="Mark accounts as visible in your personal workspace." /></section>
      : <div className="grid gap-6">
        <section className="summary enter-late" aria-label={`Combined totals. ${scope}`}>
          <div className="summary-hero"><p className="summary-label"><Wallet size={16} aria-hidden="true" />Visible balance</p>
            <div><p className="hero-amount">{c.closingBalance === null ? 'Not available' : formatIDR(c.closingBalance)}</p>
              <p className="small">{view.asOf ? `${scope}, as of ${shortDate(view.asOf)}, ${view.asOf.slice(0, 4)}` : 'Shown once the month has started'}</p></div></div>
          <div><p className="summary-label"><ArrowDownLeft size={16} aria-hidden="true" />Money in</p><p className="stat-amount in">{formatIDR(add(c.income, c.topUp))}</p>
            <p className="small muted">Income {formatIDR(c.income)} · Top-up {formatIDR(c.topUp)}</p></div>
          <div><p className="summary-label"><ArrowUpRight size={16} aria-hidden="true" />Spending</p><p className={`stat-amount${BigInt(c.netSpending) > 0n ? ' out' : ''}`}>{formatIDR(c.netSpending)}</p>
            <p className="small muted">{c.refunds === '0' ? 'Recorded this month' : `${formatIDR(c.grossExpenses)} spent, ${formatIDR(c.refunds)} refunded`}</p></div>
        </section>
        {(c.moveOut !== '0' || c.corrections !== '0') && <p className="insight-line">Not income or spending:{c.moveOut !== '0' && <> Moved out <strong>{formatIDR(c.moveOut)}</strong></>}
          {c.corrections !== '0' && <> · Correction <strong>{formatIDR(c.corrections)}</strong></>}</p>}
        <section className="panel" aria-labelledby="shared-categories-heading">
          <div className="panel-heading"><div><h2 id="shared-categories-heading">Where the money went</h2><p className="small muted">By category, both of you, after refunds</p></div></div>
          {breakdown.length === 0 ? <EmptyState illustration="pencil" title={hasSpending ? 'Spending and refunds balance out' : 'No spending to show'}
            description={hasSpending ? 'Refunds covered every expense this month.' : 'Spending from visible accounts shows here.'} />
            : <CategoryBreakdown data={breakdown} total={c.netSpending} />}
        </section>
        <div className="shared-members">{view.members.map((m, i) => <Member key={i} member={m} index={i} />)}</div>
      </div>}
  </LiveShell>;
}
