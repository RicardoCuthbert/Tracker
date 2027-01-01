import { formatIDR, parseAmount } from '../../lib/prototype.ts';
import { validWorkspaceId, type Account } from '../../lib/supabase/finance.ts';
import type { Database } from '../../lib/supabase/database.types.ts';
import { normalizeAmountInput } from './amount-input.ts';

type Functions = Database['public']['Functions'];
type Write = 'save_transaction' | 'save_financial_record' | 'void_transaction' | 'save_split_income' | 'clear_budget' | 'allocate_goal' | 'archive_goal' | 'delete_account';
export type FinancialCommand = { [K in Write]: { name: K; args: Functions[K]['Args'] } }[Write];
export const maxSplitParts = 5;
export type InputResult = { ok: true; actor: string; workspace: string; command: FinancialCommand }
  | { ok: false; message: string; errors: Record<string, string> };

export function validFinancialDate(value: string, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01' || value > today) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value;
}

export function validateFinancialForm(form: FormData, today: string): InputResult {
  const get = (key: string) => typeof form.get(key) === 'string' ? form.get(key) as string : '';
  const errors: Record<string, string> = {};
  const uuid = (key: string) => { const value = get(key); if (!validWorkspaceId(value)) errors[key] = 'Choose an option.'; return value; };
  const date = (key: string) => { const value = get(key); if (!validFinancialDate(value, today)) errors[key] = 'Choose a date that isn’t in the future.'; return value; };
  const name = () => { const value = get('name').trim(); if (!value || value.length > 100) errors.name = 'Enter a name of 1–100 characters.'; return value; };
  const w = uuid('workspace'), actor = uuid('actor'), op = uuid('op'), id = uuid('id');
  const version = get('version');
  if (!/^(0|[1-9][0-9]{0,9})$/.test(version) || Number(version) > 2147483647) errors.version = 'This record is out of date. Reload and try again.';
  const expected_version = Number(version);
  const operation = get('operation');
  // N1: the RPC upserts the whole row and clears archived_at when the flag is missing, so edits must state it.
  const archived = () => {
    const value = get('archived');
    if (expected_version === 0 ? value === 'true' : value !== 'true' && value !== 'false') errors.archived = 'Reload this record and try again.';
    return value === 'true';
  };
  let command: FinancialCommand;
  if (operation === 'account') {
    const amount = signedAmount(get('opening_balance'));
    if (amount === null) errors.opening_balance = 'Enter whole rupiah between −Rp1 trillion and Rp1 trillion. Zero is fine.';
    const kind = get('kind');
    if (!['cash', 'bank', 'e-wallet', 'savings'].includes(kind)) errors.kind = 'Choose an account type.';
    // SV1: explicit on/off only; omitted keeps the stored value. Existing accounts change only through their version.
    const visible = get('visible_to_partner');
    if (visible && visible !== 'true' && visible !== 'false') errors.visible_to_partner = 'Choose whether your partner can see this account.';
    command = { name: 'save_financial_record', args: { w, op, entity: 'account', expected_version,
      p: { id, name: name(), kind, opening_date: date('opening_date'), opening_balance: amount ?? '',
        archived: archived(), ...(visible ? { visible_to_partner: visible === 'true' } : {}) } } };
  } else if (operation === 'category') {
    const kind = get('kind');
    if (!['income', 'expense'].includes(kind)) errors.kind = 'Choose income or expense.';
    command = { name: 'save_financial_record', args: { w, op, entity: 'category', expected_version, p: { id, name: name(), kind, archived: archived() } } };
  } else if (operation === 'split_income') {
    // SV10: 2–5 parts in different accounts that add up exactly to the typed total.
    const total = parseAmount(normalizeAmountInput(get('amount')));
    if (!total) errors.amount = 'Enter an amount above Rp0 in whole rupiah, like Rp2.600.000.';
    const parts = Array.from({ length: maxSplitParts }, (_, i) => i).filter(i => get(`split_account_${i}`) || get(`split_amount_${i}`)).map(i => {
      const amount = parseAmount(normalizeAmountInput(get(`split_amount_${i}`)));
      if (!amount) errors[`split_amount_${i}`] = 'Enter an amount above Rp0.';
      return { id: uuid(`split_id_${i}`), account_id: uuid(`split_account_${i}`), amount: amount ?? '' };
    });
    if (parts.length < 2) errors.split = 'Split into at least 2 accounts.';
    else if (new Set(parts.map(p => p.account_id)).size !== parts.length) errors.split = 'Choose a different account for each part.';
    else if (total && parts.every(p => p.amount) && parts.reduce((sum, p) => sum + BigInt(p.amount), 0n) !== BigInt(total))
      errors.split = 'The parts must add up to the total.';
    const description = get('description');
    if (description.length > 2000) errors.description = 'Notes must be at most 2000 characters.';
    command = { name: 'save_split_income', args: { w, op, p: { economic_date: date('economic_date'), category_id: uuid('category_id'), description, total: total ?? '', parts } } };
  } else if (operation === 'budget') {
    // R24: Rp0 is a real plan; unset is an absent row, reached only through clear_budget.
    const raw = normalizeAmountInput(get('amount'));
    const amount = raw === '0' ? '0' : parseAmount(raw);
    if (amount === null) errors.amount = 'Enter whole rupiah from Rp0 to Rp1 trillion.';
    const month = get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month) || month < '0001-01-01') errors.month = 'Reload this month and try again.';
    command = { name: 'save_financial_record', args: { w, op, entity: 'budget', expected_version, p: { id, category_id: uuid('category_id'), month, amount: amount ?? '' } } };
  } else if (operation === 'clear_budget') {
    if (expected_version < 1) errors.version = 'Reload this plan before clearing it.';
    command = { name: 'clear_budget', args: { w, op, budget: id, expected_version } };
  } else if (operation === 'goal') {
    // M08 (R29): positive target, optional deadline that may be in the future; archive state always stated (N1).
    const target = parseAmount(normalizeAmountInput(get('target_amount')));
    if (!target) errors.target_amount = 'Enter a target above Rp0 in whole rupiah.';
    const deadline = get('deadline');
    if (deadline && !validFinancialDate(deadline, '9999-12-31')) errors.deadline = 'Choose a valid date or leave it empty.';
    command = { name: 'save_financial_record', args: { w, op, entity: 'goal', expected_version,
      p: { id, name: name(), target_amount: target ?? '', deadline: deadline || null, archived: archived() } } };
  } else if (operation === 'allocate') {
    // R30/R31: a reservation against one account, not a posting; the RPC caps reserve by unreserved balance and release by the pool.
    const amount = parseAmount(normalizeAmountInput(get('amount')));
    if (!amount) errors.amount = 'Enter an amount above Rp0 in whole rupiah.';
    const direction = get('direction');
    if (direction !== 'reserve' && direction !== 'release') errors.direction = 'Choose set aside or release.';
    command = { name: 'allocate_goal', args: { w, op, goal: uuid('goal'), account: uuid('account_id'), direction, amount: amount ?? '' } };
  } else if (operation === 'archive_goal') {
    // R33: archiving releases every outstanding reservation in the same atomic action; the dialog states it first.
    if (expected_version < 1) errors.version = 'Reload this goal before archiving it.';
    command = { name: 'archive_goal', args: { w, op, goal: id, expected_version, release_reservations: true } };
  } else if (operation === 'delete_account') {
    // R38: only a never-used account; the database refuses one with any entry or reservation.
    if (expected_version < 1) errors.version = 'Reload this account before deleting it.';
    command = { name: 'delete_account', args: { w, op, account: id, expected_version } };
  } else if (operation === 'refund') {
    // C3: a new positive record against one expense; save_transaction caps it by what is left to refund and the expense date.
    const amount = parseAmount(normalizeAmountInput(get('amount')));
    if (!amount) errors.amount = 'Enter an amount above Rp0 in whole rupiah.';
    const description = get('description');
    if (description.length > 2000) errors.description = 'Notes must be at most 2000 characters.';
    command = { name: 'save_transaction', args: { w, op, expected_version: 0, p: { id, kind: 'refund', amount: amount ?? '',
      economic_date: date('economic_date'), account_id: uuid('account_id'), original_expense_id: uuid('original_expense_id'), description } } };
  } else if (operation === 'reconcile') {
    // C5: real balance minus the recorded one the user saw, as a correction dated today; never income or spending.
    const actual = signedAmount(get('actual_balance'));
    const expected = get('expected_balance');
    if (actual === null) errors.actual_balance = 'Enter the real balance in whole rupiah. It can be zero or negative.';
    if (!/^-?(0|[1-9][0-9]*)$/.test(expected)) errors.version = 'Reload this account and try again.';
    const difference = actual !== null && !errors.version ? BigInt(actual) - BigInt(expected) : null;
    if (difference === 0n) errors.actual_balance = 'Matches the recorded balance. Nothing to record.';
    else if (difference !== null && (difference > 1_000_000_000_000n || difference < -1_000_000_000_000n)) errors.actual_balance = 'The difference is more than Rp1 trillion.';
    const reason = get('reason').trim();
    if (!reason || reason.length > 2000) errors.reason = 'Enter a reason of 1–2000 characters.';
    command = { name: 'save_transaction', args: { w, op, expected_version: 0, p: { id, kind: 'correction', amount: difference?.toString() ?? '',
      economic_date: today, account_id: uuid('account_id'), description: reason } } };
  } else if (operation === 'void') {
    const reason = get('reason').trim();
    if (!reason || reason.length > 2000) errors.reason = 'Enter a reason of 1–2000 characters.';
    if (expected_version < 1) errors.version = 'Reload this record before voiding.';
    command = { name: 'void_transaction', args: { w, op, item: id, expected_version, reason } };
  } else {
    if (operation !== 'transaction') errors.operation = 'Invalid financial action.';
    const kind = get('kind') || 'expense';
    if (!['income', 'expense', 'transfer'].includes(kind)) errors.kind = 'Choose expense, income or transfer.';
    const amount = parseAmount(normalizeAmountInput(get('amount')));
    if (!amount) errors.amount = 'Enter an amount above Rp0 in whole rupiah, like Rp2.600.000.';
    const account_id = uuid('account_id');
    const description = get('description');
    if (description.length > 2000) errors.description = 'Notes must be at most 2000 characters.';
    const p: Record<string, string | null> = { id, kind, amount, economic_date: date('economic_date'), account_id, description };
    if (get('paid_by')) p.paid_by = uuid('paid_by');
    if (kind === 'transfer') {
      p.destination_account_id = uuid('destination_account_id');
      if (p.destination_account_id === account_id) errors.destination_account_id = 'Choose a different account to move money into.';
    } else {
      p.category_id = get('category_id') || null;
      if (kind === 'income' || p.category_id) uuid('category_id');
    }
    command = { name: 'save_transaction', args: { w, op, p, expected_version } };
  }
  return Object.keys(errors).length ? { ok: false, message: 'Check the highlighted fields.', errors } : { ok: true, actor, workspace: w, command };
}

/** Signed whole rupiah within ±Rp1 trillion, zero allowed; null when malformed. */
function signedAmount(value: string) {
  const raw = normalizeAmountInput(value);
  const negative = raw.startsWith('-'), unsigned = negative ? raw.slice(1) : raw;
  const amount = unsigned === '0' ? '0' : parseAmount(unsigned);
  return amount === null ? null : negative && amount !== '0' ? `-${amount}` : amount;
}

/** C5: reconcile only against the balance the user saw; anything recorded since must be looked at first. */
export function reconcileRefusal(id: unknown, expected: unknown, accounts: Pick<Account, 'id' | 'archived' | 'balance'>[]) {
  const account = accounts.find(a => a.id === id);
  if (!account) return 'This account is no longer available. Reload and try again.';
  if (account.archived) return 'Restore this account before reconciling it.';
  return account.balance === expected ? null : `The recorded balance changed to ${formatIDR(account.balance)} since you opened this. Reload and check again.`;
}

export const archivesAccount = (command: FinancialCommand): command is Extract<FinancialCommand, { name: 'save_financial_record' }> => command.name === 'save_financial_record' && command.args.entity === 'account' &&
  (command.args.p as Record<string, unknown>).archived === true;

/** C9 owner rule: archive only an account whose current balance is exactly Rp0. An already archived account may be re-saved. */
export function archiveRefusal(id: unknown, accounts: Pick<Account, 'id' | 'archived' | 'balance'>[]) {
  const account = accounts.find(a => a.id === id);
  if (!account) return 'This account is no longer available. Reload and try again.';
  if (account.archived || BigInt(account.balance) === 0n) return null;
  return `Move or correct the remaining balance first. Balance: ${formatIDR(account.balance)}.`;
}
