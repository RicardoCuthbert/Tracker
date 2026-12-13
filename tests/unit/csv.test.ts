import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportFilename, transactionsCsv } from '../../src/features/transactions/csv.ts';

const base = { voided: false, version: 1, destinationAccountId: null, categoryId: null, paidBy: null, createdAt: '2026-12-01T00:00:00Z', description: '' };
const accounts = [{ id: 'a', name: 'BCA, Tabungan' }, { id: 'b', name: '=HYPERLINK("x")' }];
const categories = [{ id: 'c', name: 'Makan "enak"' }];

test('CSV keeps exact integer rupiah, Jakarta economic dates and one row per transaction, oldest first', () => {
  const csv = transactionsCsv([
    { ...base, id: '1', kind: 'expense', amount: '9007199254740993', economicDate: '2026-12-31', accountId: 'a', categoryId: 'c', description: 'Line one\nline "two"' },
    { ...base, id: '2', kind: 'transfer', amount: '250000', economicDate: '2027-01-01', accountId: 'a', destinationAccountId: 'b' },
    { ...base, id: '3', kind: 'correction', amount: '-12345', economicDate: '2027-01-01', accountId: 'b', voided: true, description: '+62 call bank' },
  ], { accounts, categories });
  assert.ok(csv.startsWith('\uFEFF'), 'BOM so spreadsheet apps read UTF-8');
  const lines = csv.slice(1).split('\r\n');
  assert.equal(lines[0], 'Date,Type,Amount (IDR),Account,To account,Category,Notes,Status');
  assert.equal(lines[1], '2026-12-31,Expense,9007199254740993,"BCA, Tabungan",,"Makan ""enak""","Line one\nline ""two""",Active');
  assert.equal(lines[2], `2027-01-01,Transfer,250000,"BCA, Tabungan","'=HYPERLINK(""x"")",,,Active`);
  assert.equal(lines[3], `2027-01-01,Correction,-12345,"'=HYPERLINK(""x"")",,,'+62 call bank,Removed`);
  assert.equal(lines.at(-1), '', 'ends with a line break');
  assert.doesNotMatch(csv, /\.\d|e\+/, 'no decimals or exponent');
});

test('the filename carries only the export date, never workspace or account names', () => {
  assert.equal(exportFilename('2026-12-13'), 'finance-planner-transactions-2026-12-13.csv');
  assert.throws(() => exportFilename('Ricardo'));
});
