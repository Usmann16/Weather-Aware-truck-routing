"""Trip planning: routes -> checkpoints -> weather -> risk -> ranking."""

import math
from bisect import bisect_left, bisect_right
from datetime import timedelta

from . import routing, weather
from .geo import (
    METERS_PER_MILE,
    cumulative_miles,
    densify,
    interpolate,
    point_at,
)
from .risk import Level, assess

ROUTE_IDS = "ABC"
LEVEL_LABELS = [level.label for level in Level]
HEATMAP_HOURS = 48
CORRIDOR_RADIUS_MILES = 40
MAX_GRID_POINTS = 350
GRID_STEPS_DEG = (0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.75, 1.0)
MILES_PER_DEG_LAT = 69.0


# --- Checkpoints -----------------------------------------------------------


def _checkpoint_miles(total, interval):
    miles = [float(m) for m in range(0, math.ceil(total), interval)]
    if total - miles[-1] > 0.05:
        miles.append(total)
    return miles


def _build_checkpoints(route, departure, interval):
    """Checkpoints every `interval` miles plus the destination.

    Each checkpoint stands for the road halfway to its neighbours, so
    the segment miles of a route add up to its full length.
    """
    raw = cumulative_miles(route.points)
    length = route.length_m / METERS_PER_MILE
    # Scale our haversine distances to TomTom's road length so mile
    # markers line up with TomTom's travel-time offsets.
    scale = length / raw[-1] if raw[-1] else 1.0
    cum = [c * scale for c in raw]
    mark_miles = [m / METERS_PER_MILE for m, _ in route.time_marks]
    mark_secs = [t for _, t in route.time_marks]

    miles = _checkpoint_miles(length, interval)
    bounds = [0.0]
    bounds += [(a + b) / 2 for a, b in zip(miles, miles[1:], strict=False)]
    bounds.append(length)
    last = len(route.points) - 1

    checkpoints = []
    for i, mile in enumerate(miles):
        lat, lon = point_at(route.points, cum, mile)
        lo, hi = bounds[i], bounds[i + 1]
        eta = departure + timedelta(
            seconds=interpolate(mark_miles, mark_secs, mile)
        )
        checkpoints.append(
            {
                "index": i,
                "mile": round(mile, 1),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "eta": eta,
                "segment_miles": hi - lo,
                # Slice of the route geometry this checkpoint colours.
                "geometry_range": [
                    max(bisect_right(cum, lo) - 1, 0),
                    min(bisect_left(cum, hi), last),
                ],
            }
        )
    return checkpoints


def _attach_weather(checkpoints, departure, load_lb):
    latest = max(cp["eta"] for cp in checkpoints)
    end = max(latest, departure + timedelta(hours=HEATMAP_HOURS))
    series = weather.fetch_series(
        [(cp["lat"], cp["lon"]) for cp in checkpoints], departure, end
    )
    for cp, s in zip(checkpoints, series, strict=True):
        wx = weather.sample(s, cp["eta"])
        cp["weather"] = wx
        if wx is None:
            cp.update(level=None, levels=None, load_rule=None)
        else:
            cp.update(
                assess(
                    wx["wind_mph"], wx["rain_in_hr"], wx["snow_in_hr"], load_lb
                ).as_dict()
            )
        cp["eta"] = cp["eta"].isoformat()
        cp["segment_miles"] = round(cp["segment_miles"], 2)


# --- Summaries and recommendation -----------------------------------------


def _summarize(route, checkpoints, departure):
    miles = dict.fromkeys([*LEVEL_LABELS, "unknown"], 0.0)
    for cp in checkpoints:
        miles[cp["level"] or "unknown"] += cp["segment_miles"]
    known = sum(miles[label] for label in LEVEL_LABELS)
    weighted = sum(i * miles[label] for i, label in enumerate(LEVEL_LABELS))
    levels = [Level[cp["level"].upper()] for cp in checkpoints if cp["level"]]
    return {
        "distance_miles": round(route.length_m / METERS_PER_MILE, 1),
        "duration_s": round(route.travel_time_s),
        "traffic_delay_s": round(route.traffic_delay_s),
        "arrival": (
            departure + timedelta(seconds=route.travel_time_s)
        ).isoformat(),
        "miles_by_level": {k: round(v, 1) for k, v in miles.items()},
        "avg_risk": round(weighted / known, 2) if known else None,
        "max_level": max(levels).label if levels else None,
    }


def _rank_key(summary):
    m = summary["miles_by_level"]
    avg = summary["avg_risk"]
    return (
        m["no_travel"],
        m["severe"],
        m["high"],
        avg if avg is not None else math.inf,
        summary["duration_s"],
    )


def _fmt_duration(seconds):
    hours, rem = divmod(int(seconds), 3600)
    return f"{hours}h {rem // 60:02d}m"


CRITERIA = [
    ("fewer No Travel miles", lambda v: f"{v:.1f} mi"),
    ("fewer Severe miles", lambda v: f"{v:.1f} mi"),
    ("fewer High miles", lambda v: f"{v:.1f} mi"),
    ("lower average risk", lambda v: f"{v:.2f}"),
    ("shorter travel time", _fmt_duration),
]


def _reason(best, runner_up):
    if runner_up is None:
        return f"{best['label']} is the only route available."
    best_key = _rank_key(best["summary"])
    other_key = _rank_key(runner_up["summary"])
    for (text, fmt), a, b in zip(CRITERIA, best_key, other_key, strict=True):
        if a != b:
            return (
                f"{best['label']} has {text} than {runner_up['label']} "
                f"({fmt(a)} vs {fmt(b)})."
            )
    return f"{best['label']} ties with {runner_up['label']} on every factor."


def recommend(routes):
    """Rank by: No Travel miles, Severe miles, High miles, average
    risk, travel time. No Travel ranks first because it is stricter
    than Severe."""
    ranked = sorted(routes, key=lambda r: _rank_key(r["summary"]))
    best = ranked[0]
    runner_up = ranked[1] if len(ranked) > 1 else None
    warning = None
    if best["summary"]["miles_by_level"]["no_travel"] > 0:
        warning = (
            "Every route crosses No Travel conditions. "
            "Consider delaying departure."
        )
    return {
        "route_id": best["id"],
        "reason": _reason(best, runner_up),
        "warning": warning,
        "ranking": [r["id"] for r in ranked],
    }


def plan_trip(origin, destination, departure, load_lb, interval):
    routes = routing.fetch_routes(origin, destination, departure, load_lb)
    per_route = [_build_checkpoints(r, departure, interval) for r in routes]
    _attach_weather(
        [cp for cps in per_route for cp in cps], departure, load_lb
    )

    results = []
    for route_id, route, cps in zip(
        ROUTE_IDS, routes, per_route, strict=False
    ):
        results.append(
            {
                "id": route_id,
                "label": f"Route {route_id}",
                "geometry": [
                    [round(lon, 5), round(lat, 5)] for lat, lon in route.points
                ],
                "checkpoints": cps,
                "summary": _summarize(route, cps, departure),
            }
        )
    return {
        "departure": departure.isoformat(),
        "load_weight_lb": load_lb,
        "interval_miles": interval,
        "routes": results,
        "recommendation": recommend(results),
    }


# --- Corridor heatmap ------------------------------------------------------


def corridor_points(paths):
    """Grid points covering a band around every path, coarsened until
    there are at most MAX_GRID_POINTS of them."""
    skeleton = [p for path in paths for p in densify(path, 10)]
    dlat = CORRIDOR_RADIUS_MILES / MILES_PER_DEG_LAT
    for step in GRID_STEPS_DEG:
        cells = set()
        for lat, lon in skeleton:
            dlon = dlat / max(math.cos(math.radians(lat)), 0.2)
            for i in range(
                math.floor((lat - dlat) / step),
                math.ceil((lat + dlat) / step) + 1,
            ):
                for j in range(
                    math.floor((lon - dlon) / step),
                    math.ceil((lon + dlon) / step) + 1,
                ):
                    cells.add((i, j))
            # Too many already: try a coarser step (never on the last).
            if len(cells) > MAX_GRID_POINTS and step != GRID_STEPS_DEG[-1]:
                break
        if len(cells) <= MAX_GRID_POINTS:
            break
    points = [
        (round(i * step, 4), round(j * step, 4)) for i, j in sorted(cells)
    ]
    return points, step


def corridor_weather(paths, departure, load_lb):
    """Hourly wind / rain / snow / risk for a grid along the corridor,
    from the departure hour to +48 h, sent in one response so the UI
    slider never has to wait on the network."""
    points, step = corridor_points(paths)
    start = departure.replace(minute=0, second=0, microsecond=0)
    series = weather.fetch_series(
        points, departure, departure + timedelta(hours=HEATMAP_HOURS)
    )

    wind, rain, snow, risk = [], [], [], []
    for s in series:
        row_w, row_r, row_s, row_k = [], [], [], []
        for hour in range(HEATMAP_HOURS + 1):
            wx = weather.sample(s, start + timedelta(hours=hour))
            if wx is None:
                for row in (row_w, row_r, row_s, row_k):
                    row.append(None)
                continue
            row_w.append(round(wx["wind_mph"]))
            row_r.append(round(wx["rain_in_hr"], 2))
            row_s.append(round(wx["snow_in_hr"], 2))
            row_k.append(
                int(
                    assess(
                        wx["wind_mph"],
                        wx["rain_in_hr"],
                        wx["snow_in_hr"],
                        load_lb,
                    ).level
                )
            )
        wind.append(row_w)
        rain.append(row_r)
        snow.append(row_s)
        risk.append(row_k)

    return {
        "start": start.isoformat(),
        "hours": HEATMAP_HOURS,
        "step_deg": step,
        "points": [[lon, lat] for lat, lon in points],
        "wind": wind,
        "rain": rain,
        "snow": snow,
        "risk": risk,
    }
