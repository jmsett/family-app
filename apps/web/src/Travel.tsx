import { confirmAction } from './Confirmation';
import { Select } from './Select';
import { useBackLayer } from './navigation';
import { useEffect, useRef, useState } from 'react';
import {
  allocateTrip,
  parseMoney,
  parsePercentage,
  tripBudget,
  tripLabel,
  tripSavings,
  tripReserved,
  tripSavingsSpent,
  tripTravelerCount,
  tripCompleted,
  validateHousehold,
  validDate,
} from '@family/domain';
import type { HouseholdPlan, TripGoal } from '@family/shared';
import { formatMoney as money } from './SignedMoney';
import { ProgressBar } from './ProgressBar';
import { prepareTripPhoto } from './trip-photo';
import { TravelComparison } from './TravelComparison';
import { Modal } from './Modal';
type Commit = (doc: HouseholdPlan) => Promise<boolean>;
const inputAmount = (n: number) => (n / 100).toFixed(2);
function TripEditor({
  document,
  original,
  disabled,
  commit,
  close,
}: {
  document: HouseholdPlan;
  original?: TripGoal;
  disabled: boolean;
  commit: Commit;
  close: () => void;
}) {
  const [id] = useState(() => original?.id ?? crypto.randomUUID());
  const [name, setName] = useState(original?.name ?? '');
  const [start, setStart] = useState(original?.startDate ?? ''),
    [end, setEnd] = useState(original?.endDate ?? '');
  const [days, setDays] = useState(String(original?.days ?? 7)),
    [nights, setNights] = useState(String(original?.nights ?? 6));
  const [food, setFood] = useState(
      inputAmount(original?.foodPerPersonMinor ?? 3500),
    ),
    [hotel, setHotel] = useState(
      inputAmount(original?.hotelPerNightMinor ?? 5000),
    ),
    [flight, setFlight] = useState(
      inputAmount(original?.flightPerPersonMinor ?? 20000),
    );
  const [other, setOther] = useState(inputAmount(original?.otherMinor ?? 0));
  const [travelers, setTravelers] = useState<(0 | 1)[]>(
    original?.travelers ?? [0, 1],
  );
  const [guests, setGuests] = useState(
    String(original?.additionalTravelers ?? 0),
  );
  const [completed, setCompleted] = useState(original?.completed ?? false);
  const [hotelMode, setHotelMode] = useState<TripGoal['hotelMode']>(
    original?.hotelMode ?? 'per-person',
  );
  const [otherMode, setOtherMode] = useState<TripGoal['otherMode']>(
    original?.otherMode ?? 'per-person',
  );
  const [flightMode, setFlightMode] = useState<TripGoal['flightMode']>(
    original?.flightMode ?? 'combined',
  );
  const [returnFlight, setReturnFlight] = useState(
    inputAmount(original?.returnFlightPerPersonMinor ?? 0),
  );
  const previousFlights = useRef<{
    outbound: number;
    returning: number;
  } | null>(null);
  function changeFlightMode(mode: TripGoal['flightMode']) {
    if (mode === flightMode) return;
    try {
      const amount = parseMoney(flight);
      if (mode === 'separate') {
        const previous = previousFlights.current;
        const outbound =
          previous && previous.outbound + previous.returning === amount
            ? previous.outbound
            : Math.floor(amount / 2);
        setFlight(inputAmount(outbound));
        setReturnFlight(inputAmount(amount - outbound));
      } else {
        const returning = parseMoney(returnFlight);
        previousFlights.current = { outbound: amount, returning };
        setFlight(inputAmount(amount + returning));
      }
    } catch {
      // Keep an unfinished amount editable; normal form validation explains it.
    }
    setFlightMode(mode);
  }
  const [extrasMode, setExtrasMode] = useState<'percentage' | 'fixed'>(
      original?.extrasMode ?? 'percentage',
    ),
    [extras, setExtras] = useState(inputAmount(original?.extrasMinor ?? 0)),
    [extraPercent, setExtraPercent] = useState(
      String((original?.extrasBasisPoints ?? 1500) / 100),
    );
  const [photo, setPhoto] = useState(original?.photo ?? null),
    [photoBusy, setPhotoBusy] = useState(false),
    [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  let candidate: TripGoal | null = null,
    validation = '';
  try {
    candidate = {
      id,
      name: name.trim(),
      label: original?.label ?? tripLabel(name, id),
      startDate: start || null,
      endDate: end || null,
      days: Number(days),
      nights: Number(nights),
      travelers,
      additionalTravelers: Number(guests),
      completed,
      foodPerPersonMinor: parseMoney(food),
      hotelPerNightMinor: parseMoney(hotel),
      hotelMode,
      flightPerPersonMinor: parseMoney(flight),
      flightMode,
      returnFlightPerPersonMinor: parseMoney(returnFlight),
      extrasMode,
      extrasBasisPoints:
        extrasMode === 'percentage'
          ? parsePercentage(extraPercent)
          : (original?.extrasBasisPoints ?? 1500),
      extrasMinor:
        extrasMode === 'fixed'
          ? parseMoney(extras)
          : (original?.extrasMinor ?? 0),
      otherMinor: parseMoney(other),
      otherMode,
      allocatedMinor: original?.allocatedMinor ?? 0,
      photo,
      archived: original?.archived ?? false,
    };
    const next = {
      ...document,
      trips: [...document.trips.filter((t) => t.id !== id), candidate],
    };
    validateHousehold(next);
    if (
      new TextEncoder().encode(JSON.stringify(next, null, 2)).length > 1000000
    )
      throw new Error(
        'Household JSON is too large to sync. Remove a destination photo before saving.',
      );
  } catch (e) {
    validation = (e as Error).message;
    candidate = null;
  }
  const changeDate = (which: 'start' | 'end', value: string) => {
    setCompleted(false);
    const a = which === 'start' ? value : start,
      b = which === 'end' ? value : end;
    if (which === 'start') setStart(value);
    else setEnd(value);
    if (validDate(a) && validDate(b) && b >= a)
      setNights(String(Math.round((Date.parse(b) - Date.parse(a)) / 86400000)));
  };
  const amountField = (
    label: string,
    value: string,
    set: (value: string) => void,
  ) => (
    <label>
      {label}
      <input
        aria-label={label}
        inputMode="decimal"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <form
      className="panel trip-editor"
      aria-label={original ? 'Edit trip' : 'New trip'}
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (
          candidate &&
          !photoBusy &&
          (await commit({
            ...document,
            trips: [...document.trips.filter((t) => t.id !== id), candidate],
          }))
        )
          close();
      }}
    >
      <fieldset disabled={disabled || photoBusy}>
        <h2>{original ? 'Edit trip' : 'New trip'}</h2>
        <label>
          Trip name
          <input
            aria-label="Trip name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </label>
        {name.trim() && (
          <small>
            Expense label: {original?.label ?? tripLabel(name, id)}
            {original ? ' · retained when renamed' : ''}
          </small>
        )}
        <div className="input-row">
          <label>
            Departure (optional)
            <input
              aria-label="Trip departure"
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={start}
              onChange={(e) => changeDate('start', e.target.value)}
            />
          </label>
          <label>
            Return (optional)
            <input
              aria-label="Trip return"
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              value={end}
              onChange={(e) => changeDate('end', e.target.value)}
            />
          </label>
        </div>
        <div className="input-row">
          <label>
            {start || end ? 'Travel days' : 'Estimated travel days'}
            <input
              aria-label="Estimated travel days"
              inputMode="numeric"
              readOnly={!!start || !!end}
              value={
                validDate(start) && validDate(end) && end >= start
                  ? String(
                      Math.round(
                        (Date.parse(end) - Date.parse(start)) / 86400000,
                      ) + 1,
                    )
                  : days
              }
              onChange={(e) => setDays(e.target.value)}
            />
          </label>
          <label>
            Hotel nights
            <input
              aria-label="Hotel nights"
              inputMode="numeric"
              value={nights}
              onChange={(e) => setNights(e.target.value)}
            />
          </label>
        </div>
        <fieldset className="trip-costs">
          <legend>
            {hotelMode === 'shared' || otherMode === 'shared'
              ? 'Planned costs'
              : 'Cost for one person'}
          </legend>
          <div className="input-row">
            {amountField('Daily food per person (€)', food, setFood)}
            {amountField(
              hotelMode === 'shared'
                ? 'Shared hotel per night (€)'
                : 'Hotel per person / night (€)',
              hotel,
              setHotel,
            )}
          </div>
          <div
            className="trip-flight-mode"
            role="group"
            aria-label="Flight pricing"
          >
            <button
              type="button"
              className="secondary"
              aria-pressed={flightMode === 'combined'}
              onClick={() => changeFlightMode('combined')}
            >
              Round-trip price
            </button>
            <button
              type="button"
              className="secondary"
              aria-pressed={flightMode === 'separate'}
              onClick={() => changeFlightMode('separate')}
            >
              Separate flights
            </button>
          </div>
          <div className={flightMode === 'separate' ? 'input-row' : undefined}>
            {amountField(
              flightMode === 'combined'
                ? 'Round-trip flight per person (€)'
                : 'Outbound flight per person (€)',
              flight,
              setFlight,
            )}
            {flightMode === 'separate' &&
              amountField(
                'Return flight per person (€)',
                returnFlight,
                setReturnFlight,
              )}
          </div>
          {amountField(
            otherMode === 'shared'
              ? 'Other planned expenses · total (€)'
              : 'Other planned expenses per person (€)',
            other,
            setOther,
          )}
        </fieldset>
        <div className="input-row">
          <label>
            Contingency
            <Select
              aria-label="Trip extras method"
              value={extrasMode}
              onChange={(e) =>
                setExtrasMode(e.target.value as 'percentage' | 'fixed')
              }
            >
              <option value="percentage">Percentage estimate</option>
              <option value="fixed">Custom amount</option>
            </Select>
          </label>
          {extrasMode === 'percentage'
            ? amountField('Extra allowance (%)', extraPercent, setExtraPercent)
            : amountField('Fixed contingency (€)', extras, setExtras)}
        </div>
        <details className="trip-form-details">
          <summary>Details</summary>
          <dl>
            <dt>Travel days &amp; hotel nights</dt>
            <dd>
              Food covers both travel dates. Hotel nights start from the date
              difference; adjust for overnight travel. Without dates, enter
              estimated days and nights.
            </dd>
            <dt>Costs &amp; travelers</dt>
            <dd>
              Food is a daily cost for one person. Per-person hotel, flight and
              other costs are multiplied by the number in Who’s going. Shared
              prices are added once for the whole trip.
            </dd>
            <dt>Flights</dt>
            <dd>
              Round-trip price covers outbound and return together for one
              person. Separate flights lets you enter each direction. Use zero
              for a direction you do not need. Switching keeps the same combined
              price.
            </dd>
            <dt>Contingency</dt>
            <dd>
              The percentage is based on food, hotel and flights. Other planned
              expenses are added separately. A fixed contingency is one amount
              for the whole trip.
            </dd>
            <dt>Travel history</dt>
            <dd>
              A dated trip counts as completed after its return date. For an
              undated trip, select Completed trip. Archiving releases savings
              and keeps the trip in history.
            </dd>
          </dl>
          <div className="input-row">
            <label>
              Hotel price covers
              <Select
                aria-label="Hotel price covers"
                value={hotelMode}
                onChange={(e) =>
                  setHotelMode(e.target.value as TripGoal['hotelMode'])
                }
              >
                <option value="per-person">One person</option>
                <option value="shared">All travelers</option>
              </Select>
            </label>
            <label>
              Other expenses cover
              <Select
                aria-label="Other expenses cover"
                value={otherMode}
                onChange={(e) =>
                  setOtherMode(e.target.value as TripGoal['otherMode'])
                }
              >
                <option value="per-person">One person</option>
                <option value="shared">All travelers</option>
              </Select>
            </label>
          </div>
        </details>
        <details className="calculator-options">
          <summary>Destination picture</summary>
          {photo && (
            <img className="trip-photo" src={photo} alt="Destination preview" />
          )}
          <label>
            Upload destination picture
            <input
              aria-label="Upload destination picture"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setError('');
                setPhotoBusy(true);
                try {
                  setPhoto(await prepareTripPhoto(file));
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setPhotoBusy(false);
                }
              }}
            />
          </label>
          <small>
            Compressed on this device and stored in your private household JSON.
            No public photo upload.
          </small>
          {photo && (
            <button
              className="text-button"
              type="button"
              onClick={() => setPhoto(null)}
            >
              Remove picture
            </button>
          )}
        </details>
        <fieldset className="trip-travelers">
          <legend>Who’s going</legend>
          <div className="trip-member-options">
            {document.memberNames.map((member, index) => (
              <label key={index}>
                <input
                  type="checkbox"
                  aria-label={`${member} is going`}
                  checked={travelers.includes(index as 0 | 1)}
                  onChange={(event) =>
                    setTravelers((current) =>
                      event.target.checked
                        ? [...current, index as 0 | 1].sort()
                        : current.filter((value) => value !== index),
                    )
                  }
                />
                <span>{member}</span>
              </label>
            ))}
          </div>
          <label>
            Additional travelers
            <input
              aria-label="Additional travelers"
              type="number"
              min="0"
              max="20"
              value={guests}
              onChange={(event) => setGuests(event.target.value)}
            />
          </label>
        </fieldset>
        {!start && !end && (
          <label className="trip-completed-option">
            <input
              type="checkbox"
              checked={completed}
              onChange={(event) => setCompleted(event.target.checked)}
            />
            Completed trip
          </label>
        )}
        {candidate && (
          <p className="trip-budget-preview">
            Estimated total ·{' '}
            <strong data-testid="trip-budget-preview">
              {money(tripBudget(candidate).totalMinor)}
            </strong>{' '}
            · {tripTravelerCount(candidate)}{' '}
            {tripTravelerCount(candidate) === 1 ? 'person' : 'people'}
          </p>
        )}
        {validation && touched && (
          <p className="validation" role="alert">
            {validation}
          </p>
        )}
        {error && (
          <p className="validation" role="alert">
            {error}
          </p>
        )}
        <div className="entry-actions">
          <button
            className="primary"
            type="submit"
            disabled={disabled || photoBusy}
          >
            {photoBusy ? 'Processing photo…' : 'Save trip'}
          </button>
          <button
            className="text-button"
            type="button"
            disabled={photoBusy}
            onClick={close}
          >
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
function AllocationEditor({
  document,
  trip,
  month,
  disabled,
  commit,
  close,
}: {
  document: HouseholdPlan;
  trip: TripGoal;
  month: string;
  disabled: boolean;
  commit: Commit;
  close: () => void;
}) {
  const [amount, setAmount] = useState(inputAmount(trip.allocatedMinor)),
    [error, setError] = useState('');
  const remaining = Math.max(
    0,
    tripBudget(trip).totalMinor - trip.allocatedMinor,
  );
  const available = tripSavings(document, month).unallocatedMinor;
  return (
    <form
      className="trip-allocation"
      aria-label={`Set aside savings for ${trip.name}`}
      onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        try {
          if (
            await commit(
              allocateTrip(document, trip.id, parseMoney(amount), month),
            )
          )
            close();
        } catch (e) {
          setError((e as Error).message);
        }
      }}
    >
      <fieldset disabled={disabled}>
        <label>
          Total savings set aside for this trip (€)
          <input
            aria-label="Trip savings set aside"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <small>
          {money(available)} available in joint savings. Set zero to make these
          savings available again. This does not move money.
        </small>
        <button
          className="text-button"
          type="button"
          onClick={() =>
            setAmount(
              inputAmount(trip.allocatedMinor + Math.min(remaining, available)),
            )
          }
        >
          Set aside available savings
        </button>
        {error && (
          <p className="validation" role="alert">
            {error}
          </p>
        )}
        <div className="entry-actions">
          <button className="primary" type="submit">
            Save trip savings
          </button>
          <button className="text-button" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
export function Travel({
  document,
  today,
  disabled,
  commit,
  onDirty,
  showExpenses,
}: {
  document: HouseholdPlan;
  today: string;
  disabled: boolean;
  commit: Commit;
  onDirty: (dirty: boolean) => void;
  showExpenses: (trip: TripGoal) => void;
}) {
  const [editor, setEditor] = useState<TripGoal | 'new' | null>(null),
    [allocation, setAllocation] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const savings = tripSavings(document, today.slice(0, 7));
  const editing = editor !== null || allocation !== null;
  useBackLayer(
    editing,
    () => {
      setEditor(null);
      setAllocation(null);
    },
    () => confirmAction('Discard this unfinished trip edit?'),
  );
  useEffect(() => onDirty(editing), [editing, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  const ordered = [...document.trips].sort(
    (a, b) =>
      (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999') ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  const active = ordered.filter((t) => !t.archived),
    archived = ordered.filter((t) => t.archived);
  return (
    <div className="travel-page">
      <section className="panel trip-savings-summary">
        <div>
          <h2>Travel goals</h2>
          <small>
            <span>
              {money(savings.unallocatedMinor)} joint savings available
            </span>
            <span>{money(savings.allocatedMinor)} set aside for trips</span>
          </small>
        </div>
        <div className="trip-toolbar-actions">
          <button
            type="button"
            className="trip-history-button secondary"
            aria-label="Travel history"
            title="Travel history"
            aria-haspopup="dialog"
            aria-expanded={historyOpen}
            disabled={editing}
            onClick={() => setHistoryOpen(true)}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 11a9 9 0 1 1 2.7 7.4M3 4v7h7M12 7v5l3 2" />
            </svg>
          </button>
          <button
            className="trip-add primary"
            aria-label="Add trip"
            title="Add trip"
            disabled={disabled || editing}
            onClick={() => setEditor('new')}
          >
            +
          </button>
        </div>
      </section>
      {historyOpen && (
        <Modal
          title="Travel history"
          className="travel-history-dialog"
          onDismiss={() => setHistoryOpen(false)}
        >
          {() => (
            <div className="travel-history-content">
              <TravelComparison document={document} today={today} />
            </div>
          )}
        </Modal>
      )}
      {savings.shortfallMinor > 0 && (
        <p className="message error" role="alert">
          Savings are {money(savings.shortfallMinor)} below the amount set aside
          for trips. Reduce the amount set aside or confirm more savings.
        </p>
      )}
      {editor && (
        <TripEditor
          key={editor === 'new' ? 'new' : editor.id}
          document={document}
          original={editor === 'new' ? undefined : editor}
          disabled={disabled}
          commit={commit}
          close={() => setEditor(null)}
        />
      )}
      {!active.length && !editor && (
        <section className="panel">
          <p className="muted">
            Add a trip with +, choose who’s going, then set aside savings for
            it.
          </p>
        </section>
      )}
      {active.map((trip) => {
        const budget = tripBudget(trip),
          remaining = Math.max(0, budget.totalMinor - trip.allocatedMinor),
          percent = budget.totalMinor
            ? (trip.allocatedMinor / budget.totalMinor) * 100
            : 0;
        const months =
          trip.startDate && trip.startDate > today
            ? Math.max(
                1,
                (Number(trip.startDate.slice(0, 4)) -
                  Number(today.slice(0, 4))) *
                  12 +
                  Number(trip.startDate.slice(5, 7)) -
                  Number(today.slice(5, 7)),
              )
            : null;
        return (
          <section
            className="panel trip-card"
            aria-label={`Trip: ${trip.name}`}
            key={trip.id}
          >
            <div className="trip-card-heading">
              <div>
                <h2>{trip.name}</h2>
                <small>
                  {trip.startDate
                    ? `${trip.startDate} → ${trip.endDate}`
                    : 'Dates flexible'}{' '}
                  · {budget.days} days / {budget.nights} nights
                  {' · '}
                  {tripCompleted(trip, today) ? 'Completed' : 'Planned'}
                </small>
                <small className="trip-traveler-caption">
                  {trip.travelers
                    .map((member) => document.memberNames[member])
                    .join(' & ')}
                  {trip.additionalTravelers > 0
                    ? `${trip.travelers.length ? ' + ' : ''}${trip.additionalTravelers} additional ${trip.additionalTravelers === 1 ? 'traveler' : 'travelers'}`
                    : ''}
                </small>
              </div>
              <strong
                className="trip-funded"
                data-testid={`trip-percent-${trip.id}`}
              >
                {Math.round(percent)}%<small>funded</small>
              </strong>
            </div>
            {trip.photo && (
              <img
                className="trip-photo"
                src={trip.photo}
                alt={`${trip.name} destination`}
              />
            )}
            <div className="trip-funding-caption">
              <span>
                {money(trip.allocatedMinor)} / {money(budget.totalMinor)}
              </span>
              <small>
                {remaining
                  ? `${money(remaining)} to go`
                  : budget.totalMinor
                    ? 'Goal covered'
                    : 'Set a budget'}
              </small>
            </div>
            <ProgressBar
              label={`${trip.name} joint savings`}
              value={percent}
              variant="savings"
              valueText={`${Math.round(percent)}% funded · ${money(trip.allocatedMinor)} of ${money(budget.totalMinor)}`}
            />
            {months && remaining > 0 && (
              <small className="trip-saving-pace">
                {money(Math.ceil(remaining / months))} / month until departure
              </small>
            )}
            {allocation === trip.id && (
              <AllocationEditor
                document={document}
                trip={trip}
                month={today.slice(0, 7)}
                disabled={disabled}
                commit={commit}
                close={() => setAllocation(null)}
              />
            )}
            <div className="trip-actions">
              <button
                className="secondary"
                disabled={disabled || editing}
                onClick={() => setAllocation(trip.id)}
              >
                Set aside savings
              </button>
              <button
                className="text-button"
                disabled={disabled || editing}
                onClick={() => setEditor(trip)}
              >
                Edit
              </button>
              <button
                className="text-button"
                disabled={disabled || editing}
                onClick={() => showExpenses(trip)}
              >
                Expenses
              </button>
            </div>
            <details className="trip-details">
              <summary>Budget &amp; details</summary>
              <dl className="plan-totals">
                <div>
                  <dt>
                    Food · {budget.people} × {budget.days} days
                  </dt>
                  <dd>{money(budget.foodMinor)}</dd>
                </div>
                <div>
                  <dt>Hotel · {budget.nights} nights</dt>
                  <dd>{money(budget.hotelMinor)}</dd>
                </div>
                <div>
                  <dt>
                    Flights · {budget.people}{' '}
                    {trip.flightMode === 'combined'
                      ? 'round-trip fares'
                      : 'outbound + return fares'}
                  </dt>
                  <dd>{money(budget.flightsMinor)}</dd>
                </div>
                <div>
                  <dt>Other planned expenses</dt>
                  <dd>{money(budget.otherMinor)}</dd>
                </div>
                <div>
                  <dt>
                    Contingency
                    {trip.extrasMode === 'percentage'
                      ? ` · ${trip.extrasBasisPoints / 100}%`
                      : ''}
                  </dt>
                  <dd>{money(budget.extrasMinor)}</dd>
                </div>
              </dl>
              <p className="muted">
                {money(tripReserved(document, trip, today.slice(0, 7)))} still
                reserved ·{' '}
                {money(tripSavingsSpent(document, trip, today.slice(0, 7)))}{' '}
                paid from savings.
              </p>
              <small>Expense label: {trip.label}</small>
              <p className="muted">
                Funding includes the amount already paid from savings. The
                savings set aside are part of joint savings, not additional cash
                or a payment. Tagged savings-funded purchases consume the amount
                set aside; reversed purchases restore it. Personal expenses do
                not use joint savings.
              </p>
              <button
                className="text-button"
                disabled={disabled || editing}
                onClick={async () => {
                  if (
                    await confirmAction(
                      `Archive ${trip.name} and make ${money(trip.allocatedMinor)} set-aside savings available again?`,
                    )
                  )
                    void commit({
                      ...document,
                      trips: document.trips.map((t) =>
                        t.id === trip.id
                          ? { ...t, archived: true, allocatedMinor: 0 }
                          : t,
                      ),
                    });
                }}
              >
                Archive trip
              </button>
            </details>
          </section>
        );
      })}
      {!!archived.length && (
        <details className="panel">
          <summary>Archived trips ({archived.length})</summary>
          {archived.map((t) => (
            <div className="transfer-row" key={t.id}>
              <span>
                {t.name}
                <small>{t.label}</small>
              </span>
              <button
                className="text-button"
                disabled={disabled || editing}
                onClick={() =>
                  void commit({
                    ...document,
                    trips: document.trips.map((r) =>
                      r.id === t.id ? { ...r, archived: false } : r,
                    ),
                  })
                }
              >
                Restore trip
              </button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
