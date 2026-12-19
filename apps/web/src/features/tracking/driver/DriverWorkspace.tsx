import { useCallback, useEffect, useRef, useState } from 'react';
import PageLoader from '../../../components/ui/PageLoader';
import { Alert, Button, Empty, Tooltip, notification } from '../../../components/ui';
import { HistoryIcon, ReloadIcon } from '../../../components/ui/icons';
import type { IDriverTripDetail, IDriverTripSummary } from '@my-project/shared';
import { currentLeg } from '../tracking.format';
import { HistoryDetail, HistoryList } from './DriverHistory';
import IncidentScreen from './IncidentScreen';
import TripHeaderCard from './TripHeaderCard';
import StopTimeline from './StopTimeline';
import PreDepartureChecklist from './PreDepartureChecklist';
import LiveStatsCards from './LiveStatsCards';
import CustomsCard from './CustomsCard';
import HorsePhotoStrip from '../../orders/HorsePhotoStrip';
import EscortNoteCard from './EscortNoteCard';
import RouteMapCard from './RouteMapCard';
import { useTripMap } from './useTripMap';
import { useGpsSharing } from './useGpsSharing';
import { useDraft } from './useDraft';
import { useDriverNotice } from './DriverNotices';
import { isTripStart, useLegAction } from './useLegAction';
import { useWaypointCheckins } from './useWaypointCheckins';
import { nextStopView, tripPhase } from './trip-phase';
import { CHECKIN_RADIUS_KM, PRE_DEPARTURE_CHECKS, checkInLabel, checkInTitle, distanceKm } from './driver-ui';
import type { DriverTrips } from './useDriverTrips';
import { reportOperationalError } from '../../notifications/reportOperationalError';
import './driver.css';

/** Màn tài xế (hộ tống có khung riêng: escort/EscortArea): chuyến đang hoạt động (D1 khi READY, D1b khi IN_TRANSIT), ?view=incident (D2), ?view=history (lịch sử, chỉ xem). */
export default function DriverWorkspace({ data, userId, view, historyTripId, search, onNavigate }: {
  data: DriverTrips;
  /** Tài khoản đang đăng nhập: ghi chú từ hộ tống là của người khác. */
  userId: string;
  view: string;
  /** ?trip=ID của trang chi tiết lịch sử */
  historyTripId: string | null;
  search: string;
  onNavigate: (view: string, tripId?: string) => void;
}) {
  const { details, active, upcoming, history, load, loading, refreshing, error } = data;
  const [flash, setFlash] = useState('');
  const clearFlash = useCallback(() => setFlash(''), []);

  useEffect(() => {
    if (error) reportOperationalError(error);
  }, [error]);

  if (loading) return <PageLoader variant="content" label="Đang tải chuyến" />;

  const retry = error && (
    <div role="status" className="drv-load-error"><Button size="small" aria-label="Thử tải lại chuyến" onClick={() => void load()}>Thử lại</Button></div>
  );

  if (view === 'history') {
    const opened = historyTripId ? history.find(trip => trip.id === historyTripId) : null;
    return (
      <div className="drv">
        {retry}
        {historyTripId && !opened && !error ? (
          <Alert type="info" showIcon title="Không tìm thấy chuyến này trong lịch sử giao hàng." action={<Button size="small" onClick={() => onNavigate('history')}>Về danh sách</Button>} />
        ) : opened ? (
          <HistoryDetail key={opened.id} trip={opened} detail={details[opened.id]} onBack={() => onNavigate('history')} />
        ) : !error && <HistoryList history={history} details={details} search={search} onOpen={id => onNavigate('history', id)} />}
      </div>
    );
  }

  return (
    <div className={'drv' + (view === 'trip' ? ' is-trip' : '')}>
      {retry}
      {!error && !active ? (
        <section className="drv-card drv-empty">
          <Empty description={<>
            <strong>Bạn chưa có chuyến được phân công</strong>
            <p>Chuyến sẽ xuất hiện khi điều phối viên phân công bạn, quản lý duyệt kế hoạch và bấm chuyển chuyến cho tổ lái.</p>
          </>} />
          <div className="drv-empty-actions hr-action-group">
            <Button type="primary" icon={<HistoryIcon />} className="drv-btn-start" onClick={() => onNavigate('history')}>Xem lịch sử giao hàng</Button>
            <Button icon={<ReloadIcon />} onClick={() => void load()} loading={refreshing}>Tải lại</Button>
          </div>
        </section>
      ) : active && (view === 'incident' ? (
        <IncidentScreen
          key={active.id} trip={active} detail={details[active.id]} onNavigate={onNavigate} home="trip" homeLabel="Về chuyến vận chuyển"
          onDone={message => { setFlash(message); onNavigate('trip'); }}
        />
      ) : (
        <TripScreen
          key={active.id} trip={active} detail={details[active.id]} upcoming={upcoming}
          onChanged={load} onNavigate={onNavigate} flash={flash} onFlashClose={clearFlash} userId={userId}
        />
      ))}
    </div>
  );
}

function TripScreen({ trip, detail, upcoming, onChanged, onNavigate, flash, onFlashClose, userId }: {
  trip: IDriverTripSummary;
  detail: IDriverTripDetail | undefined;
  /** Chuyến READY/IN_TRANSIT khác (sai quy tắc một chuyến hoạt động; chặn ở Flow 3) */
  upcoming: IDriverTripSummary[];
  onChanged: () => Promise<void>;
  onNavigate: (view: string, tripId?: string) => void;
  flash: string;
  onFlashClose: () => void;
  userId: string;
}) {
  const [checked, setChecked] = useDraft<string[]>(`checklist:${trip.id}`, []);
  const remaining = PRE_DEPARTURE_CHECKS.filter(item => !checked.includes(item.id)).length;
  const ready = trip.orderStatus === 'READY';
  const running = trip.orderStatus === 'IN_TRANSIT';
  const canReport = ready || running;
  const leg = currentLeg(trip.legs);
  const seqNo = leg?.seqNo;
  const { map, track, failed: mapFailed, reload: reloadMap } = useTripMap(trip.id, running, trip.legs);
  // GPS chỉ khi chặng đang chạy không phải chặng bay (API cũng trả 409 cho chặng bay).
  const runningLeg = map?.legs.find(item => item.status === 'MOVING' || item.status === 'AT_STOP');
  const gps = useGpsSharing({ tripId: trip.id, userId, eligible: running && !!runningLeg && runningLeg.mode !== 'AIR' });
  const [navigating, setNavigating] = useNavigationMode(trip.id, running);

  // D1b: nút chung "Check-in chặng", hộp thoại ghi rõ hành động cụ thể của chặng hiện tại.
  const legAction = useLegAction(trip, onChanged, {
    label: next => (isTripStart(next, seqNo) ? 'Bắt đầu chuyến đi' : running ? checkInLabel(next) : next.label),
    title: next => (running && leg ? checkInTitle(next, leg) : isTripStart(next, seqNo) ? 'Bắt đầu chuyến đi' : next.label),
    warning: next => isTripStart(next, seqNo) && remaining > 0 && (
      <Alert type="warning" showIcon title={`Còn ${remaining} mục chưa kiểm tra`} description="Bạn vẫn có thể bắt đầu; hãy rà lại danh sách kiểm tra trước khi xe lăn bánh." />
    ),
  });
  const { action, finished } = legAction;
  // Điểm nghỉ giữa đường phải check-in lần lượt trước khi tới điểm nhận.
  const waypoints = useWaypointCheckins(trip, map?.stops, running, onChanged);
  const viaNext = waypoints.next;

  const start = isTripStart(action, seqNo);
  // Mục 6: điểm đến tiếp theo (điểm nghỉ chưa check-in, hết thì điểm cuối chặng) cho thẻ nổi trên bản đồ và khóa nút khi còn xa.
  const phaseNext = running ? nextStopView(tripPhase(trip.legs), map) : null;
  const nextName = viaNext?.name ?? phaseNext?.name ?? null;
  const nextMapStop = viaNext ? map?.stops.find(stop => stop.locationId === viaNext.id) : map?.stops.find(stop => stop.name === phaseNext?.name);
  const awayKm = gps.active ? distanceKm(gps.lastFix, nextMapStop) : null;
  const tooFar = awayKm !== null && awayKm > CHECKIN_RADIUS_KM && !phaseNext?.arrived;
  const checkinBusy = waypoints.busy || legAction.busy;
  const waitingPayment = action?.kind === 'milestone' && action.milestone === 'DELIVERED' && trip.paymentCleared === false;
  // Đang đợi khách thanh toán: hỏi lại để nút giao mở ngay khi khách trả xong.
  useEffect(() => {
    if (!waitingPayment) return;
    const timer = window.setInterval(() => void onChanged(), 15000);
    return () => window.clearInterval(timer);
  }, [waitingPayment, onChanged]);

  useEffect(() => {
    if (!waitingPayment) return;
    const key = `driver:payment-pending:${trip.id}`;
    notification.open({
      key,
      type: 'warning',
      title: 'Khách chưa thanh toán đủ',
      description: 'Chưa xác nhận giao được. Hệ thống đã báo khách. Gọi người nhận hoặc điều phối nếu phải đợi lâu; báo sự cố loại Giao ngựa nếu không liên lạc được.',
      actions: <Button size="small" onClick={() => void onChanged()}>Kiểm tra lại</Button>,
      duration: 8,
      placement: 'topRight',
      className: 'hr-toast',
      role: 'status',
    });
    return () => notification.destroy(key);
  }, [waitingPayment, trip.id, onChanged]);

  // Thông báo thành công là toast tự tắt sau 5 giây (không còn banner đẩy bản đồ xuống).
  const toast = useDriverNotice();
  const { notice: legNotice, setNotice: setLegNotice } = legAction;
  useEffect(() => {
    if (!legNotice) return;
    toast.success(legNotice);
    setLegNotice('');
  }, [legNotice, setLegNotice, toast]);
  useEffect(() => {
    if (!flash) return;
    toast.success(flash);
    onFlashClose();
  }, [flash, onFlashClose, toast]);
  const wasFinished = useRef(finished);
  useEffect(() => {
    if (finished && !wasFinished.current) toast.success('Tất cả các chặng đã hoàn thành. Cảm ơn bạn!');
    wasFinished.current = finished;
  }, [finished, toast]);
  const wasSharing = useRef(gps.enabled);
  useEffect(() => {
    if (gps.enabled && !wasSharing.current) toast.success('Đã bật chia sẻ vị trí.');
    wasSharing.current = gps.enabled;
  }, [gps.enabled, toast]);

  return (
    <>
      <TripHeaderCard
        trip={trip} detail={detail} totalKm={map?.totalKm ?? null}
        actions={<>
          {running && viaNext && (
            <Tooltip title={tooFar ? `Còn ${awayKm!.toFixed(1)} km tới ${viaNext.name}; nút mở khi tới gần (dưới ${CHECKIN_RADIUS_KM} km).` : undefined}>
              <Button
                size="large" className="drv-action drv-btn-checkin drv-btn-checkin-fixed" loading={checkinBusy} disabled={tooFar || checkinBusy}
                aria-label={`Check-in tại ${viaNext.name}`} onClick={() => { if (!checkinBusy) waypoints.open(viaNext); }}
              >
                Check-in
              </Button>
            </Tooltip>
          )}
          {running && !viaNext && (
            <Tooltip title={waitingPayment ? 'Nút mở khi khách trả đủ hoặc điều phối cho phép giao.' : !action ? 'Đã check-in điểm này. Chưa có mốc nào cần ghi lúc này (chờ chặng trước hoàn thành hoặc điều phối hiệu chỉnh).' : tooFar ? `Còn ${awayKm!.toFixed(1)} km tới ${nextName}; nút mở khi tới gần.` : undefined}>
              <Button
                size="large" className="drv-action drv-btn-checkin drv-btn-checkin-fixed" loading={checkinBusy}
                disabled={!action || waitingPayment || checkinBusy || (tooFar && !(action.kind === 'milestone' && action.milestone === 'DEPARTED'))}
                onClick={() => { if (action && !checkinBusy) legAction.open(action); }}
              >
                {waitingPayment ? 'Chờ thanh toán' : action && checkInLabel(action) === 'Xác nhận đã giao' ? 'Xác nhận đã giao' : 'Check-in'}
              </Button>
            </Tooltip>
          )}
          <Button
            danger size="large" className="drv-btn-report" disabled={!canReport} onClick={() => onNavigate('incident')}
            title={canReport ? undefined : 'Chỉ báo sự cố khi chuyến sẵn sàng khởi hành hoặc đang vận chuyển.'}
          >
            Báo cáo sự cố
          </Button>
          {action && !running && (
            <Button size="large" className={'drv-action' + (start ? ' drv-btn-start' : ' drv-btn-checkin')} onClick={() => legAction.open(action)}>
              {legAction.labelOf(action)}
            </Button>
          )}
        </>}
      />

      {legAction.pendingAlert}
      {trip.deliveryExceptionReason && action?.kind === 'milestone' && action.milestone === 'DELIVERED' && (
        <Alert type="info" showIcon title={`Điều phối cho phép giao: ${trip.deliveryExceptionReason}`} />
      )}
      {!action && !finished && trip.legs.length > 0 && !ready && trip.orderStatus !== 'IN_TRANSIT' && (
        <Alert type="info" showIcon title="Chưa thể cập nhật chặng này lúc này" description="Chờ chặng trước hoàn thành hoặc đơn hàng chuyển sang sẵn sàng." />
      )}

      {upcoming.length > 0 && (
        <p className="drv-upcoming" role="note">Chuyến kế tiếp: {upcoming[0].orderCode}{upcoming.length > 1 ? ` (+${upcoming.length - 1})` : ''}</p>
      )}

      <div className="drv-columns">
        <RouteMapCard
          trip={trip} map={map} track={track} running={running} gps={running ? gps : null} failed={mapFailed} onRetry={() => void reloadMap()}
          navigating={navigating} onNavigate={setNavigating} nextWaypoint={viaNext?.name ?? null}
          nextStop={running && nextName ? { id: nextMapStop?.locationId ?? null, name: nextName, hint: awayKm !== null ? `Còn ${awayKm.toFixed(1)} km` : null } : null}
        />
        <div className="drv-side">
          <StopTimeline legs={trip.legs} horseCount={detail?.horses.length ?? 0} running={running} mapStops={map?.stops} visited={waypoints.visited} />
          {/* D1b: ba thẻ số liệu nằm dưới "Các chặng" ở cột phải; màn < 1200px CSS đưa về dưới bản đồ */}
          {running && <LiveStatsCards legs={trip.legs} map={map} ownFix={gps.active ? gps.lastFix : null} nextWaypoint={viaNext?.name ?? null} rest={waypoints.rest} />}
          {ready && <PreDepartureChecklist checked={checked} onChange={setChecked} />}
          {(ready || running) && <CustomsCard customs={detail?.customs} horses={detail?.horses ?? []} />}
          {(ready || running) && <section className="drv-card" aria-label="Ảnh ngựa"><h3 className="drv-card-title">Ảnh ngựa</h3><HorsePhotoStrip orderId={trip.orderId} /></section>}
          {running && <EscortNoteCard tripId={trip.id} refreshKey={trip.legs} />}
        </div>
      </div>

      {legAction.modal}
      {waypoints.modal}
    </>
  );
}

const NAV_KEY = (tripId: string) => `drv:nav-off:${tripId}`;

/**
 * Chế độ dẫn đường của chuyến đang chạy: mặc định bật; tài xế bấm "Thoát" thì nhớ trong phiên (sessionStorage) để tải lại trang vẫn
 * xem toàn bản đồ. Vừa bấm "Bắt đầu chuyến đi" (READY → IN_TRANSIT) thì luôn vào lại dẫn đường.
 */
function useNavigationMode(tripId: string, running: boolean): [boolean, (on: boolean) => void] {
  const read = () => { try { return sessionStorage.getItem(NAV_KEY(tripId)) !== '1'; } catch { return true; } };
  const [on, setOn] = useState(read);
  const wasRunning = useRef(running);
  const set = useCallback((next: boolean) => {
    setOn(next);
    try { if (next) sessionStorage.removeItem(NAV_KEY(tripId)); else sessionStorage.setItem(NAV_KEY(tripId), '1'); } catch { /* chỉ là tiện ích */ }
  }, [tripId]);
  useEffect(() => {
    if (running && !wasRunning.current) set(true);
    wasRunning.current = running;
  }, [running, set]);
  return [on, set];
}
