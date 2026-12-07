import type { Feature, FeatureCollection } from 'geojson';
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';
import {
  type GeoJSONSource,
  LngLatBounds,
  MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import type { CorridorWeather, HeatMetric, RiskLevel, TripPlan } from '../api/types';
import {
  formatDuration,
  formatMiles,
  formatTime,
  LEVEL_COLORS,
  LEVEL_NAMES,
  METRICS,
} from '../lib/format';

// MapLibre finds its worker relative to its own module, which Vite moves
// when bundling; point it at the worker file Vite ships instead.
setWorkerUrl(workerUrl);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const HOURS = 48;
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const LEVEL_COLOR_EXPR: ExpressionSpecification = [
  'match',
  ['get', 'level'],
  'low', LEVEL_COLORS.low,
  'moderate', LEVEL_COLORS.moderate,
  'high', LEVEL_COLORS.high,
  'severe', LEVEL_COLORS.severe,
  'no_travel', LEVEL_COLORS.no_travel,
  LEVEL_COLORS.unknown,
]; // prettier-ignore

// Heatmap colour by density. Risk weights are (level + 1) / 5, so each
// band lands on its level colour; raw weather uses a blue ramp.
const RISK_RAMP: ExpressionSpecification = [
  'interpolate', ['linear'], ['heatmap-density'],
  0, 'rgba(0,0,0,0)',
  0.1, 'rgba(22,163,74,0.2)',
  0.2, 'rgba(22,163,74,0.45)',
  0.4, LEVEL_COLORS.moderate,
  0.6, LEVEL_COLORS.high,
  0.8, LEVEL_COLORS.severe,
  1, LEVEL_COLORS.no_travel,
]; // prettier-ignore
const WEATHER_RAMP: ExpressionSpecification = [
  'interpolate', ['linear'], ['heatmap-density'],
  0, 'rgba(0,0,0,0)',
  0.05, 'rgba(186,230,253,0.35)',
  0.3, '#38bdf8',
  0.6, '#2563eb',
  1, '#1e1b4b',
]; // prettier-ignore

function heatWeight(metric: HeatMetric, hour: number): ExpressionSpecification {
  const value: ExpressionSpecification = ['coalesce', ['get', `${metric}${hour}`], -1];
  if (metric === 'risk') return ['max', 0, ['/', ['+', value, 1], 5]];
  return ['min', 1, ['max', 0, ['/', value, METRICS[metric].max]]];
}

function setData(map: MapLibreMap, id: string, features: Feature[]) {
  map.getSource<GeoJSONSource>(id)?.setData({ type: 'FeatureCollection', features });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function checkpointPopup(p: Record<string, unknown>): string {
  const level = (p.level as RiskLevel | 'unknown') ?? 'unknown';
  const weather =
    p.wind == null
      ? '<p>No forecast for this time.</p>'
      : `<p>Wind ${p.wind} mph (gusts ${p.gust})<br/>Rain ${p.rain} in/hr · Snow ${p.snow} in/hr</p>`;
  const rule = p.load_rule
    ? `<p class="rule">Load rule: ${escapeHtml(String(p.load_rule))}</p>`
    : '';
  return `
    <div class="popup">
      <strong>Mile ${p.mile}</strong>
      <span class="pill" style="background:${LEVEL_COLORS[level]}">${LEVEL_NAMES[level]}</span>
      <p>ETA ${formatTime(String(p.eta))}</p>
      ${weather}${rule}
    </div>`;
}

interface Props {
  plan: TripPlan | null;
  selectedId: string | null;
  onSelectRoute: (id: string) => void;
  corridor: CorridorWeather | null;
  hour: number;
  metric: HeatMetric;
  showHeatmap: boolean;
}

export default function MapView({
  plan,
  selectedId,
  onSelectRoute,
  corridor,
  hour,
  metric,
  showHeatmap,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const onSelectRef = useRef(onSelectRoute);
  useEffect(() => {
    onSelectRef.current = onSelectRoute;
  });

  // Create the map and its (initially empty) layers once.
  useEffect(() => {
    const map = new MapLibreMap({
      container: container.current!,
      style: STYLE_URL,
      center: [-97, 38],
      zoom: 3.6,
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      for (const id of ['heat', 'routes', 'segments', 'checkpoints']) {
        map.addSource(id, { type: 'geojson', data: EMPTY });
      }
      map.addLayer({
        id: 'heat',
        type: 'heatmap',
        source: 'heat',
        paint: { 'heatmap-opacity': 0.7, 'heatmap-intensity': 1.6, 'heatmap-color': RISK_RAMP },
      });
      const lineLayout = { 'line-join': 'round', 'line-cap': 'round' } as const;
      map.addLayer({
        id: 'routes',
        type: 'line',
        source: 'routes',
        layout: { ...lineLayout, 'line-sort-key': ['case', ['get', 'selected'], 1, 0] },
        paint: {
          'line-color': ['case', ['get', 'selected'], '#0f2942', '#64748b'],
          'line-width': ['case', ['get', 'selected'], 9, 5],
          'line-opacity': ['case', ['get', 'selected'], 1, 0.75],
        },
      });
      map.addLayer({
        id: 'segments',
        type: 'line',
        source: 'segments',
        layout: lineLayout,
        paint: { 'line-color': LEVEL_COLOR_EXPR, 'line-width': 5 },
      });
      map.addLayer({
        id: 'checkpoints',
        type: 'circle',
        source: 'checkpoints',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 10, 8],
          'circle-color': LEVEL_COLOR_EXPR,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
        },
      });
      setReady(true);
    });

    map.on('click', 'routes', (e) => {
      const id = e.features?.[0]?.properties?.id;
      if (typeof id === 'string') onSelectRef.current(id);
    });
    map.on('click', 'checkpoints', (e) => {
      const feature = e.features?.[0];
      if (!feature || feature.geometry.type !== 'Point') return;
      new Popup({ closeButton: true, maxWidth: '260px' })
        .setLngLat(feature.geometry.coordinates as [number, number])
        .setHTML(checkpointPopup(feature.properties))
        .addTo(map);
    });
    for (const layer of ['routes', 'checkpoints']) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
    }

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Fit the view to a new set of routes.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !plan) return;
    const bounds = new LngLatBounds();
    for (const route of plan.routes) for (const c of route.geometry) bounds.extend(c);
    map.fitBounds(bounds, { padding: 60, duration: 800 });
  }, [ready, plan]);

  // Routes, the selected route's risk-coloured segments, and its checkpoints.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const routes = plan?.routes ?? [];
    const selected = routes.find((r) => r.id === selectedId);

    setData(
      map,
      'routes',
      routes.map((r) => ({
        type: 'Feature',
        properties: { id: r.id, selected: r.id === selectedId },
        geometry: { type: 'LineString', coordinates: r.geometry },
      })),
    );
    setData(
      map,
      'segments',
      (selected?.checkpoints ?? [])
        .map((cp) => ({
          coords: selected!.geometry.slice(cp.geometry_range[0], cp.geometry_range[1] + 1),
          level: cp.level ?? 'unknown',
        }))
        .filter((s) => s.coords.length > 1)
        .map((s) => ({
          type: 'Feature',
          properties: { level: s.level },
          geometry: { type: 'LineString', coordinates: s.coords },
        })),
    );
    setData(
      map,
      'checkpoints',
      (selected?.checkpoints ?? []).map((cp) => ({
        type: 'Feature',
        properties: {
          mile: cp.mile,
          eta: cp.eta,
          level: cp.level ?? 'unknown',
          wind: cp.weather?.wind_mph,
          gust: cp.weather?.gust_mph,
          rain: cp.weather?.rain_in_hr,
          snow: cp.weather?.snow_in_hr,
          load_rule: cp.load_rule,
        },
        geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] },
      })),
    );

    // Route summary labels, staggered along each route so they don't overlap.
    const markers = routes.map((r, i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `route-label${r.id === selectedId ? ' selected' : ''}`;
      const s = r.summary;
      const danger = s.miles_by_level.severe + s.miles_by_level.no_travel;
      el.textContent = `${r.id} · ${formatDuration(s.duration_s)} · ${formatMiles(s.distance_miles)}${
        danger > 0 ? ` · ${formatMiles(danger)} severe+` : ''
      }`;
      el.style.borderColor = LEVEL_COLORS[s.max_level ?? 'unknown'];
      el.addEventListener('click', () => onSelectRef.current(r.id));
      const at = r.geometry[Math.floor(r.geometry.length * (0.35 + 0.15 * i))];
      return new Marker({ element: el }).setLngLat(at).addTo(map);
    });
    return () => markers.forEach((m) => m.remove());
  }, [ready, plan, selectedId]);

  // Heatmap grid: every metric x hour is a feature property, so moving the
  // slider only swaps the weight expression (no data re-upload).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (!corridor) {
      setData(map, 'heat', []);
      return;
    }
    const metrics: HeatMetric[] = ['risk', 'wind', 'rain', 'snow'];
    setData(
      map,
      'heat',
      corridor.points.map((coordinates, p) => {
        const properties: Record<string, number | null> = {};
        for (const m of metrics) {
          for (let h = 0; h <= HOURS; h++) properties[`${m}${h}`] = corridor[m][p][h] ?? null;
        }
        return { type: 'Feature', properties, geometry: { type: 'Point', coordinates } };
      }),
    );
    // Kernel radius = 1.5 grid cells at every zoom so the field stays smooth.
    // In Mercator a degree of latitude is 1/cos(lat) taller than it is wide.
    const midLat = corridor.points.reduce((sum, [, lat]) => sum + lat, 0) / corridor.points.length;
    const cellPx = (corridor.step_deg * 512) / 360 / Math.cos((midLat * Math.PI) / 180);
    map.setPaintProperty('heat', 'heatmap-radius', [
      'interpolate', ['exponential', 2], ['zoom'],
      0, 1.5 * cellPx,
      12, 1.5 * cellPx * 4096,
    ]); // prettier-ignore
  }, [ready, corridor]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setPaintProperty('heat', 'heatmap-weight', heatWeight(metric, hour));
    map.setPaintProperty('heat', 'heatmap-color', metric === 'risk' ? RISK_RAMP : WEATHER_RAMP);
    map.setLayoutProperty('heat', 'visibility', showHeatmap ? 'visible' : 'none');
  }, [ready, metric, hour, showHeatmap]);

  return <div ref={container} className="map" aria-label="Route map" />;
}
