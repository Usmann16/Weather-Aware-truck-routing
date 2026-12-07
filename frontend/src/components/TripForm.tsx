import { useState } from 'react';
import type { Interval, Place, TripRequest } from '../api/types';
import PlaceInput from './PlaceInput';

interface Props {
  loading: boolean;
  onSubmit: (request: TripRequest) => void;
}

const INTERVALS: Interval[] = [10, 25, 50];

/** Next full hour, formatted for <input type="datetime-local">. */
function defaultDeparture(): string {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export default function TripForm({ loading, onSubmit }: Props) {
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [departure, setDeparture] = useState(defaultDeparture);
  const [load, setLoad] = useState('40000');
  const [interval, setIntervalMiles] = useState<Interval>(25);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin || !destination) {
      setError('Pick the origin and destination from the suggestions.');
      return;
    }
    setError(null);
    onSubmit({
      origin,
      destination,
      departure: new Date(departure).toISOString(),
      load_weight_lb: Number(load),
      interval_miles: interval,
    });
  };

  return (
    <form className="trip-form" onSubmit={submit}>
      <PlaceInput label="Origin" value={origin} onChange={setOrigin} />
      <PlaceInput label="Destination" value={destination} onChange={setDestination} />
      <div className="row">
        <div className="field">
          <label htmlFor="departure">Departure</label>
          <input
            id="departure"
            type="datetime-local"
            value={departure}
            onChange={(e) => setDeparture(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="load">Load weight (lb)</label>
          <input
            id="load"
            type="number"
            min={0}
            max={80000}
            step={500}
            value={load}
            onChange={(e) => setLoad(e.target.value)}
            required
          />
        </div>
      </div>
      <fieldset className="field">
        <legend>Weather checkpoint every</legend>
        <div className="segmented">
          {INTERVALS.map((miles) => (
            <label key={miles} className={interval === miles ? 'selected' : undefined}>
              <input
                type="radio"
                name="interval"
                value={miles}
                checked={interval === miles}
                onChange={() => setIntervalMiles(miles)}
              />
              {miles} mi
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p className="error">{error}</p>}
      <button type="submit" className="primary" disabled={loading}>
        {loading ? 'Planning routes…' : 'Plan routes'}
      </button>
    </form>
  );
}
