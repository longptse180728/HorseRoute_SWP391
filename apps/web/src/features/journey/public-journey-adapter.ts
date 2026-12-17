import type { PublicJourneyEventPhoto, PublicJourneyMapData, PublicJourneyTimelineData } from '@my-project/shared';
import { routeBearingAt } from '../trackmap/route-progress';
import type { JourneyCoordinate, JourneyEvent, JourneyLanguage, JourneyMapModel, JourneySegment } from './journey.types';

export type PublicJourneyEvent = JourneyEvent & { photos?: PublicJourneyEventPhoto[] };

const isPoint = (point: unknown): point is JourneyCoordinate => Array.isArray(point) && point.length === 2 &&
  typeof point[0] === 'number' && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
  typeof point[1] === 'number' && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90;
export const coverageNotice = {
  vi: 'Bản đồ hiển thị các mốc hành trình được phép công bố.',
  en: 'The map displays publicly shareable journey checkpoints.',
} as const;

export function publicMapModel(map: PublicJourneyMapData | null): JourneyMapModel | null {
  if (!map || map.coverage !== 'PUBLIC_CHECKPOINTS_ONLY') return null;
  const segments = (items: { coordinates: JourneyCoordinate[] }[], prefix: string): JourneySegment[] => items.flatMap((item, index) => {
    // Dropping individual malformed vertices would join an unknown gap. Drop the whole segment instead.
    if (item.coordinates.length < 2 || !item.coordinates.every(isPoint)) return [];
    return [{ key: `${prefix}-${index}`, coordinates: item.coordinates.map(point => [point[0], point[1]] as JourneyCoordinate) }];
  });
  const planned = segments(map.plannedSegments, 'planned');
  const confirmed = segments(map.confirmedSegments, 'confirmed');
  const stops = map.waypoints.flatMap((point, index) => isPoint([point.lng, point.lat])
    ? [{ key: `point-${index}`, label: point.label, lng: point.lng!, lat: point.lat! }] : []);
  const positionPoint = map.position && isPoint([map.position.lng, map.position.lat])
    ? [map.position.lng, map.position.lat] as JourneyCoordinate : null;
  const bearingDeg = positionPoint ? routeBearingAt(planned[0]?.coordinates ?? null, positionPoint) ?? undefined : undefined;
  const position = map.position && positionPoint
    ? { lng: positionPoint[0], lat: positionPoint[1], label: map.position.label, bearingDeg } : null;
  const boundsPoints: JourneyCoordinate[] = [...planned.flatMap(line => line.coordinates), ...confirmed.flatMap(line => line.coordinates),
    ...stops.map(stop => [stop.lng, stop.lat] as JourneyCoordinate), ...(position ? [[position.lng, position.lat] as JourneyCoordinate] : [])];
  return { planned, confirmed, stops, position, positionStyle: 'vehicle', stopStyle: 'endpoints', boundsPoints, fitKey: JSON.stringify(boundsPoints) };
}

export function isSafePublicPhotoUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !/^\/public\/tracking\/photos\/[A-Za-z0-9._-]+$/.test(url) || url.length > 400) return false;
  const token = url.slice('/public/tracking/photos/'.length);
  return token !== '.' && token !== '..';
}

const titles = {
  vi: { DEPARTED: 'Đã khởi hành', ARRIVED_AT_STOP: 'Đã đến điểm dừng', CUSTOMS_CLEARED: 'Đã thông quan',
    DELIVERED: 'Đã giao', WAYPOINT_CHECKIN: 'Đã xác nhận điểm hành trình' },
  en: { DEPARTED: 'Departed', ARRIVED_AT_STOP: 'Arrived at a stop', CUSTOMS_CLEARED: 'Customs cleared',
    DELIVERED: 'Delivered', WAYPOINT_CHECKIN: 'Journey checkpoint confirmed' },
};
export function publicJourneyEvents(timeline: PublicJourneyTimelineData, language: JourneyLanguage): PublicJourneyEvent[] {
  return timeline.events.flatMap((event, index) => {
    if (!Number.isFinite(Date.parse(event.at)) || (!timeline.international && event.kind === 'CUSTOMS_CLEARED') ||
      !Object.prototype.hasOwnProperty.call(titles[language], event.kind)) return [];
    const hasCustomText = typeof event.detail === 'string' && event.detail.trim().length > 0;
    const title = language === 'vi' && hasCustomText && event.title.trim() ? event.title.trim() : titles[language][event.kind];
    const detail = hasCustomText ? event.detail!.trim() : null;
    const photoKeys = new Set<string>();
    const photos = Array.isArray(event.photos)
      ? event.photos.filter(p => {
        if (!p || typeof p.key !== 'string' || !p.key || photoKeys.has(p.key) || !isSafePublicPhotoUrl(p.url) || !Number.isFinite(Date.parse(p.takenAt))) return false;
        photoKeys.add(p.key);
        return true;
      }).slice(0, 5).map(p => ({ key: p.key, url: p.url, takenAt: p.takenAt }))
      : [];
    return [{ key: `event-${index}`, at: event.at, title, detail, ...(photos.length ? { photos } : {}) }];
  }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
