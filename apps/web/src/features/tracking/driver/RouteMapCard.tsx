import { EnvironmentSolidIcon } from '../../../components/ui/icons';
import type { ReactNode } from 'react';
import { Button, Modal, Switch, Tooltip } from '../../../components/ui';
import { InfoCircleIcon } from '../../../components/ui/icons';
import type { IDriverTripSummary, ITripMap, ITripTrackPoint } from '@my-project/shared';
import MapView from '../../trackmap/MapView';
import { DriverRouteMap } from '../../trackmap/lazy-maps';
import '../../trackmap/trackmap.css';
import { formatDayTime, formatKm } from './driver-ui';
import { nextStopView, tripPhase } from './trip-phase';
import type { GpsSharing } from './useGpsSharing';

/** Thẻ "Lộ trình chuyến đi" (Figma D1/D1b): bản đồ thật, badge chia sẻ GPS, công tắc và cảnh báo tuyến ước lượng. */
/** Điểm chưa có tọa độ: nhắc người ghim vị trí (Specialist, màn Địa điểm) thay vì để bản đồ trống không giải thích. */
export function missingCoordinateNotes(map: ITripMap | null) {
  return (map?.stops ?? []).filter(stop => stop.lat === null || stop.lng === null)
    .map(stop => `Điểm ${stop.name} chưa có tọa độ — nhờ Specialist ghim trên màn Địa điểm`);
}

export default function RouteMapCard({ trip, map, track, running, gps, failed = false, onRetry, navigating = false, onNavigate, nextWaypoint = null, nextStop = null, children }: {
  trip: IDriverTripSummary;
  map: ITripMap | null;
  track: ITripTrackPoint[];
  running: boolean;
  /** Chỉ có ở D1b */
  gps: GpsSharing | null;
  /** /map lỗi: giữ bản đồ ở góc nhìn Việt Nam (hoặc dữ liệu lần trước) + thông báo nhỏ có nút Thử lại */
  failed?: boolean;
  onRetry?: () => void;
  /** Chế độ dẫn đường (chỉ khi chuyến đang chạy): bật/tắt bằng nút "Thoát" đỏ / "Tiếp tục hành trình" xanh trên bản đồ */
  navigating?: boolean;
  onNavigate?: (on: boolean) => void;
  /** Điểm nghỉ kế tiếp chưa check-in (lộ trình mới): banner dẫn đường chỉ về phía điểm này thay vì điểm nhận. */
  nextWaypoint?: string | null;
  /** Điểm đến tiếp theo (mục 6): thẻ nổi trên bản đồ và marker nổi bật. */
  nextStop?: { id: string | null; name: string; hint?: string | null } | null;
  /** Phần dưới bản đồ (D1b: ba thẻ số liệu) */
  children?: ReactNode;
}) {
  const lastLeg = trip.legs[trip.legs.length - 1];
  const corner = running
    ? [map?.remainingKm != null && `Còn ${formatKm(map.remainingKm)} km`, lastLeg && `ETA ${formatDayTime(lastLeg.plannedArrivalAt)}`].filter(Boolean).join(' · ')
    : map?.totalKm != null ? `${formatKm(map.totalKm)} km` : `${trip.legs.length} chặng`;

  const nav = running && navigating;
  return (
    <section className={'drv-card drv-route-card' + (nav ? ' is-nav' : '')} aria-labelledby="drv-route-title">
      <div className="drv-card-head">
        <h3 id="drv-route-title" className="drv-card-title">Lộ trình chuyến đi</h3>
        <span>{corner}</span>
      </div>
      <div className={'drv-map-wrap' + (nav ? ' is-nav' : '') + (nextStop ? ' has-next' : '')}>
        <MapView height="var(--drv-map-h)" label="Bản đồ lộ trình chuyến đi" hint="Xem thứ tự điểm dừng ở thẻ “Các chặng”.">
          <DriverRouteMap map={map} track={track} running={running} ownFix={gps?.active ? gps.lastFix : null} navigating={nav} nextStopId={nextStop?.id ?? null} />
        </MapView>
        {nextStop && (
          <div className="drv-next-card" role="status" aria-label={`Điểm đến tiếp theo: ${nextStop.name}`}>
            <EnvironmentSolidIcon className="drv-next-pin" aria-hidden="true" />
            <div>
              <small>Điểm đến tiếp theo</small>
              <strong title={nextStop.name}>{nextStop.name}</strong>
              {nextStop.hint && <span>{nextStop.hint}</span>}
            </div>
          </div>
        )}
        {nav && <NavigationOverlay trip={trip} map={map} nextWaypoint={nextWaypoint} withBanner={!nextStop} onExit={() => onNavigate?.(false)} />}
        {running && !navigating && onNavigate && (
          <button type="button" className="drv-nav-resume" onClick={() => onNavigate(true)}>
            <span className="drv-nav-arrow" aria-hidden="true" />Tiếp tục hành trình
          </button>
        )}
        {failed && (
          <div className="drv-map-error" role="alert">
            <span>Không tải được dữ liệu bản đồ.</span>
            {onRetry && <Button size="small" onClick={onRetry}>Thử lại</Button>}
          </div>
        )}
        {gps && <GpsBadge gps={gps} />}
      </div>
      {gps && <GpsConsent gps={gps} />}
      {(() => {
        // "Chưa có tọa độ cho X" của API được thay bằng câu hướng dẫn rõ hơn (một dòng cho mỗi điểm).
        const notes = [...(map?.warnings ?? []).filter(warning => !warning.startsWith('Chưa có tọa độ cho ')), ...missingCoordinateNotes(map)];
        return notes.length > 0 && (
          <ul className="drv-map-warnings" aria-label="Lưu ý về bản đồ">
            {notes.map(warning => <li key={warning}>{warning}</li>)}
          </ul>
        );
      })()}
      {map?.position?.source === 'ESTIMATED' && map.position.label && <p className="drv-map-estimate">{map.position.label}</p>}
      {children}
    </section>
  );
}

/**
 * Lớp chỉ đường: banner về phía điểm kế tiếp và nút "Thoát" nổi trên bản đồ.
 */
function NavigationOverlay({ trip, map, nextWaypoint, withBanner = true, onExit }: { trip: IDriverTripSummary; map: ITripMap | null; nextWaypoint: string | null; withBanner?: boolean; onExit: () => void }) {
  const next = nextWaypoint ? { name: nextWaypoint, arrived: false } : nextStopView(tripPhase(trip.legs), map);
  return (
    <>
      {withBanner && <div className="drv-nav-banner" role="status">
        <span className="drv-nav-banner-arrow" aria-hidden="true">↑</span>
        <span className="drv-nav-banner-text">
          {next?.arrived ? 'Đã tới' : 'về phía'} <strong>{next?.name ?? 'điểm nhận'}</strong>
        </span>
      </div>}
      <button type="button" className="drv-nav-exit" onClick={onExit}>Thoát</button>
    </>
  );
}

/**
 * Badge góc trên-trái bản đồ gộp trạng thái + công tắc "Chia sẻ vị trí" (luôn thấy, không cần cuộn). Lời giải thích dài nằm trong tooltip;
 * lý do dừng/bị chặn (cần người dùng biết ngay) hiện thành một dòng ngắn ngay dưới badge.
 */
function GpsBadge({ gps }: { gps: GpsSharing }) {
  const { status, queued, enabled, stopReason, lastSentAt } = gps;
  const view = status === 'sharing' ? { tone: 'is-on', text: 'Đang chia sẻ GPS với điều phối' }
    : status === 'offline' ? { tone: 'is-warn', text: `Mất mạng – sẽ gửi bù${queued ? ` (${queued} điểm)` : ''}` }
    : status === 'locating' ? { tone: 'is-off', text: 'Đang chờ tín hiệu GPS…' }
    : { tone: 'is-off', text: 'Chưa bật vị trí' };
  const alert = status === 'denied'
    ? 'Trình duyệt đang chặn vị trí. Bấm biểu tượng ổ khóa cạnh địa chỉ trang → Vị trí → Cho phép, rồi tải lại trang.'
    : status === 'unsupported' ? 'Trình duyệt này không hỗ trợ lấy vị trí.'
    : status === 'stopped' ? stopReason : '';
  const help = enabled ? 'Chỉ gửi khi trang này đang mở; giữ màn hình sáng.' : 'Bật để điều phối viên thấy xe của bạn trên bản đồ.';
  return (
    <div className="drv-gps-overlay">
      <div className={'drv-gps-badge ' + view.tone}>
        <span role="status" className="drv-gps-text">{view.text}</span>
        <Switch size="small" checked={enabled} onChange={on => (on ? gps.enable() : gps.disable())} aria-label="Chia sẻ vị trí" />
        <Tooltip title={help} placement="bottomLeft"><InfoCircleIcon className="drv-gps-info" aria-label="Giải thích chia sẻ vị trí" tabIndex={0} /></Tooltip>
      </div>
      {alert && <p className="drv-gps-alert" role="alert">{alert}</p>}
    </div>
  );
}

/** Hộp thoại đồng ý chia sẻ vị trí lần đầu (nội dung giải thích đầy đủ nằm ở đây). */
function GpsConsent({ gps }: { gps: GpsSharing }) {
  return (
    <Modal
      open={gps.consentOpen} title="Chia sẻ vị trí với điều phối viên?" centered
      okText="Đồng ý và bật" cancelText="Để sau" onOk={gps.acceptConsent} onCancel={gps.declineConsent}
    >
      <ul className="drv-consent">
        <li>Vị trí của máy này được gửi khoảng 30 giây một lần, <strong>chỉ khi chuyến đang chạy và trang này đang mở</strong>.</li>
        <li>Điều phối viên, quản lý và chuyên viên của chuyến xem được vị trí; khách hàng không xem được.</li>
        <li>Tự dừng khi chuyến giao xong hoặc khi đang ở chặng bay. Dữ liệu vị trí tự xóa sau 30 ngày.</li>
        <li>Bạn tắt được bất cứ lúc nào bằng công tắc “Chia sẻ vị trí” ở góc bản đồ.</li>
      </ul>
    </Modal>
  );
}
