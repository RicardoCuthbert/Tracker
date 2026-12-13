import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../lib/supabase/database.types.ts';
import { financialError } from '../../lib/supabase/errors.ts';
import type { FinancialCommand } from './validation.ts';

export type SaveState = { status: 'idle' | 'saved' | 'invalid' | 'uncertain' | 'conflict' | 'denied'; message: string; errors?: Record<string, string> };
const uncertain: SaveState = { status: 'uncertain', message: 'We couldn’t confirm the save. Try again before changing anything or leaving; it won’t be recorded twice.' };

export async function writeFinancialCommand(client: SupabaseClient<Database>, command: FinancialCommand): Promise<SaveState> {
  try {
    // Keep the discriminated argument types; all RPCs reauthorize and commit atomically.
    const response = command.name === 'save_transaction' ? await client.rpc(command.name, command.args)
      : command.name === 'save_financial_record' ? await client.rpc(command.name, command.args)
      : await client.rpc(command.name, command.args);
    if (response.error) {
      const code = response.error.code;
      if (code === '40001') return { status: 'conflict', message: 'This record changed somewhere else. Reload to see the latest before saving again.' };
      if (code === '42501') return { status: 'denied', message: 'You no longer have access to this workspace.' };
      if (code.startsWith('22') || code.startsWith('23')) return { status: 'invalid', message: 'This couldn’t be saved. Check the date is after the account was opened, the account and category are still active, and any refunds are removed first.' };
      if (financialError(response.error).kind === 'database_unavailable') return { status: 'invalid', message: 'Saving isn’t available right now. Contact the project owner.' };
      return uncertain;
    }
    const row = response.data;
    const expectedId = command.name === 'void_transaction' ? command.args.item
      : (command.args.p as Record<string, unknown>).id;
    if (!row || typeof row !== 'object' || Array.isArray(row) || row.workspace_id !== command.args.w || row.id !== expectedId ||
      typeof row.version !== 'string' || !/^[1-9][0-9]*$/.test(row.version)) return uncertain;
    return { status: 'saved', message: command.name === 'void_transaction' ? 'Balances updated. The record stays in history.' : 'Saved. Balances updated.' };
  } catch { return uncertain; }
}
