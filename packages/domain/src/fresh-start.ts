import type { FreshStart, HouseholdPlan } from '@family/shared';
import { validDate, validateHousehold } from './planning';

export function validateFreshStarts(document: HouseholdPlan) {
  if (
    !Array.isArray(document.freshStarts) ||
    document.freshStarts.length > 1000
  )
    throw new Error('Invalid fresh-start history.');
  const ids = new Set<string>();
  for (const start of document.freshStarts) {
    if (
      !start ||
      typeof start.id !== 'string' ||
      !start.id ||
      start.id.length > 100 ||
      ids.has(start.id) ||
      !validDate(start.recurringFromDate) ||
      typeof start.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(start.createdAt))
    )
      throw new Error('Invalid fresh-start history.');
    ids.add(start.id);
  }
  const latest = document.freshStarts.at(-1);
  if (
    latest &&
    document.recurringPostingStartMonth !== latest.recurringFromDate.slice(0, 7)
  )
    throw new Error(
      'The automatic payment start date must match the fresh start.',
    );
}

/** Only a shared, unchanged prefix proves that one reset supersedes another. */
export function compareFreshStarts(
  a: HouseholdPlan,
  b: HouseholdPlan,
): 'same' | 'ahead' | 'behind' | 'conflict' {
  for (
    let i = 0;
    i < Math.min(a.freshStarts.length, b.freshStarts.length);
    i++
  ) {
    const left = a.freshStarts[i],
      right = b.freshStarts[i];
    if (
      left.id !== right.id ||
      left.createdAt !== right.createdAt ||
      left.recurringFromDate !== right.recurringFromDate
    )
      return 'conflict';
  }
  return a.freshStarts.length === b.freshStarts.length
    ? 'same'
    : a.freshStarts.length > b.freshStarts.length
      ? 'ahead'
      : 'behind';
}

export function startFresh(
  document: HouseholdPlan,
  start: FreshStart,
): HouseholdPlan {
  validateHousehold(document);
  const next: HouseholdPlan = {
    ...document,
    freshStarts: [...document.freshStarts, start],
    recurringPostingStartMonth: start.recurringFromDate.slice(0, 7),
    ledger: [],
    transfers: [],
    transferRetractions: [],
    deletedTestEntryIds: [],
    trips: document.trips.map((trip) => ({ ...trip, allocatedMinor: 0 })),
  };
  validateHousehold(next);
  return next;
}
