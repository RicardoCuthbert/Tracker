"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { canRenderPie, chartNumber, formatIDR } from "@/lib/prototype";

export function SpendingChart({ data, total, activeId, onActive }: {
  data: { id?: string; name: string; amount: string; color: string }[]; total: string; activeId?: string | null; onActive?: (id: string | null) => void;
}) {
  const chartData = data.map((item) => ({ ...item, value: chartNumber(item.amount) }));
  if (chartData.some((item) => item.value === null)) return <p className="small muted">Exact amounts are listed below. The chart is left out so no amount is rounded.</p>;
  if (!canRenderPie(chartData.map((item) => item.value))) return <p className="small muted">Refunds outweigh spending in a category, so a pie can’t show it. Exact amounts are listed below.</p>;
  return <div className="chart donut-chart" role="img" aria-label={`Spending proportions by category. Total ${formatIDR(total)}. Exact category amounts follow.`}><ResponsiveContainer width="100%" height="100%" minWidth={0}><PieChart accessibilityLayer><Tooltip contentStyle={{ border: "0", borderRadius: 8, color: "#0b2a42", boxShadow: "0 8px 24px rgb(11 42 66 / 0.16)" }} formatter={(_value, name, item) => [formatIDR(item.payload.amount), name]} /><Pie data={chartData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius="62%" outerRadius="92%" paddingAngle={1} startAngle={90} endAngle={-270} stroke="#FFFFFF" strokeWidth={2} isAnimationActive={false}
    onMouseEnter={(_entry, index) => onActive?.(chartData[index]?.id ?? null)} onMouseLeave={() => onActive?.(null)}>{chartData.map((entry) => <Cell key={entry.id ?? entry.name} fill={entry.color} opacity={activeId && activeId !== entry.id ? 0.35 : 1} />)}</Pie></PieChart></ResponsiveContainer><div className="donut-total" aria-hidden="true"><strong className="money">{formatIDR(total)}</strong><span>Total spent</span></div></div>;
}
