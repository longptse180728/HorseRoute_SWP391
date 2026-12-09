import type { ITripMap } from '@my-project/shared';
import type { JourneyCoordinate, JourneyMapModel } from './journey.types';

/** Preserve Customer visibility, complete-leg semantics, marker and viewport refresh triggers. */
export function customerMapModel(map: ITripMap | null): JourneyMapModel {
  const legs = map?.legs ?? [];
  const stops = (map?.stops ?? []).filter(stop => stop.lat !== null && stop.lng !== null).map((stop, index) => ({
    key: stop.locationId + index, label: stop.name, lng: stop.lng!, lat: stop.lat!,
  }));
  return {
    planned: legs.filter(leg => leg.coordinates).map(leg => ({ key: leg.id, coordinates: leg.coordinates! })),
    confirmed: legs.filter(leg => leg.coordinates && (leg.status === 'COMPLETED' || leg.status === 'AT_STOP'))
      .map(leg => ({ key: leg.id, coordinates: leg.coordinates! })),
    stops, position: map?.position ? { lng: map.position.lng, lat: map.position.lat, label: map.position.label ?? 'Vị trí xe' } : null,
    positionStyle: 'vehicle', stopStyle: 'endpoints',
    boundsPoints: [...legs.flatMap(leg => leg.coordinates ?? []), ...stops.map(stop => [stop.lng, stop.lat] as JourneyCoordinate)],
    fitKey: JSON.stringify([map?.tripId, legs.length, stops.length]),
  };
}
