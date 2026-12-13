import type { ComponentProps } from 'react';
import { Eye, LockKeyhole } from 'lucide-react';
import type { Account } from '@/lib/supabase/finance';
import { formatIDR } from '@/lib/prototype';
import { accountIcon } from '@/features/transactions/icons';
import { FinancialDialog } from '@/features/transactions/forms';
import { listHref } from '@/features/transactions/ledger-days';

type FormProps = Omit<ComponentProps<typeof FinancialDialog>, 'operation'>;

/** Personal accounts; each row opens its edit dialog: name, type, partner visibility (SV1, SV7) and archive (C9), plus its history (D7). */
export function AccountList({ accounts, formProps, dialogKey, month }: { accounts: Account[]; formProps: FormProps; dialogKey: (name: string) => string; month?: string }) {
  return <ul className="account-list live-account-list">{accounts.map(a => {
    const Icon = accountIcon(a.name);
    const Visibility = a.visible ? Eye : LockKeyhole;
    const negative = BigInt(a.balance) < 0n;
    return <li key={a.id}><FinancialDialog key={dialogKey(`${a.id}:edit`)} {...formProps} operation="account" account={a} className="ledger-row account-row"
      label={`${a.name}, ${formatIDR(a.balance)}, ${a.visible ? 'shown to your partner' : 'private'}${a.archived ? ', archived' : ''}. Edit account`}>
      <span className="entry-icon"><Icon size={18} aria-hidden="true" /></span>
      <span className="entry-main"><span className="entry-title">{a.name}</span>
        <span className="entry-meta flex flex-wrap gap-1">
          <span className="visibility-tag"><Visibility size={14} aria-hidden="true" />{a.visible ? 'Shown to partner' : 'Private'}</span>
          {a.archived && <span className="badge">Archived</span>}
          {negative && <span className="badge warning">Below zero</span>}
          {BigInt(a.shortfall) > 0n && <span className="badge danger">Underfunded {formatIDR(a.shortfall)}</span>}
          {BigInt(a.reserved) > 0n && <span>Reserved {formatIDR(a.reserved)}</span>}
        </span></span>
      <span className="account-balance">{formatIDR(a.balance)}</span>
    </FinancialDialog>
      <a className="text-link account-history" href={listHref(`/w/${formProps.workspace}/transactions`, month ?? formProps.today.slice(0, 7), { account_id: a.id })}>
        History<span className="sr-only"> of {a.name}</span></a></li>;
  })}</ul>;
}
