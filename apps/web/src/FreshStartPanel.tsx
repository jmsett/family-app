import { useEffect, useState } from 'react';
import {
  householdDate,
  postDueRecurringExpenses,
  startFresh,
} from '@family/domain';
import type { HouseholdPlan } from '@family/shared';
import { confirmAction } from './Confirmation';
import { downloadHouseholdBackup } from './household-backup';
import { readFreshStartBackups, type FreshStartBackup } from './storage';

export function FreshStartPanel({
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
  const [date, setDate] = useState(householdDate);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [backups, setBackups] = useState<FreshStartBackup[]>([]);
  useEffect(() => {
    let cancelled = false;
    void readFreshStartBackups()
      .then((saved) => {
        if (!cancelled) setBackups(saved);
      })
      .catch((error) => {
        if (!cancelled) setError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [document.revision]);
  let validation = '',
    dueCount = 0;
  try {
    const preview = startFresh(document, {
      id: `preview-${document.freshStarts.length}`,
      createdAt: `${householdDate()}T12:00:00Z`,
      recurringFromDate: date,
    });
    dueCount = postDueRecurringExpenses(preview, householdDate()).ledger.length;
  } catch (error) {
    validation = (error as Error).message;
  }
  return (
    <details className="schedule-history fresh-start-panel">
      <summary>Start fresh</summary>
      <p>
        Keep member names, budgets, saved income, recurring bills, funding rules
        and trip plans. Clear all expenses, debts, payments, funding
        confirmations and fund movements. Trip savings set aside return to zero.
      </p>
      <p>
        A JSON backup downloads first. The previous copy is also kept on this
        device under Backups. Connected devices adopt the fresh household when
        they sync and retain their previous copies too.
      </p>
      <label>
        Add automatic bills due on or after
        <input
          type="date"
          aria-label="Fresh start automatic payment date"
          min="2000-01-01"
          max="2100-12-31"
          value={date}
          disabled={disabled || working}
          onChange={(event) => setDate(event.target.value)}
        />
      </label>
      <p className="muted">
        Earlier due dates stay cleared.{' '}
        {dueCount
          ? `${dueCount} scheduled ${dueCount === 1 ? 'payment will' : 'payments will'} be added immediately.`
          : 'No scheduled payments will be added immediately.'}{' '}
        Reconfirm contributions after starting fresh to record the money in your
        funds.
      </p>
      {document.freshStarts.at(-1) && (
        <p className="muted">
          Current fresh start: automatic bills from{' '}
          {document.freshStarts.at(-1)!.recurringFromDate}.
        </p>
      )}
      {validation && (
        <p className="validation" role="alert">
          {validation}
        </p>
      )}
      <button
        type="button"
        className="danger-action"
        disabled={disabled || working || !!validation}
        onClick={async () => {
          if (disabled || working || validation) return;
          setWorking(true);
          onBusy(true);
          setMessage('');
          setError('');
          try {
            if (
              !(await confirmAction(
                `Start fresh for this household and its connected devices? All financial activity and trip savings allocations will be cleared. Budgets, income and trip plans will stay. Automatic bills will start with due dates on or after ${date}${dueCount ? `; ${dueCount} will be added immediately` : ''}. A JSON backup downloads first.`,
              ))
            )
              return;
            const next = startFresh(document, {
              id: crypto.randomUUID(),
              createdAt: new Date().toISOString(),
              recurringFromDate: date,
            });
            downloadHouseholdBackup(
              document,
              `family-before-fresh-start-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
            );
            if (await commit(next))
              setMessage(
                'Fresh start saved. Your setup is kept; synchronization will send the fresh household to GitHub and connected devices.',
              );
          } catch (error) {
            setError((error as Error).message);
          } finally {
            setWorking(false);
            onBusy(false);
          }
        }}
      >
        {working ? 'Starting fresh…' : 'Back up and start fresh'}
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
      {backups.length > 0 && (
        <details className="fresh-start-backups">
          <summary>Backups ({backups.length})</summary>
          {backups.map((backup) => (
            <div className="transfer-row" key={backup.id}>
              <span>
                {backup.source === 'github' ? 'GitHub copy' : 'Device copy'} ·{' '}
                {new Date(backup.savedAt).toLocaleString()}
              </span>
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  downloadHouseholdBackup(
                    backup.document,
                    `family-before-fresh-start-${backup.savedAt.replace(/[:.]/g, '-')}.json`,
                  )
                }
              >
                Export backup
              </button>
            </div>
          ))}
        </details>
      )}
    </details>
  );
}
