import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, Empty, Tag } from '../../../components/ui';
import CheckinPhotoStrip, { evidenceForWaypoint } from '../../../features/tracking/CheckinPhotoStrip';
import { trackingApi } from '../../../features/tracking/tracking.api';
import { MILESTONE_LABEL } from '../../../features/tracking/tracking.format';
import type { TripAssignments, TripDetail } from '../../trips/types/trip.types';
import { RouteMap } from '../maps/RouteMap';
import { reportOperationalError } from '../../../features/notifications/reportOperationalError';

const when = (value:string|null) => value ? new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}) : 'Chưa có lịch';
export default function TripPlanReadView({trip,assignments}:{trip:TripDetail;assignments?:TripAssignments}) {
  const route=trip.routePlan;
  const evidenceTimeline = useQuery({
    queryKey: ['trip-evidence-timeline', trip.id],
    queryFn: () => trackingApi.tripTimeline(trip.id),
    enabled: trip.planStatus === 'APPROVED' && ['READY', 'IN_TRANSIT', 'DELIVERED'].includes(trip.orderStatus),
  });
  useEffect(() => {
    if (evidenceTimeline.isError) reportOperationalError('Không tải được minh chứng hành trình.');
  }, [evidenceTimeline.isError]);
  return <>
    <Card title="Lộ trình đã lưu">
      {route ? <>
        <RouteMap readOnly geometry={route.selectedRoute?.geometry} waypoints={route.waypoints.map(p=>({id:p.id,label:p.label,kind:p.kind==='ORIGIN'?'origin':p.kind==='DESTINATION'?'destination':'stop',position:[p.latitude,p.longitude]}))}/>
        <p>{route.selectedRoute ? `${(route.selectedRoute.distanceM/1000).toLocaleString('vi-VN')} km · ${Math.round(route.selectedRoute.durationS/60)} phút lái xe, chưa gồm nghỉ.` : 'Chưa chọn tuyến đường.'}</p>
        <ol>{route.waypoints.map(p=>{
          const ev = evidenceForWaypoint(evidenceTimeline.data, p);
          const stopLabel = p.kind==='ORIGIN'?'Điểm đón':p.kind==='DESTINATION'?'Điểm giao':p.kind==='BORDER'?'Cửa khẩu':'Điểm nghỉ';
          return <li key={p.id}><strong>{stopLabel}:</strong> {p.label}{p.note&&<p>{p.note}</p>}<CheckinPhotoStrip photos={ev.photos} caption={`${stopLabel}: ${p.label}`} takenAt={ev.takenAt} place={p.label} /></li>;
        })}</ol>
      </> : trip.legs.length ? <ol>{trip.legs.map(leg=>{
        const tlLeg = evidenceTimeline.data?.legs.find(l => l.id === leg.id);
        const legMilestones = (tlLeg?.milestones ?? []).filter(m => (m.photos?.length ?? 0) > 0);
        const legWaypoints = (tlLeg?.waypointCheckins ?? []).filter(c => (c.photos?.length ?? 0) > 0);
        return <li key={leg.id}>{leg.fromLocationName||'Điểm đón'} → {leg.toLocationName||'Điểm giao'}<p>{when(leg.plannedDepartureAt)} → {when(leg.plannedArrivalAt)}</p>{legMilestones.map(m=><CheckinPhotoStrip key={m.id} photos={m.photos} caption={MILESTONE_LABEL[m.milestoneType] ?? m.milestoneType} takenAt={m.occurredAt} place={m.milestoneType === 'DEPARTED' ? leg.fromLocationName : leg.toLocationName} />)}{legWaypoints.map(c=><CheckinPhotoStrip key={c.id ?? `${c.waypointId}-${c.occurredAt}`} photos={c.photos} caption={`Check-in: ${c.label}`} takenAt={c.occurredAt} place={c.label} />)}</li>;
      })}</ol> : <Empty description="Chưa lưu lộ trình"/>}
    </Card>
    <Card title="Lịch dự kiến"><p>Khởi hành: <strong>{when(trip.plannedDepartureAt)}</strong></p><p>Đến nơi: <strong>{when(trip.plannedArrivalAt)}</strong></p><small>Giờ Việt Nam (UTC+7).</small></Card>
    <Card title="Phương tiện và tổ lái">
      {!assignments ? null : !assignments.vehicles?.length ? <Empty description="Chưa phân công phương tiện"/> : assignments.vehicles.map(v=><section key={v.id}><h4>{v.plateNumber} <Tag>{v.horseCount ?? 0}/{v.capacityStalls} ngựa</Tag></h4><p>Tài xế: {v.crew.filter(p=>p.role==='DRIVER').map(p=>p.fullName).join(', ')||'Chưa phân công'}</p><p>Hộ tống: {v.crew.filter(p=>p.role==='ESCORT').map(p=>p.fullName).join(', ')||'Chưa phân công'}</p></section>)}
    </Card>
  </>;
}
