import { useState } from 'react';
import { clearTestActivity, testActivityCounts } from '@family/domain';
import type { HouseholdPlan } from '@family/shared';
import { confirmAction } from './Confirmation';
import { downloadHouseholdBackup } from './household-backup';

export function TestActivityCleanup({
  document,
  disabled,
  commit,
  onBusy,
}: {
  document: HouseholdPlan;
  disabled: boolean;
  commit: (document: HouseholdPlan) => Promise<boolean>;
  onBusy: (busy: boolean) => void;
}) {
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const counts = testActivityCounts(document);
  const summary = `${counts.expenses} ${counts.expenses === 1 ? 'expense' : 'expenses'} · ${counts.settlements} ${counts.settlements === 1 ? 'settlement' : 'settlements'}`;
  return (
    <details className="schedule-history test-activity-cleanup">
      <summary>Remove test activity</summary>
      <p>
        Delete all recorded expenses and settlements, including their correction
        history, across all dates. Monthly budgets, recurring expenses, saved
        income, funding rules, contribution confirmations, fund movements and
        trip plans are kept.
      </p>
      <p>{summary}</p>
      <p>
        A household JSON backup downloads before deletion. If this device is
        connected, the deletions also synchronize to your household.
      </p>
      <button
        type="button"
        className="danger-action"
        disabled={
          disabled || working || counts.expenses + counts.settlements === 0
        }
        onClick={async () => {
          if (disabled || working) return;
          setWorking(true);
          onBusy(true);
          setMessage('');
          setError('');
          try {
            if (
              !(await confirmAction(
                `Delete all test expenses and settlements (${summary}), including their corrections, across all dates? Monthly budgets and saved income will be kept. A JSON backup downloads first. Connected devices will receive the deletion when they sync.`,
              ))
            )
              return;
            const next = clearTestActivity(document);
            downloadHouseholdBackup(
              document,
              `family-before-test-cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
            );
            if (await commit(next))
              setMessage(
                'Test expenses and settlements deleted. Your monthly budgets and saved income are unchanged.',
              );
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setWorking(false);
            onBusy(false);
          }
        }}
      >
        {working
          ? 'Removing test activity…'
          : 'Delete test expenses and settlements'}
      </button>
      {message && (
        <p className="message success" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="validation" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
