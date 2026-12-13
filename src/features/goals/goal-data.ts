import { percentOf } from '../../lib/prototype.ts';
import type { Account, Goal } from '../../lib/supabase/finance.ts';

/** R29/R32: progress is current reservations over target; a goal is underfunded when an account it reserves from has a shortfall. */
export function goalStatus(goal: Goal, accounts: Pick<Account, 'id' | 'name' | 'shortfall'>[]) {
  const percent = percentOf(goal.reserved, goal.target) ?? 0;
  // R32: name the accounts short of their reservations; never guess which goal lost the money.
  const shortAccounts = goal.pools.flatMap(p => { const a = accounts.find(x => x.id === p.accountId); return a && BigInt(a.shortfall) > 0n ? [a.name] : []; });
  return { percent, bar: Math.min(percent, 100), reached: BigInt(goal.reserved) >= BigInt(goal.target),
    left: BigInt(goal.target) > BigInt(goal.reserved) ? (BigInt(goal.target) - BigInt(goal.reserved)).toString() : '0', shortAccounts };
}

/** R32: unreserved cash = cash − reservations, may be negative. Today's balances, not a report month. */
export function reservationTotals(accounts: Pick<Account, 'balance' | 'reserved'>[]) {
  const cash = accounts.reduce((sum, a) => sum + BigInt(a.balance), 0n), reserved = accounts.reduce((sum, a) => sum + BigInt(a.reserved), 0n);
  return { cash: cash.toString(), reserved: reserved.toString(), unreserved: (cash - reserved).toString() };
}
