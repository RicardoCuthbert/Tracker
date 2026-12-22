'use client';

import { ChevronDown } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatIDR, monthLabel } from '@/lib/prototype';
import type { trendRows } from './trend-data';

/** C7: chart plus the exact table it must always have. Months without entries are gaps and "No entries", never Rp0. */
export function IncomeTrend({ rows }: { rows: ReturnType<typeof trendRows> }) {
  // A value beyond the safe integer range is null here; drop the chart rather than draw a rounded point.
  const unsafe = rows.some(r => (r.incomeExact !== null && r.income === null) || (r.spendingExact !== null && r.spending === null));
  const empty = rows.every(r => r.incomeExact === null);
  return <>
    <div className="trend-legend"><span><i className="income-key" aria-hidden="true" />Income (solid)</span><span><i className="spending-key" aria-hidden="true" />Spending (dashed)</span></div>
    {empty ? <p className="small muted">No income or spending recorded in these months yet.</p>
      : unsafe ? <p className="small muted">Chart omitted to keep exact values. See the table below.</p>
      : <div className="trend-chart" role="img" aria-label="Monthly income and spending. Solid line is income, dashed line is spending after refunds. Exact values follow in the table.">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}><LineChart data={rows} margin={{ top: 16, right: 24, bottom: 8, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="month" tickFormatter={value => monthLabel(String(value)).split(' ')[0].slice(0, 3)} tick={{ fill: 'var(--ink-muted)', fontSize: 13 }} tickLine={false} axisLine={false} padding={{ left: 16, right: 16 }} />
          <YAxis width={64} tickFormatter={value => `${Number(value) / 1000000} jt`} tick={{ fill: 'var(--ink-muted)', fontSize: 12 }} tickLine={false} axisLine={false} />
          <Tooltip labelFormatter={label => monthLabel(String(label))} formatter={(_value, name, item) => {
            const amount = name === 'Income' ? item.payload.incomeExact : item.payload.spendingExact;
            return [amount === null ? 'No entries' : formatIDR(amount), name];
          }} />
          <Line dataKey="income" name="Income" type="linear" stroke="var(--money-in)" strokeWidth={3} dot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
          <Line dataKey="spending" name="Spending" type="linear" stroke="var(--action)" strokeDasharray="6 4" strokeWidth={3} dot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
        </LineChart></ResponsiveContainer></div>}
    <details className="more" open={unsafe}><summary>Exact amounts<ChevronDown size={16} aria-hidden="true" /></summary><div className="trend-table-scroll" tabIndex={0} role="region" aria-label="Exact monthly amounts, scrollable"><table className="transaction-table trend-table"><caption className="sr-only">Exact monthly income and spending after refunds, in IDR</caption>
      <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Spending</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.month}><th scope="row">{monthLabel(r.month)}</th>
        <td className="money">{r.incomeExact === null ? 'No entries' : formatIDR(r.incomeExact)}</td>
        <td className="money">{r.spendingExact === null ? 'No entries' : formatIDR(r.spendingExact)}</td></tr>)}</tbody></table></div></details>
  </>;
}
