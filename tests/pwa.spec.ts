import {
  openHomeHistory,
  closeHomeHistory,
  addEntry,
  handleNextDialog,
  confirm,
  connect,
  navigate,
  setSavings,
} from './helpers';

import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('scheduled household payments catch up offline and stay deduplicated across reloads', async ({
  page,
  context,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-03T12:00:00Z'));
  await page.goto('./');
  await navigate(page, 'Monthly plan');
  await page
    .getByRole('button', { name: 'Add recurring expense', exact: true })
    .click();
  await page
    .getByLabel('Expense name', { exact: true })
    .fill('Offline scheduled bill');
  await page.getByLabel('Monthly amount', { exact: true }).fill('30');
  await page.getByLabel('First due date', { exact: true }).fill('2026-12-05');
  await page.getByLabel('Labels', { exact: true }).fill('monthly');
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await navigate(page, 'Overview');
  await confirm(page, '0');
  await confirm(page, '1');
  await expect(page.getByTestId('operating-funds')).toHaveText('€30.00');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          { once: true },
        ),
      );
  });
  await context.setOffline(true);
  await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
  await page.reload();
  await expect(page.getByTestId('operating-funds')).toHaveText('€0.00');
  await openHomeHistory(page, 'entries');
  await expect(page.locator('.activity-row')).toHaveCount(1);
  await expect(page.locator('.activity-row')).toContainText(
    'Offline scheduled bill',
  );
  await page.reload();
  await expect(page.getByTestId('operating-funds')).toHaveText('€0.00');
  await openHomeHistory(page, 'entries');
  await expect(page.locator('.activity-row')).toHaveCount(1);
});

test('branch-published PWA keeps plans and confirmed funds offline', async ({
  page,
  context,
}) => {
  await page.goto('./');
  await setSavings(page, '200');
  await confirm(page, '0');
  await expect(page.getByTestId('savings-funds')).toHaveText('€100.00');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => resolve(),
          { once: true },
        ),
      );
  });
  const manifest = await page.evaluate(async () =>
    (
      await fetch(
        document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href,
      )
    ).json(),
  );
  expect(manifest.display).toBe('standalone');
  const identity = new URL(manifest.id, new URL(page.url()).origin + '/');
  expect(identity.pathname).toBe('/family-app/');
  expect(identity.pathname).not.toBe('/');
  expect(manifest.start_url).toBe('/family-app/');
  expect(manifest.scope).toBe('/family-app/');

  expect(manifest.icons).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ sizes: '192x192' }),
      expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
    ]),
  );
  await context.setOffline(true);
  await page.reload();
  const offlineId = await page.evaluate(
    async () =>
      (
        await (
          await fetch(
            document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!
              .href,
          )
        ).json()
      ).id,
  );
  expect(offlineId).toBe('/family-app/');
  await expect(page.getByTestId('savings-funds')).toHaveText('€100.00');
  await navigate(page, 'Settings');
  await page.getByLabel('Your identity').click();
  await expect(
    page.getByRole('dialog', { name: 'Your identity', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Settings', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Overview', exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId('savings-funds')).toHaveText('€100.00');
  await confirm(page, '1');
  await expect(page.getByTestId('savings-funds')).toHaveText('€200.00');
  await page.reload();
  await expect(page.getByTestId('savings-funds')).toHaveText('€200.00');
  await addEntry(page);
  await expect(page.getByLabel('Quick paid by')).toBeVisible();
  await expect(page.getByLabel('Quick expense type')).toBeVisible();
  await expect(page.getByLabel('Split method')).toHaveCount(0);
  await page.getByLabel('Expense description').fill('Offline purchase');
  await page.getByLabel('Expense amount', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Save expense', exact: true }).click();
  await expect(page.getByTestId('balance-b')).toHaveText('+€10.00');
  await openHomeHistory(page, 'spending');
  for (const [scope, total] of [
    ['a', '€10.00'],
    ['b', '€10.00'],
    ['household', '€0.00'],
    ['total', '€20.00'],
  ]) {
    await page.getByLabel('Spending scope').selectOption(scope);
    await openHomeHistory(page, 'spending');
    await expect(page.getByTestId('actual-spending-total')).toHaveText(total);
  }
  await page.reload();
  await expect(page.getByTestId('balance-b')).toHaveText('+€10.00');
  await openHomeHistory(page, 'funds');
  await page
    .getByRole('button', { name: 'Move or withdraw funds', exact: true })
    .click();
  await page.getByLabel('Fund movement amount').fill('20');
  await page
    .getByLabel('Fund movement description')
    .fill('Offline savings transfer');
  const handledDialog1 = handleNextDialog(page, (d) => d.accept());
  await page
    .getByRole('button', { name: 'Record movement', exact: true })
    .click();
  await handledDialog1;
  await expect(page.getByTestId('savings-funds')).toHaveText('€180.00');
  await expect(page.getByTestId('operating-funds')).toHaveText('€20.00');
  await page.reload();
  await expect(page.getByTestId('savings-funds')).toHaveText('€180.00');
  await expect(page.getByTestId('balance-b')).toHaveText('+€10.00');
  // Visit the lazy chart view for the first time while offline.
  await navigate(page, 'Charts');
  await expect(
    page.getByTestId('history-chart').locator('canvas').first(),
  ).toBeVisible();
  await expect(page.getByTestId('chart-value')).toHaveText('€20.00');
  await page.getByLabel('Chart series').selectOption('savings');
  await expect(page.getByTestId('chart-value')).toHaveText('€180.00');
  await page.getByLabel('Chart series').selectOption('operating');
  await expect(page.getByTestId('chart-value')).toHaveText('€20.00');
  await navigate(page, 'Overview');
  const handledDialog2 = handleNextDialog(page, (d) => d.accept());
  await closeHomeHistory(page);
  await page
    .getByRole('button', {
      name: 'Retract my savings confirmation',
      exact: true,
    })
    .click();
  await handledDialog2;
  await expect(page.getByTestId('savings-funds')).toHaveText('€80.00');
  await page.reload();
  await expect(page.getByTestId('savings-funds')).toHaveText('€80.00');
  await expect(
    page.getByRole('button', {
      name: 'Confirm my savings transfer',
      exact: true,
    }),
  ).toBeVisible();
  await navigate(page, 'Settings');
  await page.getByLabel('First member net monthly income').fill('2200');
  await page.getByLabel('Second member net monthly income').fill('3400');
  await page.getByRole('button', { name: 'Save members', exact: true }).click();
  await navigate(page, 'Investments');
  await expect(page.getByTestId('annual-household-income')).toHaveText(
    '€67,200.00',
  );
  await page
    .getByText('2 · Rates & purchase assumptions', { exact: true })
    .click();
  await page.getByLabel('Full repayment term (years)').fill('20');
  await page.reload();
  await navigate(page, 'Investments');
  await expect(page.getByTestId('annual-household-income')).toHaveText(
    '€67,200.00',
  );
  await page
    .getByText('2 · Rates & purchase assumptions', { exact: true })
    .click();
  await expect(page.getByLabel('Full repayment term (years)')).toHaveValue(
    '20',
  );
  await navigate(page, 'Travel');
  await page.getByRole('button', { name: 'Add trip', exact: true }).click();
  await page.getByLabel('Trip name', { exact: true }).fill('Offline holiday');
  await page
    .getByLabel('Other planned expenses per person (€)', { exact: true })
    .fill('250');
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  const offlineTrip = page.getByRole('region', {
    name: 'Trip: Offline holiday',
    exact: true,
  });
  await offlineTrip
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('50');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await expect(offlineTrip).toContainText('€50.00 / €2,213.50');
  await page.reload();
  await navigate(page, 'Travel');
  await expect(offlineTrip).toContainText('€50.00 / €2,213.50');
  await navigate(page, 'Monthly plan');
  await closeHomeHistory(page);
  await page.getByLabel('Planning month').fill('2030-01');
  await page
    .getByRole('button', { name: 'Add recurring expense', exact: true })
    .click();
  await page
    .getByLabel('Expense name', { exact: true })
    .fill('Offline recurring');
  await page.getByLabel('Monthly amount', { exact: true }).fill('100');
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await closeHomeHistory(page);
  await page.getByLabel('Planning month').fill('2030-03');
  const offlineSchedule = page
    .locator('.expense-row')
    .filter({ hasText: 'Offline recurring' });
  await offlineSchedule.getByText('Manage', { exact: true }).click();
  await offlineSchedule
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await page.getByLabel('Monthly amount', { exact: true }).fill('150');
  await page
    .getByRole('button', { name: 'Apply edit to plan', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await page.reload();
  await navigate(page, 'Monthly plan');
  await closeHomeHistory(page);
  await page.getByLabel('Planning month').fill('2030-02');
  await expect(page.getByTestId('operating-target')).toHaveText('€100.00');
  await closeHomeHistory(page);
  await page.getByLabel('Planning month').fill('2030-03');
  await expect(page.getByTestId('operating-target')).toHaveText('€150.00');
  // The fictional history chunk is precached, even before the first sample visit.
  await page.goto('./?demo=1');
  await expect(
    page.getByText(/Sample household · changes reset on reload/),
  ).toBeVisible();
  await navigate(page, 'Charts');
  await page.getByLabel('Chart series').selectOption('savings');
  await expect(page.getByTestId('chart-value')).not.toHaveText('€0.00');
  await page.goto('./');
  await expect(page.getByTestId('savings-funds')).toHaveText('€80.00');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('devices synchronize plans, recover conflicts and merge independent offline confirmations', async ({
  browser,
  page,
  context,
}) => {
  test.setTimeout(60000);
  const secondContext = await browser.newContext();
  const second = await secondContext.newPage();
  let remote: { content: string; sha: string } | null = null;
  let writes = 0;
  for (const device of [page, second]) {
    await device.route(
      /^https:\/\/api\.github\.com\/repos\/jmsett\/family-data(?:\/.*)?$/,
      async (route) => {
        const request = route.request(),
          headers = { 'Access-Control-Allow-Origin': '*' };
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
          expect(
            Buffer.from(body.content, 'base64').toString('utf8'),
          ).not.toContain('github_pat_fake_test_only');
          if ((remote?.sha ?? undefined) !== body.sha)
            return route.fulfill({ status: 409, json: {}, headers });
          writes++;
          remote = { content: body.content, sha: `sha-${writes}` };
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
    await device.goto('http://localhost:4173/family-app/');
  }
  const status = (device: typeof page) =>
    device
      .getByRole('region', { name: 'Device synchronization' })
      .getByRole('status');
  await setSavings(page, '200');
  await connect(page);
  await expect(status(page)).toContainText('Synced with');
  expect(writes).toBe(1);
  await page.reload();
  await navigate(page, 'Settings');
  await page.getByText('Sync & backups', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeVisible();
  await expect(page.getByLabel('GitHub token')).toHaveCount(0);
  await expect(status(page)).toContainText('Synced with');
  expect(writes).toBe(1);

  await connect(second);
  await expect(status(second)).toContainText('Synced with');
  await second.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(second.getByLabel('GitHub token')).toBeVisible();
  await second.reload();
  await navigate(second, 'Settings');
  await second.getByText('Sync & backups', { exact: true }).click();
  await expect(second.getByLabel('GitHub token')).toBeVisible();

  await setSavings(second, '300');
  await setSavings(page, '250');
  await navigate(page, 'Settings');
  await expect.poll(() => writes).toBe(2);
  await expect(status(page)).toContainText('Synced with');
  await connect(second);
  await expect(status(second)).toContainText('Both devices changed');
  expect(writes).toBe(2);
  const download = second.waitForEvent('download');
  await second.getByRole('button', { name: 'Export household JSON' }).click();
  const backup = await download;
  expect(backup.suggestedFilename()).toBe('family-household.json');
  expect(await readFile((await backup.path())!, 'utf8')).not.toContain(
    'github_pat_fake_test_only',
  );
  const handledDialog3 = handleNextDialog(second, (dialog) => dialog.accept());
  await second.getByRole('button', { name: 'Recover from GitHub' }).click();
  await handledDialog3;
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Monthly plan');
  await expect(
    second.getByLabel('Monthly savings', { exact: true }),
  ).toHaveValue('250.00');
  await context.setOffline(true);
  await secondContext.setOffline(true);
  await confirm(page, '0');
  await confirm(second, '1');
  await expect(page.getByTestId('savings-funds')).toHaveText('€125.00');
  await expect(second.getByTestId('savings-funds')).toHaveText('€125.00');
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(() => writes).toBe(3);
  await secondContext.setOffline(false);
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect.poll(() => writes).toBe(4);
  await expect(status(second)).toContainText('Synced with');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(page, 'Overview');
  await navigate(second, 'Overview');
  await expect(page.getByTestId('savings-funds')).toHaveText('€250.00');
  await expect(second.getByTestId('savings-funds')).toHaveText('€250.00');
  expect(writes).toBe(4);
  // Independent offline purchases merge into one shared ledger.
  await context.setOffline(true);
  await secondContext.setOffline(true);
  for (const [device, description, amount] of [
    [page, 'Offline dinner', '20'],
    [second, 'Offline tickets', '10'],
  ] as const) {
    await addEntry(device);
    await device.getByLabel('Expense description').fill(description);
    await device.getByLabel('Expense amount', { exact: true }).fill(amount);
    await device
      .getByRole('button', { name: 'Save expense', exact: true })
      .click();
    await expect(device.getByRole('form', { name: 'Add expense' })).toHaveCount(
      0,
    );
  }
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await secondContext.setOffline(false);
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  for (const device of [page, second]) {
    await navigate(device, 'Overview');
    await expect(device.getByTestId('balance-a')).toHaveText('+€5.00');
    await openHomeHistory(device, 'spending');
    await openHomeHistory(device, 'spending');
    await expect(device.getByTestId('actual-spending-total')).toHaveText(
      '€30.00',
    );
    for (const [scope, total] of [
      ['a', '€15.00'],
      ['b', '€15.00'],
      ['household', '€0.00'],
      ['total', '€30.00'],
    ]) {
      await device.getByLabel('Spending scope').selectOption(scope);
      await openHomeHistory(device, 'spending');
      await expect(device.getByTestId('actual-spending-total')).toHaveText(
        total,
      );
    }
  }
  await context.setOffline(true);
  await expect(
    page.getByRole('heading', { name: 'Suggested payments', exact: true }),
  ).not.toBeVisible();
  await closeHomeHistory(page);
  await page.getByText('Settle up', { exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Suggested payments', exact: true }),
  ).toBeVisible();
  await closeHomeHistory(page);
  await page
    .getByRole('button', { name: 'Record a payment', exact: true })
    .click();
  const handledDialog4 = handleNextDialog(page, (d) => d.accept());
  await closeHomeHistory(page);
  await page
    .getByRole('button', { name: 'Record payment', exact: true })
    .click();
  await handledDialog4;
  await expect(page.getByTestId('balance-a')).toHaveText('€0.00');
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Overview');
  await expect(second.getByTestId('balance-a')).toHaveText('€0.00');
  // A dated offline movement changes the accounts on both devices, never spending/debt.
  await navigate(page, 'Overview');
  await context.setOffline(true);
  await openHomeHistory(page, 'funds');
  await page
    .getByRole('button', { name: 'Move or withdraw funds', exact: true })
    .click();
  await page.getByLabel('Fund movement amount').fill('20');
  await page
    .getByLabel('Fund movement description')
    .fill('Offline fund movement');
  const handledDialog5 = handleNextDialog(page, (d) => d.accept());
  await page
    .getByRole('button', { name: 'Record movement', exact: true })
    .click();
  await handledDialog5;
  await expect(page.getByTestId('savings-funds')).toHaveText('€230.00');
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Overview');
  await expect(second.getByTestId('savings-funds')).toHaveText('€230.00');
  await expect(second.getByTestId('operating-funds')).toHaveText('€20.00');
  await expect(second.getByTestId('balance-a')).toHaveText('€0.00');
  // An offline retraction must survive another device uploading a stale confirmation.
  await navigate(page, 'Overview');
  await context.setOffline(true);
  await secondContext.setOffline(true);
  const handledDialog6 = handleNextDialog(page, (d) => d.accept());
  await closeHomeHistory(page);
  await page
    .getByRole('button', {
      name: 'Retract my savings confirmation',
      exact: true,
    })
    .click();
  await handledDialog6;
  await expect(page.getByTestId('savings-funds')).toHaveText('€105.00');
  await addEntry(second);
  await second.getByLabel('Expense description').fill('Stale device snack');
  await second.getByLabel('Expense amount', { exact: true }).fill('2');
  await second
    .getByRole('button', { name: 'Save expense', exact: true })
    .click();
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await secondContext.setOffline(false);
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Overview');
  await expect(second.getByTestId('savings-funds')).toHaveText('€105.00');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(page, 'Overview');
  const handledDialog7 = handleNextDialog(page, (d) => d.accept());
  await closeHomeHistory(page);
  await page
    .getByRole('button', { name: 'Confirm my savings transfer', exact: true })
    .click();
  await handledDialog7;
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Overview');
  await expect(second.getByTestId('savings-funds')).toHaveText('€230.00');
  const uploaded = JSON.parse(
    Buffer.from(remote!.content, 'base64').toString('utf8'),
  );
  // Income and funding rules synchronize as effective-month plan settings.
  await navigate(page, 'Settings');
  await page.getByLabel('First member net monthly income').fill('2000');
  await page.getByLabel('Second member net monthly income').fill('3000');
  await page.getByRole('button', { name: 'Save members', exact: true }).click();
  await navigate(page, 'Monthly plan');
  await page.getByLabel('Contribution method').selectOption('income');
  await page.getByRole('button', { name: 'Save monthly plan' }).click();
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Investments');
  await expect(second.getByTestId('annual-household-income')).toHaveText(
    '€60,000.00',
  );
  await navigate(second, 'Monthly plan');
  await expect(second.getByLabel('Contribution method')).toHaveValue('income');
  await expect(second.getByTestId('operating-target')).toHaveText('€2,000.00');
  await navigate(second, 'Overview');
  // A new target never rewrites previously confirmed €125 contributions.
  await expect(second.getByTestId('savings-funds')).toHaveText('€230.00');
  await context.setOffline(true);
  await navigate(page, 'Travel');
  await page.getByRole('button', { name: 'Add trip', exact: true }).click();
  await page.getByLabel('Trip name', { exact: true }).fill('Synced Rome');
  await page
    .getByLabel('Other planned expenses per person (€)', { exact: true })
    .fill('250');
  await page.getByLabel('Member B is going').uncheck();
  await page
    .getByRole('button', { name: 'Separate flights', exact: true })
    .click();
  await page
    .getByLabel('Outbound flight per person (€)', { exact: true })
    .fill('70');
  await page
    .getByLabel('Return flight per person (€)', { exact: true })
    .fill('130');
  await page.getByLabel('Completed trip', { exact: true }).check();
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  await page
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('100');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Travel');
  const syncedTrip = second.getByRole('region', {
    name: 'Trip: Synced Rome',
    exact: true,
  });
  await expect(syncedTrip.getByRole('progressbar')).toHaveCount(1);
  await expect(syncedTrip).toContainText('€100.00 / €1,106.75');
  await expect(syncedTrip.locator('.trip-traveler-caption')).toHaveText(
    'Member A',
  );
  await context.setOffline(true);
  await navigate(page, 'Monthly plan');
  await closeHomeHistory(page);
  await page.getByLabel('Planning month').fill('2030-01');
  await page
    .getByRole('button', { name: 'Add recurring expense', exact: true })
    .click();
  await page
    .getByLabel('Expense name', { exact: true })
    .fill('Synced recurring');
  await page.getByLabel('Monthly amount', { exact: true }).fill('100');
  await page.getByRole('button', { name: 'Add to plan', exact: true }).click();
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await closeHomeHistory(page);
  await page.getByLabel('Planning month').fill('2030-03');
  const recurring = page
    .locator('.expense-row')
    .filter({ hasText: 'Synced recurring' });
  await recurring.getByText('Manage', { exact: true }).click();
  await recurring.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Monthly amount', { exact: true }).fill('120');
  await page
    .getByRole('button', { name: 'Apply edit to plan', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Monthly plan');
  await closeHomeHistory(second);
  await second.getByLabel('Planning month').fill('2030-03');
  await expect(
    second.locator('.expense-row').filter({ hasText: 'Synced recurring' }),
  ).toContainText('€120.00');
  await closeHomeHistory(second);
  await second.getByLabel('Planning month').fill('2030-02');
  await expect(
    second.locator('.expense-row').filter({ hasText: 'Synced recurring' }),
  ).toContainText('€100.00');
  expect(
    JSON.parse(Buffer.from(remote!.content, 'base64').toString('utf8'))
      .expenseChanges,
  ).toHaveLength(1);
  await context.setOffline(true);
  await navigate(page, 'Monthly plan');
  await recurring.getByText('Manage', { exact: true }).click();
  const handledDialog8 = handleNextDialog(page, (d) => d.accept());
  await recurring.getByRole('button', { name: 'Delete', exact: true }).click();
  await handledDialog8;
  await page
    .getByRole('button', { name: 'Save monthly plan', exact: true })
    .click();
  await expect(page.locator('.message.success')).toBeVisible();
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(page)).toContainText('Synced with');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now' }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Monthly plan');
  await expect(
    second.locator('.expense-row').filter({ hasText: 'Synced recurring' }),
  ).toHaveCount(0);
  const withIncome = JSON.parse(
    Buffer.from(remote!.content, 'base64').toString('utf8'),
  );
  expect(withIncome.expenses).toHaveLength(0);
  expect(withIncome.expenseChanges).toHaveLength(0);
  expect(withIncome.trips).toHaveLength(1);
  expect(withIncome.trips[0].allocatedMinor).toBe(10000);
  expect(withIncome.trips[0].otherMinor).toBe(25000);
  expect(withIncome.trips[0]).toMatchObject({
    travelers: [0],
    additionalTravelers: 0,
    completed: true,
    flightMode: 'separate',
    flightPerPersonMinor: 7000,
    returnFlightPerPersonMinor: 13000,
    hotelMode: 'per-person',
    otherMode: 'per-person',
  });
  expect(withIncome.incomes).toHaveLength(1);
  expect(withIncome.fundingRules).toHaveLength(1);
  expect(uploaded.ledger).toHaveLength(5);
  expect(uploaded.transfers).toHaveLength(3);
  expect(uploaded.transferRetractions).toHaveLength(1);
  expect(uploaded.schemaVersion).toBe(13);
  // A second device's old ledger must not restore explicitly deleted test data.
  await context.setOffline(true);
  await secondContext.setOffline(true);
  await navigate(page, 'Settings');
  await page.locator('.test-activity-cleanup > summary').click();
  const cleanupDownload = page.waitForEvent('download');
  await page
    .getByRole('button', {
      name: 'Delete test expenses and settlements',
      exact: true,
    })
    .click();
  await page.getByRole('dialog').getByTestId('confirm-action').click();
  await cleanupDownload;
  await expect(
    page.locator('.test-activity-cleanup').getByRole('status'),
  ).toContainText('Test expenses and settlements deleted');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(status(page)).toContainText('Synced with');
  await secondContext.setOffline(false);
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(status(second)).toContainText('Synced with');
  const afterCleanup = JSON.parse(
    Buffer.from(remote!.content, 'base64').toString('utf8'),
  );
  expect(afterCleanup.ledger).toHaveLength(1);
  expect(afterCleanup.ledger[0].kind).toBe('fund-movement');
  expect(afterCleanup.deletedTestEntryIds).toHaveLength(4);
  for (const field of [
    'memberNames',
    'expenses',
    'expenseChanges',
    'savingsTargets',
    'incomes',
    'fundingRules',
    'trips',
    'transfers',
    'transferRetractions',
    'legacyDrafts',
  ])
    expect(afterCleanup[field]).toEqual(withIncome[field]);
  await second.locator('.test-activity-cleanup > summary').click();
  await expect(
    second.getByRole('button', {
      name: 'Delete test expenses and settlements',
      exact: true,
    }),
  ).toBeDisabled();
  await second.reload();
  await navigate(second, 'Settings');
  await second.locator('.test-activity-cleanup > summary').click();
  await expect(
    second.getByRole('button', {
      name: 'Delete test expenses and settlements',
      exact: true,
    }),
  ).toBeDisabled();
  // A standalone debt created offline synchronizes without becoming spending.
  await second.getByText('Sync & backups', { exact: true }).click();
  await context.setOffline(true);
  await navigate(page, 'Overview');
  await addEntry(page);
  await page.getByLabel('Entry type').selectOption('debt');
  const debtForm = page.getByRole('form', { name: 'Add debt', exact: true });
  await debtForm.getByLabel('Who owes', { exact: true }).selectOption('b');
  await debtForm
    .getByLabel('Who is owed', { exact: true })
    .selectOption('household');
  await debtForm.getByLabel('Debt amount').fill('25');
  await debtForm.getByLabel('Debt description').fill('Excess household money');
  await debtForm
    .getByRole('button', { name: 'Save debt', exact: true })
    .click();
  await expect(debtForm).toHaveCount(0);
  await context.setOffline(false);
  await navigate(page, 'Settings');
  await page.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(status(page)).toContainText('Synced with');
  await second.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(status(second)).toContainText('Synced with');
  await navigate(second, 'Overview');
  await expect(second.getByTestId('balance-b')).toHaveText('−€25.00');
  await expect(second.getByTestId('balance-household')).toHaveText('+€25.00');
  await openHomeHistory(second, 'spending');
  await openHomeHistory(second, 'spending');
  await expect(second.getByTestId('actual-spending-total')).toHaveText('€0.00');
  await closeHomeHistory(second);
  await second.getByText('Settle up', { exact: true }).click();
  await closeHomeHistory(second);
  await second
    .getByRole('button', {
      name: 'Record payment from Member B to Household',
      exact: true,
    })
    .click();
  await second.getByLabel('Settlement amount').fill('10');
  const acceptedDebtPayment = handleNextDialog(second, (dialog) =>
    dialog.accept(),
  );
  await closeHomeHistory(second);
  await second
    .getByRole('button', { name: 'Record payment', exact: true })
    .click();
  await acceptedDebtPayment;
  await expect(second.getByTestId('balance-b')).toHaveText('−€15.00');
  await openHomeHistory(second, 'spending');
  await expect(second.getByTestId('actual-spending-total')).toHaveText('€0.00');
  await navigate(second, 'Settings');
  await second.getByRole('button', { name: 'Sync now', exact: true }).click();
  await expect(status(second)).toContainText('Synced with');
  const withDebt = JSON.parse(
    Buffer.from(remote!.content, 'base64').toString('utf8'),
  );
  expect(
    withDebt.ledger.filter(
      (entry: { kind: string }) => entry.kind === 'expense',
    ),
  ).toHaveLength(0);
  expect(
    withDebt.ledger.find((entry: { kind: string }) => entry.kind === 'debt'),
  ).toMatchObject({
    debtor: 'b',
    creditor: 'household',
    amountMinor: 2500,
    note: 'Excess household money',
  });
  await secondContext.close();
});

test('invalid tokens are not remembered after reopening the app', async ({
  page,
}) => {
  await page.route(
    /^https:\/\/api\.github\.com\/repos\/jmsett\/family-data(?:\/.*)?$/,
    (route) =>
      route.fulfill({
        status: 401,
        json: {},
        headers: { 'Access-Control-Allow-Origin': '*' },
      }),
  );
  await page.goto('./');
  await connect(page);
  const status = page
    .getByRole('region', { name: 'Device synchronization' })
    .getByRole('status');
  await expect(status).toContainText('invalid or expired');
  await page.reload();
  await navigate(page, 'Settings');
  await page.getByText('Sync & backups', { exact: true }).click();
  await expect(page.getByLabel('GitHub token')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync now' })).toHaveCount(0);
});

test('background synchronization keeps navigation available while financial editing is locked', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route(
    /^https:\/\/api\.github\.com\/repos\/jmsett\/family-data(?:\/.*)?$/,
    async (route) => {
      const url = route.request().url();
      if (!url.includes('/contents/'))
        return route.fulfill({
          json: { private: true, default_branch: 'main' },
          headers: { 'Access-Control-Allow-Origin': '*' },
        });
      if (url.includes('/contents/household.json') && !held) {
        held = true;
        await gate;
      }
      return route.fulfill({
        status: 404,
        json: {},
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    },
  );
  await page.goto('./');
  await connect(page);
  const status = page
    .getByRole('region', { name: 'Device synchronization' })
    .getByRole('status');
  await expect(status).toContainText('Synchronizing');
  await expect(
    page.getByRole('button', { name: 'Overview', exact: true }),
  ).toBeEnabled();
  await navigate(page, 'Overview');
  await navigate(page, 'Monthly plan');
  await expect(
    page.getByRole('button', { name: 'Add recurring expense', exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel('Planning month')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Settings', exact: true }),
  ).toBeEnabled();
  await navigate(page, 'Settings');
  await expect(page.getByLabel('Your identity')).toBeDisabled();
  release();
  await expect(status).toContainText('No saved changes to sync');
  await expect(page.getByLabel('Your identity')).toBeEnabled();
});
