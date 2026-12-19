import type { PublicJourneyMapData, PublicJourneyTimelineData } from './public-journey.type';

export interface PublicTrackingSnapshot extends PublicJourneyTimelineData {
  schemaVersion: 1;
  status: 'APPROVED' | 'PREPARING' | 'READY' | 'IN_TRANSIT' | 'DELIVERED' | 'CANCELLED' | 'REJECTED';
  origin: { country: 'VN' | 'KH' | 'CN'; label: string };
  destination: { country: 'VN' | 'KH' | 'CN'; label: string };
  horseCount: number;
  lastTrackingUpdateAt: string | null;
  fetchedAt: string;
  map: PublicJourneyMapData | null;
  progress: { step: number; label: string };
  welfare: { state: 'NOT_REPORTED' | 'REPORTED_STABLE' | 'ATTENTION' | 'PARTIAL';
    reportedCount: number; notReportedCount: number; attentionCount: number; lastReportedAt: string | null };
  care?: {
    summary: { meals: number; waterLiters: number; rests: number; restMinutes: number };
    items: { key: string; activityType: 'FEED' | 'WATER' | 'REST'; horseName: string | null; detail: string | null; performedAt: string }[];
    photos?: { key: string; url: string; activityType: 'FEED' | 'WATER' | 'REST'; horseName: string | null; performedAt: string }[];
  };
  delay: { kind: 'SCHEDULE_OVERDUE'; since: string } | null;
  refresh: { enabled: boolean; intervalSeconds: 60 };
}
