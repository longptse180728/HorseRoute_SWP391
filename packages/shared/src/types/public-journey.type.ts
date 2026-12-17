/** Public API presentation slice only. No credentials, contacts or backend runtime schema. */
export type PublicJourneyEventKind = 'DEPARTED' | 'ARRIVED_AT_STOP' | 'CUSTOMS_CLEARED' | 'DELIVERED' | 'WAYPOINT_CHECKIN';
export interface PublicJourneyMapData {
  coverage: 'PUBLIC_CHECKPOINTS_ONLY';
  plannedSegments: { key: string; coordinates: [number, number][] }[];
  confirmedSegments: { key: string; coordinates: [number, number][]; confirmedAt: string; evidence: 'MILESTONE' | 'CHECKIN' }[];
  waypoints: { key: string; sequence: number; kind: 'ORIGIN' | 'REST_STOP' | 'BORDER' | 'DESTINATION';
    label: string; lat: number | null; lng: number | null; confirmedAt: string | null; borderStage?: 'ARRIVED' | 'CLEARED' }[];
  position: { lat: number; lng: number; label: string; confirmedAt: string } | null;
}
export interface PublicJourneyEventPhoto {
  key: string;
  url: string;
  takenAt: string;
}
export interface PublicJourneyTimelineData {
  international: boolean;
  plannedDepartureAt: string | null; actualDepartureAt: string | null;
  plannedArrivalAt: string | null; actualArrivalAt: string | null; deliveredAt: string | null;
  events: { key: string; at: string; title: string; detail?: string | null; kind: PublicJourneyEventKind; photos?: PublicJourneyEventPhoto[] }[];
  eventsTruncated: boolean;
}
