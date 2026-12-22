import { NextResponse } from 'next/server';
import { verifiedSession } from '@/lib/supabase/session';
import { validWorkspaceId } from '@/lib/supabase/finance';
import { monthRange } from '@/lib/supabase/errors';
import { listHref, searchCookie, searchText } from '@/features/transactions/ledger-days';

/** D4: the search box posts here so its text never enters a URL; the redirect carries only month and ID/type filters. */
export async function POST(request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId: w } = await params;
  const path = `/w/${w}/transactions`;
  const go = (to: string) => new NextResponse(null, { status: 303, headers: { Location: to, 'Cache-Control': 'private, no-store' } });
  if (!validWorkspaceId(w)) return go('/workspaces');
  const session = await verifiedSession();
  if (!session.ok) return go(session.reason === 'unavailable' ? path : '/sign-in');
  const form = await request.formData().catch(() => null);
  const field = (key: string) => { const v = form?.get(key); return typeof v === 'string' ? v : ''; };
  const month = monthRange(field('month') || undefined)?.month ?? monthRange()!.month;
  const clear = !!field('clear');
  const q = clear ? '' : searchText(field('q'));
  const all = field('period') === 'all' || (!!q && field('period') !== 'month');
  const response = go(listHref(path, month, clear ? {} : { account_id: field('account'), category_id: field('category'), kind: field('kind'), q: q ?? 'kept', all }));
  // Too long is only possible from a crafted post (maxLength=100); keep the current search unchanged.
  if (q === null) return response;
  if (q) response.cookies.set(searchCookie, JSON.stringify({ u: session.user.id, q }), { httpOnly: true, secure: true, sameSite: 'lax', path });
  else response.cookies.set(searchCookie, '', { httpOnly: true, secure: true, sameSite: 'lax', path, maxAge: 0 });
  return response;
}
