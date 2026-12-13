'use client';

import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { monthLabel } from '@/lib/prototype';

const shift = (month: string, by: number) => {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, m - 1 + by, 1));
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** `current` is this Jakarta month; later months have no recorded data and stay unavailable. */
export function MonthNav({ month, current, path }: { month: string; current: string; path: string }) {
  const previous = shift(month, -1), next = shift(month, 1);
  return <nav className="month-nav" aria-label="Month">
    <Link className="month-arrow" href={`${path}?month=${previous}`} aria-label={`Previous month, ${monthLabel(previous)}`}><ChevronLeft size={18} aria-hidden="true" /></Link>
    <form method="get" action={path}>
      <input className="month-input" type="month" name="month" defaultValue={month} max={current} aria-label="Choose month" required key={month}
        onChange={e => { if (/^[1-9]\d{3}-\d{2}$/.test(e.currentTarget.value)) e.currentTarget.form?.requestSubmit(); }} />
    </form>
    {next <= current ? <Link className="month-arrow" href={`${path}?month=${next}`} aria-label={`Next month, ${monthLabel(next)}`}><ChevronRight size={18} aria-hidden="true" /></Link>
      : <span className="month-arrow" aria-disabled="true" title="Future months aren’t available yet"><ChevronRight size={18} aria-hidden="true" /></span>}
  </nav>;
}
