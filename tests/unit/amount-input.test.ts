import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAmountInput, normalizeAmountInput, editAmountInput, amountCaret } from '../../src/features/transactions/amount-input.ts';
import { formatIDR } from '../../src/lib/prototype.ts';

test('input uses the same id-ID format as displayed amounts, without Number conversion', () => {
  for (const [raw, display] of [['', ''], ['2', 'Rp2'], ['2600000', 'Rp2.600.000'], ['0', 'Rp0'],
    ['-1000', '−Rp1.000'], ['9007199254740993', 'Rp9.007.199.254.740.993']]) {
    assert.equal(formatAmountInput(raw), display);
    assert.equal(normalizeAmountInput(display), raw);
    if (raw) assert.equal(formatAmountInput(raw), formatIDR(raw), 'Input and display formats are identical');
  }
  assert.equal(normalizeAmountInput('1.250.000'), '1250000');
  assert.equal(normalizeAmountInput('2,600,000'), '2600000', 'Existing rule: consistent comma grouping is normalized');
  assert.equal(normalizeAmountInput('Rp 2,600,000'), '2600000', 'Legacy display still parses');
  assert.equal(normalizeAmountInput('Rp -1,000'), '-1000');
  assert.equal(normalizeAmountInput('-Rp1.000'), '-1000');
  for (const invalid of ['1.5', '1,5', '2,60', 'Rp2,60', '1e6', 'Rp -', '2,600.000', '1.25.000', '−Rp-1']) {
    assert.equal(normalizeAmountInput(invalid), invalid);
    assert.equal(formatAmountInput(invalid), invalid);
  }
});

test('caret tracks the edited digit rather than jumping to the end', () => {
  assert.equal(amountCaret('Rp2.600.000', 2), 5);
  assert.equal(amountCaret('Rp2.600.000', 7), 11);
  assert.equal(amountCaret('Rp', 0), 2);
  assert.equal(amountCaret('', 0), 0);
});

test('typing regroups separators; typed or pasted malformed amounts stay invalid', () => {
  assert.equal(editAmountInput('Rp2.6000', 'insertText', 'Rp2.600'), '26000');
  assert.equal(editAmountInput('Rp2.60', 'deleteContentBackward', 'Rp2.600'), '260');
  assert.equal(editAmountInput('Rp2600', 'deleteContentBackward', 'Rp2.600'), '2600', 'Deleting a separator keeps the digits');
  assert.equal(editAmountInput('Rp', 'deleteContentBackward', 'Rp2'), '');
  // A dot the user types is a decimal attempt unless it forms valid grouping.
  assert.equal(editAmountInput('Rp2.', 'insertText', 'Rp2'), 'Rp2.');
  assert.equal(editAmountInput('Rp2.6', 'insertText', 'Rp2.'), 'Rp2.6');
  assert.equal(editAmountInput('Rp2.600', 'insertText', 'Rp2.60'), '2600');
  assert.equal(editAmountInput('Rp2,6', 'insertText', 'Rp2'), 'Rp2,6');
  assert.equal(editAmountInput('1,250,000', 'insertFromPaste', ''), '1250000');
  assert.equal(editAmountInput('1.250.000', 'insertFromPaste', ''), '1250000');
  assert.equal(editAmountInput('Rp 2,60', 'insertFromPaste', ''), 'Rp 2,60');
  assert.equal(editAmountInput('1.5', 'insertText', 'Rp0'), '1.5');
  assert.equal(editAmountInput('-', 'insertText', ''), '-');
  assert.equal(editAmountInput('-1', 'insertText', '-'), '-1');
  assert.equal(editAmountInput('−Rp10', 'insertText', '−Rp1'), '-10');
});
