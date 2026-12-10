export type JourneyLanguage = 'vi' | 'en';
export type JourneyCoordinate = [number, number];
export type JourneySegment = { key: string; coordinates: JourneyCoordinate[]; mode?: 'ROAD' | 'AIR' | 'STRAIGHT' };
export interface JourneyMapModel {
  planned: JourneySegment[];
  confirmed: JourneySegment[];
  stops: { key: string; label: string; lng: number; lat: number }[];
  position: { lng: number; lat: number; label: string; estimated?: boolean; bearingDeg?: number } | null;
  positionStyle: 'vehicle' | 'checkpoint';
  stopStyle: 'endpoints' | 'checkpoints';
  boundsPoints: JourneyCoordinate[];
  fitKey: string;
}
export type JourneyEvent = { key: string; at: string; title: string; detail: string | null };
export type JourneyTimeLabel = { day: string; time: string };
