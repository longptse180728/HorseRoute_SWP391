import { Alert, Card, Empty, Tag } from '../../../components/ui';
import type { TripAssignments, TripDetail } from '../../trips/types/trip.types';
import { RouteMap } from '../maps/RouteMap';

const when = (value:string|null) => value ? new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}) : 'Chưa có lịch';
export default function TripPlanReadView({trip,assignments}:{trip:TripDetail;assignments?:TripAssignments}) {
  const route=trip.routePlan;
  return <>
    <Card title="Lộ trình đã lưu">
      {route ? <>
        <RouteMap readOnly geometry={route.selectedRoute?.geometry} waypoints={route.waypoints.map(p=>({id:p.id,label:p.label,kind:p.kind==='ORIGIN'?'origin':p.kind==='DESTINATION'?'destination':'stop',position:[p.latitude,p.longitude]}))}/>
        <p>{route.selectedRoute ? `${(route.selectedRoute.distanceM/1000).toLocaleString('vi-VN')} km · ${Math.round(route.selectedRoute.durationS/60)} phút lái xe, chưa gồm nghỉ.` : 'Chưa chọn tuyến đường.'}</p>
        <ol>{route.waypoints.map(p=><li key={p.id}><strong>{p.kind==='ORIGIN'?'Điểm đón':p.kind==='DESTINATION'?'Điểm giao':p.kind==='BORDER'?'Cửa khẩu':'Điểm nghỉ'}:</strong> {p.label}{p.note&&<p>{p.note}</p>}</li>)}</ol>
      </> : trip.legs.length ? <ol>{trip.legs.map(leg=><li key={leg.id}>{leg.fromLocationName||'Điểm đón'} → {leg.toLocationName||'Điểm giao'}<p>{when(leg.plannedDepartureAt)} → {when(leg.plannedArrivalAt)}</p></li>)}</ol> : <Empty description="Chưa lưu lộ trình"/>}
    </Card>
    <Card title="Lịch dự kiến"><p>Khởi hành: <strong>{when(trip.plannedDepartureAt)}</strong></p><p>Đến nơi: <strong>{when(trip.plannedArrivalAt)}</strong></p><small>Giờ Việt Nam (UTC+7).</small></Card>
    <Card title="Phương tiện và tổ lái">
      {!assignments ? <Alert type="info" title="Chưa tải được phân công. Dùng nút Thử lại phía trên để tải lại."/> : !assignments.vehicles?.length ? <Empty description="Chưa phân công phương tiện"/> : assignments.vehicles.map(v=><section key={v.id}><h4>{v.plateNumber} <Tag>{v.horseCount ?? 0}/{v.capacityStalls} ngựa</Tag></h4><p>Tài xế: {v.crew.filter(p=>p.role==='DRIVER').map(p=>p.fullName).join(', ')||'Chưa phân công'}</p><p>Hộ tống: {v.crew.filter(p=>p.role==='ESCORT').map(p=>p.fullName).join(', ')||'Chưa phân công'}</p></section>)}
    </Card>
  </>;
}
