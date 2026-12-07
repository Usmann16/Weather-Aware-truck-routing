import type { CorridorRequest, CorridorWeather, Place, TripPlan, TripRequest } from './types';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';

/** First readable message from a DRF error body ({detail} or field errors). */
function errorMessage(body: unknown): string | null {
  if (typeof body === 'string') return body;
  if (Array.isArray(body)) return body.length ? errorMessage(body[0]) : null;
  if (body && typeof body === 'object') {
    for (const [key, value] of Object.entries(body)) {
      const msg = errorMessage(value);
      if (msg) return key === 'detail' || key === 'non_field_errors' ? msg : `${key}: ${msg}`;
    }
  }
  return null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorMessage(body) ?? `Request failed (${res.status})`);
  return body as T;
}

export const geocode = (query: string, signal?: AbortSignal) =>
  request<Place[]>(`/geocode?q=${encodeURIComponent(query)}`, { signal });

export const planTrip = (body: TripRequest) =>
  request<TripPlan>('/plan-trip', { method: 'POST', body: JSON.stringify(body) });

export const fetchCorridorWeather = (body: CorridorRequest) =>
  request<CorridorWeather>('/corridor-weather', { method: 'POST', body: JSON.stringify(body) });
