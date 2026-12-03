import { useState } from 'react';
import {
  appendEntries,
  parseMoney,
  PARTIES,
  partyName,
  validateLedger,
} from '@family/domain';
import type { HouseholdPlan, Party, RecordedDebt } from '@family/shared';
import { Select } from './Select';
import { formatMoney } from './SignedMoney';

export function DebtEditor({
  document,
  actor,
  today,
  disabled,
  commit,
  close,
}: {
  document: HouseholdPlan;
  actor: 'a' | 'b';
  today: string;
  disabled: boolean;
  commit: (document: HouseholdPlan) => Promise<boolean>;
  close: () => void;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [createdAt] = useState(() => new Date().toISOString());
  const [debtor, setDebtor] = useState<Party>(actor);
  const [creditor, setCreditor] = useState<Party>(actor === 'a' ? 'b' : 'a');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  let candidate: RecordedDebt | null = null;
  let validation = '';
  try {
    candidate = {
      id,
      kind: 'debt',
      debtor,
      creditor,
      amountMinor: parseMoney(amount),
      date,
      note: note.trim(),
      actor,
      createdAt,
    };
    validateLedger([candidate]);
  } catch (error) {
    validation = (error as Error).message;
    candidate = null;
  }
  return (
    <form
      className="ledger-editor debt-editor"
      aria-label="Add debt"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!candidate) return;
        setError('');
        try {
          if (await commit(appendEntries(document, [candidate]))) close();
        } catch (error) {
          setError((error as Error).message);
        }
      }}
    >
      <fieldset disabled={disabled}>
        <h3>Record a debt</h3>
        <p className="muted">
          Record money owed without adding spending or recording a payment.
        </p>
        <div className="input-row">
          <label>
            Who owes?
            <Select
              aria-label="Who owes"
              value={debtor}
              onChange={(event) => {
                const next = event.target.value as Party;
                setDebtor(next);
                if (creditor === next)
                  setCreditor(PARTIES.find((party) => party !== next)!);
              }}
            >
              {PARTIES.map((party) => (
                <option key={party} value={party}>
                  {partyName(document, party)}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Who is owed?
            <Select
              aria-label="Who is owed"
              value={creditor}
              onChange={(event) => setCreditor(event.target.value as Party)}
            >
              {PARTIES.filter((party) => party !== debtor).map((party) => (
                <option key={party} value={party}>
                  {partyName(document, party)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="input-row">
          <label>
            Amount (€)
            <input
              aria-label="Debt amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </label>
          <label>
            Date
            <input
              aria-label="Debt date"
              type="date"
              min="2000-01-01"
              max={today}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              required
            />
          </label>
        </div>
        <label>
          Description <small>Optional</small>
          <input
            aria-label="Debt description"
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {candidate && (
          <p className="debt-preview" aria-live="polite">
            <strong>
              {partyName(document, debtor)} owes {partyName(document, creditor)}{' '}
              {formatMoney(candidate.amountMinor)}.
            </strong>
          </p>
        )}
        {debtor === 'household' && (
          <small className="muted">
            A Household debt is reserved against available operating funds. No
            payment or change to recorded cash is added.
          </small>
        )}
        {(error || (amount && validation)) && (
          <p className="validation" role="alert">
            {error || validation}
          </p>
        )}
        <div className="entry-actions">
          <button
            className="primary"
            type="submit"
            disabled={disabled || !candidate}
          >
            Save debt
          </button>
          <button className="text-button" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
