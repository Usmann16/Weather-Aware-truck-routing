"""Hourly forecasts from Open-Meteo (free, no API key).

Docs: https://open-meteo.com/en/docs

Locations are snapped to a 0.1 degree grid (~7 miles, about the
forecast model's resolution) so nearby points share one cached series.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import requests
from django.core.cache import cache

URL = "https://api.open-meteo.com/v1/forecast"
TIMEOUT_S = 20
CHUNK_SIZE = 100  # locations per request
CACHE_TTL_S = 30 * 60
GRID_DEG = 0.1

# Convert whatever unit Open-Meteo reports into mph / inches.
TO_MPH = {"mp/h": 1.0, "mph": 1.0, "km/h": 0.621371, "m/s": 2.236936}
TO_INCH = {"inch": 1.0, "in": 1.0, "mm": 1 / 25.4, "cm": 1 / 2.54}

_session = requests.Session()


class WeatherError(Exception):
    status = 502


def snap(lat, lon):
    return (round(lat, 1), round(lon, 1))


def _cache_key(loc, start_date, end_date):
    return f"wx:{loc[0]:.1f}:{loc[1]:.1f}:{start_date}:{end_date}"


def _convert(values, factor):
    return [None if v is None else v * factor for v in values]


def _parse(block):
    hourly, units = block["hourly"], block["hourly_units"]
    mph = TO_MPH[units["wind_speed_10m"]]
    inch = TO_INCH[units["rain"]]
    snow_inch = TO_INCH[units["snowfall"]]
    rain = [
        None if r is None and s is None else (r or 0) + (s or 0)
        for r, s in zip(hourly["rain"], hourly["showers"], strict=True)
    ]
    return {
        "t0": hourly["time"][0],
        "wind": _convert(hourly["wind_speed_10m"], mph),
        "gust": _convert(hourly["wind_gusts_10m"], mph),
        "rain": _convert(rain, inch),
        "snow": _convert(hourly["snowfall"], snow_inch),
    }


def _fetch_chunk(locs, start_date, end_date):
    params = {
        "latitude": ",".join(f"{lat:.1f}" for lat, _ in locs),
        "longitude": ",".join(f"{lon:.1f}" for _, lon in locs),
        "hourly": "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "GMT",
        "timeformat": "unixtime",
        "start_date": start_date,
        "end_date": end_date,
    }
    try:
        resp = _session.get(URL, params=params, timeout=TIMEOUT_S)
    except requests.RequestException as exc:
        raise WeatherError(f"Weather request failed: {exc}") from exc
    if not resp.ok:
        try:
            reason = resp.json().get("reason", resp.text[:200])
        except ValueError:
            reason = resp.text[:200]
        raise WeatherError(f"Weather service error: {reason}")
    data = resp.json()
    blocks = data if isinstance(data, list) else [data]
    return [_parse(b) for b in blocks]


def fetch_series(coords, start, end):
    """Hourly series covering [start, end] for each (lat, lon) in coords,
    in the same order. Fetches only what is not cached."""
    start_date = start.astimezone(UTC).date().isoformat()
    end_date = (end.astimezone(UTC) + timedelta(hours=1)).date().isoformat()

    snapped = [snap(lat, lon) for lat, lon in coords]
    keys = {loc: _cache_key(loc, start_date, end_date) for loc in set(snapped)}
    cached = cache.get_many(list(keys.values()))
    series = {loc: cached[k] for loc, k in keys.items() if k in cached}

    missing = [loc for loc in keys if loc not in series]
    chunks = [
        missing[i : i + CHUNK_SIZE] for i in range(0, len(missing), CHUNK_SIZE)
    ]
    if chunks:
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = pool.map(
                lambda c: _fetch_chunk(c, start_date, end_date), chunks
            )
            fresh = {}
            for chunk, parsed in zip(chunks, results, strict=True):
                fresh.update(zip(chunk, parsed, strict=True))
        cache.set_many({keys[loc]: s for loc, s in fresh.items()}, CACHE_TTL_S)
        series.update(fresh)

    return [series[loc] for loc in snapped]


def sample(series, when):
    """Weather at the forecast hour nearest `when`, or None when that
    hour is outside the forecast."""
    idx = round((when.timestamp() - series["t0"]) / 3600)
    if not 0 <= idx < len(series["wind"]):
        return None
    wind = series["wind"][idx]
    rain = series["rain"][idx]
    snow = series["snow"][idx]
    if wind is None or rain is None or snow is None:
        return None
    return {
        "forecast_time": datetime.fromtimestamp(
            series["t0"] + idx * 3600, UTC
        ).isoformat(),
        "wind_mph": round(wind, 1),
        "gust_mph": round(series["gust"][idx] or 0, 1),
        "rain_in_hr": round(rain, 3),
        "snow_in_hr": round(snow, 3),
    }
