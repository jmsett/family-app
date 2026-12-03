import { describe, expect, it } from 'vitest';
import {
  appendEntries,
  categorySpending,
  clearTestActivity,
  editRecurringExpense,
  householdDate,
  initialHousehold,
  mergeLedger,
  netBalances,
  postDueRecurringExpenses,
  recordedFunds,
  upgradeHousehold,
  validateHousehold,
} from './index';
import type { HouseholdPlan } from '@family/shared';

function plan(): HouseholdPlan {
  return {
    ...initialHousehold(),
    expenses: [
      {
        id: 'rent',
        name: 'Rent',
        amountMinor: 80000,
        firstDueDate: '2025-01-31',
        endDate: null,
        archivedFromMonth: null,
        category: 'Home & bills',
        labels: ['housing', 'fixed'],
      },
    ],
  };
}

describe('automatic recurring household spending', () => {
  it('starts in the current month, posts on the clamped due date and preserves category and labels', () => {
    const before = postDueRecurringExpenses(plan(), '2026-02-27');
    expect(before.recurringPostingStartMonth).toBe('2026-02');
    expect(before.ledger).toEqual([]);
    const due = postDueRecurringExpenses(before, '2026-02-28');
    expect(due.ledger).toHaveLength(1);
    expect(due.ledger[0]).toMatchObject({
      kind: 'expense',
      actor: 'automatic',
      date: '2026-02-28',
      amountMinor: 80000,
      payer: 'household',
      source: 'household',
      fund: 'operating',
      shares: [0, 0, 80000],
      category: 'Home & bills',
      labels: ['housing', 'fixed'],
      recurring: { expenseId: 'rent', month: '2026-02' },
    });
    expect(recordedFunds(due, '2026-02')).toMatchObject({
      operatingMinor: -80000,
      savingsMinor: 0,
    });
    expect(netBalances(due.ledger)).toEqual({ a: 0, b: 0, household: 0 });
    expect(
      categorySpending(due, '2026-02-01', '2026-02-28', 'household'),
    ).toEqual([{ category: 'Home & bills', amountMinor: 80000 }]);
    expect(postDueRecurringExpenses(due, '2026-02-28')).toBe(due);
  });

  it('catches up missed months once, without creating future expenses', () => {
    const activated = postDueRecurringExpenses(plan(), '2026-01-01');
    const due = postDueRecurringExpenses(activated, '2026-04-15');
    expect(due.ledger.map((entry) => entry.date)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(postDueRecurringExpenses(due, '2026-04-15')).toBe(due);
    expect(recordedFunds(due, '2026-02').operatingMinor).toBe(-160000);
  });

  it('respects versioned amounts, categories, labels, end dates and archives', () => {
    let doc = postDueRecurringExpenses(plan(), '2026-01-31');
    doc = editRecurringExpense(
      doc,
      'rent',
      '2026-02',
      {
        name: 'New rent',
        amountMinor: 85000,
        dueDay: 15,
        endDate: '2026-03-15',
        category: 'Other',
        labels: ['updated'],
      },
      'forward',
    );
    const due = postDueRecurringExpenses(doc, '2026-06-30');
    expect(due.ledger.map((entry) => entry.date)).toEqual([
      '2026-01-31',
      '2026-02-15',
      '2026-03-15',
    ]);
    expect(due.ledger[1]).toMatchObject({
      description: 'New rent',
      amountMinor: 85000,
      category: 'Other',
      labels: ['updated'],
    });
    const archived = postDueRecurringExpenses(
      {
        ...plan(),
        recurringPostingStartMonth: '2026-01',
        expenses: [{ ...plan().expenses[0], archivedFromMonth: '2026-02' }],
      },
      '2026-06-30',
    );
    expect(archived.ledger).toHaveLength(1);
  });

  it('keeps posted history unchanged when a schedule changes, is reversed or test activity is deleted', () => {
    const posted = postDueRecurringExpenses(plan(), '2026-01-31');
    const changed = editRecurringExpense(
      posted,
      'rent',
      '2026-01',
      {
        name: 'Changed',
        amountMinor: 1,
        dueDay: 1,
        endDate: null,
        category: 'Other',
        labels: [],
      },
      'all',
    );
    expect(postDueRecurringExpenses(changed, '2026-01-31')).toBe(changed);
    const reversed = appendEntries(posted, [
      {
        id: 'reverse-rent',
        kind: 'reversal',
        targetId: posted.ledger[0].id,
        reason: 'Payment did not happen',
        date: '2026-01-31',
        createdAt: '2026-01-31T12:00:00Z',
        actor: 'b',
      },
    ]);
    expect(postDueRecurringExpenses(reversed, '2026-01-31')).toBe(reversed);
    const cleaned = clearTestActivity(posted);
    expect(postDueRecurringExpenses(cleaned, '2026-01-31')).toBe(cleaned);
    expect(postDueRecurringExpenses(cleaned, '2026-02-28').ledger).toHaveLength(
      1,
    );
  });

  it('deduplicates independent devices and rejects conflicting schedule versions', () => {
    const a = postDueRecurringExpenses(plan(), '2026-02-28');
    const b = postDueRecurringExpenses(plan(), '2026-02-28');
    expect(mergeLedger(a.ledger, b.ledger)).toHaveLength(1);
    const conflicting = postDueRecurringExpenses(
      { ...plan(), expenses: [{ ...plan().expenses[0], amountMinor: 1 }] },
      '2026-02-28',
    );
    expect(() => mergeLedger(a.ledger, conflicting.ledger)).toThrow(
      'Conflicting',
    );
  });

  it('migrates without inventing entries and retains long schedule IDs and their deletion history', () => {
    const old = {
      ...plan(),
      schemaVersion: 12,
      recurringPostingStartMonth: undefined,
    };
    const upgraded = upgradeHousehold(old);
    expect(upgraded.recurringPostingStartMonth).toBeNull();
    expect(upgraded.ledger).toEqual([]);
    const due = postDueRecurringExpenses(
      {
        ...upgraded,
        expenses: [{ ...upgraded.expenses[0], id: 'x'.repeat(100) }],
      },
      '2026-02-28',
    );
    expect(() => validateHousehold(clearTestActivity(due))).not.toThrow();
  });

  it('uses the household timezone, handles the year boundary and rejects malformed automation data', () => {
    expect(householdDate(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    const due = postDueRecurringExpenses(
      { ...plan(), recurringPostingStartMonth: '2026-12' },
      '2027-01-31',
    );
    expect(due.ledger.map((entry) => entry.date)).toEqual([
      '2026-12-31',
      '2027-01-31',
    ]);
    expect(() => postDueRecurringExpenses(plan(), '2026-02-30')).toThrow();
    expect(() =>
      validateHousehold({ ...due, recurringPostingStartMonth: 'bad' }),
    ).toThrow();
    const invalid = structuredClone(due);
    if (invalid.ledger[0].kind === 'expense') invalid.ledger[0].payer = 'a';
    expect(() => validateHousehold(invalid)).toThrow(
      'automatic recurring expense',
    );
  });
});
