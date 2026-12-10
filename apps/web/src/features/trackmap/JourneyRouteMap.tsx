import { useEffect, useMemo, useRef } from 'react';
import { Layer, Marker, Source, type MapRef } from 'react-map-gl/maplibre';
import type { JourneyMapModel, JourneySegment } from '../journey/journey.types';
import BaseMap from './BaseMap';
import Truck3DMarker from './Truck3DMarker';
import { DEFAULT_VIEW } from './map-style';
import { planView, VN_VIEW } from './map-view-plan';
import { applyRouteMapTheme, routeMapColors } from './route-map-theme';

export function journeyLines(lines: JourneySegment[]) {
  return { type: 'FeatureCollection' as const, features: lines.map(line => ({
    type: 'Feature' as const, properties: { id: line.key, mode: line.mode ?? 'ROAD' }, geometry: { type: 'LineString' as const, coordinates: line.coordinates },
  })) };
}

/** Presentation only. Fetching, permissions, polling and visibility stay in actor adapters. */
export default function JourneyRouteMap({ model, idPrefix = 'journey-route', colors, fitOnResize = false, driverTheme = false, scrollZoom = false, running = false }: {
  model: JourneyMapModel; idPrefix?: 'journey-route' | 'customer-route';
  colors?: { planned?: string; confirmed?: string; casing?: string };
  fitOnResize?: boolean;
  /** Apply the driver's localized, colored basemap and route/marker styling for signed-in customers. */
  driverTheme?: boolean;
  scrollZoom?: boolean;
  running?: boolean;
}) {
  const ref = useRef<MapRef>(null);
  const cleanupResize = useRef<(() => void) | null>(null);
  const latestFit = useRef<() => void>(() => {});
  const themeColors = useMemo(() => driverTheme ? routeMapColors() : null, [driverTheme]);
  const planned = useMemo(() => journeyLines(model.planned), [model.planned]);
  const confirmed = useMemo(() => journeyLines(model.confirmed), [model.confirmed]);
  const solid = ['==', ['get', 'mode'], 'ROAD'] as const;
  const dashed = ['!=', ['get', 'mode'], 'ROAD'] as const;
  function fit() {
    const instance = ref.current;
    if (!instance) return;
    const container = instance.getContainer();
    const plan = planView(model.boundsPoints, { width: container.clientWidth, height: container.clientHeight });
    const home = () => instance.jumpTo({ center: [VN_VIEW.longitude, VN_VIEW.latitude], zoom: VN_VIEW.zoom });
    if (plan.kind === 'default') home();
    else if (plan.kind === 'point') instance.jumpTo({ center: plan.center, zoom: plan.zoom });
    else { try { instance.fitBounds(plan.bounds, { padding: 28, maxZoom: plan.maxZoom, duration: 0 }); } catch { home(); } }
  }
  latestFit.current = fit;
  useEffect(fit, [model.fitKey]);
  useEffect(() => () => cleanupResize.current?.(), []);
  return (
    <BaseMap ref={ref} initialViewState={DEFAULT_VIEW} scrollZoom={scrollZoom} dragRotate={false} onLoad={event => {
      if (themeColors) applyRouteMapTheme(event.target, themeColors);
      fit();
      if (fitOnResize && ref.current) {
        const instance = ref.current, resize = () => latestFit.current();
        cleanupResize.current?.(); instance.on('resize', resize);
        cleanupResize.current = () => { instance.off('resize', resize); };
      }
    }}>
      {themeColors ? <>
        <Source id={idPrefix} type="geojson" data={planned}>
          <Layer id={`${idPrefix}-halo`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': themeColors.routeHalo, 'line-width': 11, 'line-opacity': 0.18 }} />
          <Layer id={`${idPrefix}-casing`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors?.casing ?? '#ffffff', 'line-width': 9, 'line-opacity': 0.95 }} />
          <Layer id={`${idPrefix}-rest`} type="line" filter={solid as never} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors?.planned ?? (running ? themeColors.routeRest : themeColors.route), 'line-width': 5 }} />
          <Layer id={`${idPrefix}-rest-dashed`} type="line" filter={dashed as never} layout={{ 'line-cap': 'butt', 'line-join': 'round' }} paint={{ 'line-color': colors?.planned ?? (running ? themeColors.routeRest : themeColors.route), 'line-width': 4, 'line-dasharray': [2, 1.5] }} />
        </Source>
        <Source id={`${idPrefix}-done`} type="geojson" data={confirmed}>
          <Layer id={`${idPrefix}-done-halo`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': themeColors.routeHalo, 'line-width': 9, 'line-opacity': 0.14 }} />
          <Layer id={`${idPrefix}-done`} type="line" filter={solid as never} layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors?.confirmed ?? themeColors.routeDone, 'line-width': 5 }} />
          <Layer id={`${idPrefix}-done-dashed`} type="line" filter={dashed as never} layout={{ 'line-cap': 'butt', 'line-join': 'round' }} paint={{ 'line-color': colors?.confirmed ?? themeColors.routeDone, 'line-width': 4, 'line-dasharray': [2, 1.5] }} />
        </Source>
      </> : <>
        <Source id={idPrefix} type="geojson" data={planned}>
          <Layer id={`${idPrefix}-casing`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors?.casing ?? '#ffffff', 'line-width': 8 }} />
          <Layer id={`${idPrefix}-rest`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors?.planned ?? '#b9cfc9', 'line-width': 5 }} />
        </Source>
        <Source id={`${idPrefix}-done`} type="geojson" data={confirmed}>
          <Layer id={`${idPrefix}-done`} type="line" layout={{ 'line-cap': 'round', 'line-join': 'round' }} paint={{ 'line-color': colors?.confirmed ?? '#0c3e47', 'line-width': 5 }} />
        </Source>
      </>}
      {model.stops.map((stop, index) => (
        <Marker key={stop.key} longitude={stop.lng} latitude={stop.lat} anchor="center">
          {themeColors ? <span className={'drm-stop' + (model.stopStyle === 'endpoints' ? (index === 0 ? ' is-start' : index === model.stops.length - 1 ? ' is-end' : '') : '')} role="img" aria-label={stop.label} title={stop.label}>
            {model.stopStyle === 'endpoints' && (index === 0 || index === model.stops.length - 1) && <span className="drm-label">{index === 0 ? `${stop.label} · điểm gửi` : `${stop.label} · điểm nhận`}</span>}
          </span> : <span className={'crm-stop' + (model.stopStyle === 'endpoints' ? (index === 0 ? ' is-start' : index === model.stops.length - 1 ? ' is-end' : '') : '')} role="img" aria-label={stop.label} title={stop.label} />}
        </Marker>
      ))}
      {model.position && (
        <Marker longitude={model.position.lng} latitude={model.position.lat} anchor="center" className="drm-vehicle-marker"
          rotation={model.positionStyle === 'vehicle' ? model.position.bearingDeg ?? 0 : 0} rotationAlignment="viewport" pitchAlignment="viewport">
          {model.positionStyle === 'vehicle'
            ? <Truck3DMarker className={`crm-truck${running ? ' is-running' : ''}${model.position.estimated ? ' is-estimated' : ''}`} label={model.position.label} />
            : <span className="crm-stop is-start" role="img" aria-label={model.position.label} title={model.position.label} />}
        </Marker>
      )}
    </BaseMap>
  );
}
