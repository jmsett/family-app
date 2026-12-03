import type { HouseholdPlan, PostedExpense, TripGoal } from '@family/shared';
import { MAX_MINOR } from './index';
import { validDate } from './planning';
import { recordedFunds, activeEntries } from './ledger';
const DAY = 86400000;
export const tripTravelerCount = (trip: TripGoal) =>
  trip.travelers.length + trip.additionalTravelers;
export const tripCompleted = (trip: TripGoal, today: string) =>
  trip.completed || (!!trip.endDate && trip.endDate < today);
export function tripLabel(name: string, id: string): string {
  const slug =
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 26) || 'trip';
  return `trip:${slug}-${id.replace(/-/g, '').slice(-8)}`;
}
export function tripBudget(trip: TripGoal) {
  const days =
    trip.startDate && trip.endDate
      ? Math.round(
          (Date.parse(trip.endDate) - Date.parse(trip.startDate)) / DAY,
        ) + 1
      : trip.days;
  const nights = trip.nights;
  const people = tripTravelerCount(trip);
  const foodMinor = people * days * trip.foodPerPersonMinor;
  const hotelMinor =
    nights *
    trip.hotelPerNightMinor *
    (trip.hotelMode === 'shared' ? 1 : people);
  const flightsMinor =
    people *
    (trip.flightPerPersonMinor +
      (trip.flightMode === 'separate' ? trip.returnFlightPerPersonMinor : 0));
  const otherMinor =
    trip.otherMinor * (trip.otherMode === 'shared' ? 1 : people);
  const baseMinor = foodMinor + hotelMinor + flightsMinor;
  const extrasMinor =
    trip.extrasMode === 'percentage'
      ? Math.ceil((baseMinor * trip.extrasBasisPoints) / 10000)
      : trip.extrasMinor;
  return {
    days,
    nights,
    people,
    foodMinor,
    hotelMinor,
    flightsMinor,
    baseMinor,
    extrasMinor,
    otherMinor,
    totalMinor: baseMinor + extrasMinor + otherMinor,
  };
}
export function validateTrips(trips: TripGoal[]): void {
  if (!Array.isArray(trips) || trips.length > 40)
    throw new Error('A household supports up to 40 trip goals.');
  const ids = new Set<string>(),
    labels = new Set<string>();
  let photos = 0;
  for (const t of trips) {
    if (
      !t ||
      typeof t.id !== 'string' ||
      !/^[a-zA-Z0-9-]{1,100}$/.test(t.id) ||
      ids.has(t.id) ||
      typeof t.name !== 'string' ||
      !t.name.trim() ||
      t.name.length > 80 ||
      typeof t.label !== 'string' ||
      !/^trip:[a-z0-9-]{1,35}$/.test(t.label) ||
      labels.has(t.label)
    )
      throw new Error(
        'Enter a unique trip with a name of at most 80 characters.',
      );
    ids.add(t.id);
    labels.add(t.label);
    if (
      !Array.isArray(t.travelers) ||
      t.travelers.some((member) => member !== 0 && member !== 1) ||
      new Set(t.travelers).size !== t.travelers.length ||
      !Number.isInteger(t.additionalTravelers) ||
      t.additionalTravelers < 0 ||
      tripTravelerCount(t) < 1 ||
      tripTravelerCount(t) > 20 ||
      typeof t.completed !== 'boolean'
    )
      throw new Error('Choose who is going: between 1 and 20 travelers.');
    if (
      (t.startDate === null) !== (t.endDate === null) ||
      (t.startDate !== null &&
        (!validDate(t.startDate) ||
          !validDate(t.endDate!) ||
          t.endDate! < t.startDate))
    )
      throw new Error(
        'Enter both trip dates, or leave both blank. Return cannot precede departure.',
      );
    if (
      !Number.isInteger(t.days) ||
      t.days < 1 ||
      t.days > 366 ||
      !Number.isInteger(t.nights) ||
      t.nights < 0 ||
      t.nights > 366 ||
      (t.startDate && tripBudget(t).days > 366)
    )
      throw new Error(
        'Choose a trip duration of 1–366 days and 0–366 hotel nights.',
      );
    if (
      [
        t.foodPerPersonMinor,
        t.hotelPerNightMinor,
        t.flightPerPersonMinor,
        t.returnFlightPerPersonMinor,
        t.extrasMinor,
        t.otherMinor,
        t.allocatedMinor,
      ].some((n) => !Number.isSafeInteger(n) || n < 0 || n > MAX_MINOR) ||
      !['percentage', 'fixed'].includes(t.extrasMode) ||
      !['per-person', 'shared'].includes(t.hotelMode) ||
      !['per-person', 'shared'].includes(t.otherMode) ||
      !['combined', 'separate'].includes(t.flightMode) ||
      !Number.isInteger(t.extrasBasisPoints) ||
      t.extrasBasisPoints < 0 ||
      t.extrasBasisPoints > 10000 ||
      typeof t.archived !== 'boolean'
    )
      throw new Error('Check trip amounts and extra allowance (0–100%).');
    if (
      !Number.isSafeInteger(tripBudget(t).totalMinor) ||
      tripBudget(t).totalMinor > MAX_MINOR
    )
      throw new Error('Trip budget exceeds €1,000,000.');
    if (t.archived && t.allocatedMinor !== 0)
      throw new Error(
        'Make the savings set aside for this trip available again before archiving.',
      );
    if (
      t.photo !== null &&
      (typeof t.photo !== 'string' ||
        t.photo.length > 60000 ||
        !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(t.photo))
    )
      throw new Error('Use a small JPEG destination photo.');
    photos += t.photo?.length ?? 0;
  }
  if (photos > 300000)
    throw new Error(
      'Trip photos exceed the shared limit. Remove an older destination photo first.',
    );
}

/** Comparison by travelers, independent of who paid or the ledger split. */
export function travelSummary(
  doc: HouseholdPlan,
  today: string,
  completedOnly = false,
) {
  const trips = doc.trips.filter(
    (trip) => !completedOnly || tripCompleted(trip, today),
  );
  const rows = [
    { label: 'Total', trips: trips.length, spentMinor: 0 },
    ...doc.memberNames.map((label, index) => ({
      label,
      trips: trips.filter((trip) => trip.travelers.includes(index as 0 | 1))
        .length,
      spentMinor: 0,
    })),
  ];
  const expenses = activeEntries(doc.ledger, today).filter(
    (entry): entry is PostedExpense => entry.kind === 'expense',
  );
  for (const expense of expenses) {
    const tagged = trips.filter((trip) => expense.labels.includes(trip.label));
    if (!tagged.length) continue;
    rows[0].spentMinor += expense.amountMinor;
    // Multiple trip labels still represent one expense. Count each named
    // traveler once and use the largest guest group across the tagged trips.
    const linked = doc.trips.filter((trip) =>
      expense.labels.includes(trip.label),
    );
    const members = [
      ...new Set(linked.flatMap((trip) => trip.travelers)),
    ].sort();
    const people =
      members.length +
      Math.max(...linked.map((trip) => trip.additionalTravelers));
    const share = Math.floor(expense.amountMinor / people);
    const remainder = expense.amountMinor % people;
    members.forEach((member, index) => {
      if (tagged.some((trip) => trip.travelers.includes(member)))
        rows[member + 1].spentMinor += share + (index < remainder ? 1 : 0);
    });
  }
  return rows;
}

export function expenseMatchesTraveler(
  doc: HouseholdPlan,
  expense: PostedExpense,
  member: 0 | 1,
) {
  return doc.trips.some(
    (trip) =>
      trip.travelers.includes(member) && expense.labels.includes(trip.label),
  );
}
export function tripSavingsSpent(
  doc: HouseholdPlan,
  trip: TripGoal,
  month: string,
): number {
  const through = `${month}-31`;
  return activeEntries(doc.ledger, through)
    .filter(
      (e) =>
        e.kind === 'expense' &&
        e.source === 'household' &&
        e.fund === 'savings' &&
        e.labels.includes(trip.label),
    )
    .reduce((sum, e) => sum + ('amountMinor' in e ? e.amountMinor : 0), 0);
}
export function tripReserved(
  doc: HouseholdPlan,
  trip: TripGoal,
  month: string,
): number {
  return trip.archived
    ? 0
    : Math.max(0, trip.allocatedMinor - tripSavingsSpent(doc, trip, month));
}
export function tripSavings(doc: HouseholdPlan, month: string) {
  const savingsMinor = recordedFunds(doc, month).savingsMinor;
  const allocatedMinor = doc.trips
    .filter((t) => !t.archived)
    .reduce((n, t) => n + tripReserved(doc, t, month), 0);
  return {
    savingsMinor,
    allocatedMinor,
    unallocatedMinor: Math.max(0, savingsMinor - allocatedMinor),
    shortfallMinor: Math.max(0, allocatedMinor - Math.max(0, savingsMinor)),
  };
}
export function allocateTrip(
  doc: HouseholdPlan,
  id: string,
  amountMinor: number,
  month: string,
): HouseholdPlan {
  const trip = doc.trips.find((t) => t.id === id && !t.archived);
  if (!trip) throw new Error('Choose an active trip.');
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < 0 ||
    amountMinor > MAX_MINOR
  )
    throw new Error('Enter a valid amount of savings to set aside.');
  if (
    amountMinor > trip.allocatedMinor &&
    amountMinor > tripBudget(trip).totalMinor
  )
    throw new Error('The savings set aside cannot exceed the trip budget.');
  if (
    Math.max(0, amountMinor - tripSavingsSpent(doc, trip, month)) -
      tripReserved(doc, trip, month) >
    tripSavings(doc, month).unallocatedMinor
  )
    throw new Error(
      'Not enough available confirmed savings. Reduce the savings set aside for another trip or confirm more savings first.',
    );
  const trips = doc.trips.map((t) =>
    t.id === id ? { ...t, allocatedMinor: amountMinor } : t,
  );
  validateTrips(trips);
  return { ...doc, trips };
}
