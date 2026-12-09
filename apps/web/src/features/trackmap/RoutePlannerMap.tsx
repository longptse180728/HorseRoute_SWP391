import { useEffect, useMemo, useRef } from 'react';
import { Layer, Marker, Source, type MapRef } from 'react-map-gl/maplibre';
import type { LineString } from 'geojson';
import BaseMap from './BaseMap';
import { planView, VN_VIEW } from './map-view-plan';
import { applyRouteMapTheme, routeMapColors } from './route-map-theme';

type LatLng = [lat: number, lng: number];
type Waypoint = { id: string; label: string; kind: 'origin' | 'stop' | 'destination'; position?: LatLng };

type Props = {
  waypoints: Waypoint[];
  geometry?: LineString;
  readOnly: boolean;
  picking?: boolean;
  onPick?: (position: LatLng) => void;
  onMove?: (id: string, position: LatLng) => void;
};

/** Editable route map used by coordinator and manager, sharing Driver's localized basemap. */
export default function RoutePlannerMap({ waypoints, geometry, readOnly, picking, onPick, onMove }: Props) {
  const ref = useRef<MapRef>(null);
  const colors = useMemo(() => routeMapColors(), []);
  const coordinates = useMemo<[number, number][]>(() => geometry?.coordinates.length
    ? geometry.coordinates.map(([lng, lat]) => [lng, lat])
    : waypoints.flatMap(point => point.position ? [[point.position[1], point.position[0]] as [number, number]] : []),
  [geometry, waypoints]);
  const pointKey = coordinates.map(([lng, lat]) => `${lng},${lat}`).join(';');
  const route = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: geometry && geometry.coordinates.length > 1 ? [{
      type: 'Feature' as const,
      properties: {},
      geometry,
    }] : [],
  }), [geometry]);

  function fit() {
    const map = ref.current;
    if (!map) return;
    const container = map.getContainer();
    const plan = planView(coordinates, { width: container.clientWidth, height: container.clientHeight });
    const home = () => map.jumpTo({ center: [VN_VIEW.longitude, VN_VIEW.latitude], zoom: VN_VIEW.zoom });
    if (plan.kind === 'default') home();
    else if (plan.kind === 'point') map.flyTo({ center: plan.center, zoom: plan.zoom, duration: 0 });
    else {
      try {
        map.fitBounds(plan.bounds, { padding: plan.padding, maxZoom: plan.maxZoom, duration: 0 });
      } catch {
        home();
      }
    }
  }

  useEffect(() => { fit(); }, [pointKey]);

  return (
    <BaseMap
      ref={ref}
      initialViewState={VN_VIEW}
      scrollZoom={true}
      dragRotate={false}
      onLoad={event => { applyRouteMapTheme(event.target, colors); fit(); }}
      onClick={event => { if (picking) onPick?.([event.lngLat.lat, event.lngLat.lng]); }}
    >
      <Source id="planner-route" type="geojson" data={route}>
        <Layer id="planner-route-halo" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors.routeHalo, 'line-width': 11, 'line-opacity': 0.18 }} />
        <Layer id="planner-route-casing" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.95 }} />
        <Layer id="planner-route-line" type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors.route, 'line-width': 5, 'line-opacity': 0.98 }} />
      </Source>
      {waypoints.map((point, index) => point.position && (
        <Marker
          key={point.id}
          longitude={point.position[1]}
          latitude={point.position[0]}
          anchor="center"
          draggable={!readOnly && Boolean(onMove)}
          onDragEnd={event => { if (!readOnly) onMove?.(point.id, [event.lngLat.lat, event.lngLat.lng]); }}
        >
          <span className="osm-number-marker" title={point.label} aria-label={`${index + 1}. ${point.label}`}>
            <span className={`osm-point-${point.kind}`}>{index + 1}</span>
          </span>
        </Marker>
      ))}
    </BaseMap>
  );
}
