import type { HeatMetric, RiskLevel } from '../api/types';

export const LEVEL_COLORS: Record<RiskLevel | 'unknown', string> = {
  low: '#16a34a',
  moderate: '#eab308',
  high: '#f97316',
  severe: '#dc2626',
  no_travel: '#7e22ce',
  unknown: '#9ca3af',
};

export const LEVEL_NAMES: Record<RiskLevel | 'unknown', string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No Travel',
  unknown: 'No forecast',
};

/** Heatmap metric scales: the value that maps to full intensity. */
export const METRICS: Record<HeatMetric, { label: string; unit: string; max: number }> = {
  risk: { label: 'Risk', unit: '', max: 4 },
  wind: { label: 'Wind', unit: 'mph', max: 55 },
  rain: { label: 'Rain', unit: 'in/hr', max: 1 },
  snow: { label: 'Snow', unit: 'in/hr', max: 3 },
};

export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

const timeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export const formatTime = (iso: string) => timeFormat.format(new Date(iso));

export const formatMiles = (miles: number) =>
  `${miles.toLocaleString(undefined, { maximumFractionDigits: 1 })} mi`;
