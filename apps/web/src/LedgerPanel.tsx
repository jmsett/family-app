import { confirmAction } from './Confirmation';
import { Select } from './Select';
import { useBackLayer } from './navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  appendEntries,
  categorySpending,
  memberImpact,
  EXPENSE_CATEGORIES,
  netBalances,
  parseMoney,
  parsePercentage,
  PARTIES,
  partyName,
  settlementLimit,
  splitAmount,
  suggestedPayments,
  validateLedger,
  expenseMatchesTraveler,
} from '@family/domain';
import type {
  DebtSettlement,
  Fund,
  HouseholdPlan,
  LedgerEvent,
  Party,
  PostedExpense,
  Shares,
  SplitMode,
} from '@family/shared';
import type { SpendingScope } from '@family/domain';
import { SignedMoney } from './SignedMoney';
import { CategoryPie } from './CategoryPie';
import { DebtEditor } from './DebtEditor';
import { HistoryButton } from './HistoryButton';
import { Modal } from './Modal';
const money = (value: number) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(
    value / 100,
  );
const inputMoney = (value: number) => (value / 100).toFixed(2);
type Commit = (doc: HouseholdPlan) => Promise<boolean>;
type Common = {
  document: HouseholdPlan;
  actor: 'a' | 'b';
  today: string;
  disabled: boolean;
  commit: Commit;
  close: () => void;
};

function EntryEditor(props: Common) {
  const [type, setType] = useState('expense');
  return (
    <div className="entry-editor">
      <label className="entry-type">
        Type
        <Select
          aria-label="Entry type"
          value={type}
          disabled={props.disabled}
          onChange={(event) => setType(event.target.value)}
        >
          <option value="expense">Expense</option>
          <option value="debt">Debt</option>
        </Select>
      </label>
      <div hidden={type !== 'expense'}>
        <ExpenseEditor {...props} />
      </div>
      <div hidden={type !== 'debt'}>
        <DebtEditor {...props} />
      </div>
    </div>
  );
}

function ExpenseEditor({
  document,
  actor,
  today,
  disabled,
  commit,
  close,
  original,
}: { original?: PostedExpense } & Common) {
  const [id] = useState(() => crypto.randomUUID()),
    [createdAt] = useState(() => new Date().toISOString());
  const [description, setDescription] = useState(original?.description ?? '');
  const [amount, setAmount] = useState(
    original ? inputMoney(original.amountMinor) : '',
  );
  const [date, setDate] = useState(original?.date ?? today);
  const [payer, setPayer] = useState<Party>(original?.payer ?? actor);
  const [source, setSource] = useState<'personal' | 'household'>(
    original?.source ?? 'personal',
  );
  const [fund, setFund] = useState<Fund>(original?.fund ?? 'operating');
  const [entryMode, setEntryMode] = useState<'quick' | 'custom'>(
    original ? 'custom' : 'quick',
  );
  const [quickPayer, setQuickPayer] = useState<Party>(
    original?.source === 'household' ? 'household' : (original?.payer ?? actor),
  );
  const [quickKind, setQuickKind] = useState<
    'personal' | 'equal' | 'full' | 'household'
  >(() => {
    if (!original) return 'equal';
    if (original.shares[2] === original.amountMinor) return 'household';
    if (original.payer !== 'household') {
      const payerIndex = original.payer === 'a' ? 0 : 1;
      if (original.shares[payerIndex] === original.amountMinor)
        return 'personal';
      if (original.shares[1 - payerIndex] === original.amountMinor)
        return 'full';
    }
    return 'equal';
  });
  const [mode, setMode] = useState<SplitMode>(original?.splitMode ?? 'equal');
  const [selected, setSelected] = useState<boolean[]>(
    original ? original.splitInput.map((v) => v > 0) : [true, true, false],
  );
  const [values, setValues] = useState<string[]>(
    original
      ? original.splitInput.map((v) =>
          original.splitMode === 'equal' ? String(v) : inputMoney(v),
        )
      : ['50', '50', '0'],
  );
  const [category, setCategory] = useState(original?.category ?? 'Food'),
    [customCategory, setCustomCategory] = useState('');
  const [labels, setLabels] = useState(original?.labels.join(', ') ?? ''),
    [reason, setReason] = useState(''),
    [error, setError] = useState('');
  const categories = [
    ...new Set([
      ...EXPENSE_CATEGORIES,
      ...document.expenses.map((e) => e.category),
      ...document.expenseChanges.map((c) => c.category),
      ...document.ledger
        .filter((e): e is PostedExpense => e.kind === 'expense')
        .map((e) => e.category),
    ]),
  ];
  let candidate: PostedExpense | null = null,
    validation = '';
  try {
    const amountMinor = parseMoney(amount);
    const splitInput = (
      mode === 'equal'
        ? selected.map((v) => (v ? 1 : 0))
        : values.map((v) =>
            mode === 'percentage'
              ? parsePercentage(v || '0')
              : parseMoney(v || '0'),
          )
    ) as Shares;
    const shares = splitAmount(amountMinor, mode, splitInput);
    candidate = {
      id,
      kind: 'expense',
      ...(original ? { replacesId: original.id } : {}),
      description: description.trim(),
      amountMinor,
      date,
      payer,
      source,
      ...(source === 'household' ? { fund } : {}),
      splitMode: mode,
      splitInput,
      shares,
      category: (category || customCategory).trim(),
      labels: [
        ...new Set(
          labels
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ],
      actor,
      createdAt,
    };
    validateLedger([{ ...candidate, replacesId: undefined }]);
  } catch (error) {
    validation = (error as Error).message;
    candidate = null;
  }
  function applyQuick(paidBy: Party, kind: typeof quickKind) {
    const type = paidBy === 'household' ? 'household' : kind;
    setQuickPayer(paidBy);
    setQuickKind(type);
    setPayer(paidBy);
    setSource(paidBy === 'household' ? 'household' : 'personal');
    setFund('operating');
    setDate(original?.date ?? today);
    setMode('equal');
    setSelected(
      type === 'equal'
        ? [true, true, false]
        : type === 'household'
          ? [false, false, true]
          : PARTIES.map((p) =>
              type === 'personal'
                ? p === paidBy
                : p !== 'household' && p !== paidBy,
            ),
    );
  }
  function changeMode(next: SplitMode) {
    const shares = candidate?.shares ?? [0, 0, 0];
    if (next === 'amount') setValues(shares.map(inputMoney));
    if (next === 'percentage')
      setValues(
        splitAmount(
          10000,
          'equal',
          (selected.some(Boolean)
            ? selected.map((v) => (v ? 1 : 0))
            : [1, 1, 0]) as Shares,
        ).map(inputMoney),
      );
    setMode(next);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!candidate) return;
    setError('');
    try {
      const additions: LedgerEvent[] = original
        ? [
            {
              id: `${id}:reversal`,
              kind: 'reversal',
              targetId: original.id,
              reason: reason.trim(),
              date: original.date,
              createdAt,
              actor,
            },
            candidate,
          ]
        : [candidate];
      if (await commit(appendEntries(document, additions))) close();
    } catch (error) {
      setError((error as Error).message);
    }
  }
  return (
    <form
      className="ledger-editor"
      onSubmit={save}
      aria-label={original ? 'Correct expense' : 'Add expense'}
    >
      <fieldset disabled={disabled}>
        <h3>{original ? 'Correct expense' : 'Add expense'}</h3>
        <div
          className="expense-mode-switch"
          role="group"
          aria-label="Expense entry mode"
        >
          <button
            type="button"
            aria-pressed={entryMode === 'quick'}
            onClick={() => {
              if (entryMode !== 'quick') {
                setEntryMode('quick');
                applyQuick(quickPayer, quickKind);
              }
            }}
          >
            Quick
          </button>
          <button
            type="button"
            aria-pressed={entryMode === 'custom'}
            onClick={() => setEntryMode('custom')}
          >
            Custom
          </button>
        </div>
        {entryMode === 'quick' && (
          <div
            role="group"
            className="quick-expense-setup"
            aria-label="Quick expense setup"
          >
            <label>
              Who paid
              <Select
                aria-label="Quick paid by"
                value={quickPayer}
                onChange={(e) => applyQuick(e.target.value as Party, quickKind)}
              >
                {PARTIES.map((p) => (
                  <option key={p} value={p}>
                    {partyName(document, p)}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Expense type
              <Select
                aria-label="Quick expense type"
                value={quickKind}
                onChange={(e) =>
                  applyQuick(quickPayer, e.target.value as typeof quickKind)
                }
              >
                <option value="personal" disabled={quickPayer === 'household'}>
                  Personal
                </option>
                <option value="equal" disabled={quickPayer === 'household'}>
                  50/50
                </option>
                <option value="full" disabled={quickPayer === 'household'}>
                  Owed full amount
                </option>
                <option value="household">Paid for household</option>
              </Select>
            </label>
            {quickPayer === 'household' && (
              <small>
                Uses operating funds. Choose Custom for savings or a personal
                split.
              </small>
            )}
          </div>
        )}
        <label>
          Description
          <input
            aria-label="Expense description"
            value={description}
            maxLength={120}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </label>
        <label>
          Amount (€)
          <input
            aria-label="Expense amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </label>
        <label>
          Category
          <Select
            aria-label="Actual expense category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value="">Custom category…</option>
          </Select>
        </label>
        {!category && (
          <label>
            Custom category
            <input
              aria-label="Actual custom category"
              maxLength={40}
              value={customCategory}
              onChange={(e) => setCustomCategory(e.target.value)}
              required
            />
          </label>
        )}
        <label>
          Labels <small>Optional, separated by commas</small>
          <input
            aria-label="Actual expense labels"
            value={labels}
            onChange={(e) => setLabels(e.target.value)}
          />
        </label>
        {document.trips.length > 0 && (
          <Select
            aria-label="Add trip label"
            value=""
            onChange={(e) => {
              const value = e.target.value;
              if (
                value &&
                !labels
                  .split(',')
                  .map((s) => s.trim())
                  .includes(value)
              )
                setLabels(labels.trim() ? `${labels}, ${value}` : value);
            }}
          >
            <option value="">Add a trip label…</option>
            {document.trips.map((t) => (
              <option key={t.id} value={t.label}>
                {t.name}
                {t.archived ? ' (archived)' : ''}
              </option>
            ))}
          </Select>
        )}
        {entryMode === 'custom' && (
          <section
            className="custom-expense-setup"
            aria-label="Custom expense setup"
          >
            <div className="advanced-fields">
              <label>
                Payment date
                <input
                  aria-label="Expense date"
                  type="date"
                  min="2000-01-01"
                  max={today}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </label>
              <div className="input-row">
                <label>
                  Paid by
                  <Select
                    aria-label="Expense payer"
                    value={payer}
                    onChange={(e) => {
                      const value = e.target.value as Party;
                      setPayer(value);
                      setSource(
                        value === 'household' ? 'household' : 'personal',
                      );
                    }}
                  >
                    {PARTIES.map((p) => (
                      <option key={p} value={p}>
                        {partyName(document, p)}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  Funding source
                  <Select
                    aria-label="Expense funding source"
                    value={source}
                    disabled={payer === 'household'}
                    onChange={(e) => {
                      setSource(e.target.value as typeof source);
                    }}
                  >
                    <option value="personal">Personal funds</option>
                    <option value="household">Household funds</option>
                  </Select>
                </label>
              </div>
              {source === 'household' && (
                <label>
                  Pay from
                  <Select
                    aria-label="Expense fund"
                    value={fund}
                    onChange={(e) => setFund(e.target.value as Fund)}
                  >
                    <option value="operating">Operating funds</option>
                    <option value="savings">Savings funds</option>
                  </Select>
                </label>
              )}
              <p className="muted">
                Personal money advanced for the household creates a debt.
                Existing household funds do not create another reimbursement.
              </p>
              <label>
                Split method
                <Select
                  aria-label="Split method"
                  value={mode}
                  onChange={(e) => changeMode(e.target.value as SplitMode)}
                >
                  <option value="equal">Equally</option>
                  <option value="amount">Unequally by amount</option>
                  <option value="percentage">By percentage</option>
                </Select>
              </label>
              <div className="split-rows" aria-label="Expense beneficiaries">
                {PARTIES.map((party, i) => (
                  <div className="split-row" key={party}>
                    {mode === 'equal' ? (
                      <label className="beneficiary-check">
                        <input
                          type="checkbox"
                          aria-label={`Include ${partyName(document, party)}`}
                          checked={selected[i]}
                          onChange={(e) => {
                            const next = [...selected];
                            next[i] = e.target.checked;
                            setSelected(next);
                          }}
                        />
                        {partyName(document, party)}
                      </label>
                    ) : (
                      <label>
                        {partyName(document, party)}
                        <input
                          aria-label={`${partyName(document, party)} ${mode === 'amount' ? 'split amount' : 'split percentage'}`}
                          inputMode="decimal"
                          value={values[i]}
                          onChange={(e) => {
                            const next = [...values];
                            next[i] = e.target.value;
                            setValues(next);
                          }}
                        />
                      </label>
                    )}
                    <span>
                      {mode === 'percentage' ? '% · ' : ''}
                      {candidate ? money(candidate.shares[i]) : '—'}
                    </span>
                  </div>
                ))}
              </div>
              <p className="muted">
                Use Household for shared household costs; choose people for
                personal splits.
              </p>
            </div>
          </section>
        )}
        {original && (
          <label>
            Correction reason
            <input
              aria-label="Correction reason"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          </label>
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
            disabled={disabled || !candidate || (!!original && !reason.trim())}
          >
            {original ? 'Save correction' : 'Save expense'}
          </button>
          <button className="text-button" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
function SettlementEditor({
  document,
  actor,
  today,
  disabled,
  commit,
  close,
  suggestion,
}: { suggestion?: { from: Party; to: Party; amountMinor: number } } & Common) {
  const first = suggestion ?? suggestedPayments(document.ledger)[0];
  const [id] = useState(() => crypto.randomUUID()),
    [createdAt] = useState(() => new Date().toISOString());
  const [from, setFrom] = useState<Party>(first?.from ?? actor),
    [to, setTo] = useState<Party>(first?.to ?? (actor === 'a' ? 'b' : 'a'));
  const [amount, setAmount] = useState(
      first ? inputMoney(first.amountMinor) : '',
    ),
    [date, setDate] = useState(today),
    [note, setNote] = useState(''),
    [error, setError] = useState('');
  const [fund, setFund] = useState<Fund>('operating');
  const limit = settlementLimit(document.ledger, from, to);
  let candidate: DebtSettlement | null = null,
    validation = '';
  try {
    const amountMinor = parseMoney(amount);
    candidate = {
      id,
      kind: 'settlement',
      ...(from === 'household' || to === 'household' ? { fund } : {}),
      from,
      to,
      amountMinor,
      date,
      note: note.trim(),
      actor,
      createdAt,
    };
    validateLedger([candidate]);
    if (amountMinor > limit)
      throw new Error(
        'The payment exceeds the outstanding balance between these parties.',
      );
  } catch (error) {
    validation = (error as Error).message;
    candidate = null;
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!candidate) return;
    setError('');
    if (
      !(await confirmAction(
        `Record that ${partyName(document, from)} paid ${money(candidate.amountMinor)} to ${partyName(document, to)}?`,
      ))
    )
      return;
    try {
      if (await commit(appendEntries(document, [candidate]))) close();
    } catch (error) {
      setError((error as Error).message);
    }
  }
  return (
    <form
      className="ledger-editor"
      onSubmit={save}
      aria-label="Record settlement"
    >
      <fieldset disabled={disabled}>
        <h3>Settle up</h3>
        <p className="muted">
          Record a payment already made. Full and partial repayments reduce debt
          without adding spending.
        </p>
        <div className="input-row">
          <label>
            From
            <Select
              aria-label="Settlement from"
              value={from}
              onChange={(e) => setFrom(e.target.value as Party)}
            >
              {PARTIES.map((p) => (
                <option key={p} value={p}>
                  {partyName(document, p)}
                </option>
              ))}
            </Select>
          </label>
          <label>
            To
            <Select
              aria-label="Settlement to"
              value={to}
              onChange={(e) => setTo(e.target.value as Party)}
            >
              {PARTIES.map((p) => (
                <option key={p} value={p}>
                  {partyName(document, p)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <p className="muted">Outstanding: {money(limit)}</p>
        <div className="input-row">
          <label>
            Paid amount (€)
            <input
              aria-label="Settlement amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </label>
          <label>
            Payment date
            <input
              aria-label="Settlement date"
              type="date"
              min="2000-01-01"
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </label>
        </div>
        <label>
          Note <small>Optional</small>
          <input
            aria-label="Settlement note"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        {(from === 'household' || to === 'household') && (
          <details className="advanced-options">
            <summary>Advanced options</summary>
            <label>
              Household account
              <Select
                aria-label="Settlement household fund"
                value={fund}
                onChange={(e) => setFund(e.target.value as Fund)}
              >
                <option value="operating">Operating</option>
                <option value="savings">Savings</option>
              </Select>
            </label>
          </details>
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
            Record payment
          </button>
          <button className="text-button" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
function ReversalEditor({
  document,
  actor,
  disabled,
  commit,
  close,
  target,
}: { target: LedgerEvent } & Common) {
  const [id] = useState(() => crypto.randomUUID()),
    [createdAt] = useState(() => new Date().toISOString());
  const [reason, setReason] = useState(''),
    [error, setError] = useState('');
  return (
    <form
      className="ledger-editor"
      aria-label="Reverse entry"
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        try {
          if (
            await commit(
              appendEntries(document, [
                {
                  id,
                  kind: 'reversal',
                  targetId: target.id,
                  reason: reason.trim(),
                  date: target.date,
                  actor,
                  createdAt,
                },
              ]),
            )
          )
            close();
        } catch (error) {
          setError((error as Error).message);
        }
      }}
    >
      <fieldset disabled={disabled}>
        <h3>
          Reverse recorded{' '}
          {target.kind === 'expense'
            ? 'expense'
            : target.kind === 'debt'
              ? 'debt'
              : target.kind === 'fund-movement'
                ? 'fund movement'
                : 'payment'}
        </h3>
        <p className="muted">
          The original stays in history. Its effect is reversed in its original
          period.
        </p>
        <label>
          Reason
          <input
            aria-label="Reversal reason"
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            required
          />
        </label>
        {error && (
          <p role="alert" className="validation">
            {error}
          </p>
        )}
        <div className="entry-actions">
          <button
            type="submit"
            className="primary"
            disabled={disabled || !reason.trim()}
          >
            Record reversal
          </button>
          <button type="button" className="text-button" onClick={close}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
export function LedgerPanel({
  tripFilter,
  document,
  member,
  month,
  today,
  disabled,
  commit,
  openSettings,
  onDirty,
  fundActivity,
  historyDirty,
  onHistoryDismiss,
}: {
  tripFilter?: {
    label: string;
    start: string | null;
    end: string | null;
  } | null;
  document: HouseholdPlan;
  member: '' | 'a' | 'b';
  month: string;
  today: string;
  disabled: boolean;
  commit: Commit;
  openSettings: () => void;
  onDirty: (dirty: boolean) => void;
  fundActivity: ReactNode;
  historyDirty: boolean;
  onHistoryDismiss: () => void;
}) {
  type Editor =
    | { type: 'entry' }
    | { type: 'expense'; original?: PostedExpense }
    | {
        type: 'settlement';
        suggestion?: { from: Party; to: Party; amountMinor: number };
      }
    | { type: 'reverse'; target: LedgerEvent };
  const [editor, setEditor] = useState<Editor | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(!!tripFilter);
  const panel = useRef<HTMLElement>(null);
  const historyPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editor) {
      const root =
        editor.type === 'expense' || editor.type === 'reverse'
          ? historyPanel.current
          : panel.current;
      const form = root?.querySelector('form');
      form?.scrollIntoView({ block: 'start' });
      form
        ?.querySelector<HTMLElement>('select, input')
        ?.focus({ preventScroll: true });
    }
  }, [editor]);
  const [year, index] = month.split('-').map(Number);
  const [fromDate, setFromDate] = useState(`${month}-01`),
    [toDate, setToDate] = useState(
      `${month}-${new Date(Date.UTC(year, index, 0)).getUTCDate()}`,
    );
  const [filterParty, setFilterParty] = useState('all'),
    [filterCategory, setFilterCategory] = useState('all');
  const selectedTripLabel = tripFilter?.label;
  const [filterLabel, setFilterLabel] = useState(selectedTripLabel ?? 'all');
  const [filterTraveler, setFilterTraveler] = useState('all');
  const [spendingScope, setSpendingScope] = useState<SpendingScope>('total');
  useEffect(() => {
    setFromDate(`${month}-01`);
    setToDate(`${month}-${new Date(Date.UTC(year, index, 0)).getUTCDate()}`);
  }, [month, year, index]);
  useEffect(() => {
    setFilterTraveler('all');
    if (selectedTripLabel) {
      setHistoryOpen(true);
      setFilterLabel(selectedTripLabel);
      setFromDate('2000-01-01');
      setToDate('2100-12-31');
    } else {
      setFilterLabel('all');
      setFromDate(`${month}-01`);
      setToDate(`${month}-${new Date(Date.UTC(year, index, 0)).getUTCDate()}`);
    }
  }, [selectedTripLabel, month, year, index]);
  const labelOptions = [
    ...new Set([
      ...document.trips.map((t) => t.label),
      ...document.ledger.flatMap((e) => (e.kind === 'expense' ? e.labels : [])),
    ]),
  ].sort();
  useEffect(() => onDirty(editor !== null), [editor, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const balances = netBalances(document.ledger),
    suggestions = suggestedPayments(document.ledger);
  const reversed = new Set(
    document.ledger
      .filter((e) => e.kind === 'reversal')
      .map((e) => (e.kind === 'reversal' ? e.targetId : '')),
  );
  const categories = [
    ...new Set(
      document.ledger
        .filter((e): e is PostedExpense => e.kind === 'expense')
        .map((e) => e.category),
    ),
  ].sort();
  const matches = (event: LedgerEvent, includeParty = true): boolean => {
    const original =
      event.kind === 'reversal'
        ? document.ledger.find((e) => e.id === event.targetId)
        : event;
    if (!original) return false;
    const party = filterParty as Party;
    const partyMatch =
      filterParty === 'all' ||
      (original.kind === 'expense'
        ? original.payer === party ||
          (original.source === 'household' && party === 'household') ||
          original.shares[PARTIES.indexOf(party)] > 0
        : original.kind === 'settlement'
          ? original.from === party || original.to === party
          : original.kind === 'debt'
            ? original.debtor === party || original.creditor === party
            : original.kind === 'fund-movement'
              ? party === 'household'
              : false);
    return (
      (!includeParty || partyMatch) &&
      (filterTraveler === 'all' ||
        (original.kind === 'expense' &&
          expenseMatchesTraveler(
            document,
            original,
            Number(filterTraveler) as 0 | 1,
          ))) &&
      (filterLabel === 'all' ||
        (original.kind === 'expense' &&
          original.labels.includes(filterLabel))) &&
      (filterCategory === 'all' ||
        (original.kind === 'expense' && original.category === filterCategory))
    );
  };
  const history = document.ledger
    .filter((e) => e.date >= fromDate && e.date <= toDate && matches(e))
    .sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
  const chartDoc = {
    ...document,
    ledger: document.ledger.filter(
      (e) => e.kind === 'reversal' || matches(e, false),
    ),
  };
  const spending =
      fromDate <= toDate
        ? categorySpending(chartDoc, fromDate, toDate, spendingScope)
        : [],
    total = spending.reduce((sum, e) => sum + e.amountMinor, 0);
  useBackLayer(
    editor !== null,
    () => setEditor(null),
    () => confirmAction('Discard this unfinished entry?'),
  );
  function edit(value: Editor) {
    if (member) {
      if (value.type === 'settlement') setSettleOpen(true);
      setEditor(value);
    } else openSettings();
  }
  const common = member
    ? {
        document,
        actor: member,
        today,
        disabled,
        commit,
        close: () => setEditor(null),
      }
    : null;
  const label = (event: LedgerEvent): string => {
    if (event.kind === 'expense') return event.description;
    if (event.kind === 'settlement')
      return `Payment: ${partyName(document, event.from)} → ${partyName(document, event.to)}`;
    if (event.kind === 'debt')
      return (
        event.note ||
        `${partyName(document, event.debtor)} owes ${partyName(document, event.creditor)}`
      );
    if (event.kind === 'fund-movement') return event.note;
    const target = document.ledger.find((e) => e.id === event.targetId);
    return `Reversal: ${target?.kind === 'expense' ? target.description : target?.kind === 'fund-movement' ? target.note : target?.kind === 'debt' ? target.note || 'debt' : 'repayment'}`;
  };
  return (
    <>
      <section
        ref={panel}
        className="panel ledger-panel"
        aria-label="Balances and settlements"
      >
        <div className="section-heading">
          <div>
            <h2>Balances &amp; settlements</h2>
            <span className="subtle-label">All dates</span>
          </div>
          <HistoryButton
            label="Home history"
            open={historyOpen}
            disabled={editor !== null}
            onClick={() => setHistoryOpen(true)}
          />
        </div>
        <div className="balance-rows">
          {PARTIES.map((p) => (
            <div className="balance-row" key={p}>
              <span>
                {partyName(document, p)}
                {p === member && (
                  <>
                    {' '}
                    <small className="member-you">you</small>
                  </>
                )}
              </span>
              <SignedMoney
                testId={`balance-${p}`}
                value={balances[p]}
                label={`${partyName(document, p)} net balance`}
              />
            </div>
          ))}
        </div>
        <details
          className="settle-up-section"
          open={settleOpen}
          onToggle={(e) => setSettleOpen(e.currentTarget.open)}
        >
          <summary>Settle up</summary>
          {suggestions.length > 0 ? (
            <div className="suggested-payments">
              <h3>Suggested payments</h3>
              <p className="muted">
                Fewest payments for these three parties. Suggestions do not move
                money.
              </p>
              {suggestions.map((s) => (
                <div className="suggestion-row" key={`${s.from}:${s.to}`}>
                  <span>
                    {partyName(document, s.from)} → {partyName(document, s.to)}
                  </span>
                  <div>
                    <strong>{money(s.amountMinor)}</strong>
                    <button
                      className="secondary"
                      disabled={disabled || editor !== null}
                      onClick={() =>
                        edit({ type: 'settlement', suggestion: s })
                      }
                      aria-label={`Record payment from ${partyName(document, s.from)} to ${partyName(document, s.to)}`}
                    >
                      Record
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="settled-message">All balances are settled.</p>
          )}
          <button
            className="secondary"
            disabled={disabled || editor !== null || !suggestions.length}
            onClick={() => edit({ type: 'settlement' })}
          >
            Record a payment
          </button>
          {common && editor?.type === 'settlement' && (
            <SettlementEditor {...common} suggestion={editor.suggestion} />
          )}
        </details>
        <div className="entry-actions">
          <button
            className="primary"
            disabled={disabled || editor !== null}
            onClick={() => edit({ type: 'entry' })}
          >
            Add entry
          </button>
        </div>
        {!member && (
          <p className="muted">
            <button className="inline-link" onClick={openSettings}>
              Choose your name in Settings
            </button>{' '}
            to record expenses, debts and payments.
          </p>
        )}
        {common && editor?.type === 'entry' && <EntryEditor {...common} />}
      </section>
      {historyOpen && (
        <Modal
          title="Home history"
          className="home-history-dialog"
          beforeDismiss={() =>
            editor || historyDirty
              ? confirmAction('Discard this unfinished edit and close history?')
              : Promise.resolve(true)
          }
          onDismiss={() => {
            setHistoryOpen(false);
            setEditor(null);
            onHistoryDismiss();
          }}
        >
          {() => (
            <div className="home-history-content" ref={historyPanel}>
              {common && editor?.type === 'expense' && (
                <ExpenseEditor
                  key={editor.original?.id ?? 'new'}
                  {...common}
                  original={editor.original}
                />
              )}
              {common && editor?.type === 'reverse' && (
                <ReversalEditor {...common} target={editor.target} />
              )}
              <section
                className="panel ledger-history"
                aria-label="Expenses, debts and payment history"
              >
                <details className="standalone-details" open={!!tripFilter}>
                  <summary>
                    Expenses, debts &amp; payment history (
                    {document.ledger.length})
                  </summary>
                  {filterLabel !== 'all' && (
                    <p className="muted">
                      Label:{' '}
                      {document.trips.find((t) => t.label === filterLabel)
                        ?.name ?? filterLabel}{' '}
                      ·{' '}
                      {fromDate === '2000-01-01' && toDate === '2100-12-31'
                        ? 'all dates'
                        : 'selected dates'}
                    </p>
                  )}
                  <details className="history-filter-options">
                    <summary>
                      Filters
                      {filterParty !== 'all' ||
                      filterCategory !== 'all' ||
                      filterTraveler !== 'all' ||
                      filterLabel !== 'all' ||
                      fromDate !== `${month}-01` ||
                      toDate !==
                        `${month}-${new Date(Date.UTC(year, index, 0)).getUTCDate()}`
                        ? ' · active'
                        : ''}
                    </summary>
                    <div className="history-filters">
                      <div className="input-row">
                        <label>
                          From date
                          <input
                            aria-label="History from date"
                            type="date"
                            min="2000-01-01"
                            max="2100-12-31"
                            value={fromDate}
                            onChange={(e) => setFromDate(e.target.value)}
                          />
                        </label>
                        <label>
                          To date
                          <input
                            aria-label="History to date"
                            type="date"
                            min="2000-01-01"
                            max="2100-12-31"
                            value={toDate}
                            onChange={(e) => setToDate(e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="input-row">
                        <label>
                          Person / household
                          <Select
                            aria-label="History party"
                            value={filterParty}
                            onChange={(e) => setFilterParty(e.target.value)}
                          >
                            <option value="all">Everyone</option>
                            {PARTIES.map((p) => (
                              <option key={p} value={p}>
                                {partyName(document, p)}
                              </option>
                            ))}
                          </Select>
                        </label>
                        <label>
                          Category
                          <Select
                            aria-label="History category"
                            value={filterCategory}
                            onChange={(e) => setFilterCategory(e.target.value)}
                          >
                            <option value="all">All categories</option>
                            {categories.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </Select>
                        </label>
                      </div>
                      <label>
                        Label / trip
                        <Select
                          aria-label="History label"
                          value={filterLabel}
                          onChange={(e) => setFilterLabel(e.target.value)}
                        >
                          <option value="all">All labels</option>
                          {labelOptions.map((label) => (
                            <option key={label} value={label}>
                              {document.trips.find((t) => t.label === label)
                                ?.name ?? label}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label>
                        Who traveled
                        <Select
                          aria-label="History traveler"
                          value={filterTraveler}
                          onChange={(event) =>
                            setFilterTraveler(event.target.value)
                          }
                        >
                          <option value="all">All travelers</option>
                          {document.memberNames.map((name, index) => (
                            <option key={index} value={index}>
                              {name}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <p className="muted">
                        Dates, category, labels and Who traveled also filter
                        spending. Who traveled uses each trip’s traveler list,
                        independently of the payer. Person / household filters
                        history involvement only; choose spending responsibility
                        below. Outstanding balances stay unchanged.
                      </p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => {
                        setFromDate(`${month}-01`);
                        setToDate(
                          `${month}-${new Date(Date.UTC(year, index, 0)).getUTCDate()}`,
                        );
                        setFilterParty('all');
                        setFilterCategory('all');
                        setFilterLabel('all');
                        setFilterTraveler('all');
                      }}
                    >
                      Reset filters
                    </button>
                  </details>
                  {fromDate > toDate && (
                    <p className="validation" role="alert">
                      From date must not follow To date.
                    </p>
                  )}
                  {history.length ? (
                    history.map((event) => (
                      <article
                        className={`activity-row ${reversed.has(event.id) ? 'reversed-entry' : ''}`}
                        key={event.id}
                        aria-label={`${event.kind}: ${label(event)}`}
                      >
                        <div className="activity-summary">
                          <strong className="activity-title">
                            {label(event)}
                          </strong>
                          {member ? (
                            <SignedMoney
                              value={memberImpact(
                                event,
                                member,
                                document.ledger,
                              )}
                              label="Effect on your net balance"
                            />
                          ) : (
                            <span className="muted">Choose identity</span>
                          )}
                        </div>
                        {event.kind === 'expense' && (
                          <small className="activity-caption">
                            {partyName(document, event.payer)} paid{' '}
                            {money(event.amountMinor)}
                          </small>
                        )}
                        {event.kind === 'settlement' && (
                          <small className="activity-caption">
                            {partyName(document, event.from)} paid{' '}
                            {money(event.amountMinor)}
                          </small>
                        )}
                        {event.kind === 'debt' && (
                          <small className="activity-caption">
                            {partyName(document, event.debtor)} owes{' '}
                            {partyName(document, event.creditor)}{' '}
                            {money(event.amountMinor)} · debt
                          </small>
                        )}
                        {event.kind === 'fund-movement' && (
                          <small className="activity-caption">
                            Moved {money(event.amountMinor)}
                          </small>
                        )}
                        <details className="entry-details">
                          <summary>Details</summary>
                          <div className="entry-detail-content">
                            <p>
                              {event.date}
                              {reversed.has(event.id) ? ' · Reversed' : ''}
                            </p>
                            <p>
                              {event.actor === 'automatic' ? (
                                'Added automatically from recurring plan'
                              ) : (
                                <>
                                  Recorded by {partyName(document, event.actor)}{' '}
                                  · {new Date(event.createdAt).toLocaleString()}
                                </>
                              )}
                            </p>
                            {event.kind === 'expense' && (
                              <>
                                <p>
                                  Paid from{' '}
                                  {event.source === 'household'
                                    ? `${event.fund ?? 'operating'} funds`
                                    : 'personal funds'}
                                </p>
                                <p>
                                  {event.category}
                                  {event.labels.length
                                    ? ` · ${event.labels.join(' · ')}`
                                    : ''}
                                </p>
                                <p>
                                  {event.splitMode === 'equal'
                                    ? 'Equal split'
                                    : event.splitMode === 'percentage'
                                      ? 'Percentage split'
                                      : 'Exact amounts'}{' '}
                                  ·{' '}
                                  {PARTIES.filter((_, i) => event.shares[i] > 0)
                                    .map(
                                      (p) =>
                                        `${partyName(document, p)} ${money(event.shares[PARTIES.indexOf(p)])}`,
                                    )
                                    .join(' · ')}
                                </p>
                              </>
                            )}
                            {event.kind === 'settlement' && (
                              <>
                                {event.note && <p>{event.note}</p>}
                                {(event.from === 'household' ||
                                  event.to === 'household') && (
                                  <p>
                                    Household account:{' '}
                                    {event.fund ?? 'operating'}
                                  </p>
                                )}
                                <p>
                                  The signed amount shows debt reduction, not
                                  income or spending.
                                </p>
                              </>
                            )}
                            {event.kind === 'debt' && (
                              <p>
                                {partyName(document, event.debtor)} owes{' '}
                                {partyName(document, event.creditor)}{' '}
                                {money(event.amountMinor)}. This debt does not
                                count as spending.
                              </p>
                            )}
                            {event.kind === 'fund-movement' && (
                              <p>
                                {event.from} →{' '}
                                {event.to === 'external'
                                  ? 'outside tracked funds'
                                  : event.to}
                                {' · '}no effect on personal debt
                              </p>
                            )}
                            {event.kind === 'reversal' && <p>{event.reason}</p>}
                            {!reversed.has(event.id) &&
                              event.kind !== 'reversal' && (
                                <div className="entry-actions">
                                  {event.kind === 'expense' && (
                                    <button
                                      className="text-button"
                                      disabled={disabled || editor !== null}
                                      onClick={() =>
                                        edit({
                                          type: 'expense',
                                          original: event,
                                        })
                                      }
                                    >
                                      Correct
                                    </button>
                                  )}
                                  <button
                                    className="text-button"
                                    disabled={disabled || editor !== null}
                                    onClick={() =>
                                      edit({ type: 'reverse', target: event })
                                    }
                                  >
                                    Reverse
                                  </button>
                                </div>
                              )}
                          </div>
                        </details>
                      </article>
                    ))
                  ) : (
                    <p className="empty-copy">No entries in this range.</p>
                  )}
                </details>
              </section>
              <section
                className="panel category-panel"
                aria-label="Spending by category"
              >
                <details className="standalone-details">
                  <summary>Spending by category</summary>
                  <label className="spending-scope">
                    Spending for
                    <Select
                      aria-label="Spending scope"
                      value={spendingScope}
                      onChange={(e) =>
                        setSpendingScope(e.target.value as SpendingScope)
                      }
                    >
                      <option value="total">Total</option>
                      <option value="household">Household</option>
                      {(['a', 'b'] as const).map((p) => (
                        <option key={p} value={p}>
                          {partyName(document, p)}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <small className="muted">
                    By who bears the cost, regardless of who paid. Date,
                    category and label filters apply.
                  </small>
                  <span className="sr-only" data-testid="actual-spending-total">
                    {money(total)}
                  </span>
                  <CategoryPie spending={spending} />
                  {!spending.length && (
                    <p className="empty-copy">
                      No expenses for this view and date range.
                    </p>
                  )}
                </details>
              </section>
              {fundActivity}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
