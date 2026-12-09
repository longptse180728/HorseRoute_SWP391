import MapView from '../../../features/trackmap/MapView';
import { RoutePlannerMap } from '../../../features/trackmap/lazy-maps';
import type { LineString } from 'geojson';
import type { LatLng, Waypoint } from './route.types';
import './route-map.css';

interface Props {
  waypoints: Waypoint[];
  geometry?: LineString;
  readOnly?: boolean;
  picking?: boolean;
  onPick?: (position: LatLng) => void;
  onMove?: (id: string, position: LatLng) => void;
}

/** Coordinator and manager use the same Vietnamese-labeled base map as Driver. */
export function RouteMap({ waypoints, geometry, readOnly = false, picking, onPick, onMove }: Props) {
  return (
    <div className={`osm-map-frame${picking ? ' is-picking' : ''}`}>
      <MapView height="100%" label="Bản đồ lộ trình OpenStreetMap" hint="Dùng cuộn chuột trên bản đồ để phóng to hoặc thu nhỏ.">
        <RoutePlannerMap waypoints={waypoints} geometry={geometry} readOnly={readOnly} picking={picking} onPick={onPick} onMove={onMove} />
      </MapView>
    </div>
  );
}
