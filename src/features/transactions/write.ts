import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../lib/supabase/database.types.ts';
import { financialError } from '../../lib/supabase/errors.ts';
import { logError } from '../../lib/error-line.ts';
import type { FinancialCommand } from './validation.ts';

export type SaveState = { status: 'idle' | 'saved' | 'invalid' | 'uncertain' | 'conflict' | 'denied'; message: string; errors?: Record<string, string> };
const uncertain: SaveState = { status: 'uncertain', message: 'We couldn’t confirm the save. Try again before changing anything or leaving; it won’t be recorded twice.' };

export async function writeFinancialCommand(client: SupabaseClient<Database>, command: FinancialCommand): Promise<SaveState> {
  // Operation name and SQLSTATE only; never the args.
  const failed = (error?: unknown) => { logError('save_failed', error, { operation: command.name }); return uncertain; };
  try {
    // Keep the discriminated argument types; all RPCs reauthorize and commit atomically.
    const response = command.name === 'save_transaction' ? await client.rpc(command.name, command.args)
      : command.name === 'save_financial_record' ? await client.rpc(command.name, command.args)
      : command.name === 'save_split_income' ? await client.rpc(command.name, command.args)
      : command.name === 'clear_budget' ? await client.rpc(command.name, command.args)
      : command.name === 'allocate_goal' ? await client.rpc(command.name, command.args)
      : command.name === 'archive_goal' ? await client.rpc(command.name, command.args)
      : command.name === 'delete_account' ? await client.rpc(command.name, command.args)
      : await client.rpc(command.name, command.args);
    if (response.error) {
      const code = response.error.code;
      // A second plan for the same category and month means another tab already set one.
      if (code === '40001' || (code === '23505' && command.name === 'save_financial_record' && command.args.entity === 'budget')) return { status: 'conflict', message: 'This record changed somewhere else. Reload to see the latest before saving again.' };
      if (code === '42501') return { status: 'denied', message: 'You no longer have access to this workspace.' };
      failed(response.error);
      const kind = command.name === 'save_transaction' ? (command.args.p as Record<string, unknown>).kind : undefined;
      if (kind === 'refund' && code === '23514') return { status: 'invalid', message: 'This refund couldn’t be saved. It can’t be more than what’s left to refund or dated before the expense, and the account must be active.' };
      if (command.name === 'allocate_goal' && code === '23514') return { status: 'invalid', message: command.args.direction === 'reserve'
        ? 'Not enough unreserved money in this account, or the account or goal is archived.' : 'That’s more than this goal holds in this account.' };
      if (command.name === 'delete_account' && code === '23503') return { status: 'invalid', message: 'This account has been used, so it can’t be deleted. Correct its balance to Rp0, then archive it. Its history stays.' };
      if (code.startsWith('22') || code.startsWith('23')) return { status: 'invalid', message: 'This couldn’t be saved. Check the date is after the account was opened, the account and category are still active, and any refunds are removed first.' };
      if (financialError(response.error).kind === 'database_unavailable') return { status: 'invalid', message: 'Saving isn’t available right now. Contact the project owner.' };
      return uncertain;
    }
    const row = response.data;
    if (command.name === 'save_split_income') {
      // Every part must come back as a first-revision income row in this workspace, in order.
      const parts = (command.args.p as { parts: { id: string }[] }).parts;
      const rows = Array.isArray(row) ? row : [];
      const confirmed = rows.length === parts.length && rows.every((r, i) => !!r && typeof r === 'object' && !Array.isArray(r) &&
        r.workspace_id === command.args.w && r.id === parts[i].id && r.kind === 'income' && r.version === '1');
      return confirmed ? { status: 'saved', message: 'Saved. Balances updated.' } : failed();
    }
    if (command.name === 'allocate_goal') {
      // A reservation event has a server-made id and no revision; confirm it is exactly the one requested.
      const a = command.args;
      const confirmed = !!row && typeof row === 'object' && !Array.isArray(row) && row.workspace_id === a.w && row.goal_id === a.goal &&
        row.account_id === a.account && row.direction === a.direction && row.amount === a.amount;
      return confirmed ? { status: 'saved', message: 'Saved. Goal updated.' } : failed();
    }
    const expectedId = command.name === 'void_transaction' ? command.args.item : command.name === 'clear_budget' ? command.args.budget
      : command.name === 'archive_goal' ? command.args.goal : command.name === 'delete_account' ? command.args.account
      : (command.args.p as Record<string, unknown>).id;
    if (!row || typeof row !== 'object' || Array.isArray(row) || row.workspace_id !== command.args.w || row.id !== expectedId ||
      typeof row.version !== 'string' || !/^[1-9][0-9]*$/.test(row.version)) return failed();
    const visible = command.name === 'save_financial_record' ? (command.args.p as Record<string, unknown>).visible_to_partner : undefined;
    // A database without migration 005 ignores the flag; never report a visibility change it did not store.
    if (visible !== undefined && row.visible_to_partner !== visible)
      return { status: 'conflict', message: 'The account was saved, but partner visibility isn’t available yet. Reload, then contact the project owner.' };
    return { status: 'saved', message: command.name === 'void_transaction' ? 'Balances updated. The record stays in history.' : 'Saved. Balances updated.' };
  } catch (error) { return failed(error); }
}
