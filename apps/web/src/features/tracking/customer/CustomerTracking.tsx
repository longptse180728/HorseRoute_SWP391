import { useCallback, useEffect, useState } from 'react';
import { HORSE_APPETITE_LABEL, HORSE_CONDITION_META, type ICareActivityList, type IHorseReport, type IOrderTimeline } from '@my-project/shared';
import AttachmentImage from '../AttachmentImage';
import CareGallery from '../CareGallery';
import { activityDetail, careLabel } from '../escort/care-ui';
import { errorMessage, trackingApi } from '../tracking.api';
import CustomerJourneyTimeline from './CustomerJourneyTimeline';
import CustomerTripMap from '../../customer/CustomerTripMap';
import { ORDER_STATUS_LABEL, formatDateTime } from '../tracking.format';
import { statuses } from '../../orders/types';

type OrderItem = Awaited<ReturnType<typeof trackingApi.customerOrders>>[number];

const REFRESH_MS = 60_000;

/** Nhật ký chăm sóc của hộ tống (cho ăn, uống nước, nghỉ chân), mới nhất trước. */
function CareLog({ care }: { care: ICareActivityList }) {
  const { summary } = care;
  return (
    <section className="portal-panel trk-panel trk-care" aria-label="Nhật ký chăm sóc ngựa">
      <div className="portal-panel-heading"><h2>Nhật ký chăm sóc ngựa</h2></div>
      {care.activities.length === 0 ? (
        <p className="trk-muted">Hộ tống chưa ghi hoạt động chăm sóc nào cho chuyến này.</p>
      ) : (
        <>
          <p className="trk-care-summary">
            {summary.meals} bữa ăn · {summary.waterLiters.toLocaleString('vi-VN')} L nước · {summary.rests} lần nghỉ chân{summary.restMinutes ? ` (${summary.restMinutes} phút)` : ''}
          </p>
          <ul className="trk-care-list">
            {care.activities.map(activity => (
              <li key={activity.id}>
                <time dateTime={activity.performedAt}>{formatDateTime(activity.performedAt)}</time>
                <span className={'trk-care-type is-' + activity.activityType.toLowerCase()}>{careLabel(activity.activityType)}</span>
                <span className="trk-care-main">
                  <strong>{activity.horseName ?? 'Cả đoàn'}</strong>
                  <small>{activityDetail(activity) || '—'} · {activity.createdByName}</small>
                  {activity.photos.length > 0 && <span className="care-photo-count">{activity.photos.length} ảnh · xem ở Ảnh trong chuyến</span>}
                </span>
              </li>
            ))}
          </ul>
          <CareGallery activities={care.activities} className="trk-care-gallery" />
        </>
      )}
    </section>
  );
}

/** Báo cáo sức khỏe hộ tống chọn gửi cho khách (tình trạng, chỉ số, ảnh). */
function HorseReports({ reports }: { reports: IHorseReport[] }) {
  if (!reports.length) return null;
  return (
    <section className="portal-panel trk-panel" aria-label="Báo cáo sức khỏe ngựa">
      <div className="portal-panel-heading"><h2>Báo cáo sức khỏe ngựa</h2></div>
      <ul className="trk-reports">
        {reports.map(report => {
          const meta = HORSE_CONDITION_META[report.conditionStatus];
          const vitals = [report.bodyTempC !== null && `${report.bodyTempC.toLocaleString('vi-VN')} °C`, report.heartRateBpm !== null && `${report.heartRateBpm} nhịp/phút`,
            report.appetite && `Ăn uống: ${HORSE_APPETITE_LABEL[report.appetite]}`].filter(Boolean).join(' · ');
          return (
            <li key={report.id} className={meta?.attention ? 'is-attention' : undefined}>
              <div className="trk-leg-head">
                <strong>{report.horseName} · {meta?.label ?? report.conditionStatus}</strong>
                <time dateTime={report.sentAt}>{formatDateTime(report.sentAt)}</time>
              </div>
              {vitals && <p className="trk-muted">{vitals}</p>}
              {report.customerNote && <p>{report.customerNote}</p>}
              {report.photos.length > 0 && (
                <div className="trk-report-photos">{report.photos.map(photo => <AttachmentImage key={photo.id} id={photo.id} name={photo.caption ?? report.horseName} />)}</div>
              )}
              <p className="trk-updated">Hộ tống {report.escortName}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function CustomerTracking() {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<IOrderTimeline | null>(null);
  const [care, setCare] = useState<ICareActivityList | null>(null);
  const [reports, setReports] = useState<IHorseReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    trackingApi
      .customerOrders()
      .then(items => {
        setOrders(items);
        // Prefer an active journey, then a trip ready to depart, and only then history.
        const preferred = items.find(o => o.status === 'IN_TRANSIT')
          ?? items.find(o => o.status === 'READY')
          ?? items.find(o => o.status === 'PREPARING')
          ?? items.find(o => o.status === 'APPROVED')
          ?? items[0];
        setSelected(preferred?.id ?? null);
      })
      .catch(e => setError(errorMessage(e, 'Không tải được danh sách đơn.')))
      .finally(() => setLoading(false));
  }, []);

  const loadTimeline = useCallback(async (orderId: string, silent = false) => {
    if (!silent) setLoadingTimeline(true);
    try {
      const [nextTimeline, nextCare, nextReports] = await Promise.all([
        trackingApi.orderTimeline(orderId),
        // Nhật ký/báo cáo là phần phụ: lỗi thì vẫn hiện tiến độ chặng.
        trackingApi.customerCareActivities(orderId).catch(() => null),
        trackingApi.customerHorseReports(orderId).catch(() => [] as IHorseReport[]),
      ]);
      setTimeline(nextTimeline);
      setCare(nextCare);
      setReports(nextReports);
      setError('');
    } catch (e) {
      setError(errorMessage(e, 'Không tải được tiến độ đơn hàng.'));
    } finally {
      setLoadingTimeline(false);
    }
  }, []);

  useEffect(() => {
    setCare(null);
    setReports([]);
    if (!selected) return setTimeline(null);
    void loadTimeline(selected);
  }, [selected, loadTimeline]);

  // Tự làm mới khi đơn đang vận chuyển để khách thấy mốc mới mà không phải tải lại trang.
  useEffect(() => {
    if (!selected || timeline?.orderStatus !== 'IN_TRANSIT') return;
    const timer = window.setInterval(() => void loadTimeline(selected, true), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [selected, timeline?.orderStatus, loadTimeline]);

  if (loading) return <p role="status">Đang tải…</p>;

  const activeOrders = orders.filter(order => ['IN_TRANSIT', 'READY'].includes(order.status));
  const inTransitCount = orders.filter(order => order.status === 'IN_TRANSIT').length;
  const preparingOrders = orders.filter(order => ['APPROVED', 'PREPARING'].includes(order.status));
  const deliveredOrders = orders.filter(order => order.status === 'DELIVERED');
  const otherOrders = orders.filter(order => !['IN_TRANSIT', 'READY', 'APPROVED', 'PREPARING', 'DELIVERED'].includes(order.status));

  return (
    <div className="trk-customer">
      {error && <p className="error" role="alert">{error}</p>}
      {orders.length === 0 ? (
        <div className="portal-empty">
          <span aria-hidden="true">◇</span>
          <h3>Chưa có đơn nào để theo dõi</h3>
          <p>Đơn hàng sẽ xuất hiện ở đây sau khi được duyệt. Hành trình chi tiết hiển thị khi kế hoạch vận chuyển được xác nhận.</p>
        </div>
      ) : (
        <>
          <div className="trk-order-picker">
            <div className="trk-picker-heading">
              <label htmlFor="trk-order-select">Chọn chuyến hành trình</label>
              <span>{inTransitCount ? `${inTransitCount} chuyến đang vận chuyển` : 'Không có chuyến đang vận chuyển'}</span>
            </div>
            <select id="trk-order-select" value={selected ?? ''} onChange={event => setSelected(event.target.value)}>
              {!!activeOrders.length && <optgroup label="Đang vận chuyển / sẵn sàng">{activeOrders.map(order => <option key={order.id} value={order.id}>{order.order_code} · {statuses[order.status] ?? order.status}</option>)}</optgroup>}
              {!!preparingOrders.length && <optgroup label="Đang chuẩn bị">{preparingOrders.map(order => <option key={order.id} value={order.id}>{order.order_code} · {statuses[order.status] ?? order.status}</option>)}</optgroup>}
              {!!deliveredOrders.length && <optgroup label="Lịch sử đã giao">{deliveredOrders.map(order => <option key={order.id} value={order.id}>{order.order_code} · {statuses[order.status] ?? order.status}</option>)}</optgroup>}
              {!!otherOrders.length && <optgroup label="Đơn hàng khác">{otherOrders.map(order => <option key={order.id} value={order.id}>{order.order_code} · {statuses[order.status] ?? order.status}</option>)}</optgroup>}
            </select>
            {!inTransitCount && <p className="trk-no-active" role="status">{activeOrders.length || preparingOrders.length ? 'Chưa có chuyến nào đang di chuyển. Các đơn sẵn sàng hoặc đang chuẩn bị nằm trong nhóm đầu.' : 'Hiện không có chuyến đang vận chuyển. Bạn đang xem lịch sử đơn hàng.'}</p>}
          </div>

          {loadingTimeline && !timeline && <p role="status">Đang tải tiến độ…</p>}
          {timeline && timeline.legs.length > 0 && <CustomerJourneyTimeline timeline={timeline} />}
          {timeline && timeline.legs.length > 0 && selected && ['READY', 'IN_TRANSIT', 'DELIVERED'].includes(timeline.orderStatus) && (
            <section className="portal-panel trk-panel trk-map-panel" aria-label="Bản đồ hành trình">
              <div className="portal-panel-heading"><h2>Bản đồ hành trình</h2></div>
              <CustomerTripMap
                orderId={selected} height="min(520px, 62vh)" refreshKey={timeline.lastUpdatedAt} className="trk-map-large"
                from={timeline.legs[0].fromLocationName} to={timeline.legs[timeline.legs.length - 1].toLocationName}
              />
            </section>
          )}
          {timeline && timeline.legs.length === 0 && (
            <section className="portal-panel trk-panel" aria-label="Tiến độ đơn hàng">
              <div className="portal-panel-heading">
                <div>
                  <h2>{timeline.orderCode}</h2>
                  <p className="trk-muted">
                    {timeline.plannedDepartureAt ? `Khởi hành dự kiến ${formatDateTime(timeline.plannedDepartureAt)}` : 'Chưa có lịch khởi hành'}
                  </p>
                </div>
                <span className="status-chip" data-status={timeline.orderStatus}>{ORDER_STATUS_LABEL[timeline.orderStatus] ?? statuses[timeline.orderStatus] ?? timeline.orderStatus}</span>
              </div>
              {timeline.lastUpdatedAt && (
                <p className="trk-updated trk-updated-top">
                  Cập nhật lần cuối lúc {formatDateTime(timeline.lastUpdatedAt)}{timeline.lastUpdatedByName ? ` bởi ${timeline.lastUpdatedByName}` : ''}
                </p>
              )}
              <p className="trk-hint">
                Lịch trình chi tiết sẽ hiển thị sau khi kế hoạch vận chuyển được duyệt và đơn hàng sẵn sàng. Chúng tôi sẽ thông báo cho bạn khi có cập nhật.
              </p>
            </section>
          )}
          {timeline && timeline.legs.length > 0 && care && <CareLog care={care} />}
          {timeline && <HorseReports reports={reports} />}
        </>
      )}
    </div>
  );
}
