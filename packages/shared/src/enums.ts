/**
 * Enum dùng chung API và web. Giá trị PHẢI khớp ENUM trong database/schema.sql.
 * Đổi một enum ở đây thì đổi cả schema (thêm migration) trong cùng PR.
 */

export const ROLES = ['ADMIN', 'MANAGER', 'SPECIALIST', 'COORDINATOR', 'DRIVER_ESCORT', 'CUSTOMER'] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'LOCKED', 'PENDING'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const CREW_TYPES = ['DRIVER', 'ESCORT'] as const;
export type CrewType = (typeof CREW_TYPES)[number];

/** Nước đi/đến được phép: trong nước (VN), Campuchia (KH), Trung Quốc (CN). */
export const COUNTRIES = ['VN', 'KH', 'CN'] as const;
export type Country = (typeof COUNTRIES)[number];

export const TRANSPORT_SCOPES = ['DOMESTIC', 'INTERNATIONAL'] as const;
export type TransportScope = (typeof TRANSPORT_SCOPES)[number];

export const ORDER_STATUSES = [
  'DRAFT',
  'PENDING',
  'NEED_INFO',
  'REJECTED',
  'APPROVED',
  'PREPARING',
  'READY',
  'IN_TRANSIT',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const HORSE_ORDER_STATUSES = ['NORMAL', 'FLAGGED', 'REMOVED'] as const;
export type HorseOrderStatus = (typeof HORSE_ORDER_STATUSES)[number];

export const DOCUMENT_STATUSES = ['NOT_SUBMITTED', 'SUBMITTED', 'VALID', 'INVALID', 'EXPIRED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const DOSSIER_STATUSES = [
  'NOT_SUBMITTED',
  'SUBMITTED',
  'REVIEWING',
  'NEED_INFO',
  'APPROVED',
  'REJECTED',
] as const;
export type DossierStatus = (typeof DOSSIER_STATUSES)[number];

export const AUTHORITY_TYPES = ['AGRICULTURE', 'CUSTOMS', 'QUARANTINE'] as const;
export type AuthorityType = (typeof AUTHORITY_TYPES)[number];

export const TRIP_PLAN_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] as const;
export type TripPlanStatus = (typeof TRIP_PLAN_STATUSES)[number];

export const LEG_STATUSES = ['NOT_STARTED', 'MOVING', 'AT_STOP', 'COMPLETED'] as const;
export type LegStatus = (typeof LEG_STATUSES)[number];

export const MILESTONE_TYPES = ['DEPARTED', 'ARRIVED_AT_STOP', 'CUSTOMS_CLEARED', 'DELIVERED'] as const;
export type MilestoneType = (typeof MILESTONE_TYPES)[number];

export const LOCATION_TYPES = ['BORDER', 'QUARANTINE_STATION', 'REST_STOP', 'AIRPORT', 'FUEL_STOP'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const VEHICLE_TYPES = ['LIGHT', 'MEDIUM', 'HEAVY'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const VEHICLE_STATUSES = ['AVAILABLE', 'RESERVED', 'IN_TRANSIT'] as const;
export type VehicleStatus = (typeof VEHICLE_STATUSES)[number];

export const INCIDENT_TYPES = ['VEHICLE_BREAKDOWN', 'LONG_TRAFFIC_JAM', 'HORSE_MEDICAL', 'DELIVERY_ISSUE'] as const;
export type IncidentType = (typeof INCIDENT_TYPES)[number];

export const INCIDENT_STATUSES = ['NEW', 'ACKNOWLEDGED', 'CLOSED'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const ALERT_TYPES = ['TRAFFIC', 'WEATHER', 'BORDER'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

/** Suy ra phạm vi vận chuyển từ nước đến, giống cột sinh orders.transport_scope. */
export function transportScopeOf(destination: Country): TransportScope {
  return destination === 'VN' ? 'DOMESTIC' : 'INTERNATIONAL';
}
