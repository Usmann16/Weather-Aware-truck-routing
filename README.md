# Weather-Aware Truck Routing

A React + Django app that helps a truck driver choose the safest route. It compares
3 truck routes by forecast weather risk at the time the truck reaches each point,
the load weight, and the drive time.

- **Live app:** _add Vercel URL_
- **API:** _add Render URL_
- **Walkthrough:** _add Loom link_

## How it works

```
Trip form ──► POST /api/plan-trip ──► TomTom truck routing (3 routes)
                                   ──► checkpoints every 10/25/50 mi with ETAs
                                   ──► Open-Meteo hourly forecast at each ETA
                                   ──► risk rules + load rules ──► ranking
          ◄── routes, checkpoints, summaries, recommendation

Map ─────► POST /api/corridor-weather ──► grid around the routes, 0–48 h forecast
          ◄── every hour at once (the slider never waits on the network)
```

### 1. Routes
[TomTom Routing API](https://developer.tomtom.com/routing-api/documentation) with
`travelMode=truck`, the truck's gross weight (load + an assumed 33,000 lb tare
weight), and `departAt` set to the chosen departure, so traffic is predicted for
that time. TomTom is asked for 1 alternative (each extra alternative adds ~3 s on
long trips). At the same time, the backend requests two detour routes through points
offset to either side of the trip's midpoint, and uses them to fill the remaining
slot. A detour only counts if its length or time differs from the others by more than 1%.

### 2. Checkpoints and ETAs
Each route's line is walked and a checkpoint is placed every **10, 25 or 50
miles** (chosen in the form), plus one at the destination. The ETA at each
checkpoint is interpolated from TomTom's own travel times along the route (its
turn-by-turn instructions), not from distance ÷ average speed. Traffic and slower
stretches are therefore reflected. Each checkpoint represents the road halfway to
its neighbours, so checkpoint miles add up to the route's full length.

### 3. Weather
[Open-Meteo](https://open-meteo.com/) hourly forecast: free, no API key. For each
checkpoint the backend uses the forecast hour nearest the truck's ETA there.

| Field | Source |
|---|---|
| Wind | sustained 10 m wind speed, mph (gusts are shown but not scored) |
| Rain | `rain + showers`, in/hr |
| Snow | `snowfall`, in/hr |

Locations are snapped to a 0.1° grid (~7 mi, close to the forecast model's
resolution), fetched in batches of 100 at a time in parallel, and cached for 30 minutes.

### 4. Risk rules (`backend/trips/services/risk.py`)

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | <25 | 25–34 | 35–44 | 45–54 | ≥55 |
| Rain (in/hr) | <0.10 | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | >1.00 |
| Snow (in/hr) | <0.5 | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | >3.0 |

Load rules are applied to the wind level:
- ≥55 mph → No Travel for any load
- 45–54 mph with load > 30,000 lb → No Travel
- 35–44 mph with load > 40,000 lb → Severe

A checkpoint's risk is the **worst** of wind (after the load rules), rain and snow.
Where two bands share an edge (e.g. rain 0.25), the value goes to the higher band.

### 5. Recommendation
Routes are compared on each factor in turn, moving to the next only when they tie:

1. Fewest **No Travel** miles (added in front of the spec's list; stricter than Severe)
2. Fewest **Severe** miles
3. Fewest **High** miles
4. Lowest **average risk**: Low=0 … No Travel=4, weighted by miles
5. Shortest **travel time**

The UI shows the first factor that separated the winner from the runner-up,
e.g. *"Route B has fewer Severe miles than Route A (0.0 mi vs 37.5 mi)"*. If
every route includes No Travel miles, it suggests delaying departure.

### 6. Map and heatmap
- **MapLibre GL** (WebGL) with free OpenFreeMap tiles.
- All 3 routes are drawn. The selected route is coloured by checkpoint risk and has
  clickable checkpoint markers (ETA, wind, gusts, rain, snow, any load rule applied).
  Each route has a summary label on the map; click a label or a line to select it.
- **Heatmap:** a grid of points along the corridor (≤350 points, ~40 mi either side
  of the routes) with forecasts for **departure +0 h to +48 h**. Every metric × hour is
  stored on the map features, so moving the slider (or pressing play) only swaps a
  GPU paint expression: no network call and no data re-upload. Switch between
  overall risk, wind, rain and snow.

## Project layout

```
backend/                     Django + DRF (PEP 8, linted with ruff)
  config/                    settings (env-driven), urls, wsgi
  trips/views.py             API endpoints
  trips/serializers.py       request validation
  trips/services/
    routing.py               TomTom routing + geocoding
    weather.py               Open-Meteo client, cache, forecast lookup
    risk.py                  risk table + load rules
    planner.py               checkpoints, ETAs, summaries, ranking, corridor grid
    geo.py                   distance / interpolation helpers
frontend/                    React + TypeScript + Vite (ESLint + Prettier)
  src/api/                   typed API client
  src/components/            TripForm, PlaceInput, RouteCards, MapView, HeatmapControls
  src/lib/format.ts          colours, labels, formatting
render.yaml                  Render blueprint for the API
```

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | health check |
| GET | `/api/geocode?q=` | address autocomplete (TomTom Search, US/CA) |
| POST | `/api/plan-trip` | `{origin, destination, departure, load_weight_lb, interval_miles}` → routes + recommendation |
| POST | `/api/corridor-weather` | `{departure, load_weight_lb, paths}` → hourly heatmap grid |

Inputs are validated at the API: departure from now up to 10 days ahead (the forecast
horizon), load 0–80,000 lb, interval 10/25/50. Requests are rate-limited per client
to protect the free API quotas.

## Run locally

Requirements: Python 3.12, Node 20+, and a free [TomTom API key](https://developer.tomtom.com/).

```bash
# Backend
python -m venv venv
venv\Scripts\activate            # macOS/Linux: source venv/bin/activate
pip install -r backend/requirements-dev.txt
cp backend/.env.example backend/.env   # then set TOMTOM_API_KEY
cd backend && python manage.py runserver

# Frontend (second terminal)
cd frontend
npm install
npm run dev                      # http://localhost:5173 (proxies /api to :8000)
```

Code quality:

```bash
cd backend && ruff check . && ruff format --check .
cd frontend && npm run lint && npm run typecheck
```

## Deploy

**API → Render:** New → Blueprint → choose this repo (`render.yaml`). Set
`TOMTOM_API_KEY` and `CORS_ALLOWED_ORIGINS` (your Vercel URL).

**Frontend → Vercel:** import the repo, set the root directory to `frontend`, and set
`VITE_API_BASE_URL=https://<render-app>.onrender.com/api`.

The free Render plan sleeps when idle, so the first request after a while takes ~30 s.

## Assumptions and limitations

- **ETAs are drive time only.** They don't include mandatory rest breaks (US
  hours-of-service rules), so on very long trips the truck reaches later points later
  than shown.
- The truck's gross weight for routing assumes a 33,000 lb empty tractor-trailer.
- Weather is the forecast hour nearest each ETA. It is not interpolated between hours.
- Each checkpoint stands for the road halfway to its neighbours, so a storm
  between two checkpoints can be missed at 50-mile spacing. Use 10 miles for the most detail.
- If TomTom returns fewer than 3 routes, the extra routes are forced through a
  sideways via point, so they can be noticeably longer.
- No database: the API is stateless, and the forecast cache lives in each server
  process's memory.
