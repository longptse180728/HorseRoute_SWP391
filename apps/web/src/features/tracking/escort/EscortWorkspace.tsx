import { useCallback, useEffect, useState } from 'react';
import PageLoader from '../../../components/ui/PageLoader';
import { Alert, Button, Empty } from '../../../components/ui';
import { Modal, Switch } from '../../../components/ui';
import { ReloadIcon } from '../../../components/ui/icons';
import IncidentScreen from '../driver/IncidentScreen';
import { HistoryList } from '../driver/DriverHistory';
import EscortHistoryDetail from './EscortHistoryDetail';
import CareLogPage from './CareLogPage';
import { useGpsSharing } from '../driver/useGpsSharing';
import { useTripMap } from '../driver/useTripMap';
import type { IDriverTripSummary } from '@my-project/shared';
import type { DriverTrips } from '../driver/useDriverTrips';
import type { RealtimeHorseReportViewed } from '../driver/useDriverRealtime';
import { useDriverNotice } from '../driver/DriverNotices';
import { reportOperationalError } from '../../notifications/reportOperationalError';
import '../driver/driver.css';
import './escort.css';

/**
 * Màn hộ tống: ?view=care (E1 Quản lý ngựa), ?view=history (Lịch sử hộ tống, chỉ xem; ?trip=ID mở chi tiết) và ?view=incident
 * (báo sự cố, mặc định Y tế ngựa). Chưa có chuyến → màn trống E0.
 */
export default function EscortWorkspace({ data, userId, view, historyTripId, search, viewedEvent, onNavigate }: {
  data: DriverTrips;
  userId: string;
  view: string;
  historyTripId: string | null;
  search: string;
  viewedEvent: RealtimeHorseReportViewed | null;
  onNavigate: (view: string, tripId?: string) => void;
}) {
  const { details, active, history, load, loading, refreshing, error } = data;
  const notice = useDriverNotice();
  const [done, setDone] = useState('');
  const finished = useCallback((message: string) => { setDone(message); onNavigate('care'); }, [onNavigate]);

  // Thông báo gửi sự cố xong (từ trang sự cố quay về E1) hiện một lần dạng toast.
  useEffect(() => {
    if (done && view === 'care') { notice.success(done); setDone(''); }
  }, [done, view, notice]);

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
      <div className="drv esc-root">
        {retry}
        {historyTripId && !opened && !error ? (
          <Alert type="info" showIcon title="Không tìm thấy chuyến này trong lịch sử hộ tống." action={<Button size="small" onClick={() => onNavigate('history')}>Về danh sách</Button>} />
        ) : opened ? (
          <EscortHistoryDetail key={opened.id} trip={opened} detail={details[opened.id]} onBack={() => onNavigate('history')} />
        ) : !error && (
          <HistoryList
            history={history} details={details} search={search} onOpen={id => onNavigate('history', id)}
            title="Lịch sử hộ tống" emptyHint="Các chuyến bạn làm hộ tống và đã giao sẽ được lưu ở đây."
          />
        )}
      </div>
    );
  }

  return (
    <div className="drv esc-root">
      {retry}
      {!error && !active ? (
        <section className="drv-card drv-empty">
          <Empty description={<>
            <strong>Bạn chưa có chuyến được phân công</strong>
            <p>Chuyến sẽ xuất hiện khi bạn được phân công và quản lý chuyển chuyến cho tổ lái.</p>
          </>} />
          <div className="drv-empty-actions hr-action-group">
            <Button type="primary" icon={<ReloadIcon />} className="drv-btn-start" onClick={() => void load()} loading={refreshing}>Tải lại</Button>
          </div>
        </section>
      ) : active && (view === 'incident' ? (
        <IncidentScreen
          key={active.id} trip={active} detail={details[active.id]} onNavigate={onNavigate} home="care" homeLabel="Về Quản lý ngựa" onDone={finished}
        />
      ) : (
        <>
          <EscortGpsCard key={`gps-${active.id}`} trip={active} userId={userId} />
          <CareLogPage key={active.id} trip={active} detail={details[active.id]} viewedEvent={viewedEvent} onTripChanged={load} />
        </>
      ))}
    </div>
  );
}

function EscortGpsCard({ trip, userId }: { trip: IDriverTripSummary; userId: string }) {
  const running = trip.orderStatus === 'IN_TRANSIT';
  const { map } = useTripMap(trip.id, false, trip.legs);
  const runningLeg = map?.legs.find(leg => leg.status === 'MOVING' || leg.status === 'AT_STOP');
  const gps = useGpsSharing({ tripId: trip.id, userId, eligible: running && !!runningLeg && runningLeg.mode !== 'AIR' });
  const message = gps.status === 'sharing' ? 'Đang chia sẻ GPS với điều phối.'
    : gps.status === 'offline' ? `Mất kết nối, sẽ gửi bù${gps.queued ? ` (${gps.queued} điểm)` : ''}.`
    : gps.status === 'locating' ? 'Đang chờ tín hiệu GPS…'
    : gps.status === 'denied' ? 'Trình duyệt đang chặn quyền vị trí. Hãy cho phép vị trí trong cài đặt trình duyệt.'
    : gps.status === 'unsupported' ? 'Thiết bị hoặc trình duyệt này không hỗ trợ GPS.'
    : gps.status === 'stopped' ? gps.stopReason
    : !running ? 'Chỉ chia sẻ khi chuyến đang vận chuyển.'
    : !runningLeg ? 'Đang xác định chặng hiện tại…'
    : runningLeg.mode === 'AIR' ? 'Chặng bay không thu thập GPS.'
    : 'Chưa bật chia sẻ vị trí.';

  return <>
    <section className="drv-card esc-gps-card" aria-label="Chia sẻ vị trí GPS">
      <div>
        <h3>Chia sẻ vị trí GPS</h3>
        <p>Điều phối có thể xem vị trí của bạn trong chuyến này. Bạn có thể tắt bất cứ lúc nào.</p>
      </div>
      <Switch size="small" checked={gps.enabled} onChange={enabled => (enabled ? gps.enable() : gps.disable())} aria-label="Chia sẻ vị trí GPS" />
      <small role="status">{message}</small>
    </section>
    <Modal open={gps.consentOpen} title="Chia sẻ vị trí với điều phối viên?" centered okText="Đồng ý và bật" cancelText="Để sau" onOk={gps.acceptConsent} onCancel={gps.declineConsent}>
      <ul className="drv-consent">
        <li>Vị trí được gửi khoảng 30 giây một lần khi chuyến đang chạy đường bộ và trang này đang mở.</li>
        <li>Điều phối viên, quản lý và chuyên viên phụ trách chuyến xem được vị trí; khách hàng không xem được.</li>
        <li>Chia sẻ tự dừng khi chuyến giao xong hoặc chuyển sang chặng bay. Dữ liệu tự xóa sau 30 ngày.</li>
        <li>Bạn có thể tắt chia sẻ bất cứ lúc nào.</li>
      </ul>
    </Modal>
  </>;
}
