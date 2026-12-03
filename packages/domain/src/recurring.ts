import type { HouseholdPlan, PostedExpense } from '@family/shared';
import { monthlyPlan, validDate, validateHousehold } from './planning';

export function householdDate(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Busingen',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Post each due occurrence once; recorded expenses stay immutable after plan edits. */
export function postDueRecurringExpenses(
  document: HouseholdPlan,
  today: string,
): HouseholdPlan {
  if (!validDate(today)) throw new Error('Choose a valid processing date.');
  if (!document.expenses.length) return document;
  const start = document.recurringPostingStartMonth ?? today.slice(0, 7);
  const known = new Set([
    ...document.ledger.map((entry) => entry.id),
    ...document.deletedTestEntryIds,
  ]);
  const additions: PostedExpense[] = [];
  for (let month = start; month <= today.slice(0, 7);) {
    for (const expense of monthlyPlan(document, month).expenses) {
      const id = `recurring:${month}:${expense.id}`;
      if (
        expense.due > today ||
        expense.due <
          (document.freshStarts.at(-1)?.recurringFromDate ?? '2000-01-01') ||
        known.has(id)
      )
        continue;
      if (document.ledger.length + additions.length >= 3000)
        throw new Error(
          'Automatic payments exceed the supported history size. Export your household for review.',
        );
      additions.push({
        id,
        kind: 'expense',
        recurring: { expenseId: expense.id, month },
        description: expense.name,
        amountMinor: expense.amountMinor,
        date: expense.due,
        // Stable metadata lets devices independently record the same occurrence.
        createdAt: `${expense.due}T00:00:00.000Z`,
        actor: 'automatic',
        payer: 'household',
        source: 'household',
        fund: 'operating',
        splitMode: 'amount',
        splitInput: [0, 0, expense.amountMinor],
        shares: [0, 0, expense.amountMinor],
        category: expense.category,
        labels: [...expense.labels],
      });
    }
    const [year, index] = month.split('-').map(Number);
    month = `${year + (index === 12 ? 1 : 0)}-${String((index % 12) + 1).padStart(2, '0')}`;
  }
  if (!additions.length && start === document.recurringPostingStartMonth)
    return document;
  const next = {
    ...document,
    recurringPostingStartMonth: start,
    ledger: [...document.ledger, ...additions],
  };
  validateHousehold(next);
  return next;
}
