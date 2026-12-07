"""Small spherical-geometry helpers. Points are (lat, lon) tuples."""

import math
from bisect import bisect_right

EARTH_RADIUS_MILES = 3958.8
METERS_PER_MILE = 1609.344


def haversine_miles(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(h))


def cumulative_miles(points):
    total = 0.0
    out = [0.0]
    for prev, cur in zip(points, points[1:], strict=False):
        total += haversine_miles(prev, cur)
        out.append(total)
    return out


def point_at(points, cum, mile):
    """Point `mile` miles along a polyline whose cumulative distances
    are `cum`."""
    if mile <= 0:
        return points[0]
    if mile >= cum[-1]:
        return points[-1]
    i = bisect_right(cum, mile) - 1
    span = cum[i + 1] - cum[i]
    t = (mile - cum[i]) / span if span else 0.0
    (lat1, lon1), (lat2, lon2) = points[i], points[i + 1]
    return (lat1 + (lat2 - lat1) * t, lon1 + (lon2 - lon1) * t)


def interpolate(xs, ys, x):
    """Linear interpolation of y at x over sorted xs (clamped)."""
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = bisect_right(xs, x) - 1
    span = xs[i + 1] - xs[i]
    t = (x - xs[i]) / span if span else 0.0
    return ys[i] + (ys[i + 1] - ys[i]) * t


def densify(points, max_step_miles):
    """Points along the polyline no more than max_step_miles apart."""
    out = [points[0]]
    for prev, cur in zip(points, points[1:], strict=False):
        steps = math.ceil(haversine_miles(prev, cur) / max_step_miles)
        for k in range(1, steps + 1):
            t = k / steps
            out.append(
                (
                    prev[0] + (cur[0] - prev[0]) * t,
                    prev[1] + (cur[1] - prev[1]) * t,
                )
            )
    return out
