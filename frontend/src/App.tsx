import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchCorridorWeather, planTrip } from './api/client';
import type { HeatMetric } from './api/types';
import HeatmapControls from './components/HeatmapControls';
import MapView from './components/MapView';
import RouteCards from './components/RouteCards';
import TripForm from './components/TripForm';

export default function App() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hour, setHour] = useState(0);
  const [metric, setMetric] = useState<HeatMetric>('risk');
  const [showHeatmap, setShowHeatmap] = useState(true);

  const corridor = useMutation({ mutationFn: fetchCorridorWeather });
  const plan = useMutation({
    mutationFn: planTrip,
    onMutate: () => corridor.reset(),
    onSuccess: (data) => {
      setSelectedId(data.recommendation.route_id);
      setHour(0);
      // Routes render first; the heatmap grid loads in the background.
      corridor.mutate({
        departure: data.departure,
        load_weight_lb: data.load_weight_lb,
        paths: data.routes.map((r) => r.checkpoints.map((cp) => [cp.lat, cp.lon])),
      });
    },
  });

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="brand">
          <h1>Weather-Aware Truck Routing</h1>
          <p className="muted">Compare 3 truck routes by weather risk and drive time.</p>
        </header>
        <TripForm loading={plan.isPending} onSubmit={(req) => plan.mutate(req)} />
        {plan.error && <p className="error">{plan.error.message}</p>}
        {plan.data && (
          <RouteCards plan={plan.data} selectedId={selectedId} onSelect={setSelectedId} />
        )}
      </aside>
      <main className="map-area">
        <MapView
          plan={plan.data ?? null}
          selectedId={selectedId}
          onSelectRoute={setSelectedId}
          corridor={corridor.data ?? null}
          hour={hour}
          metric={metric}
          showHeatmap={showHeatmap}
        />
        <HeatmapControls
          corridor={corridor.data ?? null}
          loading={corridor.isPending}
          error={corridor.error?.message ?? null}
          hour={hour}
          onHour={setHour}
          metric={metric}
          onMetric={setMetric}
          visible={showHeatmap}
          onVisible={setShowHeatmap}
        />
      </main>
    </div>
  );
}
