import {
  openHomeHistory,
  addEntry,
  handleNextDialog,
  confirm,
  navigate,
  setSavings,
} from './helpers';

import { expect, test } from '@playwright/test';

test('trips are ordered by date and history opens only from its icon', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await navigate(page, 'Travel');
  for (const [name, start, end] of [
    ['Later trip', '2027-06-01', '2027-06-03'],
    ['Earlier trip', '2027-01-10', '2027-01-12'],
    ['Flexible trip', '', ''],
  ] as const) {
    await page.getByRole('button', { name: 'Add trip', exact: true }).click();
    const form = page.getByRole('form', { name: 'New trip', exact: true });
    await form.getByLabel('Trip name', { exact: true }).fill(name);
    if (start) {
      await form.getByLabel('Trip departure').fill(start);
      await form.getByLabel('Trip return').fill(end);
    }
    await form.getByRole('button', { name: 'Save trip', exact: true }).click();
    await expect(form).toHaveCount(0);
  }
  await expect(page.locator('.trip-card-heading h2')).toHaveText([
    'Earlier trip',
    'Later trip',
    'Flexible trip',
  ]);
  await expect(
    page.getByRole('region', { name: 'Travel history', exact: true }),
  ).toHaveCount(0);
  const icon = page.getByRole('button', {
    name: 'Travel history',
    exact: true,
  });
  expect(
    await icon.evaluate((element) => !!element.closest('.page-heading')),
  ).toBe(true);
  await expect(
    page.locator('.trip-savings-summary .history-button'),
  ).toHaveCount(0);
  if (isMobile) await icon.tap();
  else await icon.click();
  const history = page.getByRole('dialog', {
    name: 'Travel history',
    exact: true,
  });
  await expect(history).toBeVisible();
  await history.getByLabel('Travel chart measure').click();
  await page
    .getByRole('dialog', { name: 'Travel chart measure', exact: true })
    .getByRole('option', { name: 'Money spent', exact: true })
    .click();
  await expect(history.getByLabel('Travel chart measure')).toHaveValue(
    'spentMinor',
  );
  await page.goBack();
  await expect(history).toHaveCount(0);
  await expect(icon).toBeFocused();
  await icon.click();
  await page.keyboard.press('Escape');
  await expect(history).toHaveCount(0);
  await expect(page.locator('.travel-page')).not.toContainText('earmarked');
  await expect(page.locator('.travel-page')).toContainText(
    'set aside for trips',
  );
});

test('trip costs align, explanations stay in Details, and solo travelers and flight modes persist', async ({
  page,
}) => {
  await page.goto('/');
  await navigate(page, 'Travel');
  await page.getByRole('button', { name: 'Add trip', exact: true }).click();
  const form = page.getByRole('form', { name: 'New trip', exact: true });
  await form.getByLabel('Trip name', { exact: true }).fill('Solo mountains');
  await form.getByLabel('Trip departure').fill('2030-02-10');
  await form.getByLabel('Trip return').fill('2030-02-12');
  await expect(form.getByText(/Food covers both travel dates/)).toBeHidden();
  await form.getByText('Details', { exact: true }).click();
  await expect(form.getByText(/Food covers both travel dates/)).toBeVisible();
  await form.getByText('Details', { exact: true }).click();
  const food = form.getByLabel('Daily food per person (€)', { exact: true });
  const hotel = form.getByLabel('Hotel per person / night (€)', {
    exact: true,
  });
  for (const width of [320, 360, 412, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const foodBounds = (await food.boundingBox())!;
    const hotelBounds = (await hotel.boundingBox())!;
    if (Math.abs(foodBounds.x - hotelBounds.x) > 1)
      expect(Math.abs(foodBounds.y - hotelBounds.y)).toBeLessThan(1);
    else
      expect(hotelBounds.y).toBeGreaterThan(foodBounds.y + foodBounds.height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await food.fill('30');
  await hotel.fill('40');
  await form
    .getByLabel('Other planned expenses per person (€)', { exact: true })
    .fill('50');
  await form.getByRole('checkbox', { name: 'Member B is going' }).uncheck();
  await expect(page.getByTestId('trip-budget-preview')).toHaveText('€475.50');
  await form
    .getByRole('button', { name: 'Separate flights', exact: true })
    .click();
  await form
    .getByLabel('Outbound flight per person (€)', { exact: true })
    .fill('70');
  await form
    .getByLabel('Return flight per person (€)', { exact: true })
    .fill('130');
  await form
    .getByRole('button', { name: 'Round-trip price', exact: true })
    .click();
  await expect(
    form.getByLabel('Round-trip flight per person (€)', { exact: true }),
  ).toHaveValue('200.00');
  await form
    .getByRole('button', { name: 'Separate flights', exact: true })
    .click();
  await expect(
    form.getByLabel('Outbound flight per person (€)', { exact: true }),
  ).toHaveValue('70.00');
  await expect(
    form.getByLabel('Return flight per person (€)', { exact: true }),
  ).toHaveValue('130.00');
  await form.getByRole('checkbox', { name: 'Member A is going' }).uncheck();
  await form.getByRole('button', { name: 'Save trip', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText(/Choose who is going/);
  await form.getByRole('checkbox', { name: 'Member A is going' }).check();
  await form.getByLabel('Additional travelers').fill('1');
  await expect(page.getByTestId('trip-budget-preview')).toHaveText('€951.00');
  await form.getByLabel('Additional travelers').fill('0');
  await form.getByRole('button', { name: 'Save trip', exact: true }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await navigate(page, 'Travel');
  const trip = page.getByRole('region', {
    name: 'Trip: Solo mountains',
    exact: true,
  });
  await expect(trip.locator('.trip-traveler-caption')).toHaveText('Member A');
  await trip.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(
    page.getByRole('checkbox', { name: 'Member A is going' }),
  ).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Member B is going' }),
  ).not.toBeChecked();
  await expect(
    page.getByLabel('Outbound flight per person (€)', { exact: true }),
  ).toHaveValue('70.00');
  await expect(
    page.getByLabel('Return flight per person (€)', { exact: true }),
  ).toHaveValue('130.00');
  await expect(page.getByTestId('trip-budget-preview')).toHaveText('€475.50');
});

test('travel comparison overlays completed trips on all trips and expenses filter by who traveled', async ({
  page,
}) => {
  await page.goto('/');
  await navigate(page, 'Settings');
  await page.getByLabel('Your identity').selectOption('1');
  await navigate(page, 'Travel');
  for (const [name, completed, solo] of [
    ['Solo past', true, true],
    ['Joint planned', false, false],
  ] as const) {
    await page.getByRole('button', { name: 'Add trip', exact: true }).click();
    const form = page.getByRole('form', { name: 'New trip', exact: true });
    await form.getByLabel('Trip name', { exact: true }).fill(name);
    if (solo)
      await form.getByRole('checkbox', { name: 'Member B is going' }).uncheck();
    await form
      .getByRole('checkbox', { name: 'Completed trip', exact: true })
      .setChecked(completed);
    await form.getByRole('button', { name: 'Save trip', exact: true }).click();
  }
  const chart = page.getByRole('region', {
    name: 'Travel history',
    exact: true,
  });
  await expect(chart).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Travel history', exact: true })
    .click();
  for (const [index, completed, all] of [
    [0, '1', '2'],
    [1, '1', '2'],
    [2, '0', '1'],
  ] as const) {
    await expect(
      chart
        .getByTestId(`travel-summary-${index}`)
        .getByTestId('travel-completed-value'),
    ).toHaveText(completed);
    await expect(
      chart
        .getByTestId(`travel-summary-${index}`)
        .getByTestId('travel-all-value'),
    ).toHaveText(all);
  }
  await expect(chart.locator('.travel-bar-all')).toHaveCount(3);
  await expect(chart.locator('.travel-bar-completed')).toHaveCount(3);
  const dashed = Number(
    await chart.locator('.travel-bar-all').first().getAttribute('height'),
  );
  const solid = Number(
    await chart.locator('.travel-bar-completed').first().getAttribute('height'),
  );
  expect(dashed).toBe(solid * 2);
  await page
    .getByRole('dialog', { name: 'Travel history', exact: true })
    .getByRole('button', { name: 'Close dialog' })
    .click();
  for (const [tripName, description, amount] of [
    ['Solo past', 'Solo hotel', '100'],
    ['Joint planned', 'Joint booking', '60'],
  ] as const) {
    const trip = page.getByRole('region', {
      name: `Trip: ${tripName}`,
      exact: true,
    });
    await trip.getByRole('button', { name: 'Expenses', exact: true }).click();
    await addEntry(page);
    await page
      .getByLabel('Expense description', { exact: true })
      .fill(description);
    await page.getByLabel('Expense amount', { exact: true }).fill(amount);
    // Member B pays both purchases, including the trip only Member A took.
    await page
      .getByLabel('Add trip label', { exact: true })
      .selectOption({ label: tripName });
    await page
      .getByRole('button', { name: 'Save expense', exact: true })
      .click();
    await navigate(page, 'Travel');
  }
  await page
    .getByRole('button', { name: 'Travel history', exact: true })
    .click();
  await chart.getByLabel('Travel chart measure').selectOption('spentMinor');
  for (const [index, completed, all] of [
    [0, '€100.00', '€160.00'],
    [1, '€100.00', '€130.00'],
    [2, '€0.00', '€30.00'],
  ] as const) {
    await expect(
      chart
        .getByTestId(`travel-summary-${index}`)
        .getByTestId('travel-completed-value'),
    ).toHaveText(completed);
    await expect(
      chart
        .getByTestId(`travel-summary-${index}`)
        .getByTestId('travel-all-value'),
    ).toHaveText(all);
  }
  await page
    .getByRole('dialog', { name: 'Travel history', exact: true })
    .getByRole('button', { name: 'Close dialog' })
    .click();
  await page.reload();
  await openHomeHistory(page, 'entries');
  await page.locator('.history-filter-options > summary').click();
  await page.getByLabel('History traveler').selectOption('0');
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Solo hotel' }),
  ).toBeVisible();
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Joint booking' }),
  ).toBeVisible();
  await page.getByLabel('History traveler').selectOption('1');
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Solo hotel' }),
  ).toHaveCount(0);
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Joint booking' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Reset filters', exact: true })
    .click();
  await expect(page.getByLabel('History traveler')).toHaveValue('all');
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Solo hotel' }),
  ).toBeVisible();
});

test('joint trip goals budget dates, set aside savings once, retain photos and labels, filter expenses and archive', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await setSavings(page, '4000');
  await confirm(page, '0');
  await confirm(page, '1');
  await navigate(page, 'Travel');
  await page.getByRole('button', { name: 'Add trip', exact: true }).click();
  await page.getByLabel('Trip name', { exact: true }).fill('Rome getaway');
  await page.getByLabel('Trip departure', { exact: true }).fill('2027-03-10');
  await page.getByLabel('Trip return', { exact: true }).fill('2027-03-15');
  await expect(page.getByLabel('Hotel nights', { exact: true })).toHaveValue(
    '5',
  );
  await expect(page.getByTestId('trip-budget-preview')).toHaveText('€1,518.00');
  const form = page.getByRole('form', { name: 'New trip', exact: true });
  await form.getByText('Details', { exact: true }).click();
  await form.getByLabel('Other expenses cover').selectOption('shared');
  await page
    .getByLabel('Other planned expenses · total (€)', { exact: true })
    .fill('250');
  await expect(page.getByTestId('trip-budget-preview')).toHaveText('€1,768.00');
  // A valid tiny image exercises the real upload/compression path without external photos.
  const photo = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 80;
    c.height = 40;
    const x = c.getContext('2d')!;
    x.fillStyle = '#37dbea';
    x.fillRect(0, 0, 80, 40);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.getByText('Destination picture', { exact: true }).click();
  await page
    .getByLabel('Upload destination picture', { exact: true })
    .setInputFiles({
      name: 'destination.png',
      mimeType: 'image/png',
      buffer: Buffer.from(photo, 'base64'),
    });
  await expect(page.getByAltText('Destination preview')).toBeVisible();
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  const card = page.getByRole('region', {
    name: 'Trip: Rome getaway',
    exact: true,
  });
  await expect(card).toBeVisible();
  await expect(card.getByRole('progressbar')).toHaveCount(1);
  await expect(card.getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '0',
  );
  await card
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('884');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await expect(card.getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '50',
  );
  await card.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(
    page.getByLabel('Other planned expenses · total (€)', { exact: true }),
  ).toHaveValue('250.00');
  await page.getByLabel('Trip name', { exact: true }).fill('Rome spring');
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  const renamed = page.getByRole('region', {
    name: 'Trip: Rome spring',
    exact: true,
  });
  await renamed.getByText('Budget & details', { exact: true }).click();
  const label = (
    await renamed.getByText(/^Expense label:/).innerText()
  ).replace('Expense label: ', '');
  expect(label).toContain('trip:rome-getaway-');
  await renamed.getByRole('button', { name: 'Expenses', exact: true }).click();
  await expect(page.locator('h1')).toHaveText('Overview');
  await addEntry(page);
  await page
    .getByLabel('Expense description', { exact: true })
    .fill('Rome dinner');
  await page.getByLabel('Expense amount', { exact: true }).fill('80');
  await page.getByLabel('Add trip label', { exact: true }).selectOption(label);
  await page.getByRole('button', { name: 'Save expense', exact: true }).click();
  await openHomeHistory(page, 'entries');
  await expect(
    page.locator('.activity-row').filter({ hasText: 'Rome dinner' }),
  ).toBeVisible();
  await page.locator('.history-filter-options > summary').click();
  await expect(page.getByLabel('History label', { exact: true })).toHaveValue(
    label,
  );
  await navigate(page, 'Overview');
  await openHomeHistory(page, 'entries');
  await page.locator('.history-filter-options > summary').click();
  await expect(page.getByLabel('History label', { exact: true })).toHaveValue(
    'all',
  );
  await page.getByLabel('History label', { exact: true }).selectOption(label);
  await page
    .getByRole('button', { name: 'Reset filters', exact: true })
    .click();
  await expect(page.getByLabel('History label', { exact: true })).toHaveValue(
    'all',
  );
  await page.reload();
  await navigate(page, 'Travel');
  await expect(renamed.getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '50',
  );
  await expect(page.getByAltText('Rome spring destination')).toBeVisible();
  for (const width of [320, 360, 412, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 412, height: 850 });
  await page.screenshot({
    path: `test-results/${testInfo.project.name}-travel.png`,
    fullPage: true,
  });
  await renamed.getByText('Budget & details', { exact: true }).click();
  const handledDialog1 = handleNextDialog(page, (d) => d.accept());
  await renamed
    .getByRole('button', { name: 'Archive trip', exact: true })
    .click();
  await handledDialog1;
  await expect(renamed).toHaveCount(0);
  await expect(page.getByText(/€0.00 set aside for trips/)).toBeVisible();
  await page.getByText('Archived trips (1)', { exact: true }).click();
  await page.getByRole('button', { name: 'Restore trip', exact: true }).click();
  await expect(renamed.getByRole('progressbar')).toHaveAttribute(
    'aria-valuenow',
    '0',
  );
  await navigate(page, 'Overview');
  await expect(page.getByTestId('savings-funds')).toHaveText('€4,000.00');
});
test('undated goals use estimated days, block double allocation, protect drafts and reject invalid dates', async ({
  page,
}) => {
  await page.goto('/');
  await setSavings(page, '1000');
  await confirm(page, '0');
  await navigate(page, 'Travel');
  await page.getByRole('button', { name: 'Add trip', exact: true }).click();
  await page.getByLabel('Trip name', { exact: true }).fill('Flexible holiday');
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  const first = page.getByRole('region', {
    name: 'Trip: Flexible holiday',
    exact: true,
  });
  await expect(first).toContainText('Dates flexible');
  await first
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('400');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await page.getByRole('button', { name: 'Add trip', exact: true }).click();
  await page.getByLabel('Trip name', { exact: true }).fill('Second holiday');
  await page.getByLabel('Trip departure', { exact: true }).fill('2027-03-15');
  await page.getByLabel('Trip return', { exact: true }).fill('2027-03-10');
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Return cannot precede');
  const handledDialog2 = handleNextDialog(page, (d) => d.dismiss());
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await handledDialog2;
  await expect(
    page.getByRole('form', { name: 'New trip', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Trip departure', { exact: true }).fill('');
  await page.getByLabel('Trip return', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Save trip', exact: true }).click();
  const second = page.getByRole('region', {
    name: 'Trip: Second holiday',
    exact: true,
  });
  await second
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('101');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('Not enough available');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await first
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('0');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await second
    .getByRole('button', { name: 'Set aside savings', exact: true })
    .click();
  await page.getByLabel('Trip savings set aside', { exact: true }).fill('500');
  await page
    .getByRole('button', { name: 'Save trip savings', exact: true })
    .click();
  await expect(page.getByText(/€0.00 joint savings available/)).toBeVisible();
});
