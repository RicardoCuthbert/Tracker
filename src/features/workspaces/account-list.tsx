import type { ComponentProps } from 'react';
import { Eye, LockKeyhole } from 'lucide-react';
import type { Account } from '@/lib/supabase/finance';
import { formatIDR } from '@/lib/prototype';
import { accountIcon } from '@/features/transactions/icons';
import { FinancialDialog } from '@/features/transactions/forms';

type FormProps = Omit<ComponentProps<typeof FinancialDialog>, 'operation'>;

/** Personal accounts; each row opens its partner-visibility setting (SHARED_VISIBILITY SV1, SV7). */
export function AccountList({ accounts, formProps, dialogKey }: { accounts: Account[]; formProps: FormProps; dialogKey: (name: string) => string }) {
  return <ul className="account-list live-account-list">{accounts.map(a => {
    const Icon = accountIcon(a.name);
    const Visibility = a.visible ? Eye : LockKeyhole;
    const negative = BigInt(a.balance) < 0n;
    return <li key={a.id}><FinancialDialog key={dialogKey(`${a.id}:visibility`)} {...formProps} operation="visibility" account={a} className="ledger-row account-row"
      label={`${a.name}, ${formatIDR(a.balance)}, ${a.visible ? 'shown to your partner' : 'private'}. Change partner visibility`}>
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
    </FinancialDialog></li>;
  })}</ul>;
}
