'use client';

import { useState } from 'react';
import { SpendingChart } from '@/features/prototype/spending-chart';
import { formatIDR, percentOf } from '@/lib/prototype';

/** Donut plus the exact table it must always have; hovering either side highlights the same category. */
export function CategoryBreakdown({ data, total }: { data: { id: string; name: string; amount: string; color: string }[]; total: string }) {
  const [active, setActive] = useState<string | null>(null);
  return <div className="spending-composition">
    <SpendingChart data={data} total={total} activeId={active} onActive={setActive} />
    <table className="category-table live-category-table"><caption className="sr-only">Exact net spending by category for the whole month</caption>
      <thead className="sr-only"><tr><th scope="col">Category</th><th scope="col">Net spending</th><th scope="col">Share</th></tr></thead>
      <tbody>{data.map(c => {
        const share = percentOf(c.amount, total);
        return <tr key={c.id} data-active={active === c.id} onMouseEnter={() => setActive(c.id)} onMouseLeave={() => setActive(null)}>
          <th scope="row"><span className="category-name"><span className="swatch" style={{ background: c.color }} aria-hidden="true" /><span>{c.name}</span></span>
            {share !== null && <span className="category-bar" aria-hidden="true"><span style={{ width: `${share}%`, background: c.color }} /></span>}</th>
          <td className="category-value">{formatIDR(c.amount)}</td><td className="category-share">{share === null ? '—' : `${share}%`}</td>
        </tr>;
      })}</tbody></table>
  </div>;
}
