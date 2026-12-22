import { chartNumber } from "../../lib/prototype.ts";
import type { Budget, Category, Report } from "../../lib/supabase/finance.ts";

/** The calendar months ending at `month` (YYYY-MM), oldest first; never before year 1. */
export function trendMonths(month: string, count = 6) {
  const [year, m] = month.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => year * 12 + m - 1 - (count - 1 - i)).filter(n => n >= 12)
    .map(n => `${String(Math.floor(n / 12)).padStart(4, "0")}-${String(n % 12 + 1).padStart(2, "0")}`);
}

/** C7: income vs net spending per month. With no income, expense or refund entry a month is "no data" (null), never Rp0. */
export function trendRows(months: { month: string; report: Pick<Report, "income" | "grossExpenses" | "refunds" | "netSpending"> }[]) {
  return months.map(({ month, report: r }) => {
    const empty = r.income === "0" && r.grossExpenses === "0" && r.refunds === "0";
    return { month, incomeExact: empty ? null : r.income, spendingExact: empty ? null : r.netSpending,
      // Chart numbers are bounds-checked; an unsafe value is null here and stays exact in the table.
      income: empty ? null : chartNumber(r.income), spending: empty ? null : chartNumber(r.netSpending) };
  });
}

/** R25: totals cover planned categories only; unbudgeted spending is reported apart, never as costing nothing. */
export function budgetSummary(categories: Report["categories"]) {
  const planned = categories.filter(c => c.budget !== null);
  const sum = (values: string[]) => values.reduce((total, v) => total + BigInt(v), 0n).toString();
  return { count: planned.length, planned: sum(planned.map(c => c.budget!)), spent: sum(planned.map(c => c.spent)),
    remaining: sum(planned.map(c => c.remaining!)), unbudgeted: sum(categories.filter(c => c.budget === null).map(c => c.spent)) };
}

/** Last month's plans that this month still lacks, for active expense categories; an existing plan is never replaced. */
export function plansToCopy(budgets: Pick<Budget, "categoryId" | "month" | "amount">[], categories: Pick<Category, "id" | "kind" | "archived">[], month: string) {
  const [last] = trendMonths(month, 2);
  if (last === month) return [];
  const planned = new Set(budgets.filter(b => b.month === `${month}-01`).map(b => b.categoryId));
  return budgets.filter(b => b.month === `${last}-01` && !planned.has(b.categoryId) && categories.some(c => c.id === b.categoryId && c.kind === "expense" && !c.archived));
}
