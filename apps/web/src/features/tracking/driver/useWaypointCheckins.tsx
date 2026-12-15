import { useEffect, useMemo, useRef, useState } from 'react';
import type { IDriverTripSummary, ITripMapStop } from '@my-project/shared';
import { isAxiosError } from 'axios';
import { trackingApi, errorMessage, isNetworkError } from '../tracking.api';
import CheckInDialog from './CheckInDialog';
import { stopNote } from './driver-ui';
import type { RestInfo } from './trip-phase';

export type ViaStop = { id: string; name: string; index: number; total: number; note: string; kind: ITripMapStop['locationType'] };

/** Task 09: chỉ trạm nghỉ REST_STOP bắt buộc 1–5 ảnh; BORDER giữ nguyên không yêu cầu ảnh. */
export function waypointRequiresPhotos(kind: string | undefined): boolean {
  return kind === 'REST_STOP';
}

/** Task 09: xác minh đúng điểm dừng (và có ảnh nếu bắt buộc) đã tồn tại trong dữ liệu server. */
export function isWaypointConfirmedOnServer(
  checkins: { waypointId: string; photos?: unknown[] }[] | undefined,
  waypointId: string,
  requiresPhoto: boolean,
): boolean {
  const found = (checkins ?? []).find(c => c.waypointId === waypointId);
  if (!found) return false;
  return requiresPhoto ? (found.photos?.length ?? 0) > 0 : true;
}

/**
 * Điểm dừng giữa đường của chuyến theo lộ trình mới (một chặng đại diện, các điểm nghỉ nằm trong route_plan).
 * Check-in lưu ở server (leg_waypoint_checkins) nên điều phối viên và khách hàng cùng thấy; `visited` là id điểm → giờ check-in.
 * Chỉ bật khi xe đang chạy (MOVING); trả về điểm nghỉ kế tiếp chưa check-in và hộp thoại xác nhận.
 */
export function useWaypointCheckins(trip: IDriverTripSummary, mapStops: ITripMapStop[] | undefined, running: boolean, onChanged: () => Promise<void> | void) {
  const [confirming, setConfirming] = useState<{ stop: ViaStop; tapAt: Date } | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlightRef = useRef(false);
  const [error, setError] = useState('');

  const leg = trip.legs[0];
  const stops = mapStops ?? [];
  const routePlan = trip.legs.length === 1 && stops.length > 2;
  const visited = useMemo(() => Object.fromEntries((leg?.waypointCheckins ?? []).map(c => [c.waypointId, c.occurredAt])), [leg?.waypointCheckins]);
  const via: ViaStop[] = routePlan
    ? stops.slice(1, -1).map((stop, i) => ({ id: stop.locationId, name: stop.name, index: i + 1, total: stops.length - 2, note: stopNote(stop.locationType, stop.name), kind: stop.locationType }))
    : [];
  // B4: lần nghỉ là điểm nghỉ hoặc phía "tới cửa khẩu" (dừng kiểm tra giấy tờ); phía "đã qua cửa khẩu" không tính.
  const restStops = routePlan ? stops.slice(1, -1).filter(stop => stop.locationType === 'REST_STOP' || (stop.locationType === 'BORDER' && !/đã qua cửa khẩu$/.test(stop.name))) : [];
  const restAt = restStops.map(stop => visited[stop.locationId]).filter((at): at is string => !!at).sort();
  const rest: RestInfo | null = routePlan ? { lastRestAt: restAt.at(-1) ?? null, restAhead: restStops.some(stop => !visited[stop.locationId]) } : null;
  const active = running && routePlan && leg.status === 'MOVING';
  const next = active ? via.find(item => !visited[item.id]) ?? null : null;

  // Chỉ đóng dialog nếu dữ liệu từ server chứng minh đúng điểm dừng này (và có ảnh nếu bắt buộc) đã được check-in.
  useEffect(() => {
    if (!confirming) return;
    const reqPhoto = waypointRequiresPhotos(confirming.stop.kind);
    if (isWaypointConfirmedOnServer(leg?.waypointCheckins, confirming.stop.id, reqPhoto)) {
      setConfirming(null);
      setError('');
    }
  }, [confirming, leg?.waypointCheckins]);

  function open(stop: ViaStop) {
    setError('');
    setConfirming({ stop, tapAt: new Date() });
  }

  async function confirm(when: Date, photos?: File[]) {
    if (!confirming || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      await trackingApi.recordWaypointCheckin(leg.id, confirming.stop.id, when.toISOString(), photos ?? []);
      setConfirming(null);
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
      if (isNetworkError(e) || (isAxiosError(e) && e.response?.status === 409)) {
        // Đối chiếu lại dữ liệu chuyến từ server; chỉ tự đóng nếu điểm dừng thực sự đã tồn tại trong visited.
        try {
          await onChanged();
        } catch {
          // Không che lỗi gốc.
        }
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  }

  const modal = (
    <CheckInDialog
      open={!!confirming} tapAt={confirming?.tapAt ?? null} busy={busy} error={error}
      kicker={confirming ? `Điểm dừng ${confirming.stop.index}/${confirming.stop.total}` : undefined}
      heading={confirming ? `Check-in: ${confirming.stop.name}` : ''}
      routeLabel="Điểm dừng"
      route={confirming?.stop.name}
      detail={confirming ? `${confirming.stop.note}. Khách hàng sẽ thấy xe đã tới điểm này.` : undefined}
      requirePhotos={waypointRequiresPhotos(confirming?.stop.kind)}
      onCancel={() => setConfirming(null)} onConfirm={(when, photos) => void confirm(when, photos)}
    />
  );

  return { visited, next, open, modal, rest, busy };
}
