import { vehicleClassNames } from '@my-project/shared';
import { api } from '../../lib/axios';
import type { VehiclePlace } from '../../modules/trips/types/trip.types';

export type VehicleType = 'LIGHT' | 'MEDIUM' | 'HEAVY';
export type VehicleStatus = 'AVAILABLE' | 'RESERVED' | 'IN_TRANSIT';
export type Vehicle = {
  id: string;
  plateOrCode: string;
  vehicleType: VehicleType;
  capacityStalls: number;
  status: VehicleStatus;
  /** Gara xe đang đậu, hoặc đang trên đường về sau khi giao. */
  garageId: string | null;
  garageName: string | null;
  place?: VehiclePlace | null;
  /** Số chặng đã tham chiếu xe: > 0 thì không xóa được. */
  legCount: number;
  /** Xe nằm trong kế hoạch đã duyệt của đơn chưa kết thúc. */
  inActiveUse: boolean;
};
export type VehicleList = { items: Vehicle[]; total: number; page: number; limit: number };
export type VehicleStatusFilter = 'all' | VehicleStatus;
export type VehicleInput = { plateOrCode: string; vehicleType: VehicleType; capacityStalls: number; garageId?: string | null };
export type Garage = { id: string; name: string; country: string; vehicleCount: number };
export type VehicleUpdateInput = VehicleInput & { status: VehicleStatus };

export const VEHICLE_TYPES: { value: VehicleType; label: string }[] = [
  { value: 'LIGHT', label: vehicleClassNames.LIGHT },
  { value: 'MEDIUM', label: vehicleClassNames.MEDIUM },
  { value: 'HEAVY', label: vehicleClassNames.HEAVY },
];
export const vehicleTypeLabel = (type: VehicleType) => VEHICLE_TYPES.find(t => t.value === type)?.label ?? type;

export const fleetApi = {
  list: (params: { page: number; limit: number; status: VehicleStatusFilter; q?: string; garageId?: string }, signal?: AbortSignal) =>
    api.get<VehicleList>('/vehicles', { params: { ...params, q: params.q || undefined }, signal }).then(r => r.data),
  garages: () => api.get<Garage[]>('/vehicles/garages').then(r => r.data),
  create: (input: VehicleInput) => api.post<Vehicle>('/vehicles', input).then(r => r.data),
  update: (id: string, input: VehicleUpdateInput) => api.put<Vehicle>(`/vehicles/${encodeURIComponent(id)}`, input).then(r => r.data),
  remove: (id: string) => api.delete(`/vehicles/${encodeURIComponent(id)}`).then(() => undefined),
};
