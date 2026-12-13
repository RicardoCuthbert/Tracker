// Same id-ID format as formatIDR: "Rp2.600.000", negative "−Rp1.000".
const grouped = /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{0,2}(?:\.\d{3})+)$/;
const canonical = /^[-−]?Rp\d{1,3}(?:\.\d{3})*$|^[-−]?(?:Rp)?$/;

export function normalizeAmountInput(value: string): string {
  const raw = value.trim();
  const parts = /^([-−]?)(?:Rp\s*)?(-?)(\d[\d.,]*)$/.exec(raw);
  if (!parts || (parts[1] && parts[2]) || !grouped.test(parts[3])) return raw;
  return `${parts[1] || parts[2] ? '-' : ''}${parts[3].replace(/[.,]/g, '').replace(/^0+(?=\d)/, '')}`;
}

export function formatAmountInput(value: string): string {
  const raw = normalizeAmountInput(value);
  if (!/^-?\d+$/.test(raw)) return value;
  const digits = raw.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${raw.startsWith('-') ? '−' : ''}Rp${digits}`;
}

/** `previous` is the formatted value before this edit. */
export function editAmountInput(value: string, inputType?: string, previous = ''): string {
  const editing = inputType === 'insertText' || inputType?.startsWith('delete');
  if (editing && /^[-−]?Rp\s*-?$/.test(value)) return /[-−]/.test(value) ? '-' : '';
  const dots = (text: string) => text.split('.').length - 1;
  // Only separators the formatter inserted are dropped; a dot the user types must form valid grouping.
  const regroup = editing && canonical.test(previous) && /^[-−]?Rp[\d.]*$/.test(value) && dots(value) <= dots(previous);
  return normalizeAmountInput(regroup ? value.replaceAll('.', '') : value);
}

export function amountCaret(display: string, digits: number): number {
  if (!digits) return Math.min(display.length, display.startsWith('−Rp') ? 3 : display.startsWith('Rp') ? 2 : 0);
  for (let index = 0; index < display.length; index++) {
    if (/\d/.test(display[index]) && --digits === 0) return index + 1;
  }
  return display.length;
}
