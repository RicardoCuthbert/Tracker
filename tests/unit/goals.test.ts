import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goalStatus, reservationTotals } from '../../src/features/goals/goal-data.ts';

const savings = { id: 'savings', name: 'Savings', shortfall: '0', balance: '200000', reserved: '100000' };
const cash = { id: 'cash', name: 'Cash', shortfall: '0', balance: '2560000', reserved: '0' };
const goal = { id: 'g', name: 'Emergency', target: '1000000', deadline: null, archived: false, version: 1, reserved: '100000', pools: [{ accountId: 'savings', reserved: '100000' }] };

test('DOMAIN_RULES fixture: Rp100.000 reserved leaves cash Rp2.760.000 and unreserved Rp2.660.000', () => {
  assert.deepEqual(reservationTotals([cash, savings]), { cash: '2760000', reserved: '100000', unreserved: '2660000' });
  assert.deepEqual(goalStatus(goal, [cash, savings]), { percent: 10, bar: 10, reached: false, left: '900000', shortAccounts: [] });
});

test('progress can exceed 100% after a target cut; the bar caps; a shortfall names the account, not a guessed goal', () => {
  const over = goalStatus({ ...goal, target: '80000' }, [cash, savings]);
  assert.deepEqual([over.percent, over.bar, over.reached, over.left], [125, 100, true, '0']);
  const short = goalStatus(goal, [cash, { ...savings, balance: '20000', shortfall: '80000' }]);
  assert.deepEqual(short.shortAccounts, ['Savings']);
  assert.equal(short.percent, 10, 'underfunding never changes progress');
  assert.equal(reservationTotals([{ balance: '-5000', reserved: '10000' }]).unreserved, '-15000');
  assert.equal(goalStatus({ ...goal, reserved: '9007199254740993', target: '1000000000000' }, []).left, '0');
});
