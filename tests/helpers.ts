import { expect, type Page } from '@playwright/test';
export async function openHomeHistory(
  page: Page,
  section?: 'entries' | 'spending' | 'funds',
) {
  const dialog = page.getByRole('dialog', {
    name: 'Home history',
    exact: true,
  });
  if (!(await dialog.isVisible()))
    await page
      .getByRole('button', { name: 'Home history', exact: true })
      .click();
  await expect(dialog).toBeVisible();
  if (section) {
    const selectors = {
      entries: '.ledger-history > details',
      spending: '.category-panel > details',
      funds: '.fund-activity',
    };
    const details = dialog.locator(selectors[section]);
    if (
      !(await details.evaluate(
        (element) => (element as HTMLDetailsElement).open,
      ))
    )
      await details.locator(':scope > summary').click();
  }
}
export async function closeHomeHistory(page: Page) {
  const dialog = page.getByRole('dialog', {
    name: 'Home history',
    exact: true,
  });
  if (await dialog.isVisible()) {
    await dialog
      .getByRole('button', { name: 'Close dialog', exact: true })
      .click();
    await expect(dialog).toBeHidden();
  }
}
export async function addEntry(page: Page) {
  await closeHomeHistory(page);
  await page.getByRole('button', { name: 'Add entry', exact: true }).click();
}
export async function handleNextDialog(
  page: Page,
  handle: (dialog: {
    message: () => string;
    accept: () => Promise<void>;
    dismiss: () => Promise<void>;
  }) => unknown,
) {
  const dialog = page.locator('.confirmation-dialog');
  await expect(dialog).toBeVisible();
  const message = await dialog.locator('.dialog-message').innerText();
  await handle({
    message: () => message,
    accept: () => dialog.getByTestId('confirm-action').click(),
    dismiss: () =>
      dialog.getByRole('button', { name: 'Cancel', exact: true }).click(),
  });
  await expect(dialog).toBeHidden();
}
export async function navigate(
  page: Page,
  name:
    | 'Overview'
    | 'Monthly plan'
    | 'Charts'
    | 'Investments'
    | 'Travel'
    | 'Settings',
) {
  await closeHomeHistory(page);
  await page.bringToFront();
  const button =
    name === 'Settings'
      ? page.getByRole('button', { name, exact: true })
      : page
          .getByRole('navigation', { name: 'Main navigation' })
          .getByRole('button', { name, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-current', 'page');
}
export async function setSavings(page: Page, value: string) {
  await navigate(page, 'Monthly plan');
  await page.getByLabel('Monthly savings', { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Save monthly plan' }).click();
  await expect(page.locator('.message.success')).toContainText(
    'Saved on this device',
  );
}
export async function connect(page: Page) {
  await navigate(page, 'Settings');
  const panel = page.getByRole('region', { name: 'Device synchronization' });
  if (
    !(await panel.locator('details').getAttribute('open')) &&
    !(await panel
      .locator('details')
      .evaluate((e) => (e as HTMLDetailsElement).open))
  )
    await panel.getByText('Sync & backups', { exact: true }).click();
  await page.getByLabel('GitHub token').fill('github_pat_fake_test_only');
  await page.getByRole('button', { name: 'Connect family-data' }).click();
}
export async function confirm(page: Page, member: '0' | '1') {
  await navigate(page, 'Settings');
  await page.getByLabel('Your identity').selectOption(member);
  await navigate(page, 'Overview');
  for (const fund of ['operating', 'savings']) {
    const button = page.getByRole('button', {
      name: `Confirm my ${fund} transfer`,
      exact: true,
    });
    if (await button.count()) {
      const handledDialog1 = handleNextDialog(page, (d) => d.accept());
      await button.click();
      await handledDialog1;
      await expect(button).toHaveCount(0);
    }
  }
}
