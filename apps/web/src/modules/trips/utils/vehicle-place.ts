import type { VehiclePlace } from '../types/trip.types';

const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
/** Câu ngắn cho biết xe đang ở đâu. */
export function vehiclePlaceText(place: VehiclePlace | null | undefined): string {
  if (!place || place.kind === 'UNKNOWN') return 'Chưa gán gara';
  if (place.kind === 'GARAGE') return `Đang đậu ở ${place.garageName}`;
  const at = place.at ? time.format(new Date(place.at)) : '';
  if (place.kind === 'RETURNING') return `Đang về ${place.garageName}, dự kiến tới ${at}`;
  return place.latitude === null ? 'Đang chở ngựa, chưa có tín hiệu GPS' : `Đang chở ngựa, GPS lúc ${at}`;
}
/** Liên kết bản đồ tới đúng vị trí xe; null khi chưa biết tọa độ. */
export const vehicleMapUrl = (place: VehiclePlace | null | undefined) =>
  place && place.latitude !== null && place.longitude !== null ? `https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=13/${place.latitude}/${place.longitude}` : null;
