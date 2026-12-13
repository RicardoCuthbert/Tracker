import type { Account, Category } from '../../lib/supabase/finance.ts';

/** D10: suggested categories; the user can rename or archive any of them later. */
export const starterCategories = [
  { name: 'Food', kind: 'expense' }, { name: 'Transport', kind: 'expense' }, { name: 'Shopping', kind: 'expense' },
  { name: 'Bills', kind: 'expense' }, { name: 'Health', kind: 'expense' }, { name: 'Salary', kind: 'income' },
] as const;

/** Names already present (archived too, any case) are skipped, so a retry never makes duplicates. */
export const missingStarters = (categories: Pick<Category, 'name'>[]) =>
  starterCategories.filter(s => !categories.some(c => c.name.trim().toLowerCase() === s.name.toLowerCase()));

/** D10: first account → categories → first expense. Done steps stay ticked; the checklist goes once all three are done. */
export function firstRunSteps(accounts: Pick<Account, 'balance' | 'openingBalance'>[], categories: Pick<Category, 'system'>[], recorded: boolean) {
  // shortcut: "something recorded" is this month's list or any balance off its opening; an older-month-only ledger that nets to zero reads as not started.
  const anything = recorded || accounts.some(a => a.balance !== a.openingBalance);
  const steps = { account: accounts.length > 0, categories: categories.some(c => !c.system), expense: anything };
  return { ...steps, show: !(steps.account && steps.categories && steps.expense) };
}
