'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { verifiedSession } from '@/lib/supabase/session';
import { financeReader, validWorkspaceId } from '@/lib/supabase/finance';
import { jakartaDate } from '@/lib/prototype';
import { archiveRefusal, archivesAccount, reconcileRefusal, validateFinancialForm } from './validation';
import { describeHistory } from './history';
import { missingStarters } from '../workspaces/first-run';
import { writeFinancialCommand, type SaveState } from './write';

export async function saveFinancial(_previous: SaveState, form: FormData): Promise<SaveState> {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return { status: 'uncertain', message: 'Authentication could not be verified. Retry this operation.' };
  }
  if (!(form instanceof FormData)) return { status: 'invalid', message: 'Invalid financial request.' };
  const input = validateFinancialForm(form, jakartaDate(new Date()));
  if (!input.ok) return { status: 'invalid', message: input.message, errors: input.errors };
  if (input.actor !== session.user.id) return { status: 'denied', message: 'Your identity changed. Return to your workspaces.' };
  if (archivesAccount(input.command)) {
    // save_financial_record (migration 006) enforces Rp0 under the workspace lock; this pre-check only names the exact balance.
    const stored = await financeReader(session.client).workspace(input.workspace);
    if (!stored.ok) return stored.error.kind === 'denied' ? { status: 'denied', message: 'You no longer have access to this workspace.' }
      : { status: 'invalid', message: 'The balance couldn’t be checked, so nothing was saved. Try again.' };
    const refusal = archiveRefusal((input.command.args.p as Record<string, unknown>).id, stored.data.accounts);
    if (refusal) return { status: 'invalid', message: refusal, errors: { archived: refusal } };
  }
  if (form.get('operation') === 'reconcile') {
    const stored = await financeReader(session.client).workspace(input.workspace);
    if (!stored.ok) return stored.error.kind === 'denied' ? { status: 'denied', message: 'You no longer have access to this workspace.' }
      : { status: 'invalid', message: 'The balance couldn’t be checked, so nothing was recorded. Try again.' };
    // shortcut: read-then-write, an entry saved in the same instant can slip past; reconcile is a manual, single-user action.
    const refusal = reconcileRefusal(form.get('account_id'), form.get('expected_balance'), stored.data.accounts);
    if (refusal) return { status: 'conflict', message: refusal };
  }
  const result = await writeFinancialCommand(session.client, input.command);
  if (result.status === 'saved') revalidatePath(`/w/${input.workspace}`);
  return result;
}

/** D10: create the suggested categories that don't exist yet, one audited save each; a retry skips what already exists. */
export async function addStarterCategories(_previous: SaveState, form: FormData): Promise<SaveState> {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return { status: 'uncertain', message: 'Authentication could not be verified. Try again.' };
  }
  const w = form.get('workspace');
  if (typeof w !== 'string' || !validWorkspaceId(w) || form.get('actor') !== session.user.id) return { status: 'denied', message: 'Your identity changed. Return to your workspaces.' };
  const stored = await financeReader(session.client).workspace(w);
  if (!stored.ok) return stored.error.kind === 'denied' ? { status: 'denied', message: 'You no longer have access to this workspace.' }
    : { status: 'uncertain', message: 'Your categories couldn’t be checked, so nothing was added. Try again.' };
  for (const starter of missingStarters(stored.data.categories)) {
    const result = await writeFinancialCommand(session.client, { name: 'save_financial_record', args: { w, op: crypto.randomUUID(), entity: 'category', expected_version: 0,
      p: { id: crypto.randomUUID(), name: starter.name, kind: starter.kind, archived: false } } });
    if (result.status !== 'saved') { revalidatePath(`/w/${w}`); return result; }
  }
  revalidatePath(`/w/${w}`);
  return { status: 'saved', message: 'Categories added.' };
}

type Read<T> = { ok: true; data: T } | { ok: false; message: string };
async function reader(workspace: unknown, item: unknown) {
  const session = await verifiedSession();
  if (!session.ok || typeof workspace !== 'string' || typeof item !== 'string' || !validWorkspaceId(workspace) || !validWorkspaceId(item)) return null;
  return { session, api: financeReader(session.client), w: workspace, item };
}
const unavailable = { ok: false, message: 'This couldn’t be loaded. Close and try again.' } as const;

/** C3: what is left to refund on one expense, read fresh when the refund form opens. */
export async function readRefundable(workspace: string, expense: string): Promise<Read<{ remaining: string; refunded: string; amount: string; economicDate: string }>> {
  const r = await reader(workspace, expense);
  if (!r) return unavailable;
  const room = await r.api.refundable(r.w, r.item);
  return room.ok && !room.data.voided ? { ok: true, data: room.data } : unavailable;
}

/** D11: one transaction's history as sentences; actor IDs never leave the server. */
export async function readTransactionHistory(workspace: string, item: string, after = '0'): Promise<Read<{ lines: ReturnType<typeof describeHistory>; next: string | null }>> {
  const r = await reader(workspace, item);
  if (!r || !/^(0|[1-9][0-9]{0,18})$/.test(after)) return unavailable;
  const [events, snapshot] = await Promise.all([r.api.history(r.w, 'transaction', r.item, after), r.api.workspace(r.w)]);
  if (!events.ok || !snapshot.ok) return unavailable;
  const lines = describeHistory(events.data, { self: r.session.user.id, accounts: snapshot.data.accounts, categories: snapshot.data.categories });
  return { ok: true, data: { lines, next: events.data.length === 50 ? events.data.at(-1)!.id : null } };
}
