import { expect, test, type Page } from '@playwright/test';
import { initialHousehold } from '@family/domain';
import {
  addEntry,
  closeHomeHistory,
  navigate,
  openHomeHistory,
} from './helpers';

async function seed(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-03T12:00:00Z'));
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Add entry', exact: true }),
  ).toBeEnabled();
  const document = {
    ...initialHousehold(),
    memberNames: ['Alex', 'Sam'],
    savingsTargets: [{ month: '2026-11', amountMinor: 20000 }],
    incomes: [{ month: '2026-11', amountsMinor: [300000, 400000] }],
    expenses: [
      {
        id: 'rent',
        name: 'Scheduled rent',
        amountMinor: 80000,
        firstDueDate: '2026-11-01',
        endDate: null,
        archivedFromMonth: null,
        category: 'Home & bills',
        labels: ['housing', 'fixed'],
      },
      {
        id: 'utilities',
        name: 'Scheduled utilities',
        amountMinor: 5000,
        firstDueDate: '2026-11-05',
        endDate: null,
        archivedFromMonth: null,
        category: 'Home & bills',
        labels: ['utilities'],
      },
    ],
  };
  await page.evaluate(async (document) => {
    localStorage.setItem('family-active-member', '0');
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('family-manager-v1', 2);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('household', 'readwrite');
        tx.objectStore('household').put(
          { document, base: null, sha: null, pending: true },
          'current',
        );
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      request.onerror = () => reject(request.error);
    });
  }, document);
  await page.reload();
}

test('due household payments reduce operating funds once, retain labels, and catch up on returning to the app', async ({
  page,
}) => {
  await seed(page);
  await expect(page.getByTestId('operating-funds')).toHaveText('-€800.00');
  await expect(page.getByTestId('savings-funds')).toHaveText('€0.00');
  await expect(page.getByTestId('balance-a')).toHaveText('€0.00');
  await expect(page.getByTestId('balance-b')).toHaveText('€0.00');
  await openHomeHistory(page, 'entries');
  await expect(page.locator('.activity-row')).toHaveCount(1);
  const rent = page
    .locator('.activity-row')
    .filter({ hasText: 'Scheduled rent' });
  await rent.locator('.entry-details > summary').click();
  await expect(rent).toContainText('Added automatically from recurring plan');
  await expect(rent).toContainText('2026-12-01');
  await expect(rent).toContainText('housing · fixed');
  await expect(rent).toContainText('operating funds');
  await openHomeHistory(page, 'spending');
  await page.getByLabel('Spending scope').selectOption('household');
  await expect(page.getByTestId('actual-spending-total')).toHaveText('€800.00');
  await page.reload();
  await openHomeHistory(page, 'entries');
  await expect(page.locator('.activity-row')).toHaveCount(1);
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.activity-row')).toHaveCount(2);
  await closeHomeHistory(page);
  await expect(page.getByTestId('operating-funds')).toHaveText('-€850.00');
  await navigate(page, 'Monthly plan');
  await expect(page.getByTestId('operating-target')).toHaveText('€850.00');
  await expect(page.getByLabel('Monthly savings', { exact: true })).toHaveValue(
    '200.00',
  );
});

test('automatic posting waits for an unfinished entry and saving a due recurring plan records it immediately', async ({
  page,
}) => {
  await seed(page);
  await addEntry(page);
  await page
    .getByLabel('Expense description', { exact: true })
    .fill('Keep this draft');
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByLabel('Expense description', { exact: true }),
  ).toHaveValue('Keep this draft');
  await expect(page.getByTestId('operating-funds')).toHaveText('-€800.00');
  await page
    .getByRole('form', { name: 'Add expense', exact: true })
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  await expect(page.getByTestId('operating-funds')).toHaveText('-€850.00');
  await navigate(page, 'Monthly plan');
  await page
    .getByRole('button', { name: 'Add recurring expense', exact: true })
    .click();
  await page.getByLabel('Expense name', { exact: true }).fill('Internet');
  await page.getByLabel('Monthly amount', { exact: true }).fill('30');
  await page.getByLabel('First due date', { exact: true }).fill('2026-12-05');
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await navigate(page, 'Overview');
  await expect(page.getByTestId('operating-funds')).toHaveText('-€880.00');
  await openHomeHistory(page, 'entries');
  await expect(page.locator('.activity-row')).toHaveCount(3);
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Internet' }),
  ).toHaveCount(1);
});
