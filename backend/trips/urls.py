from django.urls import path

from . import views

urlpatterns = [
    path("health", views.health),
    path("geocode", views.geocode),
    path("plan-trip", views.plan_trip),
    path("corridor-weather", views.corridor_weather),
]
