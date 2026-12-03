import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { navigate, openHomeHistory } from './helpers';
import {
  readDeviceHousehold,
  seedFreshStartHousehold,
} from './fresh-start-helpers';

test('fresh start backs up all activity, preserves setup and trips, and protects the new household against stale writes', async ({
  page,
  context,
}) => {
  const original = await seedFreshStartHousehold(page);
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date('2026-11-24T12:00:00Z'));
  await other.goto('/');
  await navigate(other, 'Monthly plan');
  await other.getByLabel('Monthly savings', { exact: true }).fill('300');
  await navigate(page, 'Settings');
  const panel = page.locator('.fresh-start-panel');
  await panel.locator(':scope > summary').click();
  const reset = panel.getByRole('button', {
    name: 'Back up and start fresh',
    exact: true,
  });
  await reset.click();
  await page
    .locator('.confirmation-dialog')
    .getByRole('button', { name: 'Cancel', exact: true })
    .click();
  expect(await readDeviceHousehold(page)).toEqual(original);
  const downloaded = page.waitForEvent('download');
  await reset.click();
  await page
    .locator('.confirmation-dialog')
    .getByTestId('confirm-action')
    .click();
  const backup = await downloaded;
  expect(backup.suggestedFilename()).toMatch(/^family-before-fresh-start-/);
  expect(JSON.parse(await readFile((await backup.path())!, 'utf8'))).toEqual(
    original,
  );
  await expect(panel.getByRole('status')).toContainText('Fresh start saved');
  const fresh = await readDeviceHousehold(page);
  expect(fresh.ledger).toEqual([]);
  expect(fresh.transfers).toEqual([]);
  expect(fresh.transferRetractions).toEqual([]);
  expect(fresh.deletedTestEntryIds).toEqual([]);
  expect(fresh.freshStarts).toHaveLength(1);
  expect(fresh.freshStarts[0].recurringFromDate).toBe('2026-11-24');
  for (const field of [
    'memberNames',
    'expenses',
    'expenseChanges',
    'savingsTargets',
    'incomes',
    'fundingRules',
    'legacyDrafts',
  ] as const)
    expect(fresh[field]).toEqual(original[field]);
  expect(fresh.trips).toEqual(
    original.trips.map((trip) => ({ ...trip, allocatedMinor: 0 })),
  );
  await panel.getByText('Backups (1)', { exact: true }).click();
  const storedDownload = page.waitForEvent('download');
  await panel
    .getByRole('button', { name: 'Export backup', exact: true })
    .click();
  const stored = await storedDownload;
  expect(JSON.parse(await readFile((await stored.path())!, 'utf8'))).toEqual(
    original,
  );
  await other
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(other.getByRole('alert')).toContainText(
    'changed in another window',
  );
  // Even with a current revision, a stale epoch must not replace this fresh start.
  const refusal = await page.evaluate(async (old) => {
    const path = '/src/storage.ts';
    const storage = await import(path);
    const current = await storage.readRecord();
    try {
      await storage.writeRecord(
        {
          ...current,
          document: { ...old, revision: current.document.revision + 1 },
        },
        current.document.revision,
      );
      return 'unexpected success';
    } catch (error) {
      return (error as Error).message;
    }
  }, original);
  expect(refusal).toContain('older or different fresh start');
  await page.reload();
  await expect(page.getByTestId('operating-funds')).toHaveText('€0.00');
  await expect(page.getByTestId('savings-funds')).toHaveText('€0.00');
  await navigate(page, 'Settings');
  await expect(page.getByLabel('Your identity')).toHaveValue('0');
  await expect(page.getByLabel('First member net monthly income')).toHaveValue(
    '2400.00',
  );
  await expect(page.getByLabel('Second member net monthly income')).toHaveValue(
    '3000.00',
  );
  await other.close();
});

test('fresh start date suppresses earlier bills across reloads and resumes payments on the next eligible due date', async ({
  page,
}) => {
  await seedFreshStartHousehold(page);
  await navigate(page, 'Settings');
  const panel = page.locator('.fresh-start-panel');
  await panel.locator(':scope > summary').click();
  await panel
    .getByLabel('Fresh start automatic payment date')
    .fill('2026-12-02');
  await panel
    .getByRole('button', { name: 'Back up and start fresh', exact: true })
    .click();
  await page
    .locator('.confirmation-dialog')
    .getByTestId('confirm-action')
    .click();
  await expect(panel.getByRole('status')).toContainText('Fresh start saved');
  await page.clock.setFixedTime(new Date('2026-12-02T12:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('operating-funds')).toHaveText('€0.00');
  expect((await readDeviceHousehold(page)).ledger).toEqual([]);
  await page.clock.setFixedTime(new Date('2027-01-01T12:00:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByLabel('Planning month').fill('2027-01');
  await expect(page.getByTestId('operating-funds')).toHaveText('-€1,000.00');
  await openHomeHistory(page, 'entries');
  await expect(page.locator('.activity-row')).toHaveCount(1);
  const doc = await readDeviceHousehold(page);
  expect(doc.ledger[0].date).toBe('2027-01-01');
  const refusal = await page.evaluate(async () => {
    const path = '/src/storage.ts';
    const storage = await import(path);
    const current = await storage.readRecord();
    try {
      await storage.saveHousehold({ ...current.document, ledger: [] });
      return 'unexpected success';
    } catch (error) {
      return (error as Error).message;
    }
  });
  expect(refusal).toContain('Financial history cannot be removed');
});
