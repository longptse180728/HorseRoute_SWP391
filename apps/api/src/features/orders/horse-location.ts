import { DataSource, EntityManager } from 'typeorm';
import { samePlace, type HorseDelivery } from '@my-project/shared';
import { ConflictException } from '../../shared/core/error.response';

type Origin = { address: string; country: string };
export type LocationCheck = { origin: Origin; confirmedAt: string; horses: (HorseDelivery & { name: string; passportNo: string })[] };

/** Nơi giao gần nhất của từng ngựa (khóa: số hộ chiếu viết thường), lấy từ đơn đã giao nên luôn khớp khi mốc giao được hiệu chỉnh. */
export async function lastDeliveries(db: DataSource | EntityManager, ownerId: string): Promise<Map<string, HorseDelivery>> {
  const rows = await db.query(`SELECT h.passport_no passportNo,o.order_code orderCode,o.destination_address address,o.destination_country country,
      DATE_FORMAT(COALESCE((SELECT MAX(a.occurred_at) FROM audit_logs a WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.new_value LIKE '%DELIVERED%'),
        (SELECT MAX(l.actual_arrival_at) FROM legs l JOIN trips t ON t.id=l.trip_id WHERE t.order_id=o.id)),'%Y-%m-%dT%H:%i:%sZ') deliveredAt
    FROM horses h JOIN orders o ON o.id=h.order_id
    WHERE h.owner_id=? AND h.passport_no IS NOT NULL AND h.order_status<>'REMOVED' AND o.status='DELIVERED' AND o.destination_address IS NOT NULL
    ORDER BY deliveredAt,o.id`, [ownerId]);
  return new Map(rows.map(({ passportNo, ...delivery }: HorseDelivery & { passportNo: string }) => [passportNo.toLowerCase(), delivery]));
}

/**
 * HorseRoute không theo dõi ngựa sau khi giao. Điểm đón khác nơi giao gần nhất thì khách phải xác nhận ngựa đang ở điểm đón;
 * lời xác nhận được lưu vào đơn. Trả về null khi không có ngựa nào phải xác nhận.
 */
export async function checkHorseLocation(db: DataSource | EntityManager, input: {
  ownerId: string; origin: Origin; horses: { name: string; passportNo: string }[]; saved: unknown; confirmed: boolean;
}): Promise<LocationCheck | null> {
  const deliveries = await lastDeliveries(db, input.ownerId);
  const moved = input.horses.flatMap(({ name, passportNo }) => {
    const delivery = deliveries.get(passportNo.toLowerCase());
    return delivery && !samePlace(delivery, input.origin) ? [{ name, passportNo, ...delivery }] : [];
  });
  if (!moved.length) return null;
  const saved = (typeof input.saved === 'string' ? JSON.parse(input.saved) : input.saved ?? null) as LocationCheck | null;
  // Đơn bị yêu cầu bổ sung gửi lại: lời xác nhận cũ còn dùng được nếu điểm đón và lần giao không đổi.
  const stillValid = !!saved && samePlace(saved.origin, input.origin)
    && moved.every(horse => saved.horses.some(old => old.passportNo === horse.passportNo && old.orderCode === horse.orderCode));
  if (stillValid) return saved;
  if (!input.confirmed) throw new ConflictException({
    code: 'HORSE_LOCATION_UNCONFIRMED',
    message: `${moved.map(h => `Ngựa ${h.name} được giao lần gần nhất tại ${h.address} (đơn ${h.orderCode})`).join('. ')}. Điểm đón của đơn này là ${input.origin.address}. Hãy xác nhận ngựa đang ở điểm đón để tiếp tục.`,
  });
  return { origin: input.origin, confirmedAt: new Date().toISOString(), horses: moved };
}
