from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .serializers import CorridorRequestSerializer, TripRequestSerializer
from .services import planner, routing
from .services.routing import RoutingError
from .services.weather import WeatherError


def _error(exc):
    return Response({"detail": str(exc)}, status=exc.status)


@api_view(["GET"])
def health(request):
    return Response({"status": "ok"})


@api_view(["GET"])
def geocode(request):
    query = request.query_params.get("q", "").strip()
    if len(query) < 3:
        return Response([])
    if len(query) > 200:
        return Response(
            {"detail": "Query too long."}, status=status.HTTP_400_BAD_REQUEST
        )
    try:
        return Response(routing.geocode(query))
    except RoutingError as exc:
        return _error(exc)


@api_view(["POST"])
def plan_trip(request):
    serializer = TripRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        result = planner.plan_trip(
            origin=(data["origin"]["lat"], data["origin"]["lon"]),
            destination=(
                data["destination"]["lat"],
                data["destination"]["lon"],
            ),
            departure=data["departure"],
            load_lb=data["load_weight_lb"],
            interval=data["interval_miles"],
        )
    except (RoutingError, WeatherError) as exc:
        return _error(exc)
    return Response(result)


@api_view(["POST"])
def corridor_weather(request):
    serializer = CorridorRequestSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    try:
        result = planner.corridor_weather(
            paths=[[tuple(p) for p in path] for path in data["paths"]],
            departure=data["departure"],
            load_lb=data["load_weight_lb"],
        )
    except WeatherError as exc:
        return _error(exc)
    return Response(result)
