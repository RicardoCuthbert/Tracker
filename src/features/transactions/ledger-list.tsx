import type { CSSProperties, ComponentProps } from 'react';
import type { Account, Category, Transaction } from '@/lib/supabase/finance';
import { dayLabel, formatIDR, shortDate } from '@/lib/prototype';
import { FinancialDialog } from './forms';
import { groupByDay } from './ledger-days';
import { categoryIcon } from './icons';

type FormProps = Omit<ComponentProps<typeof FinancialDialog>, 'operation'>;

/** Entries grouped by economic date, in the order given. Each active row opens its own edit/remove dialog. `show` shortens the list, not the day totals. */
export function LedgerList({ transactions, show, accounts, categories, colors, formProps, dialogKey }: {
  transactions: Transaction[]; show?: number; accounts: Account[]; categories: Category[]; colors: Record<string, string>; formProps: FormProps; dialogKey: (name: string) => string;
}) {
  const accountName = (id: string | null) => accounts.find(a => a.id === id)?.name ?? 'Unavailable account';
  return <ol className="ledger-days">{groupByDay(transactions, show).map(day => <li key={day.date}>
    <div className="ledger-day"><h3><time dateTime={day.date}>{dayLabel(day.date)}{day.date.slice(0, 4) !== formProps.today.slice(0, 4) && `, ${day.date.slice(0, 4)}`}</time></h3>
      {day.spent !== '0' && <p className="tabular"><span className="sr-only">{show ? 'Spending that day: ' : 'Spending in the listed entries: '}</span>{formatIDR(day.spent)} spent</p>}</div>
    <ul className="ledger-rows">{day.items.map(t => {
      const category = categories.find(c => c.id === t.categoryId)?.name;
      const Icon = categoryIcon(category, t.kind);
      const incoming = t.kind === 'income' || t.kind === 'refund';
      const title = t.description || category || (t.kind === 'transfer' ? 'Transfer' : t.kind === 'refund' ? 'Refund' : 'Expense');
      const meta = t.kind === 'transfer' ? `${accountName(t.accountId)} → ${accountName(t.destinationAccountId)}` : [accountName(t.accountId), t.description && category].filter(Boolean).join(' · ');
      const amount = `${t.kind === 'expense' ? '−' : incoming ? '+' : ''}${formatIDR(t.amount)}`;
      const tag = t.voided ? 'Removed' : t.kind === 'transfer' ? 'Transfer' : t.kind === 'refund' ? 'Refund' : t.kind === 'correction' ? 'Correction' : null;
      const content = <>
        <span className="entry-icon" style={t.categoryId && colors[t.categoryId] ? { '--cat': colors[t.categoryId] } as CSSProperties : undefined}><Icon size={18} aria-hidden="true" /></span>
        <span className="entry-main"><span className="entry-title">{title}</span><span className="entry-meta">{meta}</span></span>
        <span className={`entry-amount ${incoming ? 'in' : t.kind === 'transfer' ? 'transfer' : ''}`}><span className="entry-value">{amount}</span>{tag && <span className="entry-tag">{tag}</span>}
          {/* D7: exact server-side balance after this entry, only in an account view. */}
          {t.runningBalance !== undefined && <span className="entry-tag entry-balance">Balance {formatIDR(t.runningBalance)}</span>}</span>
      </>;
      if (t.voided) return <li key={t.id}><FinancialDialog key={dialogKey(`${t.id}:removed`)} {...formProps} operation="view" transaction={t} className="ledger-row is-voided"
        label={`Removed ${title}, ${amount}, ${shortDate(t.economicDate)}. See history`}>{content}</FinancialDialog></li>;
      const editable = ['income', 'expense', 'transfer'].includes(t.kind);
      return <li key={t.id}><FinancialDialog key={dialogKey(`${t.id}:row`)} {...formProps} operation={editable ? 'transaction' : 'view'} transaction={t}
        label={`${editable ? 'Edit' : 'Open'} ${title}, ${amount}, ${shortDate(t.economicDate)}`}>{content}</FinancialDialog></li>;
    })}</ul>
  </li>)}</ol>;
}
