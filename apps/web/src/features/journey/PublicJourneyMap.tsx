import { lazy, useMemo, type ComponentProps } from 'react';
import type { PublicJourneyMapData } from '@my-project/shared';
import MapView from '../trackmap/MapView';
import { coverageNotice, publicMapModel } from './public-journey-adapter';
import type { JourneyLanguage } from './journey.types';
import type JourneyRouteMap from '../trackmap/JourneyRouteMap';
import './journey-public.css';

const RouteMap = lazy(() => import('../trackmap/JourneyRouteMap'));

/** Public presentation boundary only; the Phase 4 caller owns lookup, loading and polling. */
export default function PublicJourneyMap({ map, language = 'vi', height = 360, colors, running = false }: {
  map: PublicJourneyMapData | null; language?: JourneyLanguage; height?: number | string;
  colors?: ComponentProps<typeof JourneyRouteMap>['colors']; running?: boolean;
}) {
  const model = useMemo(() => publicMapModel(map), [map]);
  const label = language === 'vi' ? 'Bản đồ hành trình' : 'Journey map';
  const unavailable = language === 'vi' ? 'Chưa có dữ liệu bản đồ được phép công bố.' : 'No publicly shareable map data is available.';
  return (
    <section className="journey-public-map" aria-label={label}>
      {!model || model.boundsPoints.length === 0 ? (
        <div className="trackmap-fallback" style={{ minHeight: height }} role="note"><strong>{unavailable}</strong></div>
      ) : (
        <MapView height={height} label={label} hint={coverageNotice[language]}>
          <RouteMap key="public-driver-map" model={model} colors={colors} driverTheme scrollZoom running={running} fitOnResize />
        </MapView>
      )}
    </section>
  );
}
