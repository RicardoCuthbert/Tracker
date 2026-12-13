import { formatIDR, parseAmount } from '../../lib/prototype.ts';
import { validWorkspaceId, type Account } from '../../lib/supabase/finance.ts';
import type { Database } from '../../lib/supabase/database.types.ts';
import { normalizeAmountInput } from './amount-input.ts';

type Functions = Database['public']['Functions'];
type Write = 'save_transaction' | 'save_financial_record' | 'void_transaction' | 'save_split_income';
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
    const raw = normalizeAmountInput(get('opening_balance'));
    const negative = raw.startsWith('-');
    const unsigned = negative ? raw.slice(1) : raw;
    const amount = unsigned === '0' ? '0' : parseAmount(unsigned);
    if (amount === null) errors.opening_balance = 'Enter whole rupiah between −Rp1 trillion and Rp1 trillion. Zero is fine.';
    const kind = get('kind');
    if (!['cash', 'bank', 'e-wallet', 'savings'].includes(kind)) errors.kind = 'Choose an account type.';
    // SV1: explicit on/off only; omitted keeps the stored value. Existing accounts change only through their version.
    const visible = get('visible_to_partner');
    if (visible && visible !== 'true' && visible !== 'false') errors.visible_to_partner = 'Choose whether your partner can see this account.';
    command = { name: 'save_financial_record', args: { w, op, entity: 'account', expected_version,
      p: { id, name: name(), kind, opening_date: date('opening_date'), opening_balance: negative && amount !== '0' ? `-${amount}` : amount,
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

export const archivesAccount = (command: FinancialCommand): command is Extract<FinancialCommand, { name: 'save_financial_record' }> => command.name === 'save_financial_record' && command.args.entity === 'account' &&
  (command.args.p as Record<string, unknown>).archived === true;

/** C9 owner rule: archive only an account whose current balance is exactly Rp0. An already archived account may be re-saved. */
export function archiveRefusal(id: unknown, accounts: Pick<Account, 'id' | 'archived' | 'balance'>[]) {
  const account = accounts.find(a => a.id === id);
  if (!account) return 'This account is no longer available. Reload and try again.';
  if (account.archived || BigInt(account.balance) === 0n) return null;
  return `Move or correct the remaining balance first. Balance: ${formatIDR(account.balance)}.`;
}
