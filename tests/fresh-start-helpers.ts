import { expect, type Page } from '@playwright/test';
import type { HouseholdPlan } from '@family/shared';
import { postDueRecurringExpenses } from '@family/domain';
import { freshStartFixture } from '../packages/domain/src/test-fixtures';

export async function seedFreshStartHousehold(page: Page, url = '/') {
  await page.clock.setFixedTime(new Date('2026-11-24T12:00:00Z'));
  await page.goto(url);
  await expect(
    page.getByRole('button', { name: 'Add entry', exact: true }),
  ).toBeEnabled();
  const document = postDueRecurringExpenses(freshStartFixture(), '2026-11-24');
  await page.evaluate(async (document) => {
    localStorage.setItem('family-active-member', '0');
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('family-manager-v1', 2);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('household', 'readwrite');
        tx.objectStore('household').put(
          { document, base: document, sha: null, pending: false },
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
  return document;
}

export async function readDeviceHousehold(page: Page): Promise<HouseholdPlan> {
  return page.evaluate(
    async () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('family-manager-v1', 2);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('household', 'readonly');
          const current = tx.objectStore('household').get('current');
          tx.oncomplete = () => {
            db.close();
            resolve(current.result.document);
          };
          tx.onerror = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      }),
  );
}
