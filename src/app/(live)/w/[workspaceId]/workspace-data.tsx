import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { verifiedSession } from '@/lib/supabase/session';
import { financeReader, validWorkspaceId } from '@/lib/supabase/finance';
import { financialError, monthRange } from '@/lib/supabase/errors';
import { categoryColors, jakartaDate } from '@/lib/prototype';
import { listQuery, searchCookie } from '@/features/transactions/ledger-days';
import { FinancialNotice, LiveHeading } from '@/features/workspaces/views';

const failure = (node: React.ReactNode) => ({ view: <main className="live-discovery">{node}</main> }) as const;

export type WorkspaceParams = { params: Promise<{ workspaceId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Shared request boundary for the live workspace routes. Every read stays user-scoped through the verified session. */
export async function loadWorkspace({ params, searchParams }: WorkspaceParams, { paging = false } = {}) {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return failure(<FinancialNotice error={financialError(null)} retry="/workspaces" />);
  }
  const { workspaceId: w } = await params;
  if (!validWorkspaceId(w)) return failure(<FinancialNotice error={financialError({ code: '42501' })} retry="/workspaces" />);
  const search = await searchParams;
  const { month } = search;
  const range = Array.isArray(month) ? null : monthRange(month);
  if (!range) return failure(<section className="panel"><h2>That month couldn’t be opened</h2><a className="text-link" href={`/w/${w}`}>Go to this month</a></section>);
  const reader = financeReader(session.client);
  const retry = `/w/${w}?month=${range.month}`;
  // The kind picks the read: a shared workspace is only ever read through the monitor RPC, never its legacy ledger (SV11).
  const list = await reader.listWorkspaces();
  if (!list.ok) return failure(<><LiveHeading email={session.user.email} /><FinancialNotice error={list.error} retry={retry} /></>);
  const info = list.data.find(x => x.id === w);
  if (!info) return failure(<><LiveHeading email={session.user.email} /><FinancialNotice error={financialError({ code: '42501' })} retry="/workspaces" /></>);
  const today = jakartaDate(new Date());
  if (info.kind === 'shared') {
    const shared = await reader.sharedView(w, range.start);
    if (!shared.ok) return failure(<><LiveHeading email={session.user.email} /><FinancialNotice error={shared.error} retry={retry} /></>);
    return { shared: { session, w, range, today, workspace: info, view: shared.data } } as const;
  }
  const snapshot = await reader.overview(w, range.start);
  if (!snapshot.ok) return failure(<><LiveHeading email={session.user.email} /><FinancialNotice error={snapshot.error} retry={retry} /></>);
  // The snapshot already holds the unfiltered newest-first first page; filters and later pages read their own page.
  let transactions = snapshot.data.transactions;
  const query = paging ? listQuery(search, range, today, { value: (await cookies()).get(searchCookie)?.value, user: session.user.id })
    : { filters: {}, filtered: false, cursor: undefined };
  if (!query) return failure(<section className="panel"><h2>That page of transactions couldn’t be opened</h2><a className="text-link" href={`/w/${w}/transactions?month=${range.month}`}>Back to the first page</a></section>);
  if (query.filtered || query.cursor) {
    const page = await reader.transactions(w, range.start, range.until, query.cursor, query.filters);
    if (!page.ok) return failure(<FinancialNotice error={page.error} retry={`/w/${w}/transactions?month=${range.month}`} />);
    transactions = page.data;
  }
  const { workspace, accounts, categories, report, budgets, goals } = snapshot.data;
  // Largest category first, so color order follows the amounts.
  const breakdown = report.categories.filter(c => BigInt(c.spent) !== 0n)
    .sort((a, b) => BigInt(b.spent) > BigInt(a.spent) ? 1 : BigInt(b.spent) < BigInt(a.spent) ? -1 : 0)
    .map((c, i) => ({ id: c.id, name: c.name, amount: c.spent, color: categoryColors[i % categoryColors.length] }));
  const colors = Object.fromEntries(breakdown.map(c => [c.id, c.color]));
  return {
    data: {
      session, w, range, today, workspace, accounts, categories, report, budgets, goals, transactions, breakdown, colors, filters: query.filters, paged: !!query.cursor,
      formProps: { workspace: w, workspaceName: workspace.name, actor: session.user.id, today, accounts, categories, colors },
      key: (name: string) => `${session.user.id}:${w}:${name}`,
    },
  } as const;
}
