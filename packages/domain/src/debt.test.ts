import { describe, expect, it } from 'vitest';
import type {
  DebtSettlement,
  HouseholdPlan,
  Party,
  RecordedDebt,
} from '@family/shared';
import {
  appendEntries,
  applyTestDeletions,
  buildHistory,
  categorySpending,
  clearTestActivity,
  confirmFundTransfer,
  initialHousehold,
  memberImpact,
  mergeLedger,
  netBalances,
  PARTIES,
  recordedFunds,
  settlementLimit,
  suggestedPayments,
  travelSummary,
  upgradeHousehold,
  validateHousehold,
  validateLedger,
} from './index';

const date = '2026-11-10';
const createdAt = `${date}T12:00:00Z`;
const debt = (
  debtor: Party = 'b',
  creditor: Party = 'a',
  amountMinor = 10000,
): RecordedDebt => ({
  id: 'debt-1',
  kind: 'debt',
  debtor,
  creditor,
  amountMinor,
  date,
  createdAt,
  actor: 'a',
  note: 'Excess money received',
});
const repayment = (
  id: string,
  from: Party,
  to: Party,
  amountMinor: number,
): DebtSettlement => ({
  id,
  kind: 'settlement',
  from,
  to,
  amountMinor,
  date,
  createdAt,
  actor: 'a',
  note: '',
});
const chartOptions = {
  interval: 'month' as const,
  from: '2026-11-01',
  to: '2026-11-30',
};

describe('standalone debts', () => {
  it('tracks every debtor/creditor pair without creating any spending or cash movement', () => {
    for (const debtor of PARTIES)
      for (const creditor of PARTIES.filter((party) => party !== debtor)) {
        const entry = debt(debtor, creditor);
        const doc = appendEntries(initialHousehold(), [entry]);
        validateHousehold(doc);
        const expected = { a: 0, b: 0, household: 0 };
        expected[debtor] = -10000;
        expected[creditor] = 10000;
        expect(netBalances(doc.ledger)).toEqual(expected);
        expect(suggestedPayments(doc.ledger)).toEqual([
          { from: debtor, to: creditor, amountMinor: 10000 },
        ]);
        expect(settlementLimit(doc.ledger, debtor, creditor)).toBe(10000);
        expect(recordedFunds(doc, '2026-11')).toMatchObject({
          operatingMinor: 0,
          savingsMinor: 0,
        });
        for (const scope of ['total', ...PARTIES] as const)
          expect(
            categorySpending(doc, chartOptions.from, chartOptions.to, scope),
          ).toEqual([]);
        expect(
          buildHistory(doc, { ...chartOptions, metric: 'expenses' }).map(
            (point) => point.amountMinor,
          ),
        ).toEqual([0]);
        expect(
          travelSummary(doc, '2026-11-30').map((row) => row.spentMinor),
        ).toEqual([0, 0, 0]);
        expect(memberImpact(entry, 'a', doc.ledger)).toBe(expected.a);
      }
  });
  it('supports partial/full repayments and detects concurrent overpayments', () => {
    const original = appendEntries(initialHousehold(), [debt()]);
    const partial = appendEntries(original, [
      repayment('partial', 'b', 'a', 3000),
    ]);
    expect(settlementLimit(partial.ledger, 'b', 'a')).toBe(7000);
    expect(() =>
      appendEntries(partial, [repayment('too-much', 'b', 'a', 7001)]),
    ).toThrow('exceeds');
    const paid = appendEntries(partial, [
      repayment('remaining', 'b', 'a', 7000),
    ]);
    expect(netBalances(paid.ledger)).toEqual({ a: 0, b: 0, household: 0 });
    expect(categorySpending(paid, chartOptions.from, chartOptions.to)).toEqual(
      [],
    );
    const a = appendEntries(original, [repayment('payment-a', 'b', 'a', 7000)]);
    const b = appendEntries(original, [repayment('payment-b', 'b', 'a', 6000)]);
    expect(() => mergeLedger(a.ledger, b.ledger)).toThrow(
      'Concurrent repayments',
    );
  });
  it('reserves household liabilities consistently in Overview and history without treating them as purchases', () => {
    let doc: HouseholdPlan = {
      ...initialHousehold(),
      expenses: [
        {
          id: 'rent',
          name: 'Rent',
          amountMinor: 10000,
          firstDueDate: '2026-11-01',
          endDate: null,
          archivedFromMonth: null,
          category: 'Home',
          labels: [],
        },
      ],
      savingsTargets: [{ month: '2026-11', amountMinor: 20000 }],
    };
    for (const member of [0, 1] as const)
      for (const fund of ['operating', 'savings'] as const)
        doc = confirmFundTransfer(doc, '2026-11', member, fund, createdAt);
    doc = appendEntries(doc, [debt('household', 'a', 3000)]);
    expect(recordedFunds(doc, '2026-11')).toMatchObject({
      operatingMinor: 10000,
      savingsMinor: 20000,
      householdPayables: 3000,
      unencumberedMinor: 7000,
    });
    expect(
      buildHistory(doc, { ...chartOptions, metric: 'operating' })[0]
        .amountMinor,
    ).toBe(7000);
    expect(
      buildHistory(doc, { ...chartOptions, metric: 'savings' })[0].amountMinor,
    ).toBe(20000);
    const paid = appendEntries(doc, [
      repayment('household-payment', 'household', 'a', 3000),
    ]);
    expect(recordedFunds(paid, '2026-11')).toMatchObject({
      operatingMinor: 7000,
      householdPayables: 0,
      unencumberedMinor: 7000,
    });
    expect(categorySpending(paid, chartOptions.from, chartOptions.to)).toEqual(
      [],
    );
  });
  it('can reverse a debt, retains it during test-expense cleanup, and migrates existing ledgers unchanged', () => {
    const doc = appendEntries(initialHousehold(), [debt()]);
    const reversed = appendEntries(doc, [
      {
        id: 'reverse-debt',
        kind: 'reversal',
        targetId: 'debt-1',
        date,
        createdAt,
        actor: 'a',
        reason: 'Incorrect debt',
      },
    ]);
    expect(netBalances(reversed.ledger)).toEqual({ a: 0, b: 0, household: 0 });
    expect(clearTestActivity(reversed)).toEqual(reversed);
    expect(() => applyTestDeletions(doc.ledger, new Set(['debt-1']))).toThrow(
      'standalone debts',
    );
    expect(
      upgradeHousehold({ ...initialHousehold(), schemaVersion: 11 }),
    ).toEqual(initialHousehold());
    expect(mergeLedger(reversed.ledger, doc.ledger)).toEqual(
      [...reversed.ledger].sort((a, b) => a.id.localeCompare(b.id)),
    );
    for (const invalid of [
      { debtor: 'a', creditor: 'a' },
      { debtor: 'other' },
      { amountMinor: 0 },
      { amountMinor: -1 },
      { amountMinor: 1.5 },
      { note: 'x'.repeat(201) },
    ])
      expect(() =>
        validateLedger([{ ...debt(), ...invalid } as RecordedDebt]),
      ).toThrow();
  });
});
