from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

MAX_DAYS_AHEAD = 10  # keeps trip + 48 h heatmap inside the 16-day forecast
MAX_LOAD_LB = 80_000
MAX_PATH_POINTS = 2_000


class PlaceSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=200)
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)


def validate_departure_window(value):
    now = timezone.now()
    if value < now - timedelta(hours=1):
        raise serializers.ValidationError("Departure cannot be in the past.")
    if value > now + timedelta(days=MAX_DAYS_AHEAD):
        raise serializers.ValidationError(
            f"Departure must be within {MAX_DAYS_AHEAD} days "
            "(forecast horizon)."
        )
    return value


class TripRequestSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.DateTimeField(
        validators=[validate_departure_window]
    )
    load_weight_lb = serializers.IntegerField(
        min_value=0, max_value=MAX_LOAD_LB
    )
    interval_miles = serializers.ChoiceField(choices=[10, 25, 50])


class CorridorRequestSerializer(serializers.Serializer):
    departure = serializers.DateTimeField(
        validators=[validate_departure_window]
    )
    load_weight_lb = serializers.IntegerField(
        min_value=0, max_value=MAX_LOAD_LB
    )
    # Each path is [[lat, lon], ...]; the UI sends route checkpoints.
    paths = serializers.ListField(
        child=serializers.ListField(
            child=serializers.ListField(
                child=serializers.FloatField(), min_length=2, max_length=2
            ),
            min_length=2,
            max_length=MAX_PATH_POINTS,
        ),
        min_length=1,
        max_length=3,
    )
