import { useEffect, useState } from 'react';
import { RISK_LEVELS, type CorridorWeather, type HeatMetric } from '../api/types';
import { formatTime, LEVEL_COLORS, LEVEL_NAMES, METRICS } from '../lib/format';

interface Props {
  corridor: CorridorWeather | null;
  loading: boolean;
  error: string | null;
  hour: number;
  onHour: (hour: number) => void;
  metric: HeatMetric;
  onMetric: (metric: HeatMetric) => void;
  visible: boolean;
  onVisible: (visible: boolean) => void;
}

const PLAY_STEP_MS = 400;

function Legend({ metric }: { metric: HeatMetric }) {
  if (metric === 'risk') {
    return (
      <ul className="legend">
        {RISK_LEVELS.map((level) => (
          <li key={level}>
            <span className="dot" style={{ background: LEVEL_COLORS[level] }} />
            {LEVEL_NAMES[level]}
          </li>
        ))}
      </ul>
    );
  }
  const { max, unit } = METRICS[metric];
  return (
    <div className="legend gradient">
      <span>0</span>
      <span className="ramp" />
      <span>
        {max}+ {unit}
      </span>
    </div>
  );
}

export default function HeatmapControls({
  corridor,
  loading,
  error,
  hour,
  onHour,
  metric,
  onMetric,
  visible,
  onVisible,
}: Props) {
  const [playing, setPlaying] = useState(false);
  const maxHour = corridor?.hours ?? 48;

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => onHour((hour + 1) % (maxHour + 1)), PLAY_STEP_MS);
    return () => window.clearInterval(id);
  }, [playing, hour, maxHour, onHour]);

  const time = corridor
    ? formatTime(new Date(Date.parse(corridor.start) + hour * 3_600_000).toISOString())
    : null;

  return (
    <section className="heatmap-controls" aria-label="Weather heatmap">
      <div className="heatmap-header">
        <label className="toggle">
          <input type="checkbox" checked={visible} onChange={(e) => onVisible(e.target.checked)} />
          Heatmap
        </label>
        <div className="segmented small" role="radiogroup" aria-label="Heatmap layer">
          {(Object.keys(METRICS) as HeatMetric[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={metric === m}
              className={metric === m ? 'selected' : undefined}
              onClick={() => onMetric(m)}
            >
              {METRICS[m].label}
            </button>
          ))}
        </div>
      </div>

      {loading && <p className="muted">Loading corridor forecast…</p>}
      {error && <p className="error">{error}</p>}
      {!corridor && !loading && !error && (
        <p className="muted">Plan a trip to see the forecast along the corridor.</p>
      )}

      {corridor && (
        <>
          <div className="slider-row">
            <button
              type="button"
              className="play"
              aria-label={playing ? 'Pause' : 'Play forecast'}
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? '❚❚' : '▶'}
            </button>
            <input
              type="range"
              min={0}
              max={maxHour}
              step={1}
              value={hour}
              onChange={(e) => onHour(Number(e.target.value))}
              aria-label="Forecast hour after departure"
              aria-valuetext={`Departure plus ${hour} hours, ${time}`}
            />
            <output className="hour-label">
              +{hour}h <span className="muted">{time}</span>
            </output>
          </div>
          <Legend metric={metric} />
        </>
      )}
    </section>
  );
}
