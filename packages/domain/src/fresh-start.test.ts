import { describe, expect, it } from 'vitest';
import {
  canonicalHousehold,
  compareFreshStarts,
  netBalances,
  postDueRecurringExpenses,
  recordedFunds,
  startFresh,
  upgradeHousehold,
  validateHousehold,
} from './index';
import { freshStartFixture } from './test-fixtures';
const marker = {
  id: 'new-start',
  createdAt: '2026-11-24T12:00:00Z',
  recurringFromDate: '2026-11-24',
};

describe('fresh household starts', () => {
  it('clears all money history and allocations while retaining the household setup and trip identities', () => {
    const old = freshStartFixture();
    const snapshot = structuredClone(old);
    const fresh = startFresh(old, marker);
    expect(fresh.ledger).toEqual([]);
    expect(fresh.transfers).toEqual([]);
    expect(fresh.transferRetractions).toEqual([]);
    expect(fresh.deletedTestEntryIds).toEqual([]);
    expect(fresh.trips).toEqual(
      old.trips.map((trip) => ({ ...trip, allocatedMinor: 0 })),
    );
    for (const key of [
      'memberNames',
      'expenses',
      'expenseChanges',
      'savingsTargets',
      'incomes',
      'fundingRules',
      'legacyDrafts',
    ] as const)
      expect(fresh[key]).toEqual(old[key]);
    expect(recordedFunds(fresh, '2026-11')).toMatchObject({
      operatingMinor: 0,
      savingsMinor: 0,
    });
    expect(netBalances(fresh.ledger)).toEqual({ a: 0, b: 0, household: 0 });
    expect(fresh.freshStarts).toEqual([marker]);
    expect(canonicalHousehold(fresh)).not.toBe(canonicalHousehold(old));
    expect(old).toEqual(snapshot);
  });

  it('suppresses pre-start due dates but posts the first eligible occurrence, including catch-up', () => {
    const fresh = startFresh(freshStartFixture(), marker);
    expect(postDueRecurringExpenses(fresh, '2026-11-24')).toBe(fresh);
    const december = postDueRecurringExpenses(fresh, '2026-12-03');
    expect(december.ledger.map((entry) => entry.date)).toEqual(['2026-12-01']);
    expect(postDueRecurringExpenses(december, '2026-12-03')).toBe(december);
    const inclusive = startFresh(freshStartFixture(), {
      ...marker,
      recurringFromDate: '2026-11-01',
    });
    expect(
      postDueRecurringExpenses(inclusive, '2026-11-01').ledger,
    ).toHaveLength(1);
    const future = startFresh(freshStartFixture(), {
      ...marker,
      recurringFromDate: '2027-02-10',
    });
    expect(postDueRecurringExpenses(future, '2027-02-10').ledger).toHaveLength(
      0,
    );
    expect(
      postDueRecurringExpenses(future, '2027-03-01').ledger.map(
        (entry) => entry.date,
      ),
    ).toEqual(['2027-03-01']);
  });

  it('tracks ancestry through repeated starts, allowing only descendants to supersede older copies', () => {
    const old = freshStartFixture();
    const a = startFresh(old, marker);
    const b = startFresh(a, {
      ...marker,
      id: 'second',
      recurringFromDate: '2026-12-03',
    });
    expect(compareFreshStarts(old, a)).toBe('behind');
    expect(compareFreshStarts(b, old)).toBe('ahead');
    expect(compareFreshStarts(b, a)).toBe('ahead');
    expect(compareFreshStarts(b, structuredClone(b))).toBe('same');
    const concurrent = startFresh(old, { ...marker, id: 'other' });
    expect(compareFreshStarts(a, concurrent)).toBe('conflict');
    expect(
      compareFreshStarts(
        a,
        startFresh(old, { ...marker, recurringFromDate: '2026-11-25' }),
      ),
    ).toBe('conflict');
  });

  it('upgrades older households without clearing anything and rejects invalid markers or changed cutoffs', () => {
    const old = freshStartFixture();
    expect(
      upgradeHousehold({ ...old, schemaVersion: 13, freshStarts: undefined }),
    ).toEqual(old);
    for (const changed of [
      { id: '' },
      { recurringFromDate: '2026-02-30' },
      { createdAt: 'bad' },
    ])
      expect(() => startFresh(old, { ...marker, ...changed })).toThrow();
    const fresh = startFresh(old, marker);
    expect(() => startFresh(fresh, marker)).toThrow('fresh-start history');
    expect(() =>
      validateHousehold({ ...fresh, recurringPostingStartMonth: '2026-10' }),
    ).toThrow('start date');
  });
});
