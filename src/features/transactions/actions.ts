'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { verifiedSession } from '@/lib/supabase/session';
import { financeReader } from '@/lib/supabase/finance';
import { jakartaDate } from '@/lib/prototype';
import { archiveRefusal, archivesAccount, validateFinancialForm } from './validation';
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
  const result = await writeFinancialCommand(session.client, input.command);
  if (result.status === 'saved') revalidatePath(`/w/${input.workspace}`);
  return result;
}
