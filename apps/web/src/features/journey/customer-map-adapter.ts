import type { ITripMap } from '@my-project/shared';
import { routeBearingAt, travelledRoute } from '../trackmap/route-progress';
import type { JourneyCoordinate, JourneyMapModel } from './journey.types';

/** Preserve Customer visibility, complete-leg semantics, marker and viewport refresh triggers. */
export function customerMapModel(map: ITripMap | null): JourneyMapModel {
  const legs = map?.legs ?? [];
  const movingLegId = legs.find(leg => leg.status === 'MOVING')?.id;
  const position = map?.position ? [map.position.lng, map.position.lat] as JourneyCoordinate : null;
  const activeLeg = legs.find(leg => leg.status === 'MOVING') ?? legs.find(leg => leg.status !== 'COMPLETED');
  const bearingDeg = position ? routeBearingAt(activeLeg?.coordinates ?? null, position) ?? undefined : undefined;
  const travelled = travelledRoute(legs, position).lines;
  const stops = (map?.stops ?? []).filter(stop => stop.lat !== null && stop.lng !== null).map((stop, index) => ({
    key: stop.locationId + index, label: stop.name, lng: stop.lng!, lat: stop.lat!,
  }));
  return {
    planned: legs.filter(leg => leg.coordinates).map(leg => ({ key: leg.id, coordinates: leg.coordinates!, mode: leg.mode })),
    // Same progress projection as DriverRouteMap: completed legs and the current leg up to the last confirmed checkpoint.
    confirmed: travelled.map((line, index) => ({
      key: legs.find(leg => leg.coordinates === line.coordinates)?.id ?? movingLegId ?? `${map?.tripId ?? 'trip'}-progress-${index}`,
      coordinates: line.coordinates, mode: line.mode as 'ROAD' | 'AIR' | 'STRAIGHT',
    })),
    stops, position: map?.position ? { lng: map.position.lng, lat: map.position.lat, label: map.position.label ?? 'Vị trí xe', estimated: map.position.source === 'ESTIMATED', bearingDeg } : null,
    positionStyle: 'vehicle', stopStyle: 'endpoints',
    boundsPoints: [...legs.flatMap(leg => leg.coordinates ?? []), ...stops.map(stop => [stop.lng, stop.lat] as JourneyCoordinate)],
    fitKey: JSON.stringify([map?.tripId, legs.length, stops.length]),
  };
}
