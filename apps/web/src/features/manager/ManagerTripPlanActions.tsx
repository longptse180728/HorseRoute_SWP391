import { useFeedback } from '../../components/useFeedback';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Button, Card, Input, Modal, Space, Spin } from '../../components/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/axios';
import { isAxiosError } from 'axios';
import { getTripAssignments, getTripDetail, reviewTripPlan } from '../../modules/trips/api/trips.api';
import { RouteMap } from '../../modules/coordinator/maps/RouteMap';
import { errorMessage, trackingApi } from '../tracking/tracking.api';
import CheckinPhotoStrip, { evidenceForWaypoint } from '../tracking/CheckinPhotoStrip';
import { MANAGER_SCHEDULE_OVERDUE_WARNING } from '../orders/pickup-schedule.ui';
import './manager-trip-plan.css';

type Readiness = { valid: boolean; canStart: boolean; scheduleOverdue?: boolean; blockers: { code: string; message: string }[]; deposit?: { required: number | null; paid: number; satisfied: boolean };
  customs?: { required: boolean; customsCode: string | null; satisfied: boolean } };
/** Lý do ngoại lệ khi chuyển chuyến: thiếu cọc (A5), chuyến quốc tế chưa có số tờ khai hải quan (B13). */
type Waivers = { deposit?: string; customs?: string };
const CUSTOMS_TEXT = 'Chuyến quốc tế chưa có số tờ khai hải quan. Khách hoặc chuyên viên có thể bổ sung ở chi tiết đơn.';
const money = (value: number) => value.toLocaleString('vi-VN') + ' đ';
/** A5: khách chưa đủ cọc thì quản lý phải nêu lý do mới chuyển chuyến được. */
const depositText = (d: NonNullable<Readiness['deposit']>) => d.required === null
  ? 'Đơn chưa có báo giá được duyệt nên chưa xác định được tiền cọc.'
  : `Khách mới trả ${money(d.paid)} trên ${money(d.required)} tiền cọc.`;
const formatTime = (value: string | null) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa có';
const hiddenReadinessMessages = new Set([
  'Chỉ kiểm tra kế hoạch chờ duyệt hoặc đã duyệt của đơn đang chuẩn bị.',
]);

export default function ManagerTripPlanActions({ tripId, onUpdated, contentTarget }: { tripId: string; onUpdated: () => void; contentTarget: HTMLElement | null }) {
  const [reject, setReject] = useState(false), [reason, setReason] = useState('');
  // Hộp lý do: mỗi khoản thiếu (cọc, tờ khai) một ô lý do; null là hộp đang đóng.
  const [waiver, setWaiver] = useState<{ deposit?: string; customs?: string } | null>(null), [waiverReason, setWaiverReason] = useState<Waivers>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const { message } = useFeedback(), qc = useQueryClient();
  const detail = useQuery({ queryKey: ['manager-trip-plan', tripId], queryFn: ({ signal }) => getTripDetail(tripId, signal) });
  const trip = detail.data;
  const assignments = useQuery({ queryKey: ['manager-trip-crew', tripId], queryFn: ({ signal }) => getTripAssignments(tripId, signal), enabled: !!contentTarget });
  const evidenceTimeline = useQuery({
    queryKey: ['trip-evidence-timeline', tripId],
    queryFn: () => trackingApi.tripTimeline(tripId),
    enabled: !!contentTarget && !!trip && trip.planStatus === 'APPROVED' && ['READY', 'IN_TRANSIT', 'DELIVERED'].includes(trip.orderStatus),
  });
  const readiness = useQuery({ queryKey: ['manager-trip-readiness', tripId],
    queryFn: async ({ signal }) => (await api.get<Readiness>(`/trips/${tripId}/readiness`, { signal })).data,
    refetchOnWindowFocus: true,
    enabled: !!trip && trip.orderStatus === 'PREPARING' && ['PENDING_APPROVAL', 'APPROVED'].includes(trip.planStatus) });
  // One-shot refresh right after plannedDepartureAt passes so scheduleOverdue appears without high-frequency polling.
  useEffect(() => {
    if (!trip || trip.orderStatus !== 'PREPARING' || !['PENDING_APPROVAL', 'APPROVED'].includes(trip.planStatus)) return;
    if (!trip.plannedDepartureAt || readiness.data?.scheduleOverdue) return;
    const targetMs = Date.parse(trip.plannedDepartureAt);
    if (!Number.isFinite(targetMs)) return;
    const delay = targetMs - Date.now() + 1000;
    if (delay <= 0 || delay > 24 * 60 * 60 * 1000) return;
    const timer = window.setTimeout(() => { void readiness.refetch(); }, delay);
    return () => window.clearTimeout(timer);
  }, [trip?.orderStatus, trip?.planStatus, trip?.plannedDepartureAt, readiness.data?.scheduleOverdue, readiness.refetch]);
  const visibleReadinessBlockers = readiness.data?.blockers.filter(blocker => !hiddenReadinessMessages.has(blocker.message)) ?? [];
  async function act(action: 'APPROVED' | 'RETURNED' | 'START', reasons: Waivers = {}) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (action === 'START') {
        const { data } = await api.get<Readiness>(`/trips/${tripId}/readiness`);
        if (!data.canStart) { setError(data.blockers.map(b => b.message).join(' ') || 'Trạng thái chuyến đã thay đổi.'); await detail.refetch(); return; }
        const need = {
          ...(data.deposit && !data.deposit.satisfied && !reasons.deposit ? { deposit: depositText(data.deposit) } : {}),
          ...(data.customs && !data.customs.satisfied && !reasons.customs ? { customs: CUSTOMS_TEXT } : {}),
        };
        if (need.deposit || need.customs) { setWaiver({ ...(reasons.deposit ? { deposit: waiver?.deposit } : {}), ...need }); return; }
        try {
          await api.post(`/trips/${tripId}/start-transport`, {
            ...(reasons.deposit ? { depositWaiverReason: reasons.deposit } : {}), ...(reasons.customs ? { customsWaiverReason: reasons.customs } : {}),
          });
        } catch (failure) {
          // Khách vừa hủy, tiền hoặc tờ khai thay đổi giữa hai lần gọi: hỏi lý do thay vì báo lỗi chung.
          const body = isAxiosError(failure) ? failure.response?.data as { code?: string; message?: string } | undefined : undefined;
          if (body?.code === 'DEPOSIT_REQUIRED' && !reasons.deposit) { setWaiver({ ...waiver, deposit: body.message || 'Khách chưa đủ cọc.' }); return; }
          if (body?.code === 'CUSTOMS_REQUIRED' && !reasons.customs) { setWaiver({ ...waiver, customs: body.message || CUSTOMS_TEXT }); return; }
          throw failure;
        }
        setWaiver(null); setWaiverReason({});
      } else {
        await reviewTripPlan(tripId, action === 'APPROVED' ? { decision: action } : { decision: action, reason: reason.trim() });
      }
      setReject(false); setReason('');
      await qc.invalidateQueries({ queryKey: ['manager-trip-plan', tripId] });
      await qc.invalidateQueries({ queryKey: ['manager-trip-readiness', tripId] });
      void qc.invalidateQueries({ queryKey: ['trips'] });
      onUpdated();
      void message.success(action === 'START' ? 'Đã chuyển chuyến cho tài xế. Tài xế sẽ xác nhận khi xuất phát.' : action === 'APPROVED' ? 'Đã duyệt kế hoạch. Bạn có thể kiểm tra và chuyển chuyến cho tài xế.' : 'Đã trả kế hoạch cho điều phối viên chỉnh sửa.');
    } catch (failure) { setError(errorMessage(failure)); void detail.refetch(); void readiness.refetch(); }
    finally { setBusy(false); }
  }
  const route = trip?.routePlan;
  return <>
    {error && <Alert style={{ width: '100%' }} type="error" showIcon title={error} />}
    {detail.isError && <Alert type="error" title="Không tải được kế hoạch" action={<Button onClick={() => void detail.refetch()}>Thử lại</Button>} />}
    {trip?.planStatus === 'PENDING_APPROVAL' && trip.orderStatus === 'PREPARING' && <div className="hr-action-group">
      <Button danger disabled={busy} onClick={() => setReject(true)}>Trả lại để chỉnh sửa</Button>
      <Button type="primary" loading={busy} onClick={() => void act('APPROVED')}>Duyệt kế hoạch</Button>
    </div>}
    {trip?.planStatus === 'APPROVED' && trip.orderStatus === 'PREPARING' && <Button type="primary" loading={busy} onClick={() => void act('START')}>Chuyển chuyến cho tổ lái</Button>}
    <Modal title="Trả kế hoạch để chỉnh sửa" open={reject} onCancel={() => !busy && setReject(false)} closable={!busy} maskClosable={!busy}
      okText="Trả lại kế hoạch" cancelText="Hủy" confirmLoading={busy} cancelButtonProps={{ disabled: busy }} okButtonProps={{ danger: true, disabled: !reason.trim() }} onOk={() => void act('RETURNED')}>
      <p>Kế hoạch được trả về điều phối viên để chỉnh sửa. Đơn hàng vẫn được giữ lại.</p>
      <Input.TextArea aria-label="Lý do trả lại" value={reason} onChange={e => setReason(e.target.value)} maxLength={255} rows={4} placeholder="Nhập lý do từ chối" />
      {error && <Alert type="error" title={error} />}
    </Modal>
    <Modal title={waiver?.deposit && waiver?.customs ? 'Chuyển chuyến khi còn thiếu cọc và tờ khai' : waiver?.customs ? 'Chuyển chuyến khi chưa có số tờ khai hải quan' : 'Chuyển chuyến khi khách chưa đủ cọc'}
      open={waiver !== null} onCancel={() => !busy && setWaiver(null)} closable={!busy} maskClosable={!busy}
      okText="Vẫn chuyển chuyến" cancelText="Quay lại" confirmLoading={busy} cancelButtonProps={{ disabled: busy }}
      okButtonProps={{ danger: true, disabled: (!!waiver?.deposit && (waiverReason.deposit ?? '').trim().length < 5) || (!!waiver?.customs && (waiverReason.customs ?? '').trim().length < 5) }}
      onOk={() => void act('START', { deposit: waiver?.deposit ? waiverReason.deposit?.trim() : undefined, customs: waiver?.customs ? waiverReason.customs?.trim() : undefined })}>
      {waiver?.deposit && <>
        <p>{waiver.deposit}</p>
        <p>Tài xế sẽ nhận chuyến dù khách chưa đặt cọc đủ. Nêu lý do để lưu vào nhật ký (ít nhất 5 ký tự).</p>
        <Input.TextArea aria-label="Lý do ngoại lệ tiền cọc" value={waiverReason.deposit ?? ''} onChange={e => setWaiverReason({ ...waiverReason, deposit: e.target.value })} maxLength={255} rows={3} showCount placeholder="Ví dụ: khách quen, cam kết chuyển khoản trước ngày giao" />
      </>}
      {waiver?.customs && <>
        <p style={waiver.deposit ? { marginTop: 16 } : undefined}>{waiver.customs}</p>
        <p>Tài xế sẽ qua cửa khẩu khi chưa có số tờ khai trên hệ thống. Nêu lý do để lưu vào nhật ký (ít nhất 5 ký tự).</p>
        <Input.TextArea aria-label="Lý do ngoại lệ tờ khai hải quan" value={waiverReason.customs ?? ''} onChange={e => setWaiverReason({ ...waiverReason, customs: e.target.value })} maxLength={255} rows={3} showCount placeholder="Ví dụ: tờ khai nộp trực tiếp tại cửa khẩu, đại lý hải quan sẽ gửi số" />
      </>}
      {error && <Alert type="error" title={error} />}
    </Modal>
    {contentTarget && createPortal(<div className="ois-proposed-route">
      <Spin spinning={detail.isPending || assignments.isPending}>
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          {readiness.isFetching && <p>Đang kiểm tra điều kiện và xung đột lịch…</p>}
          {readiness.isError && <Alert type="error" title="Chưa kiểm tra được điều kiện kế hoạch" action={<Button onClick={() => void readiness.refetch()}>Thử lại</Button>} />}
          {visibleReadinessBlockers.map((b, i) => <Alert key={i} type="warning" showIcon title={b.message} />)}
          {readiness.data?.scheduleOverdue && <Alert className="mgr-plan-overdue-alert" type="warning" showIcon title="Lịch đón theo kế hoạch đã qua" description={MANAGER_SCHEDULE_OVERDUE_WARNING} />}
          {readiness.data?.customs && !readiness.data.customs.satisfied && <Alert type="warning" showIcon title="Chưa có số tờ khai hải quan" description={`${CUSTOMS_TEXT} Chỉ chuyển chuyến cho tài xế khi có lý do ngoại lệ; lý do được lưu vào nhật ký.`} />}
          {readiness.data?.customs?.customsCode && <Alert type="info" showIcon title={`Số tờ khai hải quan: ${readiness.data.customs.customsCode}`} />}
          {readiness.data?.deposit && !readiness.data.deposit.satisfied && <Alert type="warning" showIcon title="Khách chưa đủ tiền cọc" description={`${depositText(readiness.data.deposit)} Chỉ chuyển chuyến cho tài xế khi có lý do ngoại lệ; lý do được lưu vào nhật ký.`} />}
          {readiness.data?.valid && <Alert className="mgr-plan-valid-alert" type="success" showIcon title="Kế hoạch hợp lệ tại thời điểm kiểm tra. Hệ thống sẽ kiểm tra lại khi duyệt hoặc chuyển chuyến." />}
          {route ? <>
            <div className="coordinator-scope"><RouteMap readOnly geometry={route.selectedRoute?.geometry} waypoints={route.waypoints.map(p => ({ id: p.id, label: p.label, kind: p.kind === 'ORIGIN' ? 'origin' : p.kind === 'DESTINATION' ? 'destination' : 'stop', position: [p.latitude, p.longitude] }))} /></div>
            <ol>{route.waypoints.map(p => {
              const ev = evidenceForWaypoint(evidenceTimeline.data, p);
              const stopLabel = p.kind === 'ORIGIN' ? 'Điểm gửi' : p.kind === 'DESTINATION' ? 'Điểm nhận' : p.kind === 'BORDER' ? (p.borderStage === 'ARRIVED' ? 'Đến cửa khẩu' : 'Qua cửa khẩu') : 'Điểm nghỉ';
              return <li key={p.id} style={{ marginBottom: 12 }}><strong>{stopLabel}: </strong>{p.label}{p.note && <div>Ghi chú: {p.note}</div>}<CheckinPhotoStrip photos={ev.photos} caption={`${stopLabel}: ${p.label}`} takenAt={ev.takenAt} place={p.label} /></li>;
            })}</ol>
            <p><strong>Tổng quãng đường: </strong>{route.selectedRoute ? `${(route.selectedRoute.distanceM / 1000).toLocaleString('vi-VN')} km` : 'Chưa chọn tuyến'}<br />
              <strong>Thời gian lái xe dự kiến: </strong>{route.selectedRoute ? `${Math.floor(route.selectedRoute.durationS / 3600)} giờ ${Math.round(route.selectedRoute.durationS % 3600 / 60)} phút` : 'Chưa có'}</p>
          </> : <Alert type="warning" title="Chưa có lộ trình bản đồ đã lưu." />}
          <p><strong>Khởi hành: </strong>{formatTime(trip?.plannedDepartureAt ?? null)}<br /><strong>Đến nơi: </strong>{formatTime(trip?.plannedArrivalAt ?? null)}<br />Giờ Việt Nam (UTC+7).</p>
          {assignments.isError && <Alert type="error" title="Không tải được phân công" action={<Button onClick={() => void assignments.refetch()}>Thử lại</Button>} />}
          {assignments.data?.crewReadiness.blockers.map((b, i) => <Alert key={i} type="warning" title={b.message} />)}
          {assignments.data?.vehicles?.map(v => <Card key={v.id} title={`Xe ${v.plateNumber} · ${v.horseCount ?? 0}/${v.capacityStalls} ngựa`}>
            <p>Tài xế: {v.crew.filter(p => p.role === 'DRIVER').map(p => p.fullName).join(', ') || 'Chưa phân công'}</p>
            <p>Hộ tống: {v.crew.filter(p => p.role === 'ESCORT').map(p => p.fullName).join(', ') || 'Chưa phân công'}</p>
          </Card>)}
        </Space>
      </Spin>
    </div>, contentTarget)}
  </>;
}
