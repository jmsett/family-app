import { describe, expect, it } from 'vitest';
import {
  initialHousehold,
  tripLabel,
  tripBudget,
  validateHousehold,
  validateTrips,
  confirmFundTransfer,
  allocateTrip,
  tripSavings,
  tripReserved,
  appendEntries,
  upgradeHousehold,
  recordedFunds,
  travelSummary,
  expenseMatchesTraveler,
  tripCompleted,
  canonicalHousehold,
} from './index';
import type { PostedExpense, TripGoal } from '@family/shared';
const trip = (id = 'trip-1'): TripGoal => ({
  id,
  name: 'Rome getaway',
  label: tripLabel('Rome getaway', id),
  startDate: null,
  endDate: null,
  days: 7,
  nights: 6,
  travelers: [0, 1],
  additionalTravelers: 0,
  completed: false,
  hotelMode: 'shared',
  otherMode: 'shared',
  flightMode: 'combined',
  returnFlightPerPersonMinor: 0,
  foodPerPersonMinor: 3500,
  hotelPerNightMinor: 10000,
  flightPerPersonMinor: 20000,
  extrasMode: 'percentage',
  extrasBasisPoints: 1500,
  extrasMinor: 0,
  otherMinor: 0,
  allocatedMinor: 0,
  photo: null,
  archived: false,
});
const funded = () => {
  let doc = {
    ...initialHousehold(),
    savingsTargets: [{ month: '2026-11', amountMinor: 40000 }],
    trips: [trip(), trip('trip-2')],
  };
  for (const member of [0, 1] as const)
    doc = confirmFundTransfer(
      doc,
      '2026-11',
      member,
      'savings',
      '2026-11-02T12:00:00Z',
    );
  return doc;
};
describe('trip budgets and joint savings earmarks', () => {
  it('scales per-person costs for solo, joint and guest travel and supports separate flights', () => {
    const solo: TripGoal = {
      ...trip(),
      travelers: [0],
      hotelMode: 'per-person',
      hotelPerNightMinor: 5000,
      otherMode: 'per-person',
      otherMinor: 10000,
      flightMode: 'separate',
      flightPerPersonMinor: 12000,
      returnFlightPerPersonMinor: 8000,
    };
    expect(tripBudget(solo)).toMatchObject({
      people: 1,
      foodMinor: 24500,
      hotelMinor: 30000,
      flightsMinor: 20000,
      extrasMinor: 11175,
      otherMinor: 10000,
      totalMinor: 95675,
    });
    expect(tripBudget({ ...solo, travelers: [0, 1] }).totalMinor).toBe(191350);
    expect(tripBudget({ ...solo, additionalTravelers: 2 }).totalMinor).toBe(
      287025,
    );
    expect(
      tripBudget({
        ...solo,
        travelers: [0, 1],
        hotelMode: 'shared',
        otherMode: 'shared',
      }),
    ).toMatchObject({ hotelMinor: 30000, otherMinor: 10000 });
    expect(
      tripBudget({
        ...solo,
        flightMode: 'combined',
        flightPerPersonMinor: 20000,
      }).totalMinor,
    ).toBe(tripBudget(solo).totalMinor);
    expect(
      tripBudget({ ...solo, returnFlightPerPersonMinor: 0 }).flightsMinor,
    ).toBe(12000);
    for (const bad of [
      { travelers: [], additionalTravelers: 0 },
      { travelers: [0, 0] },
      { travelers: [2] },
      { additionalTravelers: -1 },
      { additionalTravelers: 0.5 },
      { additionalTravelers: 20 },
      { flightMode: 'return' },
      { returnFlightPerPersonMinor: -1 },
      { hotelMode: 'room' },
    ])
      expect(() => validateTrips([{ ...solo, ...bad } as TripGoal])).toThrow();
  });
  it('upgrades schema9 without changing old budgets, labels, allocations or odd cents', () => {
    const goal = {
      ...trip(),
      hotelPerNightMinor: 10001,
      otherMinor: 12345,
      allocatedMinor: 11111,
    };
    const oldTrip = { ...goal } as Partial<TripGoal>;
    for (const field of [
      'travelers',
      'additionalTravelers',
      'completed',
      'hotelMode',
      'otherMode',
      'flightMode',
      'returnFlightPerPersonMinor',
    ] as const)
      delete oldTrip[field];
    const upgraded = upgradeHousehold({
      ...initialHousehold(),
      schemaVersion: 9,
      trips: [oldTrip],
    });
    expect(upgraded.trips[0]).toEqual(goal);
    expect(tripBudget(upgraded.trips[0])).toEqual(tripBudget(goal));
    const solo = {
      ...upgraded,
      trips: [{ ...goal, travelers: [0] as (0 | 1)[] }],
    };
    expect(canonicalHousehold(solo)).not.toBe(canonicalHousehold(upgraded));
  });
  it('uses food for two travel days, hotel nights and two return flights with an editable contingency', () => {
    expect(tripBudget(trip())).toMatchObject({
      days: 7,
      nights: 6,
      foodMinor: 49000,
      hotelMinor: 60000,
      flightsMinor: 40000,
      extrasMinor: 22350,
      totalMinor: 171350,
    });
    expect(
      tripBudget({
        ...trip(),
        startDate: '2028-02-28',
        endDate: '2028-03-01',
        nights: 1,
        foodPerPersonMinor: 3000,
        flightPerPersonMinor: 15000,
      }),
    ).toMatchObject({ days: 3, nights: 1, totalMinor: 66700 });
    expect(
      tripBudget({ ...trip(), extrasMode: 'fixed', extrasMinor: 12345 })
        .totalMinor,
    ).toBe(161345);
    expect(
      tripBudget({
        ...trip(),
        startDate: '2026-11-01',
        endDate: '2026-11-01',
        nights: 0,
      }).days,
    ).toBe(1);
  });
  it('adds a planned lump sum once for both people without multiplying or changing contingency', () => {
    expect(tripBudget({ ...trip(), otherMinor: 25000 })).toMatchObject({
      extrasMinor: 22350,
      otherMinor: 25000,
      totalMinor: 196350,
    });
    expect(
      tripBudget({
        ...trip(),
        extrasMode: 'fixed',
        extrasMinor: 10000,
        otherMinor: 25000,
      }).totalMinor,
    ).toBe(184000);
    for (const otherMinor of [-1, 1.5, NaN, 100000000])
      expect(() => validateTrips([{ ...trip(), otherMinor }])).toThrow();
  });
  it('migrates schema7 trip budgets with zero other expenses, preserving allocations and photos', () => {
    const doc = funded();
    const old = {
      ...doc,
      schemaVersion: 7,
      trips: doc.trips.map((t) => ({ ...t, otherMinor: undefined })),
    };
    expect(upgradeHousehold(old)).toEqual(doc);
  });
  it('rejects invalid dates, durations, photos, duplicate labels and excessive money', () => {
    for (const bad of [
      { startDate: '2026-11-01' },
      { startDate: '2026-11-02', endDate: '2026-11-01' },
      { days: 0 },
      { nights: -1 },
      { photo: 'https://example.com/photo.jpg' },
      { foodPerPersonMinor: 100000000 },
      { extrasBasisPoints: 10001 },
    ])
      expect(() => validateTrips([{ ...trip(), ...bad }])).toThrow();
    expect(() =>
      validateTrips([trip(), { ...trip(), id: 'different' }]),
    ).toThrow();
    expect(
      tripLabel(
        'Côte d’Azur — a very long journey destination',
        crypto.randomUUID(),
      ).length,
    ).toBeLessThanOrEqual(40);
  });
  it('allocates only available confirmed savings, releases earmarks and never creates or moves funds', () => {
    const doc = funded();
    const next = allocateTrip(doc, 'trip-1', 30000, '2026-11');
    expect(tripSavings(next, '2026-11')).toMatchObject({
      savingsMinor: 40000,
      allocatedMinor: 30000,
      unallocatedMinor: 10000,
    });
    expect(recordedFunds(next, '2026-11')).toEqual(
      recordedFunds(doc, '2026-11'),
    );
    expect(() => allocateTrip(next, 'trip-2', 11000, '2026-11')).toThrow(
      'Not enough',
    );
    expect(
      tripSavings(allocateTrip(next, 'trip-1', 0, '2026-11'), '2026-11')
        .unallocatedMinor,
    ).toBe(40000);
    expect(() => allocateTrip(doc, 'trip-1', 200000, '2026-11')).toThrow(
      'budget',
    );
  });
  it('consumes a reserve once for a labeled savings purchase and restores it on reversal', () => {
    let doc = allocateTrip(funded(), 'trip-1', 30000, '2026-11');
    const goal = doc.trips[0];
    const purchase = {
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'expense' as const,
      date: '2026-11-10',
      createdAt: '2026-11-10T12:00:00Z',
      actor: 'a' as const,
      description: 'Hotel deposit',
      amountMinor: 10000,
      payer: 'household' as const,
      source: 'household' as const,
      fund: 'savings' as const,
      splitMode: 'equal' as const,
      splitInput: [0, 0, 1] as [number, number, number],
      shares: [0, 0, 10000] as [number, number, number],
      category: 'Travel',
      labels: [goal.label],
    };
    doc = appendEntries(doc, [purchase]);
    validateHousehold(doc);
    expect(tripReserved(doc, goal, '2026-11')).toBe(20000);
    expect(tripSavings(doc, '2026-11')).toMatchObject({
      savingsMinor: 30000,
      allocatedMinor: 20000,
      unallocatedMinor: 10000,
    });
    doc = appendEntries(doc, [
      {
        id: '00000000-0000-4000-8000-000000000002',
        kind: 'reversal',
        targetId: purchase.id,
        date: purchase.date,
        createdAt: '2026-11-11T12:00:00Z',
        actor: 'a',
        reason: 'Incorrect booking',
      },
    ]);
    expect(tripReserved(doc, goal, '2026-11')).toBe(30000);
    expect(tripSavings(doc, '2026-11').unallocatedMinor).toBe(10000);
    expect(() =>
      validateHousehold({
        ...doc,
        ledger: [{ ...purchase, labels: doc.trips.map((t) => t.label) }],
      }),
    ).toThrow('only one trip');
  });
  it('reports underfunding after a withdrawal without hiding the withdrawal or deleting goals', () => {
    let doc = allocateTrip(funded(), 'trip-1', 30000, '2026-11');
    doc = appendEntries(doc, [
      {
        id: '00000000-0000-4000-8000-000000000003',
        kind: 'fund-movement',
        from: 'savings',
        to: 'external',
        amountMinor: 20000,
        note: 'Emergency withdrawal',
        date: '2026-11-10',
        createdAt: '2026-11-10T12:00:00Z',
        actor: 'a',
      },
    ]);
    expect(tripSavings(doc, '2026-11')).toMatchObject({
      shortfallMinor: 10000,
      unallocatedMinor: 0,
    });
    expect(() => allocateTrip(doc, 'trip-2', 1, '2026-11')).toThrow(
      'Not enough',
    );
  });
  it('upgrades schema6 while preserving income, confirmations and records', () => {
    const doc = funded();
    const old = { ...doc, schemaVersion: 6, trips: undefined };
    expect(upgradeHousehold(old)).toEqual({ ...doc, trips: [] });
  });
});

describe('travel history by traveler', () => {
  const expense = (amountMinor: number, labels: string[]): PostedExpense => ({
    id: crypto.randomUUID(),
    kind: 'expense',
    date: '2026-05-01',
    createdAt: '2026-05-01T12:00:00Z',
    actor: 'b',
    description: 'Travel purchase',
    amountMinor,
    payer: 'b',
    source: 'personal',
    splitMode: 'equal',
    splitInput: [1, 0, 0],
    shares: [amountMinor, 0, 0],
    category: 'Travel',
    labels,
  });
  it('compares all and completed trips using actual spending, includes archives and reverses corrections', () => {
    const solo: TripGoal = {
      ...trip('solo'),
      travelers: [0],
      startDate: '2026-05-01',
      endDate: '2026-05-05',
      archived: true,
    };
    const joint = { ...trip('joint'), completed: true };
    const future: TripGoal = {
      ...trip('future'),
      travelers: [1],
      startDate: '2027-01-01',
      endDate: '2027-01-03',
    };
    const reversed = expense(900, [solo.label]);
    let doc = { ...initialHousehold(), trips: [solo, joint, future] };
    doc = appendEntries(doc, [
      expense(101, [solo.label]),
      expense(201, [joint.label]),
      expense(300, [future.label]),
      reversed,
      {
        id: crypto.randomUUID(),
        kind: 'reversal',
        targetId: reversed.id,
        date: reversed.date,
        createdAt: '2026-05-02T12:00:00Z',
        actor: 'b',
        reason: 'Incorrect amount',
      },
      { ...expense(1000, [solo.label]), date: '2027-01-01' },
      expense(100, [solo.label, future.label]),
    ]);
    const all = travelSummary(doc, '2026-11-24');
    expect(all).toEqual([
      { label: 'Total', trips: 3, spentMinor: 702 },
      { label: 'Member A', trips: 2, spentMinor: 252 },
      { label: 'Member B', trips: 2, spentMinor: 450 },
    ]);
    const completed = travelSummary(doc, '2026-11-24', true);
    expect(completed).toEqual([
      { label: 'Total', trips: 2, spentMinor: 402 },
      { label: 'Member A', trips: 2, spentMinor: 252 },
      { label: 'Member B', trips: 1, spentMinor: 100 },
    ]);
    completed.forEach((row, index) =>
      expect(row.spentMinor).toBeLessThanOrEqual(all[index].spentMinor),
    );
    expect(expenseMatchesTraveler(doc, expense(500, [solo.label]), 0)).toBe(
      true,
    );
    expect(expenseMatchesTraveler(doc, expense(500, [solo.label]), 1)).toBe(
      false,
    );
    expect(
      tripCompleted({ ...future, endDate: '2026-11-24' }, '2026-11-24'),
    ).toBe(false);
    expect(tripCompleted({ ...trip(), archived: true }, '2026-11-24')).toBe(
      false,
    );
  });
  it('counts guest-only trips without attributing them to household members', () => {
    const guestTrip = {
      ...trip(),
      travelers: [],
      additionalTravelers: 2,
      completed: true,
    };
    const doc = appendEntries({ ...initialHousehold(), trips: [guestTrip] }, [
      expense(101, [guestTrip.label]),
    ]);
    expect(travelSummary(doc, '2026-11-24', true)).toEqual([
      { label: 'Total', trips: 1, spentMinor: 101 },
      { label: 'Member A', trips: 0, spentMinor: 0 },
      { label: 'Member B', trips: 0, spentMinor: 0 },
    ]);
  });
});
