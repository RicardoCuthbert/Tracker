import type { ComponentProps } from 'react';
import { FinancialDialog } from './forms';

/** The everyday button, the same on every personal page. Without an account to record in, it adds one first. */
export function AddEntry({ formProps, dialogKey }: { formProps: Omit<ComponentProps<typeof FinancialDialog>, 'operation'>; dialogKey: (name: string) => string }) {
  const operation = formProps.accounts.some(a => !a.archived) ? 'transaction' : 'account';
  return <FinancialDialog key={dialogKey(`add-${operation}`)} {...formProps} operation={operation} className="add-transaction" />;
}
