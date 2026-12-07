"""TomTom routing + geocoding client.

Docs: https://developer.tomtom.com/routing-api/documentation
"""

import math
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import quote

import requests
from django.conf import settings

from .geo import haversine_miles

BASE_URL = "https://api.tomtom.com"
TIMEOUT_S = 20
LB_TO_KG = 0.45359237
# shortcut: assumes a fixed empty tractor-trailer weight; take the
# truck's real tare weight as an input if the UI ever asks for it.
TRUCK_TARE_LB = 33_000
# A forced via-point route must differ from existing ones by at least
# this much (length or time) to count as a separate option.
MIN_ROUTE_DIFFERENCE = 0.01

_session = requests.Session()


class RoutingError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


@dataclass
class Route:
    points: list  # [(lat, lon), ...]
    length_m: float
    travel_time_s: float
    traffic_delay_s: float
    # Cumulative (offset_m, time_s) pairs along the route, from TomTom's
    # guidance instructions; used to give each checkpoint a real ETA.
    time_marks: list


def _api_key():
    if not settings.TOMTOM_API_KEY:
        raise RoutingError("TOMTOM_API_KEY is not configured.", status=503)
    return settings.TOMTOM_API_KEY


def _get(path, params):
    try:
        resp = _session.get(
            f"{BASE_URL}{path}",
            params={"key": _api_key(), **params},
            timeout=TIMEOUT_S,
        )
    except requests.RequestException as exc:
        raise RoutingError(f"TomTom request failed: {exc}") from exc
    if resp.status_code == 429:
        raise RoutingError("TomTom rate limit reached; try again shortly.")
    if resp.status_code in (401, 403):
        raise RoutingError("TomTom rejected the API key.", status=503)
    if not resp.ok:
        try:
            detail = resp.json()["detailedError"]["message"]
        except (ValueError, KeyError, TypeError):
            detail = resp.text[:200]
        raise RoutingError(f"TomTom error: {detail}", status=422)
    return resp.json()


def geocode(query, limit=5):
    data = _get(
        f"/search/2/search/{quote(query, safe='')}.json",
        {"typeahead": "true", "limit": limit, "countrySet": "US,CA"},
    )
    return [
        {
            "label": r["address"].get("freeformAddress", query),
            "lat": r["position"]["lat"],
            "lon": r["position"]["lon"],
        }
        for r in data.get("results", [])
    ]


def _parse_route(raw):
    points = []
    for leg in raw["legs"]:
        leg_points = [(p["latitude"], p["longitude"]) for p in leg["points"]]
        # Consecutive legs share their joining point.
        points.extend(leg_points[1:] if points else leg_points)

    summary = raw["summary"]
    length = summary["lengthInMeters"]
    duration = summary["travelTimeInSeconds"]
    marks = [(0.0, 0.0)]
    for ins in raw.get("guidance", {}).get("instructions", []):
        offset = ins.get("routeOffsetInMeters")
        time_s = ins.get("travelTimeInSeconds")
        if offset is not None and time_s is not None and offset > marks[-1][0]:
            marks.append((float(offset), float(time_s)))
    if marks[-1][0] < length:
        marks.append((float(length), float(duration)))

    return Route(
        points=points,
        length_m=length,
        travel_time_s=duration,
        traffic_delay_s=summary.get("trafficDelayInSeconds", 0),
        time_marks=marks,
    )


def _calculate(locations, departure, load_lb, alternatives):
    gross_kg = round((load_lb + TRUCK_TARE_LB) * LB_TO_KG)
    loc_str = ":".join(f"{lat:.6f},{lon:.6f}" for lat, lon in locations)
    depart = (
        "now"
        if departure <= datetime.now(UTC)
        else departure.astimezone(UTC).isoformat(timespec="seconds")
    )
    data = _get(
        f"/routing/1/calculateRoute/{loc_str}/json",
        {
            "travelMode": "truck",
            "vehicleCommercial": "true",
            "vehicleWeight": gross_kg,
            "routeType": "fastest",
            "traffic": "true",
            "departAt": depart,
            "maxAlternatives": alternatives,
            "instructionsType": "coded",
        },
    )
    return [_parse_route(r) for r in data.get("routes", [])]


def _via_point(origin, destination, side):
    """A point offset sideways from the trip's midpoint, used to force a
    distinct alternative when TomTom returns too few."""
    mid_lat = (origin[0] + destination[0]) / 2
    mid_lon = (origin[1] + destination[1]) / 2
    cos_lat = math.cos(math.radians(mid_lat))
    d_lat = destination[0] - origin[0]
    d_lon = (destination[1] - origin[1]) * cos_lat
    norm = math.hypot(d_lat, d_lon) or 1.0
    # 15% of the straight-line distance, capped at ~150 miles.
    offset_deg = min(0.15 * norm, 150 / 69.0)
    return (
        mid_lat + side * (-d_lon / norm) * offset_deg,
        mid_lon + side * (d_lat / norm) * offset_deg / cos_lat,
    )


def _is_distinct(route, others):
    return all(
        abs(route.length_m - o.length_m) / o.length_m > MIN_ROUTE_DIFFERENCE
        or abs(route.travel_time_s - o.travel_time_s) / o.travel_time_s
        > MIN_ROUTE_DIFFERENCE
        for o in others
    )


def fetch_routes(origin, destination, departure, load_lb, count=3):
    """Up to `count` distinct truck routes, fastest first."""
    if haversine_miles(origin, destination) < 1:
        raise RoutingError("Origin and destination are too close.", 400)

    # TomTom's alternative search is slow (~3 s per extra alternative on a
    # long trip), so ask for one and fetch via-point detours in parallel
    # to fill the remaining slot.
    with ThreadPoolExecutor(max_workers=3) as pool:
        main = pool.submit(
            _calculate, [origin, destination], departure, load_lb, count - 2
        )
        detours = [
            pool.submit(
                _calculate,
                [origin, _via_point(origin, destination, side), destination],
                departure,
                load_lb,
                0,
            )
            for side in (1, -1)
        ]
        routes = main.result()
        if not routes:
            raise RoutingError("No truck route found.", status=422)
        for future in detours:
            try:
                extra = future.result()
            except RoutingError:
                continue  # via point may land somewhere unroutable
            for route in extra:
                if len(routes) < count and _is_distinct(route, routes):
                    routes.append(route)
    return routes
