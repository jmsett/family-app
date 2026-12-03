import {
  initialHousehold,
  migrateLegacyDrafts,
  validateHousehold,
  upgradeHousehold,
  canonicalEvent,
  applyTestDeletions,
  compareFreshStarts,
} from '@family/domain';
import type { BudgetDraft, HouseholdPlan } from '@family/shared';

export interface LocalRecord {
  document: HouseholdPlan;
  base: HouseholdPlan | null;
  sha: string | null;
  pending: boolean;
}
export interface FreshStartBackup {
  id: string;
  source: 'device' | 'github';
  savedAt: string;
  document: HouseholdPlan;
}
function freshStartBackup(
  document: HouseholdPlan,
  source: FreshStartBackup['source'],
  nextStartId: string,
  version = String(document.revision),
): FreshStartBackup {
  return {
    id: `fresh-start-backup:${nextStartId}:${source}:${version}`,
    source,
    savedAt: new Date().toISOString(),
    document,
  };
}
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('family-manager-v1', 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('budgets'))
        request.result.createObjectStore('budgets');
      request.result.createObjectStore('household');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        new Error('Device storage is unavailable. No changes were saved.'),
      );
    request.onblocked = () =>
      reject(
        new Error(
          'Close older Family app tabs, then reload to update device storage.',
        ),
      );
  });
}
export async function readRecord(): Promise<LocalRecord> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['household', 'budgets'], 'readwrite');
      const store = tx.objectStore('household');
      const request = store.get('current');
      let record: LocalRecord;
      request.onsuccess = () => {
        if (request.result) {
          record = request.result;
          const oldVersion = record.document?.schemaVersion;
          try {
            record = {
              ...record,
              document: upgradeHousehold(record.document),
              base: record.base ? upgradeHousehold(record.base) : null,
            };
          } catch {
            tx.abort();
            return;
          }
          if (oldVersion !== record.document.schemaVersion) {
            record.pending = true;
            store.put(record, 'current');
          }
          return;
        }
        const legacy = tx.objectStore('budgets').getAll();
        legacy.onsuccess = () => {
          const drafts = (legacy.result as { draft: BudgetDraft }[]).map(
            (row) => row.draft,
          );
          record = {
            document: drafts.length
              ? migrateLegacyDrafts(drafts)
              : initialHousehold(),
            base: null,
            sha: null,
            pending: drafts.length > 0,
          };
          store.put(record, 'current');
        };
      };
      tx.oncomplete = () => {
        try {
          validateHousehold(record.document);
          resolve(record);
        } catch (error) {
          reject(error);
        }
      };
      tx.onabort = tx.onerror = () =>
        reject(
          new Error(
            'Could not read device data. Existing records were preserved.',
          ),
        );
    });
  } finally {
    db.close();
  }
}
export async function writeRecord(
  next: LocalRecord,
  expectedRevision: number,
): Promise<void> {
  validateHousehold(next.document);
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('household', 'readwrite');
      const store = tx.objectStore('household');
      let failure = 'Device storage failed. Your changes have not been saved.';
      const request = store.get('current');
      request.onsuccess = () => {
        if ((request.result?.document.revision ?? 0) !== expectedRevision) {
          failure =
            'The household changed in another window. Reload before saving.';
          tx.abort();
          return;
        }
        let current = request.result as LocalRecord | undefined;
        if (current) {
          try {
            current = {
              ...current,
              document: upgradeHousehold(current.document),
            };
          } catch {
            tx.abort();
            return;
          }
        }
        if (current) {
          const relation = compareFreshStarts(current.document, next.document);
          if (relation === 'ahead' || relation === 'conflict') {
            failure =
              'An older or different fresh start cannot replace this household. Export both copies for review.';
            tx.abort();
            return;
          }
          if (relation === 'behind') {
            // Retain the superseded device copy in the same atomic transaction.
            const backup = freshStartBackup(
              current.document,
              'device',
              next.document.freshStarts.at(-1)!.id,
            );
            store.put(backup, backup.id);
            store.put(next, 'current');
            return;
          }
        }
        if (
          current?.document.recurringPostingStartMonth &&
          (!next.document.recurringPostingStartMonth ||
            next.document.recurringPostingStartMonth >
              current.document.recurringPostingStartMonth)
        ) {
          failure = 'The automatic expense start month must be retained.';
          tx.abort();
          return;
        }
        if (
          current?.document.trips.some(
            (t) =>
              !next.document.trips.some(
                (n) => n.id === t.id && n.label === t.label,
              ),
          )
        ) {
          failure =
            'Trip labels and history must be retained. Archive the trip instead.';
          tx.abort();
          return;
        }
        if (
          current?.document.transfers.some(
            (recorded) =>
              !next.document.transfers.some(
                (transfer) =>
                  transfer.id === recorded.id &&
                  transfer.amountMinor === recorded.amountMinor,
              ),
          )
        ) {
          failure =
            'Recorded transfer amounts cannot be removed or changed. Export both copies for review.';
          tx.abort();
          return;
        }
        if (
          (current?.document.transferRetractions ?? []).some(
            (r) =>
              !next.document.transferRetractions.some(
                (entry) => entry.id === r.id,
              ),
          )
        ) {
          failure =
            'Funding retractions cannot be removed from history. Confirm the transfer again instead.';
          tx.abort();
          return;
        }
        if (
          current?.document.deletedTestEntryIds.some(
            (id) => !next.document.deletedTestEntryIds.includes(id),
          )
        ) {
          failure = 'Deleted test activity cannot be restored by a stale copy.';
          tx.abort();
          return;
        }
        const deleted = new Set(next.document.deletedTestEntryIds);
        try {
          applyTestDeletions(current?.document.ledger ?? [], deleted);
          if (
            [...deleted].some(
              (id) => !next.document.deletedTestEntryIds.includes(id),
            )
          )
            throw new Error(
              'Remove the associated test correction history too.',
            );
        } catch (error) {
          failure = (error as Error).message;
          tx.abort();
          return;
        }
        if (
          (current?.document.ledger ?? []).some(
            (recorded) =>
              !deleted.has(recorded.id) &&
              !next.document.ledger.some(
                (event) =>
                  event.id === recorded.id &&
                  canonicalEvent(event) === canonicalEvent(recorded),
              ),
          )
        ) {
          failure =
            'Financial history cannot be removed or edited. Record a reversal or correction instead.';
          tx.abort();
          return;
        }
        store.put(next, 'current');
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error(failure));
    });
  } finally {
    db.close();
  }
}
export async function saveHousehold(
  document: HouseholdPlan,
): Promise<HouseholdPlan> {
  validateHousehold(document);
  const current = await readRecord();
  const next = {
    ...current,
    document: { ...document, revision: document.revision + 1 },
    pending: true,
  };
  await writeRecord(next, document.revision);
  return next.document;
}

/** Save a remote copy before a fresh start supersedes it on GitHub. */
export async function archiveHousehold(
  document: HouseholdPlan,
  nextStartId: string,
  sha: string | null,
): Promise<void> {
  validateHousehold(document);
  const backup = freshStartBackup(
    document,
    'github',
    nextStartId,
    sha ?? String(document.revision),
  );
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('household', 'readwrite');
      const store = tx.objectStore('household');
      const request = store.get(backup.id);
      request.onsuccess = () => {
        if (!request.result) store.put(backup, backup.id);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () =>
        reject(
          new Error(
            'Could not retain the GitHub backup. The fresh start has not been uploaded.',
          ),
        );
    });
  } finally {
    db.close();
  }
}

export async function readFreshStartBackups(): Promise<FreshStartBackup[]> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('household', 'readonly');
      const request = tx.objectStore('household').getAll();
      tx.oncomplete = () => {
        try {
          resolve(
            (request.result as (LocalRecord | FreshStartBackup)[])
              .filter(
                (entry): entry is FreshStartBackup =>
                  'id' in entry && entry.id.startsWith('fresh-start-backup:'),
              )
              .map((entry) => ({
                ...entry,
                document: upgradeHousehold(entry.document),
              }))
              .sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
          );
        } catch {
          reject(new Error('Could not read a saved fresh-start backup.'));
        }
      };
      tx.onabort = tx.onerror = () =>
        reject(new Error('Could not read fresh-start backups.'));
    });
  } finally {
    db.close();
  }
}
