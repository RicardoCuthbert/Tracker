'use client';

import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { monthLabel } from '@/lib/prototype';
import { NavLink } from './nav-link';
import { listHref, type ListFilters } from '@/features/transactions/ledger-days';

const shift = (month: string, by: number) => {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, m - 1 + by, 1));
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** `current` is this Jakarta month; later months have no recorded data and stay unavailable. `filters` stay on while the month changes. */
export function MonthNav({ month, current, path, filters = {} }: { month: string; current: string; path: string; filters?: ListFilters }) {
  const previous = shift(month, -1), next = shift(month, 1);
  const router = useRouter();
  return <nav className="month-nav" aria-label="Month">
    <NavLink className="month-arrow" href={listHref(path, previous, filters)} aria-label={`Previous month, ${monthLabel(previous)}`}><ChevronLeft size={18} aria-hidden="true" /></NavLink>
    <input className="month-input" type="month" defaultValue={month} max={current} aria-label="Choose month" required key={month}
      onChange={e => { if (/^[1-9]\d{3}-\d{2}$/.test(e.currentTarget.value)) router.push(listHref(path, e.currentTarget.value, filters)); }} />
    {next <= current ? <NavLink className="month-arrow" href={listHref(path, next, filters)} aria-label={`Next month, ${monthLabel(next)}`}><ChevronRight size={18} aria-hidden="true" /></NavLink>
      : <span className="month-arrow" aria-disabled="true" title="Future months aren’t available yet"><ChevronRight size={18} aria-hidden="true" /></span>}
  </nav>;
}
