import { lazy, useMemo, type ComponentProps } from 'react';
import type { PublicJourneyMapData } from '@my-project/shared';
import MapView from '../trackmap/MapView';
import { coverageNotice, publicMapModel } from './public-journey-adapter';
import type { JourneyLanguage } from './journey.types';
import type JourneyRouteMap from '../trackmap/JourneyRouteMap';
import './journey-public.css';

const RouteMap = lazy(() => import('../trackmap/JourneyRouteMap'));

/** Public presentation boundary only; the Phase 4 caller owns lookup, loading and polling. */
export default function PublicJourneyMap({ map, language = 'vi', height = 360, colors }: {
  map: PublicJourneyMapData | null; language?: JourneyLanguage; height?: number | string;
  colors?: ComponentProps<typeof JourneyRouteMap>['colors'];
}) {
  const model = useMemo(() => publicMapModel(map), [map]);
  const label = language === 'vi' ? 'Bản đồ hành trình' : 'Journey map';
  const unavailable = language === 'vi' ? 'Chưa có dữ liệu bản đồ được phép công bố.' : 'No publicly shareable map data is available.';
  return (
    <section className="journey-public-map" aria-label={label}>
      {map?.coverage === 'PUBLIC_CHECKPOINTS_ONLY' && <p className="journey-map-coverage" role="note">{coverageNotice[language]}</p>}
      {!model || model.boundsPoints.length === 0 ? (
        <div className="trackmap-fallback" style={{ minHeight: height }} role="note"><strong>{unavailable}</strong></div>
      ) : (
        <>
          <MapView height={height} label={label} hint={coverageNotice[language]}>
            <RouteMap model={model} colors={colors} fitOnResize />
          </MapView>
          <p className="journey-map-legend">
            {language === 'vi' ? 'Tuyến dự kiến · Đoạn có mốc xác nhận · Mốc công khai xác nhận gần nhất'
              : 'Planned route · Checkpoint-confirmed segments · Last confirmed public checkpoint'}
          </p>
        </>
      )}
    </section>
  );
}
