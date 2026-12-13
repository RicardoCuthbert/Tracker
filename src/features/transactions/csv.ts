import type { Transaction } from '../../lib/supabase/finance.ts';

type Named = { id: string; name: string }[];
const label = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);
// Spreadsheet apps run cells starting with these as formulas; user text gets a leading apostrophe.
const text = (value: string) => /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
const cell = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** D9: one row per transaction, amounts as exact integer rupiah strings, economic (Jakarta) dates as stored. */
export function transactionsCsv(rows: Transaction[], { accounts, categories }: { accounts: Named; categories: Named }) {
  const name = (list: Named, id: string | null) => id === null ? '' : text(list.find(x => x.id === id)?.name ?? '');
  const lines = [['Date', 'Type', 'Amount (IDR)', 'Account', 'To account', 'Category', 'Notes', 'Status'],
    ...rows.map(t => [t.economicDate, label(t.kind), t.amount, name(accounts, t.accountId), name(accounts, t.destinationAccountId),
      name(categories, t.categoryId), text(t.description), t.voided ? 'Removed' : 'Active'])];
  return `\uFEFF${lines.map(line => line.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** No workspace, account or person names: the file may be shared or synced. */
export function exportFilename(today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('Invalid date');
  return `finance-planner-transactions-${today}.csv`;
}
