import test from "node:test";
import assert from "node:assert/strict";
import { budgetSummary, plansToCopy, trendMonths, trendRows } from "../../src/features/budgets/trend-data.ts";

const report = (income: string, grossExpenses: string, refunds: string, netSpending: string) => ({ income, grossExpenses, refunds, netSpending });

test("six calendar months end at the selected month and cross year boundaries", () => {
  assert.deepEqual(trendMonths("2027-02"), ["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(trendMonths("0001-03"), ["0001-01", "0001-02", "0001-03"]);
});

test("months with no income, expense or refund entries stay 'no data', never Rp0; real zeros and unsafe values stay exact (C7)", () => {
  const rows = trendRows([
    { month: "2026-10", report: report("0", "0", "0", "0") },
    { month: "2026-11", report: report("2000000", "300000", "50000", "250000") },
    { month: "2026-12", report: report("0", "50000", "50000", "0") },
    { month: "2027-01", report: report("9007199254740993", "0", "10", "-10") },
  ]);
  assert.deepEqual(rows.map(r => [r.month, r.income, r.spending, r.incomeExact, r.spendingExact]), [
    ["2026-10", null, null, null, null],
    ["2026-11", 2000000, 250000, "2000000", "250000"],
    ["2026-12", 0, 0, "0", "0"],
    ["2027-01", null, -10, "9007199254740993", "-10"],
  ]);
});

test("budget totals cover planned categories only; unbudgeted spending is reported apart (R25)", () => {
  const line = (spent: string, budget: string | null) => ({ id: spent, name: spent, spent, budget, remaining: budget === null ? null : (BigInt(budget) - BigInt(spent)).toString() });
  assert.deepEqual(budgetSummary([line("550000", "500000"), line("15000", "0"), line("70000", null), line("-5", null)]),
    { count: 2, planned: "500000", spent: "565000", remaining: "-65000", unbudgeted: "69995" });
  assert.deepEqual(budgetSummary([line("10", null)]), { count: 0, planned: "0", spent: "0", remaining: "0", unbudgeted: "10" });
});

test("copying last month's plans skips plans already set, archived and income categories, and other months", () => {
  const plan = (categoryId: string, month: string, amount = "100") => ({ categoryId, month, amount });
  const categories = [{ id: "food", kind: "expense" as const, archived: false }, { id: "zero", kind: "expense" as const, archived: false },
    { id: "set", kind: "expense" as const, archived: false }, { id: "old", kind: "expense" as const, archived: true }];
  const budgets = [plan("food", "2026-12-01"), plan("zero", "2026-12-01", "0"), plan("set", "2026-12-01"), plan("set", "2027-01-01", "5"), plan("old", "2026-12-01"), plan("food", "2026-11-01", "9")];
  assert.deepEqual(plansToCopy(budgets, categories, "2027-01"), [plan("food", "2026-12-01"), plan("zero", "2026-12-01", "0")]);
  assert.deepEqual(plansToCopy(budgets, categories, "2026-10"), []);
});
