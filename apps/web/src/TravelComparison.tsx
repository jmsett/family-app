import { useId, useState } from 'react';
import { travelSummary } from '@family/domain';
import type { HouseholdPlan } from '@family/shared';
import { formatMoney } from './SignedMoney';
import { Select } from './Select';

export function TravelComparison({
  document,
  today,
}: {
  document: HouseholdPlan;
  today: string;
}) {
  const [metric, setMetric] = useState<'trips' | 'spentMinor'>('trips');
  const title = useId();
  const all = travelSummary(document, today);
  const completed = travelSummary(document, today, true);
  const maximum = Math.max(1, ...all.map((row) => row[metric]));
  const step =
    metric === 'trips'
      ? Math.max(1, Math.ceil(maximum / 4))
      : Math.max(1, Math.ceil(maximum / 4 / 100) * 100);
  const ceiling = step * 4;
  const value = (amount: number) =>
    metric === 'trips' ? String(amount) : formatMoney(amount);
  const axisValue = (amount: number) =>
    metric === 'trips'
      ? String(amount)
      : new Intl.NumberFormat('en-IE', {
          style: 'currency',
          currency: 'EUR',
          notation: 'compact',
          maximumFractionDigits: 1,
        }).format(amount / 100);
  return (
    <section className="panel travel-comparison" aria-labelledby={title}>
      <div className="travel-comparison-heading">
        <h2 id={title}>Travel history</h2>
        <label>
          <span className="sr-only">Travel chart measure</span>
          <Select
            aria-label="Travel chart measure"
            value={metric}
            onChange={(event) => setMetric(event.target.value as typeof metric)}
          >
            <option value="trips">Number of trips</option>
            <option value="spentMinor">Money spent</option>
          </Select>
        </label>
      </div>
      <div className="travel-comparison-legend">
        <span>
          <i className="travel-key-all" aria-hidden="true" />
          All trips
        </span>
        <span>
          <i className="travel-key-completed" aria-hidden="true" />
          Completed trips
        </span>
      </div>
      <div className="travel-comparison-figure">
        <svg
          className="travel-comparison-plot"
          viewBox="0 0 360 190"
          role="img"
          aria-label={`${metric === 'trips' ? 'Number of trips' : 'Recorded travel spending'}: all trips with completed trips overlaid`}
        >
          {[0, 1, 2, 3, 4].map((tick) => {
            const y = 164 - tick * 36;
            return (
              <g key={tick}>
                <line
                  x1="66"
                  x2="350"
                  y1={y}
                  y2={y}
                  className="travel-chart-grid"
                />
                <text
                  x="58"
                  y={y + 4}
                  textAnchor="end"
                  className="travel-chart-axis"
                >
                  {axisValue(tick * step)}
                </text>
              </g>
            );
          })}
          {all.map((row, index) => {
            const x = 82 + index * 94;
            const allHeight = (row[metric] / ceiling) * 144;
            const completedHeight = (completed[index][metric] / ceiling) * 144;
            return (
              <g key={index}>
                <title>
                  {row.label}: {value(completed[index][metric])} completed,{' '}
                  {value(row[metric])} all trips
                </title>
                <rect
                  x={x}
                  y={164 - allHeight}
                  width="60"
                  height={allHeight}
                  rx="5"
                  className="travel-bar-all"
                />
                <rect
                  x={x + 8}
                  y={164 - completedHeight}
                  width="44"
                  height={completedHeight}
                  rx="4"
                  className="travel-bar-completed"
                />
              </g>
            );
          })}
        </svg>
        <div
          className="travel-comparison-values"
          aria-label="Travel chart values"
        >
          {all.map((row, index) => (
            <div key={index} data-testid={`travel-summary-${index}`}>
              <strong>{row.label}</strong>
              <span data-testid="travel-completed-value">
                {value(completed[index][metric])}
              </span>
              <small>
                <span data-testid="travel-all-value">{value(row[metric])}</span>{' '}
                total
              </small>
            </div>
          ))}
        </div>
      </div>
      {!document.trips.length && (
        <p className="muted">Your trips will appear here as you add them.</p>
      )}
      <details className="trip-form-details">
        <summary>Details</summary>
        <p>
          Solid bars show completed trips; faint dashed bars show all trips,
          including future plans. Archived trips remain in the comparison. A
          shared trip counts once in Total and once for each member going.
        </p>
        <p>
          Money spent uses recorded expenses with a trip label, through today,
          excluding reversed expenses. It includes purchases before departure.
          Each expense counts once; member bars divide its cost evenly among the
          travelers on its linked trips, regardless of who paid. Additional
          travelers’ shares are included in Total. This comparison does not
          change expense splits or balances.
        </p>
      </details>
    </section>
  );
}
