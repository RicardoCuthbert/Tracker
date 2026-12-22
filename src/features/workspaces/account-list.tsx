import type { ComponentProps } from 'react';
import { Eye, LockKeyhole } from 'lucide-react';
import type { Account } from '@/lib/supabase/finance';
import { formatIDR } from '@/lib/prototype';
import { accountIcon } from '@/features/transactions/icons';
import { FinancialDialog } from '@/features/transactions/forms';
import { NavLink } from './nav-link';
import { listHref } from '@/features/transactions/ledger-days';

type FormProps = Omit<ComponentProps<typeof FinancialDialog>, 'operation'>;

/** Personal accounts; each row opens its transactions (D7); Edit holds name, type, partner visibility (SV1, SV7) and archive (C9). */
export function AccountList({ accounts, formProps, dialogKey }: { accounts: Account[]; formProps: FormProps; dialogKey: (name: string) => string }) {
  return <ul className="account-list live-account-list">{accounts.map(a => {
    const Icon = accountIcon(a.name);
    const Visibility = a.visible ? Eye : LockKeyhole;
    const negative = BigInt(a.balance) < 0n;
    return <li key={a.id}><NavLink className="ledger-row account-row" href={listHref(`/w/${formProps.workspace}/transactions`, formProps.today.slice(0, 7), { account_id: a.id, all: true })}
      aria-label={`${a.name}, ${formatIDR(a.balance)}, ${a.visible ? 'shown to your partner' : 'private'}${a.archived ? ', archived' : ''}. See transactions`}>
      <span className="entry-icon"><Icon size={18} aria-hidden="true" /></span>
      <span className="entry-main"><span className="entry-title">{a.name}</span>
        <span className="entry-meta flex flex-wrap gap-1">
          <span className="visibility-tag"><Visibility size={14} aria-hidden="true" />{a.visible ? 'Shown to partner' : 'Private'}</span>
          {a.archived && <span className="badge">Archived</span>}
          {negative && <span className="badge warning">Below zero</span>}
          {BigInt(a.shortfall) > 0n && <span className="badge danger">{formatIDR(a.shortfall)} short of goals</span>}
          {BigInt(a.reserved) > 0n && <span>Set aside {formatIDR(a.reserved)}</span>}
        </span></span>
      <span className="account-balance">{formatIDR(a.balance)}</span>
    </NavLink>
      <FinancialDialog key={dialogKey(`${a.id}:edit`)} {...formProps} operation="account" account={a} className="text-link account-edit" label={`Edit ${a.name}`}>Edit</FinancialDialog></li>;
  })}</ul>;
}
