import { NextResponse } from 'next/server';
import { verifiedSession } from '@/lib/supabase/session';
import { financeReader, validWorkspaceId, type Transaction } from '@/lib/supabase/finance';
import { jakartaDate } from '@/lib/prototype';
import { exportFilename, transactionsCsv } from '@/features/transactions/csv';

const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const refuse = (status: number, message: string) => new NextResponse(message, { status, headers: { ...noStore, 'Content-Type': 'text/plain; charset=utf-8' } });

/** D9: the whole personal ledger as CSV, read through the user-scoped RPCs; never cached, never a partial file. */
export async function GET(_request: Request, { params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId: w } = await params;
  const session = await verifiedSession();
  if (!session.ok) return session.reason === 'unavailable' ? refuse(503, 'Sign-in couldn’t be checked. Try again.')
    : new NextResponse(null, { status: 303, headers: { ...noStore, Location: '/sign-in' } });
  if (!validWorkspaceId(w)) return refuse(404, 'Not found.');
  const reader = financeReader(session.client);
  // SV11: a shared workspace is only read through its monitor, so it has no ledger to export.
  const list = await reader.listWorkspaces();
  if (!list.ok) return refuse(503, 'The export couldn’t be completed. Try again.');
  if (list.data.find(x => x.id === w)?.kind !== 'personal') return refuse(404, 'Not found.');
  const snapshot = await reader.workspace(w);
  if (!snapshot.ok) return refuse(snapshot.error.kind === 'denied' ? 404 : 503, 'The export couldn’t be completed. Try again.');
  const rows: Transaction[] = [];
  // shortcut: whole ledger in memory, capped at 100.000 rows; stream it if a workspace ever gets near that.
  for (let page = 0; page < 500; page++) {
    const last = rows.at(-1);
    const next = await reader.ledgerPage(w, last && { date: last.economicDate, id: last.id });
    if (!next.ok) return refuse(next.error.kind === 'denied' ? 404 : 503, 'The export couldn’t be completed. Try again.');
    rows.push(...next.data);
    if (next.data.length < 200) {
      return new NextResponse(transactionsCsv(rows, snapshot.data), { headers: { ...noStore, 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exportFilename(jakartaDate(new Date()))}"` } });
    }
  }
  return refuse(413, 'This workspace is too large to export in one file. Contact the project owner.');
}
