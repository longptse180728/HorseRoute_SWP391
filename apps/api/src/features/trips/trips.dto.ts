export interface TripSummary {
  id: string; orderId: string; orderCode: string;
  planStatus: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED'; plannedBy: string;
  plannedDepartureAt: string | null; plannedArrivalAt: string | null;
}
export interface TripLeg {
  id: string; seqNo: number; fromLocationId: string; fromLocationName: string;
  toLocationId: string; toLocationName: string; vehicleId: string | null;
  vehicleCode: string | null; vehicleStatus: 'AVAILABLE' | 'RESERVED' | 'IN_TRANSIT' | null;
  plannedDepartureAt: string; plannedArrivalAt: string;
  status: 'NOT_STARTED' | 'MOVING' | 'AT_STOP' | 'COMPLETED';
}
export interface TripDetail extends TripSummary {
  orderStatus: string; approvedBy: string | null; approvedAt: string | null;
  returnReason: string | null; originAddress: string; destinationAddress: string;
  routePlan: import('./trip-route-plan').RoutePlan | null; routePlanRevision: number; legs: TripLeg[];
}
export interface TripListItem extends TripSummary {
  originAddress?: string; destinationAddress?: string; customerName?: string;
  tripId: string; orderStatus: string; desiredDepartureDate: string | null;
  requestedPickupTime: string | null; horseCount: number;
}
export interface TripList { items: TripListItem[]; total: number; page: number; limit: number }
export interface TripPlanOptions {
  requiredHorseCount: number;
  locations: { id: string; name: string; locationType: 'BORDER' | 'QUARANTINE_STATION' | 'REST_STOP' | 'AIRPORT' | 'FUEL_STOP' | 'GARAGE'; country: string; timezone: string; address: string | null; latitude: number | null; longitude: number | null }[];
  vehicles: { id: string; plateOrCode: string; vehicleType: 'LIGHT' | 'MEDIUM' | 'HEAVY'; capacityStalls: number;
    status: 'AVAILABLE' | 'RESERVED' | 'IN_TRANSIT'; currentTrips: {tripId:string;orderCode:string}[];
    /** Rảnh trong khung giờ của chuyến này, tính cả thời gian rời gara và về gara; `conflicts` là các chuyến gây trùng. */
    selectable: boolean; conflicts: {tripId:string;orderCode:string}[];
    place: import('./vehicle-garages').VehiclePlace | null;
    departGarage: {id:string;name:string} | null; approachKm: number | null; returnGarage: {id:string;name:string} | null }[];
}

export interface CrewOption { id: string; fullName: string; crewType: 'DRIVER' | 'ESCORT' | null;
  workStatus: 'AVAILABLE' | 'RESERVED' | 'IN_TRIP' | null; selectable: boolean;
  /** GPS mới nhất trong 24 giờ qua, chỉ có khi nhân sự đã bật chia sẻ ở một chuyến đang chạy. */
  lastLocation: { latitude: number; longitude: number; recordedAt: string } | null }
export interface TripAssignment {
  tripVehicleId?: string | null; id: string; userId: string; fullName: string; role: 'DRIVER' | 'ESCORT';
  assignedBy: string; assignedAt: string; crewType: 'DRIVER' | 'ESCORT' | null; workStatus: 'AVAILABLE' | 'RESERVED' | 'IN_TRIP' | null;
}
export interface CrewReadiness {
  complete: boolean;
  blockers: { code: 'MISSING_DRIVER' | 'MISSING_ESCORT' | 'INELIGIBLE_CREW' | 'MISSING_CREW_PROFILE' | 'CREW_TYPE_MISMATCH' | 'CREW_UNAVAILABLE'; message: string; userId?: string }[];
}
export interface TripAssignments {
  vehicles?: { id: string; vehicleId: string; plateNumber: string; capacityStalls: number; horseCount: number | null; crew: TripAssignment[] }[]; tripId: string; items: TripAssignment[]; crewReadiness: CrewReadiness;
}
