import type { HouseholdPlan } from '@family/shared';

export function downloadHouseholdBackup(
  document: HouseholdPlan,
  filename: string,
) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }),
  );
  const link = window.document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
