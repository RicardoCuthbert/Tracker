import { toast } from 'sonner';
import type { Account, Budget, Category, Goal, Transaction } from '@/lib/supabase/finance';
import { dayLabel, formatIDR, monthLabel, parseAmount } from '@/lib/prototype';
import { normalizeAmountInput } from './amount-input';

export type Operation = 'account' | 'category' | 'transaction' | 'void' | 'budget' | 'clear_budget' | 'refund' | 'reconcile' | 'goal' | 'allocate' | 'archive_goal' | 'delete_account' | 'view';
/** M08: a goal record plus, for allocate, which way the money goes. */
export type GoalProps = { goal?: Goal; direction?: 'reserve' | 'release' };
/** C1: one category's plan for one month (YYYY-MM-01); `budget` is absent while unset. */
export type Plan = { category: Category; month: string; budget?: Budget };

export const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function titleFor(operation: Operation, categoryKind?: string, transaction?: Transaction, editing?: boolean, plan?: Plan, goal?: GoalProps) {
  if (operation === 'goal') return goal?.goal ? 'Edit goal' : 'Add goal';
  if (operation === 'allocate') return goal?.direction === 'release' ? `Release from ${goal.goal?.name}` : `Set aside for ${goal?.goal?.name}`;
  if (operation === 'archive_goal') return 'Archive this goal?';
  if (operation === 'delete_account') return 'Delete this account?';
  if (operation === 'budget') return `${plan?.budget ? 'Edit budget' : 'Budget'} for ${plan?.category.name}`;
  if (operation === 'clear_budget') return 'Clear this budget?';
  if (operation === 'refund') return 'Record a refund';
  if (operation === 'reconcile') return 'Correct the balance';
  if (operation === 'account') return editing ? 'Edit account' : 'Add account';
  if (operation === 'category') return editing ? 'Edit category' : categoryKind ? `New ${categoryKind} category` : 'Add category';
  if (operation === 'void') return 'Remove this transaction?';
  if (operation === 'view') return transaction?.voided ? 'Removed transaction' : capital(transaction?.kind ?? 'transaction');
  return transaction ? 'Edit transaction' : 'Add transaction';
}

// Called only after the server confirmed persistence (status "saved").
export function announce(operation: Operation, data: FormData, editing: boolean, again: () => void, before?: Account | Category | Goal) {
  const amount = parseAmount(normalizeAmountInput(String(data.get('amount') ?? '')));
  const record = operation === 'account' ? 'Account' : 'Category';
  const archived = data.get('archived') === 'true';
  const visible = data.get('visible_to_partner');
  const plan = normalizeAmountInput(String(data.get('amount') ?? ''));
  if (operation === 'budget' || operation === 'clear_budget') {
    toast.success(operation === 'budget' ? (editing ? 'Budget updated' : 'Budget saved') : 'Budget cleared',
      { description: operation === 'budget' ? formatIDR(plan) : undefined });
    return;
  }
  if (operation === 'goal') { toast.success(!before ? 'Goal added' : archived !== before.archived ? 'Goal restored' : 'Goal updated'); return; }
  if (operation === 'allocate') { toast.success(data.get('direction') === 'release' ? 'Released' : 'Set aside', { description: `${formatIDR(amount ?? '0')}. Not spending; no money moved.` }); return; }
  if (operation === 'archive_goal') { toast.success('Goal archived', { description: 'What was set aside is free again.' }); return; }
  if (operation === 'delete_account') { toast.success('Account deleted'); return; }
  if (operation === 'refund') { toast.success('Refund saved', { description: `${formatIDR(amount ?? '0')} lowers your spending. It isn’t income.` }); return; }
  if (operation === 'reconcile') {
    const difference = BigInt(normalizeAmountInput(String(data.get('actual_balance')))) - BigInt(String(data.get('expected_balance')));
    toast.success('Balance corrected', { description: `Correction ${difference > 0n ? '+' : ''}${formatIDR(difference.toString())}. Not income or spending.` });
    return;
  }
  const title = operation === 'void' ? 'Transaction removed'
    : operation === 'account' || operation === 'category' ? (!before ? `${record} added` : archived !== before.archived ? `${record} ${archived ? 'archived' : 'restored'}`
      : 'visible' in before && visible !== null && String(before.visible) !== visible ? (visible === 'true' ? 'Your partner can see this account' : 'This account is private again')
      : `${record} updated`)
    : editing ? 'Transaction updated' : `${capital(String(data.get('kind') || 'expense'))} saved`;
  toast.success(title, {
    description: operation === 'transaction' && amount ? `${formatIDR(amount)} on ${dayLabel(String(data.get('economic_date')))}` : operation === 'void' ? 'It stays in your history.' : undefined,
    action: operation === 'transaction' && !editing ? { label: 'Add another', onClick: again } : undefined,
  });
}

export function submitLabel(operation: Operation, direction?: string) {
  return operation === 'void' ? 'Remove transaction' : operation === 'clear_budget' ? 'Clear budget' : operation === 'archive_goal' ? 'Archive goal' : operation === 'delete_account' ? 'Delete account' : operation === 'allocate' ? (direction === 'release' ? 'Release' : 'Set aside') : operation === 'refund' ? 'Save refund' : operation === 'reconcile' ? 'Record correction' : 'Save';
}

/** The sentence under the title. */
export function describe(operation: Operation, { where, transaction, account, category, plan, direction }: { where: string; transaction?: Transaction; account?: Account; category?: Category; plan?: Plan; direction?: string }) {
  return operation === 'view' ? (transaction?.voided ? 'It no longer counts toward balances and reports. To bring it back, record it again.' : `A ${transaction?.kind} can’t be edited. If it’s wrong, remove it and record it again.`)
        : operation === 'void' ? 'It stops counting toward balances and reports, and stays in your history. A transfer is undone on both accounts. Remove any refunds for it first.'
        : operation === 'account' ? (account ? 'Rename it, change its type, partner visibility or archive it.' : `Add a place where money lives in ${where}.`)
        : operation === 'category' ? (category ? `A ${category.kind} category. Renaming keeps its history.` : `Group spending or income in ${where}.`)
        : operation === 'budget' ? monthLabel((plan?.month ?? '').slice(0, 7))
        : operation === 'clear_budget' ? 'No budget is different from a Rp0 budget.'
        : operation === 'refund' ? 'Money back for this expense. It lowers your spending in the month you get it and isn’t income.'
        : operation === 'reconcile' ? 'Make this account match your bank. The difference is a correction, not income or spending.'
        : operation === 'goal' ? 'A target to set money aside for.'
        : operation === 'allocate' ? (direction === 'release' ? 'Make money set aside for this goal free again.' : 'The money stays in the account and still counts in its balance. It isn’t spending.')
        : operation === 'delete_account' ? 'For an account added by mistake. This can’t be undone.'
        : operation === 'archive_goal' ? 'Archiving releases what is set aside for it in one step.' : `Recorded in ${where}.`;
}
