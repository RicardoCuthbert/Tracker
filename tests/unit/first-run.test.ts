import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstRunSteps, missingStarters, starterCategories } from '../../src/features/workspaces/first-run.ts';

test('a new workspace starts with all three steps open; each step ticks on its own and the checklist goes when all are done', () => {
  const uncategorized = { system: true };
  assert.deepEqual(firstRunSteps([], [uncategorized], false), { account: false, categories: false, expense: false, show: true });
  const account = { balance: '500000', openingBalance: '500000' };
  assert.deepEqual(firstRunSteps([account], [uncategorized], false), { account: true, categories: false, expense: false, show: true });
  assert.deepEqual(firstRunSteps([account], [uncategorized, { system: false }], false), { account: true, categories: true, expense: false, show: true });
  assert.equal(firstRunSteps([account], [uncategorized, { system: false }], true).show, false);
  assert.equal(firstRunSteps([{ ...account, balance: '475000' }], [uncategorized, { system: false }], false).show, false, 'A recorded entry in another month still counts');
});

test('starter categories skip names that already exist in any case, archived included, so retries never duplicate', () => {
  assert.equal(missingStarters([]).length, starterCategories.length);
  assert.deepEqual(missingStarters([{ name: ' food ' }, { name: 'SALARY' }]).map(s => s.name), ['Transport', 'Shopping', 'Bills', 'Health']);
  assert.deepEqual(missingStarters(starterCategories.map(s => ({ name: s.name }))), []);
});
