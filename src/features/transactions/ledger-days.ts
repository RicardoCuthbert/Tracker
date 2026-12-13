import type { Transaction } from '../../lib/supabase/finance.ts';

/** Listed entries by economic date, in list order. `spent` follows net spending: expenses minus refunds, voided rows excluded. */
export function groupByDay(transactions: Transaction[]) {
  const days = new Map<string, { date: string; items: Transaction[]; total: bigint }>();
  for (const t of transactions) {
    const day = days.get(t.economicDate) ?? { date: t.economicDate, items: [], total: 0n };
    day.items.push(t);
    if (!t.voided) day.total += t.kind === 'expense' ? BigInt(t.amount) : t.kind === 'refund' ? -BigInt(t.amount) : 0n;
    days.set(t.economicDate, day);
  }
  return [...days.values()].map(({ total, ...day }) => ({ ...day, spent: total.toString() }));
}
