"""Weather risk classification for a single checkpoint.

Thresholds come straight from the assessment's risk table. Where two
bands share an edge (e.g. rain 0.25 in/hr is the top of Moderate and
the bottom of High) the value goes to the higher, safer band.
"""

from dataclasses import dataclass
from enum import IntEnum


class Level(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self):
        return self.name.lower()


def wind_level(mph):
    if mph >= 55:
        return Level.NO_TRAVEL
    if mph >= 45:
        return Level.SEVERE
    if mph >= 35:
        return Level.HIGH
    if mph >= 25:
        return Level.MODERATE
    return Level.LOW


def rain_level(in_per_hr):
    if in_per_hr > 1.00:
        return Level.NO_TRAVEL
    if in_per_hr >= 0.50:
        return Level.SEVERE
    if in_per_hr >= 0.25:
        return Level.HIGH
    if in_per_hr >= 0.10:
        return Level.MODERATE
    return Level.LOW


def snow_level(in_per_hr):
    if in_per_hr > 3.0:
        return Level.NO_TRAVEL
    if in_per_hr >= 2.0:
        return Level.SEVERE
    if in_per_hr >= 1.0:
        return Level.HIGH
    if in_per_hr >= 0.5:
        return Level.MODERATE
    return Level.LOW


def loaded_wind_level(mph, load_lb):
    """Wind level after the load rules. Returns (level, rule or None)."""
    level = wind_level(mph)
    if 45 <= mph < 55 and load_lb > 30_000:
        return Level.NO_TRAVEL, "45-54 mph wind with load over 30,000 lb"
    if 35 <= mph < 45 and load_lb > 40_000:
        return Level.SEVERE, "35-44 mph wind with load over 40,000 lb"
    return level, None


@dataclass(frozen=True)
class Assessment:
    level: Level
    wind: Level
    rain: Level
    snow: Level
    load_rule: str | None

    def as_dict(self):
        return {
            "level": self.level.label,
            "levels": {
                "wind": self.wind.label,
                "rain": self.rain.label,
                "snow": self.snow.label,
            },
            "load_rule": self.load_rule,
        }


def assess(wind_mph, rain_in_hr, snow_in_hr, load_lb):
    """Overall checkpoint risk = the worst of wind (load-adjusted),
    rain and snow."""
    wind, rule = loaded_wind_level(wind_mph, load_lb)
    rain = rain_level(rain_in_hr)
    snow = snow_level(snow_in_hr)
    return Assessment(max(wind, rain, snow), wind, rain, snow, rule)
