import { useMemo } from 'react';
import type { ITripMap } from '@my-project/shared';
import { customerMapModel } from '../journey/customer-map-adapter';
import JourneyRouteMap from './JourneyRouteMap';

/** Customer adapter preserves complete-leg colors, marker, controls and viewport refresh policy. */
export default function CustomerRouteMap({ map }: { map: ITripMap | null }) {
  const model = useMemo(() => customerMapModel(map), [map]);
  return <JourneyRouteMap model={model} idPrefix="customer-route" driverTheme scrollZoom running={map?.orderStatus === 'IN_TRANSIT'} />;
}
