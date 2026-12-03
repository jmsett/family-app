import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { HouseholdPlan } from '@family/shared';
import { addEntry, connect, navigate } from './helpers';
import {
  readDeviceHousehold,
  seedFreshStartHousehold,
} from './fresh-start-helpers';

test('a fresh JSON replaces GitHub and an offline device without restoring old activity, retaining both backups', async ({
  page,
  browser,
}) => {
  test.setTimeout(60000);
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  let remote: { content: string; sha: string } | null = null;
  let writes = 0;
  const remoteDocument = (): HouseholdPlan =>
    JSON.parse(Buffer.from(remote!.content, 'base64').toString('utf8'));
  for (const device of [page, other]) {
    await device.clock.setFixedTime(new Date('2026-11-24T12:00:00Z'));
    await device.route(
      /^https:\/\/api\.github\.com\/repos\/jmsett\/family-data(?:\/.*)?$/,
      async (route) => {
        const headers = { 'Access-Control-Allow-Origin': '*' },
          request = route.request();
        if (request.method() === 'OPTIONS')
          return route.fulfill({
            status: 204,
            headers: {
              ...headers,
              'Access-Control-Allow-Headers': '*',
              'Access-Control-Allow-Methods': 'GET,PUT',
            },
          });
        if (!request.url().includes('/contents/'))
          return route.fulfill({
            json: { private: true, default_branch: 'main' },
            headers,
          });
        if (request.url().includes('/contents/budgets'))
          return route.fulfill({ status: 404, json: {}, headers });
        if (request.method() === 'PUT') {
          const body = request.postDataJSON();
          if (body.sha !== remote?.sha)
            return route.fulfill({ status: 409, json: {}, headers });
          remote = { content: body.content, sha: `fresh-${++writes}` };
          return route.fulfill({
            json: { content: { sha: remote.sha } },
            headers,
          });
        }
        return remote
          ? route.fulfill({ json: { ...remote, encoding: 'base64' }, headers })
          : route.fulfill({ status: 404, json: {}, headers });
      },
    );
  }
  const original = await seedFreshStartHousehold(page, '/family-app/');
  remote = {
    content: Buffer.from(JSON.stringify(original)).toString('base64'),
    sha: 'original',
  };
  await connect(page);
  const status = (device: typeof page) =>
    device
      .getByRole('region', { name: 'Device synchronization' })
      .getByRole('status');
  await expect(status(page)).toContainText('Synced with');
  await other.goto('http://localhost:4173/family-app/');
  await connect(other);
  await expect(status(other)).toContainText('Synced with');
  await other.getByLabel('Your identity').selectOption('1');
  await otherContext.setOffline(true);
  await navigate(other, 'Overview');
  await addEntry(other);
  await other.getByLabel('Entry type').selectOption('debt');
  const debt = other.getByRole('form', { name: 'Add debt', exact: true });
  await debt.getByLabel('Who owes', { exact: true }).selectOption('b');
  await debt
    .getByLabel('Who is owed', { exact: true })
    .selectOption('household');
  await debt.getByLabel('Debt amount').fill('12');
  await debt
    .getByLabel('Debt description')
    .fill('Offline activity before fresh start');
  await debt.getByRole('button', { name: 'Save debt', exact: true }).click();
  await expect(debt).toHaveCount(0);
  const oldDevice = await readDeviceHousehold(other);

  await navigate(page, 'Settings');
  const panel = page.locator('.fresh-start-panel');
  await panel.locator(':scope > summary').click();
  const downloaded = page.waitForEvent('download');
  await panel
    .getByRole('button', { name: 'Back up and start fresh', exact: true })
    .click();
  await page
    .locator('.confirmation-dialog')
    .getByTestId('confirm-action')
    .click();
  await downloaded;
  await expect(panel.getByRole('status')).toContainText('Fresh start saved');
  await expect.poll(() => remoteDocument().freshStarts.length).toBe(1);
  await expect(status(page)).toContainText('Synced with');
  const fresh = remoteDocument();
  expect(fresh.ledger).toEqual([]);
  expect(fresh.transfers).toEqual([]);
  expect(fresh.deletedTestEntryIds).toEqual([]);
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
  await panel.getByText('Backups (2)', { exact: true }).click();
  const remoteBackupDownload = page.waitForEvent('download');
  await panel
    .locator('.transfer-row')
    .filter({ hasText: 'GitHub copy' })
    .getByRole('button', { name: 'Export backup', exact: true })
    .click();
  const remoteBackup = await remoteBackupDownload;
  expect(
    JSON.parse(await readFile((await remoteBackup.path())!, 'utf8')),
  ).toEqual(original);

  await otherContext.setOffline(false);
  await navigate(other, 'Settings');
  await expect
    .poll(async () => (await readDeviceHousehold(other)).freshStarts.length)
    .toBe(1);
  await expect(status(other)).toContainText('Fresh start received');
  await expect(other.getByLabel('Your identity')).toHaveValue('1');
  const otherPanel = other.locator('.fresh-start-panel');
  await otherPanel.locator(':scope > summary').click();
  await otherPanel.getByText('Backups (1)', { exact: true }).click();
  const savedDownload = other.waitForEvent('download');
  await otherPanel
    .getByRole('button', { name: 'Export backup', exact: true })
    .click();
  const saved = await savedDownload;
  expect(JSON.parse(await readFile((await saved.path())!, 'utf8'))).toEqual(
    oldDevice,
  );
  await other.reload();
  await expect(other.getByTestId('operating-funds')).toHaveText('€0.00');
  await expect(other.getByTestId('savings-funds')).toHaveText('€0.00');
  expect((await readDeviceHousehold(other)).ledger).toEqual([]);
  await addEntry(other);
  await other.getByLabel('Entry type').selectOption('debt');
  await debt.getByLabel('Who owes', { exact: true }).selectOption('b');
  await debt
    .getByLabel('Who is owed', { exact: true })
    .selectOption('household');
  await debt.getByLabel('Debt amount').fill('5');
  await debt.getByLabel('Debt description').fill('Activity after fresh start');
  await debt.getByRole('button', { name: 'Save debt', exact: true }).click();
  await expect.poll(() => remoteDocument().ledger.length).toBe(1);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(status(page)).toContainText('Synced with');
  const synced = await readDeviceHousehold(page);
  expect(synced.ledger).toHaveLength(1);
  expect(synced.ledger[0]).toMatchObject({
    kind: 'debt',
    note: 'Activity after fresh start',
    amountMinor: 500,
  });
  expect(synced.freshStarts).toEqual(fresh.freshStarts);
  await otherContext.close();
});
