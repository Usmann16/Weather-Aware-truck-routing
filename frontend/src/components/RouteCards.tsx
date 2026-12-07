import { RISK_LEVELS, type RouteOption, type TripPlan } from '../api/types';
import { formatDuration, formatMiles, formatTime, LEVEL_COLORS, LEVEL_NAMES } from '../lib/format';

interface Props {
  plan: TripPlan;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function RiskBar({ route }: { route: RouteOption }) {
  const { miles_by_level: miles, distance_miles: total } = route.summary;
  const parts = [...RISK_LEVELS, 'unknown' as const].filter((level) => miles[level] > 0);
  return (
    <div className="risk-bar" role="img" aria-label="Miles by risk level">
      {parts.map((level) => (
        <span
          key={level}
          style={{ width: `${(miles[level] / total) * 100}%`, background: LEVEL_COLORS[level] }}
          title={`${LEVEL_NAMES[level]}: ${formatMiles(miles[level])}`}
        />
      ))}
    </div>
  );
}

function CheckpointTable({ route }: { route: RouteOption }) {
  return (
    <details className="checkpoints">
      <summary>{route.checkpoints.length} checkpoints</summary>
      <table>
        <thead>
          <tr>
            <th>Mile</th>
            <th>ETA</th>
            <th>Wind</th>
            <th>Rain</th>
            <th>Snow</th>
            <th>Risk</th>
          </tr>
        </thead>
        <tbody>
          {route.checkpoints.map((cp) => (
            <tr key={cp.index}>
              <td>{cp.mile}</td>
              <td>{formatTime(cp.eta)}</td>
              <td>{cp.weather ? Math.round(cp.weather.wind_mph) : '–'}</td>
              <td>{cp.weather?.rain_in_hr.toFixed(2) ?? '–'}</td>
              <td>{cp.weather?.snow_in_hr.toFixed(2) ?? '–'}</td>
              <td>
                <span className="dot" style={{ background: LEVEL_COLORS[cp.level ?? 'unknown'] }} />
                {LEVEL_NAMES[cp.level ?? 'unknown']}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default function RouteCards({ plan, selectedId, onSelect }: Props) {
  const { recommendation } = plan;
  const rank = (id: string) => recommendation.ranking.indexOf(id) + 1;

  return (
    <section className="routes" aria-label="Route options">
      <div className="recommendation">
        <strong>Recommended: Route {recommendation.route_id}</strong>
        <p>{recommendation.reason}</p>
        {recommendation.warning && <p className="warning">{recommendation.warning}</p>}
      </div>
      {plan.routes.map((route) => {
        const s = route.summary;
        const recommended = route.id === recommendation.route_id;
        const selected = route.id === selectedId;
        return (
          <article
            key={route.id}
            className={`route-card${selected ? ' selected' : ''}`}
            onClick={() => onSelect(route.id)}
          >
            <header>
              <button
                type="button"
                className="route-title"
                aria-pressed={selected}
                onClick={() => onSelect(route.id)}
              >
                {route.label}
              </button>
              <span className="rank">#{rank(route.id)}</span>
              {recommended && <span className="badge">Recommended</span>}
            </header>
            <dl className="stats">
              <div>
                <dt>Distance</dt>
                <dd>{formatMiles(s.distance_miles)}</dd>
              </div>
              <div>
                <dt>Drive time</dt>
                <dd>{formatDuration(s.duration_s)}</dd>
              </div>
              <div>
                <dt>Arrive</dt>
                <dd>{formatTime(s.arrival)}</dd>
              </div>
              <div>
                <dt>Severe / High</dt>
                <dd>
                  {formatMiles(s.miles_by_level.severe)} / {formatMiles(s.miles_by_level.high)}
                </dd>
              </div>
              <div>
                <dt>Avg risk</dt>
                <dd>{s.avg_risk?.toFixed(2) ?? '–'} / 4</dd>
              </div>
              <div>
                <dt>Worst</dt>
                <dd style={{ color: LEVEL_COLORS[s.max_level ?? 'unknown'] }}>
                  {LEVEL_NAMES[s.max_level ?? 'unknown']}
                </dd>
              </div>
            </dl>
            {s.miles_by_level.no_travel > 0 && (
              <p className="warning">{formatMiles(s.miles_by_level.no_travel)} of No Travel</p>
            )}
            <RiskBar route={route} />
            {selected && <CheckpointTable route={route} />}
          </article>
        );
      })}
    </section>
  );
}
