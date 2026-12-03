import type { HouseholdPlan, LedgerEvent } from '@family/shared';
import { confirmFundTransfer, initialHousehold } from './index';

export function testActivityFixture(): HouseholdPlan {
  let doc: HouseholdPlan = {
    ...initialHousehold(),
    memberNames: ['Alex', 'Sam'],
    expenses: [
      {
        id: 'rent',
        name: 'Rent',
        amountMinor: 100000,
        firstDueDate: '2026-11-01',
        endDate: null,
        archivedFromMonth: null,
        category: 'Home & bills',
        labels: [],
      },
    ],
    savingsTargets: [{ month: '2026-11', amountMinor: 20000 }],
    incomes: [{ month: '2026-11', amountsMinor: [240000, 300000] }],
    ledger: [],
  };
  doc = confirmFundTransfer(
    doc,
    '2026-11',
    0,
    'savings',
    '2026-11-01T12:00:00Z',
  );
  const base = {
    date: '2026-11-02',
    createdAt: '2026-11-02T12:00:00Z',
    actor: 'a' as const,
  };
  const ledger: LedgerEvent[] = [
    {
      ...base,
      id: 'expense-test',
      kind: 'expense',
      description: 'Test lunch',
      amountMinor: 10000,
      payer: 'a',
      source: 'personal',
      splitMode: 'equal',
      splitInput: [0, 1, 0],
      shares: [0, 10000, 0],
      category: 'Food',
      labels: [],
    },
    {
      ...base,
      id: 'settlement-test',
      kind: 'settlement',
      from: 'b',
      to: 'a',
      amountMinor: 5000,
      note: 'Test repayment',
    },
    {
      ...base,
      id: 'savings-expense-test',
      kind: 'expense',
      description: 'Test savings purchase',
      amountMinor: 1000,
      payer: 'household',
      source: 'household',
      fund: 'savings',
      splitMode: 'equal',
      splitInput: [0, 0, 1],
      shares: [0, 0, 1000],
      category: 'Other',
      labels: [],
    },
    {
      ...base,
      id: 'expense-reversal',
      kind: 'reversal',
      targetId: 'savings-expense-test',
      reason: 'Test correction',
    },
    {
      ...base,
      id: 'movement',
      kind: 'fund-movement',
      from: 'savings',
      to: 'operating',
      amountMinor: 500,
      note: 'Keep this fund movement',
    },
    {
      ...base,
      id: 'movement-reversal',
      kind: 'reversal',
      targetId: 'movement',
      reason: 'Keep its reversal too',
    },
  ];
  return { ...doc, ledger };
}

export function freshStartFixture(): HouseholdPlan {
  const document = testActivityFixture();
  return {
    ...document,
    deletedTestEntryIds: ['previously-deleted-test'],
    ledger: [
      ...document.ledger,
      {
        id: 'standalone-debt',
        kind: 'debt',
        debtor: 'a',
        creditor: 'household',
        amountMinor: 2000,
        note: 'Old debt',
        actor: 'a',
        date: '2026-11-02',
        createdAt: '2026-11-02T12:00:00Z',
      },
    ],
    trips: [
      {
        id: 'trip-plan',
        name: 'Rome',
        label: 'trip:rome',
        startDate: '2027-02-01',
        endDate: '2027-02-03',
        days: 3,
        nights: 2,
        travelers: [0, 1],
        additionalTravelers: 0,
        completed: false,
        foodPerPersonMinor: 3000,
        hotelPerNightMinor: 8000,
        hotelMode: 'shared',
        flightPerPersonMinor: 10000,
        flightMode: 'combined',
        returnFlightPerPersonMinor: 0,
        extrasMode: 'fixed',
        extrasBasisPoints: 0,
        extrasMinor: 0,
        otherMinor: 0,
        otherMode: 'shared',
        allocatedMinor: 5000,
        photo: null,
        archived: false,
      },
    ],
  };
}
