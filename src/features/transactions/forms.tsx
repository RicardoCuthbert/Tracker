'use client';

import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Archive, CalendarDays, ChevronDown, History, Plus, Scale, Split, Trash2, Undo2, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import type { Account, Budget, Category, Goal, Transaction } from '@/lib/supabase/finance';
import { dayLabel, formatIDR, monthLabel, parseAmount, previousDate } from '@/lib/prototype';
import { readRefundable, readTransactionHistory, saveFinancial } from './actions';
import type { describeHistory } from './history';
import type { SaveState } from './write';
import { amountCaret, editAmountInput, formatAmountInput, normalizeAmountInput } from './amount-input';
import { archiveRefusal, maxSplitParts } from './validation';
import { accountIcon, accountKindIcons, categoryIcon } from './icons';

type Props = { workspace: string; workspaceName?: string; actor: string; today: string; accounts: Account[]; categories: Category[]; colors?: Record<string, string> };
type Operation = 'account' | 'category' | 'transaction' | 'void' | 'budget' | 'clear_budget' | 'refund' | 'reconcile' | 'goal' | 'allocate' | 'archive_goal';
/** M08: a goal record plus, for allocate, which way the money goes. */
type GoalProps = { goal?: Goal; direction?: 'reserve' | 'release' };
/** C1: one category's plan for one month (YYYY-MM-01); `budget` is absent while unset. */
type Plan = { category: Category; month: string; budget?: Budget };
type CategoryCreation = { categoryKind?: 'income' | 'expense'; onCategoryCreated?: (id: string) => void; disabled?: boolean };
type Option = { id: string; name: string; disabled?: boolean; icon?: LucideIcon; color?: string };

const capital = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const reasons = ['Entered by mistake', 'Duplicate', 'Cancelled'];

function titleFor(operation: Operation, categoryKind?: string, transaction?: Transaction, editing?: boolean, plan?: Plan, goal?: GoalProps) {
  if (operation === 'goal') return goal?.goal ? 'Edit goal' : 'Add goal';
  if (operation === 'allocate') return goal?.direction === 'release' ? `Release from ${goal.goal?.name}` : `Set aside for ${goal?.goal?.name}`;
  if (operation === 'archive_goal') return 'Archive this goal?';
  if (operation === 'budget') return `${plan?.budget ? 'Edit plan' : 'Plan'} for ${plan?.category.name}`;
  if (operation === 'clear_budget') return 'Clear this plan?';
  if (operation === 'refund') return 'Record a refund';
  if (operation === 'reconcile') return 'Reconcile balance';
  if (operation === 'account') return editing ? 'Edit account' : 'Add account';
  if (operation === 'category') return editing ? 'Edit category' : categoryKind ? `New ${categoryKind} category` : 'Add category';
  if (operation === 'void') return 'Remove this transaction?';
  return transaction ? 'Edit transaction' : 'Add transaction';
}

// Called only after the server confirmed persistence (status "saved").
function announce(operation: Operation, data: FormData, editing: boolean, again: () => void, before?: Account | Category | Goal) {
  const amount = parseAmount(normalizeAmountInput(String(data.get('amount') ?? '')));
  const record = operation === 'account' ? 'Account' : 'Category';
  const archived = data.get('archived') === 'true';
  const visible = data.get('visible_to_partner');
  const plan = normalizeAmountInput(String(data.get('amount') ?? ''));
  if (operation === 'budget' || operation === 'clear_budget') {
    toast.success(operation === 'budget' ? (editing ? 'Plan updated' : 'Plan saved') : 'Plan cleared',
      { description: operation === 'budget' ? formatIDR(plan) : 'The category is unset again, not Rp0.' });
    return;
  }
  if (operation === 'goal') { toast.success(!before ? 'Goal added' : archived !== before.archived ? 'Goal restored' : 'Goal updated'); return; }
  if (operation === 'allocate') { toast.success(data.get('direction') === 'release' ? 'Released' : 'Set aside', { description: `${formatIDR(amount ?? '0')}. Not spending; no money moved.` }); return; }
  if (operation === 'archive_goal') { toast.success('Goal archived', { description: 'Its reservations were released. History stays.' }); return; }
  if (operation === 'refund') { toast.success('Refund saved', { description: `${formatIDR(amount ?? '0')} lowers net spending. It isn’t income.` }); return; }
  if (operation === 'reconcile') {
    const difference = BigInt(normalizeAmountInput(String(data.get('actual_balance')))) - BigInt(String(data.get('expected_balance')));
    toast.success('Balance reconciled', { description: `Correction ${difference > 0n ? '+' : ''}${formatIDR(difference.toString())}. Not income or spending.` });
    return;
  }
  const title = operation === 'void' ? 'Transaction removed'
    : operation === 'account' || operation === 'category' ? (!before ? `${record} added` : archived !== before.archived ? `${record} ${archived ? 'archived' : 'restored'}`
      : 'visible' in before && visible !== null && String(before.visible) !== visible ? (visible === 'true' ? 'Your partner can see this account' : 'This account is private again')
      : `${record} updated`)
    : editing ? 'Transaction updated' : `${capital(String(data.get('kind') || 'expense'))} saved`;
  toast.success(title, {
    description: operation === 'transaction' && amount ? formatIDR(amount) : operation === 'void' ? 'It stays in your history.' : undefined,
    action: operation === 'transaction' && !editing ? { label: 'Add another', onClick: again } : undefined,
  });
}

export function FinancialDialog(props: Props & CategoryCreation & GoalProps & {
  operation: Operation; transaction?: Transaction; account?: Account; category?: Category; plan?: Plan; label?: string; className?: string; children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [mode, setMode] = useState<Operation>(props.operation);
  const operation = open ? mode : props.operation;
  const title = titleFor(operation, props.categoryKind, props.transaction, !!(props.account ?? props.category), props.plan, props);
  const close = () => { setOpen(false); setMode(props.operation); };
  const primary = props.operation === 'transaction' && !props.transaction;
  // C3/C5: a refund against this expense, or a reconcile of this account, opens in the same dialog.
  const alternate = operation === 'transaction' && props.transaction?.kind === 'expense' ? { mode: 'refund' as const, label: 'Record refund', icon: Undo2 }
    : operation === 'account' && props.account && !props.account.archived ? { mode: 'reconcile' as const, label: 'Reconcile', icon: Scale } : undefined;
  return <Dialog open={open} onOpenChange={value => { if (locked) return; if (value) { toast.dismiss(); setOpen(true); } else close(); }}>
    <DialogTrigger asChild>{props.children
      ? <button type="button" className={props.className ?? 'ledger-row'} aria-label={props.label}>{props.children}</button>
      : <Button type="button" disabled={props.disabled} className={props.className} variant={primary ? 'default' : 'outline'}>
        {props.operation !== 'void' && props.operation !== 'allocate' && !props.plan?.budget && <Plus size={16} aria-hidden="true" />}{props.label ?? title}</Button>}
    </DialogTrigger>
    {open && <FinancialEditor key={operation} {...props} operation={operation} title={title} setLocked={setLocked} close={close} reopen={() => setOpen(true)}
      onRemove={props.transaction && operation === 'transaction' ? () => setMode('void') : props.plan?.budget && operation === 'budget' ? () => setMode('clear_budget')
        : props.goal && !props.goal.archived && operation === 'goal' ? () => setMode('archive_goal') : undefined}
      onAlternate={alternate && { ...alternate, open: () => setMode(alternate.mode) }} />}
  </Dialog>;
}

function FinancialEditor({ workspace, workspaceName, actor, today, accounts, categories, colors, operation, transaction: initialTransaction, account, category, plan, goal, direction, title, setLocked, close, reopen, onRemove, onAlternate, categoryKind, onCategoryCreated }: Props & CategoryCreation & GoalProps & {
  operation: Operation; transaction?: Transaction; account?: Account; category?: Category; plan?: Plan; title: string; setLocked: (value: boolean) => void; close: () => void; reopen: () => void; onRemove?: () => void;
  onAlternate?: { label: string; icon: LucideIcon; open: () => void };
}) {
  const prefix = useId();
  // Keep the draft's original revision even if another save refreshes this page.
  const [t] = useState(initialTransaction);
  const record = account ?? category;
  // A refund or reconcile correction is a new record, never the row it started from.
  const fresh = operation === 'refund' || operation === 'reconcile';
  const [keys, setKeys] = useState(() => ({ op: crypto.randomUUID(), id: (!fresh && (t?.id ?? record?.id ?? plan?.budget?.id ?? goal?.id)) || crypto.randomUUID(),
    parts: Array.from({ length: maxSplitParts }, () => crypto.randomUUID()) }));
  // 0 = one account; 2–5 = income split into that many parts (SV10).
  const [splitRows, setSplitRows] = useState(0);
  const [draft, setDraft] = useState<Record<string, string>>(() => ({
    name: record?.name ?? goal?.name ?? '', target_amount: goal?.target ?? '', deadline: goal?.deadline ?? '', direction: direction ?? 'reserve', kind: record?.kind ?? (operation === 'account' ? 'cash' : operation === 'category' ? categoryKind ?? 'expense' : t?.kind ?? 'expense'),
    opening_balance: account?.openingBalance ?? '0', opening_date: account?.openingDate ?? today, visible: String(account?.visible ?? false),
    archived: String(record?.archived ?? goal?.archived ?? false),
    amount: fresh || operation === 'allocate' ? '' : t?.amount ?? plan?.budget?.amount ?? '', economic_date: fresh ? today : t?.economicDate ?? today, actual_balance: '', account_id: t?.accountId ?? (operation === 'allocate' && direction === 'release' ? goal?.pools[0]?.accountId : undefined) ?? accounts.find(a => !a.archived)?.id ?? '',
    destination_account_id: t?.destinationAccountId ?? '', category_id: t?.categoryId ?? '', description: fresh ? '' : t?.description ?? '', reason: '',
  }));
  // C3: what is left to refund, read fresh; the server enforces the same cap at save.
  const [room, setRoom] = useState<Awaited<ReturnType<typeof readRefundable>> | null>(null);
  useEffect(() => {
    if (operation !== 'refund' || !t) return;
    let live = true;
    readRefundable(workspace, t.id).then(r => { if (live) setRoom(r); }, () => { if (live) setRoom({ ok: false, message: 'This couldn’t be loaded. Close and try again.' }); });
    return () => { live = false; };
  }, [operation, t, workspace]);
  const yesterday = previousDate(today);
  const [picking, setPicking] = useState(draft.economic_date !== today && draft.economic_date !== yesterday);
  const selection = useRef<{ input: HTMLInputElement; position: number } | null>(null);
  useLayoutEffect(() => {
    const caret = selection.current;
    selection.current = null;
    if (caret && document.activeElement === caret.input) caret.input.setSelectionRange(caret.position, caret.position);
  }, [draft]);
  const frozen = useRef<FormData | null>(null);
  const [state, action, pending] = useActionState(async (previous: SaveState, data: FormData): Promise<SaveState> => {
    const command = previous.status === 'uncertain' && frozen.current ? frozen.current : data;
    frozen.current = command;
    setLocked(true);
    let result: SaveState;
    try { result = await saveFinancial(previous, command); }
    catch { result = { status: 'uncertain', message: 'We couldn’t confirm the save. Try again before changing anything or leaving; it won’t be recorded twice.' }; }
    setLocked(result.status === 'uncertain');
    if (result.status === 'invalid') setKeys(current => ({ ...current, op: crypto.randomUUID() }));
    if (result.status === 'saved') {
      if (operation === 'category' && command.get('kind') === categoryKind) onCategoryCreated?.(keys.id);
      close();
      announce(operation, command, !!(t ?? plan?.budget), reopen, record ?? goal);
    }
    return result;
  }, { status: 'idle', message: '' });
  const disabled = pending || state.status === 'uncertain';
  const locked = disabled || state.status === 'conflict';
  useEffect(() => {
    if (!disabled) return;
    const leaving = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const navigate = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && (target.closest('a[href]') || (event.type === 'submit' && !target.closest('[role="dialog"], [data-session-action]')))) event.preventDefault();
    };
    window.addEventListener('beforeunload', leaving);
    document.addEventListener('click', navigate, true); document.addEventListener('submit', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', leaving);
      document.removeEventListener('click', navigate, true); document.removeEventListener('submit', navigate, true);
    };
  }, [disabled]);
  const update = (key: string, value: string) => setDraft(current => ({ ...current, [key]: value,
    ...(key === 'kind' && operation === 'transaction' ? { category_id: '' } : {}) }));
  const error = (key: string) => state.errors?.[key] && <p id={`${prefix}-${key}-error`} className="field-error">{state.errors[key]}</p>;
  const described = (key: string, hint?: boolean) => [hint && `${prefix}-${key}-hint`, state.errors?.[key] && `${prefix}-${key}-error`].filter(Boolean).join(' ') || undefined;
  const isAmount = (key: string) => key === 'amount' || key === 'opening_balance' || key === 'target_amount' || key === 'actual_balance' || key.startsWith('split_amount_');
  const field = (key: string, label: string, { type = 'text', hint, className }: { type?: string; hint?: string; className?: string } = {}) => <div className={`grid gap-2 ${className ?? ''}`} key={key}>
    <Label htmlFor={`${prefix}-${key}`}>{label}</Label>
    <Input id={`${prefix}-${key}`} name={key} type={type} value={isAmount(key) ? formatAmountInput(draft[key] ?? '') : draft[key] ?? ''} onChange={e => {
      const input = e.currentTarget;
      if (!isAmount(key)) { update(key, input.value); return; }
      const digits = (input.value.slice(0, input.selectionStart ?? input.value.length).match(/\d/g) ?? []).length;
      const raw = editAmountInput(input.value, (e.nativeEvent as InputEvent).inputType, formatAmountInput(draft[key] ?? ''));
      // Restore before the next keystroke; animation frames can apply an obsolete caret.
      selection.current = { input, position: amountCaret(formatAmountInput(raw), digits) };
      update(key, raw);
    }} autoFocus={key === 'amount' || key === 'actual_balance'} className={key === 'amount' || key === 'actual_balance' ? 'amount-hero' : isAmount(key) ? 'tabular' : undefined}
      max={type === 'date' && key !== 'deadline' ? today : undefined} maxLength={key === 'description' || key === 'reason' ? 2000 : key === 'name' ? 100 : undefined}
      inputMode={key === 'amount' ? 'numeric' : undefined} placeholder={key === 'amount' ? 'Rp0' : undefined} autoComplete="off"
      aria-invalid={!!state.errors?.[key]} aria-describedby={described(key, !!hint)} />
    {hint && <p id={`${prefix}-${key}-hint`} className="form-hint">{hint}</p>}
    {error(key)}
  </div>;
  const chips = (key: string, legend: string, options: Option[], empty?: ReactNode, extra?: ReactNode) => <fieldset className="chip-field" key={key} aria-describedby={described(key)}>
    <legend>{legend}</legend>
    {options.length > 0 || extra ? <div className="chips">{options.map(({ id, name, disabled: off, icon: Icon, color }) => <label key={id} className="chip" style={color ? { '--cat': color } as CSSProperties : undefined}>
      <input type="radio" name={key} value={id} checked={draft[key] === id} disabled={off} onChange={() => update(key, id)} />
      {Icon && <Icon size={16} aria-hidden="true" />}{name}</label>)}{extra}</div> : null}
    {empty}{error(key)}
  </fieldset>;
  const accountChoice = (key: string, legend: string, exclude?: string) => {
    const options: Option[] = accounts.filter(a => !a.archived || a.id === draft[key])
      .map(a => ({ id: a.id, name: a.name, disabled: a.archived || a.id === exclude, icon: accountIcon(a.name) }));
    if (options.length <= 4) return chips(key, legend, options);
    return <div className="grid gap-2" key={key}><Label htmlFor={`${prefix}-${key}`}>{legend}</Label>
      <Select name={key} value={draft[key]} onValueChange={value => update(key, value)} disabled={disabled}>
        <SelectTrigger id={`${prefix}-${key}`} className="w-full" aria-invalid={!!state.errors?.[key]} aria-describedby={described(key)}><SelectValue placeholder="Choose an account" /></SelectTrigger>
        <SelectContent>{options.map(o => <SelectItem value={o.id} key={o.id} disabled={o.disabled}>{o.name}</SelectItem>)}</SelectContent>
      </Select>{error(key)}</div>;
  };
  const date = () => <div className="chip-field" role="group" aria-labelledby={`${prefix}-date-label`} aria-describedby={described('economic_date')} key="economic_date">
    <p id={`${prefix}-date-label`} className="field-label">Date</p>
    <div className="chips">
      <button type="button" className="chip" aria-pressed={!picking && draft.economic_date === today} onClick={() => { setPicking(false); update('economic_date', today); }}>Today</button>
      <button type="button" className="chip" aria-pressed={!picking && draft.economic_date === yesterday} onClick={() => { setPicking(false); update('economic_date', yesterday); }}>Yesterday</button>
      <button type="button" className="chip" aria-pressed={picking} onClick={() => setPicking(true)}><CalendarDays size={16} aria-hidden="true" />{picking ? dayLabel(draft.economic_date) : 'Other date'}</button>
    </div>
    {picking && <><Label htmlFor={`${prefix}-economic_date`} className="sr-only">Choose date</Label>
      <Input id={`${prefix}-economic_date`} type="date" max={today} value={draft.economic_date} onChange={e => update('economic_date', e.currentTarget.value)} aria-invalid={!!state.errors?.economic_date} /></>}
    <input type="hidden" name="economic_date" value={draft.economic_date} />
    {error('economic_date')}
  </div>;
  const categoryName = (id: string | null | undefined) => categories.find(c => c.id === id)?.name;
  const visibility = () => <div className="grid gap-2" key="visible">
    <label className="visibility-toggle"><input type="checkbox" role="switch" checked={draft.visible === 'true'}
      onChange={e => update('visible', String(e.currentTarget.checked))} aria-describedby={`${prefix}-visible-hint`} />Show to partner</label>
    <p id={`${prefix}-visible-hint`} className="form-hint">Your partner then sees this account’s name, type, opening and current balance, and every transaction in it:
      amount, date, category and notes. Money moved in from a private account shows only as a top-up. Turning this off hides the account’s whole history again. Your other accounts stay private.</p>
    {error('visible_to_partner')}
  </div>;
  // C9/D5: archived records leave pickers but stay in history; an account must hold exactly Rp0 (also checked on the server).
  const archive = (blocked: string | null) => <div className="grid gap-2" key="archived">
    <input type="hidden" name="archived" value={draft.archived} />
    <label className="visibility-toggle"><input type="checkbox" role="switch" checked={draft.archived === 'true'} disabled={!!blocked && draft.archived !== 'true'}
      onChange={e => update('archived', String(e.currentTarget.checked))} aria-describedby={`${prefix}-archived-hint`} />Archive this {operation}</label>
    <p id={`${prefix}-archived-hint`} className="form-hint">{blocked ?? (operation === 'account'
      ? 'It leaves the account pickers but keeps its history and still counts in closing cash. You can restore it any time.'
      : operation === 'goal' ? 'Turn this off to restore it. Restoring doesn’t set money aside again.'
      : 'It leaves the category pickers but keeps its history and report rows. You can restore it any time.')}</p>
    {error('archived')}
  </div>;
  const active = accounts.filter(a => !a.archived);
  const splitting = operation === 'transaction' && !t && draft.kind === 'income' && splitRows >= 2;
  const rows = Array.from({ length: splitting ? splitRows : 0 }, (_, i) => i);
  const startSplit = () => { setSplitRows(2); setDraft(current => ({ ...current, split_account_0: current.account_id, split_amount_0: '', split_amount_1: '',
    split_account_1: active.find(a => a.id !== current.account_id)?.id ?? '' })); };
  const removePart = (index: number) => {
    setDraft(current => {
      const next = { ...current };
      for (let i = index; i < splitRows - 1; i++) { next[`split_account_${i}`] = current[`split_account_${i + 1}`] ?? ''; next[`split_amount_${i}`] = current[`split_amount_${i + 1}`] ?? ''; }
      next[`split_account_${splitRows - 1}`] = ''; next[`split_amount_${splitRows - 1}`] = '';
      return next;
    });
    setSplitRows(n => n - 1);
  };
  const exact = (value?: string) => parseAmount(normalizeAmountInput(value ?? ''));
  const total = exact(draft.amount);
  const partAmounts = rows.map(i => exact(draft[`split_amount_${i}`]));
  const remainder = total && partAmounts.every(Boolean) ? partAmounts.reduce((sum, a) => sum - BigInt(a!), BigInt(total)) : null;
  const chosen = rows.map(i => draft[`split_account_${i}`]).filter(Boolean);
  const splitReady = remainder === 0n && chosen.length === rows.length && new Set(chosen).size === chosen.length;
  const splitPart = (i: number) => <div className="split-row" key={`part-${i}`}>
    <input type="hidden" name={`split_id_${i}`} value={keys.parts[i]} />
    <div className="grid gap-2"><Label htmlFor={`${prefix}-split_account_${i}`}>Account {i + 1}</Label>
      <Select name={`split_account_${i}`} value={draft[`split_account_${i}`] ?? ''} onValueChange={value => update(`split_account_${i}`, value)} disabled={disabled}>
        <SelectTrigger id={`${prefix}-split_account_${i}`} className="w-full" aria-invalid={!!state.errors?.[`split_account_${i}`]}><SelectValue placeholder="Choose an account" /></SelectTrigger>
        <SelectContent>{active.map(a => <SelectItem value={a.id} key={a.id} disabled={rows.some(j => j !== i && draft[`split_account_${j}`] === a.id)}>{a.name}</SelectItem>)}</SelectContent>
      </Select>{error(`split_account_${i}`)}</div>
    {field(`split_amount_${i}`, `Amount ${i + 1}`)}
    {splitRows > 2 && <Button type="button" variant="ghost" size="icon" aria-label={`Remove account ${i + 1}`} onClick={() => removePart(i)}><X size={16} aria-hidden="true" /></Button>}
  </div>;
  const actual = operation === 'reconcile' ? (() => { const v = normalizeAmountInput(draft.actual_balance); return /^-?(0|[1-9][0-9]*)$/.test(v) ? BigInt(v) : null; })() : null;
  const difference = actual !== null && account ? actual - BigInt(account.balance) : null;
  const blocked = operation === 'refund' ? !room?.ok || room.data.remaining === '0' : operation === 'reconcile' ? !difference : false;
  const body = state.status === 'denied' ? <div role="alert" className="grid gap-4"><p>{state.message}</p><a href="/workspaces" className="text-link">Back to your workspaces</a></div>
    : <form action={action} className="grid gap-5" noValidate>
    <input type="hidden" name="workspace" value={workspace} /><input type="hidden" name="actor" value={actor} />
    <input type="hidden" name="operation" value={splitting ? 'split_income' : operation} /><input type="hidden" name="op" value={keys.op} />
    <input type="hidden" name="id" value={keys.id} /><input type="hidden" name="version" value={t?.version ?? record?.version ?? plan?.budget?.version ?? goal?.version ?? 0} />
    {(operation === 'account' || operation === 'category' || operation === 'goal') && !record && !goal && <input type="hidden" name="archived" value="false" />}
    {t?.paidBy && <input type="hidden" name="paid_by" value={t.paidBy} />}
    <fieldset disabled={locked} className="grid min-w-0 gap-5">
      {operation === 'account' && <>{field('name', 'Account name')}
        {chips('kind', 'Type', ['cash', 'bank', 'e-wallet', 'savings'].map(id => ({ id, name: id === 'e-wallet' ? 'E-wallet' : capital(id), icon: accountKindIcons[id] })))}
        {account ? <>{(['opening_date', 'opening_balance'] as const).map(key => <input key={key} type="hidden" name={key} value={draft[key]} />)}
          <p className="form-hint">Balance today {formatIDR(account.balance)}. Opened {dayLabel(account.openingDate)} with {formatIDR(account.openingBalance)}; the opening stays as recorded.</p></>
          : <><div className="live-form-grid">{field('opening_date', 'Opening date', { type: 'date' })}
            {field('opening_balance', 'Opening balance', { hint: 'Can be zero or negative. Not counted as income.' })}</div>
          <p className="form-hint">The opening date and balance can’t be changed once the account is used.</p></>}
        {/* Omitted keeps the stored flag (and works before migration 005); send it only when on or changed. */}
        {(draft.visible === 'true' || draft.visible !== String(account?.visible ?? false)) && <input type="hidden" name="visible_to_partner" value={draft.visible} />}
        {visibility()}</>}
      {operation === 'category' && <>{field('name', 'Category name')}
        {category ? <input type="hidden" name="kind" value={draft.kind} /> : chips('kind', 'Type', [{ id: 'expense', name: 'Expense' }, { id: 'income', name: 'Income' }])}
        {category && archive(null)}</>}
      {operation === 'transaction' && <>
        <input type="hidden" name="kind" value={draft.kind} />
        <div className="type-segments" role="group" aria-label="Transaction type">{['expense', 'income', 'transfer'].map(kind => <Button key={kind} type="button" variant="ghost" aria-pressed={draft.kind === kind} disabled={!!t || disabled} onClick={() => update('kind', kind)}>{capital(kind)}</Button>)}</div>
        {t && <p className="form-hint">To change the type, remove this transaction and add it again.</p>}
        {field('amount', 'Amount', { className: 'amount-field' })}
        {draft.kind === 'transfer' ? <>{accountChoice('account_id', 'From')}{accountChoice('destination_account_id', 'To', draft.account_id)}
          <p className="form-hint">Moves money between your accounts. It isn’t income or spending.</p></>
          : <>{chips('category_id', 'Category', categories.filter(c => c.kind === draft.kind && (!c.archived || c.id === draft.category_id))
            .map(c => ({ id: c.id, name: c.name, disabled: c.archived, icon: categoryIcon(c.name, draft.kind), color: colors?.[c.id] })),
          !categories.some(c => c.kind === draft.kind && !c.archived) ? <p role="status" className="form-hint">No {draft.kind} categories yet. Add one to continue.</p>
            : draft.kind === 'expense' ? <p className="form-hint">Skip it and the expense goes to Uncategorized.</p> : null,
          <FinancialDialog workspace={workspace} workspaceName={workspaceName} actor={actor} today={today} accounts={accounts} categories={categories} operation="category" categoryKind={draft.kind === 'income' ? 'income' : 'expense'}
            className="chip-add" disabled={locked} onCategoryCreated={id => update('category_id', id)} />)}
            {splitting ? <fieldset className="chip-field" aria-describedby={described('split')}><legend>Split across accounts</legend>
              {rows.map(splitPart)}
              <p role="status" className="form-hint split-remainder">{remainder === null ? 'Enter the total and every part.' : remainder === 0n ? 'The parts match the total.'
                : remainder > 0n ? `${formatIDR(remainder.toString())} left to assign` : `${formatIDR((-remainder).toString())} over the total`}</p>
              {error('split')}
              <div className="flex flex-wrap gap-2">{splitRows < maxSplitParts && splitRows < active.length && <Button type="button" variant="outline" onClick={() => setSplitRows(n => n + 1)}><Plus size={16} aria-hidden="true" />Add account</Button>}
                <Button type="button" variant="ghost" onClick={() => setSplitRows(0)}>Use one account</Button></div>
            </fieldset> : <>{accountChoice('account_id', 'Account')}
              {draft.kind === 'income' && !t && active.length >= 2 && <Button type="button" variant="outline" className="justify-self-start" onClick={startSplit}><Split size={16} aria-hidden="true" />Split across accounts</Button>}</>}</>}
        {date()}
        {field('description', 'Notes (optional)')}
      </>}
      {operation === 'budget' && plan && <><input type="hidden" name="category_id" value={plan.category.id} /><input type="hidden" name="month" value={plan.month} />
        {field('amount', 'Monthly plan', { className: 'amount-field', hint: 'Rp0 is a real plan. To have no plan, clear it instead.' })}
        {error('month')}{error('category_id')}</>}
      {operation === 'clear_budget' && plan?.budget && <p>{plan.category.name} goes back to no plan for {monthLabel(plan.month.slice(0, 7))}. It was {formatIDR(plan.budget.amount)}. Its spending stays.</p>}
      {operation === 'goal' && <>{field('name', 'Goal name')}
        {field('target_amount', 'Target', { hint: 'Progress is what you set aside in your accounts. It can go over the target.' })}
        {field('deadline', 'Deadline (optional)', { type: 'date', hint: 'Nothing happens when it passes; no money moves.' })}
        {goal && (goal.archived ? archive(null) : <input type="hidden" name="archived" value="false" />)}</>}
      {operation === 'allocate' && goal && (() => {
        // R31: reserve from active accounts up to their unreserved balance; release only from this goal's own pools (archived accounts too).
        const options: Option[] = draft.direction === 'release'
          ? goal.pools.map(p => { const a = accounts.find(x => x.id === p.accountId); return { id: p.accountId, name: `${a?.name ?? 'Account'} · ${formatIDR(p.reserved)} set aside`, icon: accountIcon(a?.name ?? '') }; })
          : active.map(a => { const free = BigInt(a.balance) - BigInt(a.reserved); return { id: a.id, name: `${a.name} · ${formatIDR((free > 0n ? free : 0n).toString())} free`, icon: accountIcon(a.name), disabled: free <= 0n }; });
        return <><input type="hidden" name="goal" value={goal.id} /><input type="hidden" name="direction" value={draft.direction} />
          {field('amount', draft.direction === 'release' ? 'Amount to release' : 'Amount to set aside', { className: 'amount-field' })}
          {chips('account_id', draft.direction === 'release' ? 'From account' : 'In account', options,
            !options.length ? <p role="status" className="form-hint">{draft.direction === 'release' ? 'Nothing is set aside for this goal.' : 'Add an active account first.'}</p> : null)}
          <p className="form-hint">The money stays in the account and still counts in its balance. It isn’t spending and no transaction is recorded.</p>
          {error('goal')}{error('direction')}</>;
      })()}
      {operation === 'archive_goal' && goal && <p>{goal.name} leaves your active goals. {BigInt(goal.reserved) > 0n
        ? `The ${formatIDR(goal.reserved)} set aside for it is released in the same step, so it becomes free money in ${goal.pools.length === 1 ? 'its account' : 'its accounts'} again.`
        : 'Nothing is set aside for it.'} Its history stays, and you can restore it later.</p>}
      {operation === 'refund' && t && <><input type="hidden" name="original_expense_id" value={t.id} />
        <p role="status" className="form-hint">{!room ? 'Checking what’s left to refund…' : !room.ok ? room.message : room.data.remaining === '0'
          ? `Nothing left to refund. ${formatIDR(room.data.refunded)} of ${formatIDR(room.data.amount)} is already refunded.`
          : `Up to ${formatIDR(room.data.remaining)} left to refund (${formatIDR(room.data.refunded)} of ${formatIDR(room.data.amount)} refunded so far).`}</p>
        {field('amount', 'Refund amount', { className: 'amount-field' })}
        {accountChoice('account_id', 'Back into account')}
        {date()}
        <p className="form-hint">Dated on or after {dayLabel(t.economicDate)}, the expense date.</p>
        {field('description', 'Notes (optional)')}{error('original_expense_id')}</>}
      {operation === 'reconcile' && account && <><input type="hidden" name="account_id" value={account.id} /><input type="hidden" name="expected_balance" value={account.balance} />
        <p className="form-hint">Recorded balance today {formatIDR(account.balance)}.</p>
        {field('actual_balance', 'Real balance', { hint: 'What your bank or wallet shows now. Can be zero or negative.' })}
        <p role="status" className="form-hint tabular">{difference === null ? 'Enter the real balance to see the difference.' : difference === 0n ? 'It matches the recorded balance. Nothing to record.'
          : `Difference ${difference > 0n ? '+' : ''}${formatIDR(difference.toString())}. Recorded as a correction dated today, so the balance becomes ${formatIDR(actual!.toString())}.`}</p>
        {field('reason', 'Reason', { hint: 'For example: bank fee, interest, or a missed entry.' })}{error('version')}</>}
      {operation === 'void' && t && <>{(() => {
        const Icon = categoryIcon(categoryName(t.categoryId), t.kind);
        return <div className="void-summary"><span className="entry-icon"><Icon size={18} aria-hidden="true" /></span>
          <span className="entry-main"><span className="entry-title">{t.description || categoryName(t.categoryId) || capital(t.kind)}</span><span className="entry-meta">{dayLabel(t.economicDate)} · {capital(t.kind)}</span></span>
          <span className="entry-amount">{formatIDR(t.amount)}</span></div>;
      })()}
        <div className="chip-field" role="group" aria-label="Common reasons"><div className="chips">{reasons.map(reason => <button key={reason} type="button" className="chip" aria-pressed={draft.reason === reason} onClick={() => update('reason', reason)}>{reason}</button>)}</div></div>
        {field('reason', 'Reason')}</>}
    </fieldset>
    {/* Rare actions stay one tap away; an archived account opens here because restoring it is the likely reason to come. */}
    {(account || t) && operation !== 'refund' && operation !== 'reconcile' && <details className="more" open={!!account?.archived || !!state.errors?.archived}>
      <summary>More<ChevronDown size={16} aria-hidden="true" /></summary><div className="grid gap-4">
      {onAlternate && !locked && <Button type="button" variant="outline" className="justify-self-start" onClick={onAlternate.open}><onAlternate.icon size={16} aria-hidden="true" />{onAlternate.label}</Button>}
      {account && <fieldset disabled={locked} className="min-w-0">{archive(archiveRefusal(account.id, [account]))}</fieldset>}
      {t && <RecordHistory workspace={workspace} item={t.id} />}</div></details>}
    {onRemove && !locked && <div className="form-more">
      <Button type="button" variant="ghost" className="remove-link" onClick={onRemove}>{operation === 'goal' ? <Archive size={16} aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />}{operation === 'budget' ? 'Clear plan' : operation === 'goal' ? 'Archive goal' : 'Remove this transaction'}</Button></div>}
    <p role={state.status === 'idle' ? 'status' : 'alert'} aria-live="polite" className="form-status">{state.message}</p>
    <div className="live-form-actions">{state.status === 'conflict' ? <a className="text-link" href={window.location.href}>Reload and compare</a>
      : <Button disabled={pending || (splitting && !splitReady) || (blocked && state.status !== 'uncertain')} type="submit" variant={operation === 'void' || operation === 'clear_budget' || operation === 'archive_goal' ? 'destructive' : 'default'}>{pending ? 'Saving…' : state.status === 'uncertain' ? 'Try saving again' : operation === 'void' ? 'Remove transaction' : operation === 'clear_budget' ? 'Clear plan' : operation === 'archive_goal' ? 'Archive goal' : operation === 'allocate' ? (draft.direction === 'release' ? 'Release' : 'Set aside') : operation === 'refund' ? 'Save refund' : operation === 'reconcile' ? 'Record correction' : 'Save'}</Button>}
      {!disabled && <Button type="button" variant="outline" onClick={close}>Cancel</Button>}</div>
  </form>;
  const where = workspaceName ?? 'this workspace';
  return <DialogContent showCloseButton={!disabled} className="transaction-dialog live-financial-dialog max-md:translate-x-0 max-md:translate-y-0">
    <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>
      {operation === 'void' ? 'It stops counting toward balances and reports, and stays in your history. A transfer is undone on both accounts. Remove any refunds for it first.'
        : operation === 'account' ? (account ? 'Rename it, change its type, partner visibility or archive it.' : `Add a place where money lives in ${where}.`)
        : operation === 'category' ? (category ? `A ${category.kind} category. Renaming keeps its history.` : `Group spending or income in ${where}.`)
        : operation === 'budget' ? `${monthLabel((plan?.month ?? '').slice(0, 7))}. Remaining is this plan minus net spending, not guaranteed cash.`
        : operation === 'clear_budget' ? 'Unset is different from a Rp0 plan.'
        : operation === 'refund' ? 'Money back for this expense. It lowers net spending in the month you get it and isn’t income.'
        : operation === 'reconcile' ? 'Match the recorded balance to your bank. The difference is a correction, not income or spending.'
        : operation === 'goal' ? 'A target to set money aside for. Setting aside earmarks money in an account; it isn’t spending.'
        : operation === 'allocate' ? (draft.direction === 'release' ? 'Make money set aside for this goal free again.' : 'Earmark money already in an account for this goal.')
        : operation === 'archive_goal' ? 'Archiving releases what is set aside for it in one step.' : `Recorded in ${where}.`}
    </DialogDescription></DialogHeader>{body}
  </DialogContent>;
}

type HistoryLine = ReturnType<typeof describeHistory>[number];

/** D11: who changed this transaction, when (Jakarta) and what; oldest first, 50 at a time. */
function RecordHistory({ workspace, item }: { workspace: string; item: string }) {
  const [history, setHistory] = useState<{ lines: HistoryLine[]; next: string | null; status: 'idle' | 'loading' | 'ready' | 'failed' }>({ lines: [], next: '0', status: 'idle' });
  const load = async () => {
    setHistory(h => ({ ...h, status: 'loading' }));
    const r = await readTransactionHistory(workspace, item, history.next ?? '0').catch(() => null);
    setHistory(h => r?.ok ? { lines: [...h.lines, ...r.data.lines], next: r.data.next, status: 'ready' } : { ...h, status: 'failed' });
  };
  const heading = useId();
  return <section className="record-history" aria-labelledby={heading}>
    <h3 id={heading} className="field-label">History</h3>
    {history.lines.length > 0 && <ol>{history.lines.map(line => <li key={line.id}>
      <p className="entry-meta"><strong>{line.who}</strong> · {line.when}</p>
      <ul>{line.changes.map((change, i) => <li key={i}>{change}</li>)}</ul></li>)}</ol>}
    <p role="status" className="form-hint">{history.status === 'loading' ? 'Loading history…' : history.status === 'failed' ? 'History couldn’t be loaded.'
      : history.status === 'ready' && !history.lines.length ? 'No history recorded.' : ''}</p>
    {history.status !== 'loading' && (history.status !== 'ready' || history.next) && <Button type="button" variant="outline" className="justify-self-start" onClick={load}>
      <History size={16} aria-hidden="true" />{history.status === 'idle' ? 'Show history' : history.status === 'failed' ? 'Try again' : 'Show more'}</Button>}
  </section>;
}
