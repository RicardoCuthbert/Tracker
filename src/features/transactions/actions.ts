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
import { plansToCopy } from '../budgets/trend-data';
import { monthRange } from '@/lib/supabase/errors';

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
    if (refusal) {
      // A retry whose first try was saved but never answered also sees a changed balance; let the write return that same result.
      const saved = await financeReader(session.client).history(input.workspace, 'transaction', String(form.get('id')));
      if (!saved.ok) return { status: 'uncertain', message: 'We couldn’t confirm the save. Try again; it won’t be recorded twice.' };
      if (!saved.data.length) return { status: 'conflict', message: refusal };
    }
  }
  const result = await writeFinancialCommand(session.client, input.command);
  if (result.status === 'saved') revalidatePath(`/w/${input.workspace}`);
  return result;
}

type Snapshot = Extract<Awaited<ReturnType<ReturnType<typeof financeReader>['workspace']>>, { ok: true }>['data'];
type RecordWrite = { entity: 'category' | 'budget'; p: Record<string, string | boolean> };

/** Several new records from one button, one audited save each. `plan` lists only what is still missing, so a retry never adds twice. */
async function saveMissing(form: FormData, plan: (stored: Snapshot) => RecordWrite[], done: string): Promise<SaveState> {
  const session = await verifiedSession();
  if (!session.ok) {
    if (session.reason !== 'unavailable') redirect('/sign-in');
    return { status: 'uncertain', message: 'Authentication could not be verified. Try again.' };
  }
  const w = form.get('workspace');
  if (typeof w !== 'string' || !validWorkspaceId(w) || form.get('actor') !== session.user.id) return { status: 'denied', message: 'Your identity changed. Return to your workspaces.' };
  const stored = await financeReader(session.client).workspace(w);
  if (!stored.ok) return stored.error.kind === 'denied' ? { status: 'denied', message: 'You no longer have access to this workspace.' }
    : { status: 'uncertain', message: 'Your records couldn’t be checked, so nothing was added. Try again.' };
  for (const { entity, p } of plan(stored.data)) {
    const result = await writeFinancialCommand(session.client, { name: 'save_financial_record', args: { w, op: crypto.randomUUID(), entity, expected_version: 0,
      p: { id: crypto.randomUUID(), ...p } } });
    if (result.status !== 'saved') { revalidatePath(`/w/${w}`); return result; }
  }
  revalidatePath(`/w/${w}`);
  return { status: 'saved', message: done };
}

/** D10: create the suggested categories that don't exist yet. */
export async function addStarterCategories(_previous: SaveState, form: FormData): Promise<SaveState> {
  return saveMissing(form, stored => missingStarters(stored.categories).map(s => ({ entity: 'category', p: { name: s.name, kind: s.kind, archived: false } })), 'Categories added');
}

/** Start a month from the previous month's plans; plans already set this month stay as they are. */
export async function copyLastPlans(_previous: SaveState, form: FormData): Promise<SaveState> {
  const month = form.get('month');
  const range = typeof month === 'string' ? monthRange(month) : null;
  if (!range) return { status: 'invalid', message: 'Reload this month and try again.' };
  return saveMissing(form, stored => plansToCopy(stored.budgets, stored.categories, range.month)
    .map(b => ({ entity: 'budget', p: { category_id: b.categoryId, month: range.start, amount: b.amount } })), 'Budgets copied');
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
