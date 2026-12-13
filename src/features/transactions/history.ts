import { formatIDR, shortDate } from '../../lib/prototype.ts';
import type { HistoryEvent } from '../../lib/supabase/finance.ts';

type Named = { id: string; name: string };
type Row = Record<string, unknown>;
const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const str = (value: unknown) => typeof value === 'string' ? value : null;
const clip = (value: string) => value.length > 80 ? `${value.slice(0, 79)}…` : value;

// Before-rows carry postings; after-rows carry account_id/destination_account_id (save_transaction).
function accountsOf(row: Row) {
  if ('account_id' in row) return { from: str(row.account_id), to: str(row.destination_account_id) };
  const postings = Array.isArray(row.postings) ? row.postings as Row[] : [];
  const out = postings.find(p => str(p.amount)?.startsWith('-')) ?? postings[0], into = postings.find(p => p !== out);
  return { from: str(out?.account_id), to: row.kind === 'transfer' ? str(into?.account_id) : null };
}

/** D11: one record's audit trail as plain sentences: who (You / Another member, no emails), when (Jakarta), what changed. */
export function describeHistory(events: HistoryEvent[], { self, accounts, categories }: { self: string; accounts: Named[]; categories: Named[] }) {
  const name = (list: Named[], id: string | null) => id === null ? 'none' : list.find(x => x.id === id)?.name ?? 'Unavailable';
  return events.map(({ id, actorId, createdAt, before, after }) => {
    const changes: string[] = [];
    if (!before) changes.push(`Added ${str(after.kind)} ${formatIDR(str(after.amount) ?? '0')} on ${shortDate(str(after.economic_date) ?? '')}`);
    else if (after.voided_at && !before.voided_at) changes.push(`Removed. Reason: ${clip(str(after.void_reason) ?? '')}`);
    else {
      const was = accountsOf(before), now = accountsOf(after);
      if (before.amount !== after.amount) changes.push(`Amount ${formatIDR(str(before.amount)!)} → ${formatIDR(str(after.amount)!)}`);
      if (before.economic_date !== after.economic_date) changes.push(`Date ${shortDate(str(before.economic_date)!)} → ${shortDate(str(after.economic_date)!)}`);
      if (before.category_id !== after.category_id) changes.push(`Category ${name(categories, str(before.category_id))} → ${name(categories, str(after.category_id))}`);
      if (was.from !== now.from) changes.push(`Account ${name(accounts, was.from)} → ${name(accounts, now.from)}`);
      if (was.to !== now.to) changes.push(`To account ${name(accounts, was.to)} → ${name(accounts, now.to)}`);
      if (before.description !== after.description) changes.push(`Notes “${clip(str(before.description) ?? '')}” → “${clip(str(after.description) ?? '')}”`);
      if (!changes.length) changes.push('Saved with no visible change');
    }
    return { id, who: actorId === self ? 'You' : 'Another member', when: `${when.format(new Date(createdAt))} WIB`, changes };
  });
}
