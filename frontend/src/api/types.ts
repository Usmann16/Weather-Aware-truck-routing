export const RISK_LEVELS = ['low', 'moderate', 'high', 'severe', 'no_travel'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export interface Place {
  label: string;
  lat: number;
  lon: number;
}

export interface Weather {
  forecast_time: string;
  wind_mph: number;
  gust_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
}

export interface Checkpoint {
  index: number;
  mile: number;
  lat: number;
  lon: number;
  eta: string;
  segment_miles: number;
  geometry_range: [number, number];
  weather: Weather | null;
  level: RiskLevel | null;
  levels: { wind: RiskLevel; rain: RiskLevel; snow: RiskLevel } | null;
  load_rule: string | null;
}

export interface RouteSummary {
  distance_miles: number;
  duration_s: number;
  traffic_delay_s: number;
  arrival: string;
  miles_by_level: Record<RiskLevel | 'unknown', number>;
  avg_risk: number | null;
  max_level: RiskLevel | null;
}

export interface RouteOption {
  id: string;
  label: string;
  geometry: [number, number][]; // [lon, lat]
  checkpoints: Checkpoint[];
  summary: RouteSummary;
}

export interface TripPlan {
  departure: string;
  load_weight_lb: number;
  interval_miles: number;
  routes: RouteOption[];
  recommendation: {
    route_id: string;
    reason: string;
    warning: string | null;
    ranking: string[];
  };
}

export type Interval = 10 | 25 | 50;

export interface TripRequest {
  origin: Place;
  destination: Place;
  departure: string;
  load_weight_lb: number;
  interval_miles: Interval;
}

export interface CorridorRequest {
  departure: string;
  load_weight_lb: number;
  paths: [number, number][][]; // [lat, lon]
}

type HourlyGrid = (number | null)[][]; // [point][hour]

export interface CorridorWeather {
  start: string;
  hours: number;
  step_deg: number;
  points: [number, number][]; // [lon, lat]
  wind: HourlyGrid;
  rain: HourlyGrid;
  snow: HourlyGrid;
  risk: HourlyGrid;
}

export type HeatMetric = 'risk' | 'wind' | 'rain' | 'snow';
