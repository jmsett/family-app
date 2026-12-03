import { describe, expect, it } from 'vitest';
import {
  applyTestDeletions,
  categorySpending,
  clearTestActivity,
  monthlyPlan,
  netBalances,
  recordedFunds,
  testActivityCounts,
  upgradeHousehold,
  validateHousehold,
} from './index';

import { testActivityFixture } from './test-fixtures';

describe('clearing test expenses and settlements', () => {
  it('keeps every plan, salary, confirmation and fund movement while deleting test activity and its reversals', () => {
    const original = testActivityFixture();
    validateHousehold(original);
    expect(testActivityCounts(original)).toEqual({
      expenses: 2,
      settlements: 1,
    });
    const cleared = clearTestActivity(original);
    validateHousehold(cleared);
    expect(cleared).toEqual({
      ...original,
      ledger: original.ledger.slice(-2),
      deletedTestEntryIds: [
        'expense-reversal',
        'expense-test',
        'savings-expense-test',
        'settlement-test',
      ],
    });
    expect(monthlyPlan(cleared, '2026-11')).toEqual(
      monthlyPlan(original, '2026-11'),
    );
    expect(netBalances(cleared.ledger)).toEqual({ a: 0, b: 0, household: 0 });
    expect(categorySpending(cleared, '2000-01-01', '2100-12-31')).toEqual([]);
    expect(recordedFunds(cleared, '2026-11').savingsMinor).toBe(10000);
    expect(clearTestActivity(cleared)).toEqual(cleared);
    expect(original.ledger).toHaveLength(6);
  });
  it('upgrades a version10 document without deleting any activity', () => {
    const original = testActivityFixture();
    const old = {
      ...original,
      schemaVersion: 10,
      deletedTestEntryIds: undefined,
    };
    expect(upgradeHousehold(old)).toEqual(original);
  });
  it('rejects deleting fund movements, removing unrelated reversals or restoring deleted IDs', () => {
    const original = testActivityFixture();
    expect(() =>
      applyTestDeletions(
        original.ledger,
        new Set(['movement', 'movement-reversal']),
      ),
    ).toThrow('fund movements');
    expect(() =>
      applyTestDeletions(original.ledger, new Set(['expense-reversal'])),
    ).toThrow('unrelated correction');
    expect(() =>
      validateHousehold({ ...original, deletedTestEntryIds: ['expense-test'] }),
    ).toThrow('deletion history');
    const deleted = new Set(['savings-expense-test']);
    expect(
      applyTestDeletions(original.ledger, deleted).map((entry) => entry.id),
    ).not.toContain('expense-reversal');
    expect(deleted.has('expense-reversal')).toBe(true);
  });
});
