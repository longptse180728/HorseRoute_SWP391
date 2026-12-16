import {api} from '../../lib/axios';
import {useState, useCallback, useRef} from 'react';
import { Alert, Button } from '../../components/ui';
import {statuses,type OrderDetail} from '../orders/types';
import CustomerQuote from '../manager/CustomerQuote';
import CustomerOrderDocuments from './CustomerOrderDocuments';
import OrderClearancePanel from '../documents/OrderClearancePanel';
import CancelOrderDialog from '../orders/CancelOrderDialog';
import HorsePhotoStrip from '../orders/HorsePhotoStrip';
import OrderCustomsCard from '../orders/OrderCustomsCard';
import OrderCodeCopy, { ORDER_CODE_SHARE_HELPER } from './OrderCodeCopy';
import { PICKUP_SLOT_LABEL, PICKUP_TIMEZONE_NOTE } from '../orders/pickup-schedule.ui';
import {useOrderSocket} from '../../lib/socket';
import './customer-order-detail.css';

type Props={detail:OrderDetail;/** Mở form sửa đơn khi quản lý yêu cầu bổ sung. */onEdit?:(detail:OrderDetail)=>void;onOpenHorses?:()=>void;/** `clearance`: cuộn tới giấy tờ thông quan khi mở từ thông báo. */initialSection?:string;initialHorseId?:string;initialDocumentId?:string;onPendingChange:(pending:boolean)=>void;onSaved:()=>void;onBack:()=>void};

export default function CustomerOrderDetail({detail,...p}:Props){
 const [d,setDetail]=useState(detail);
 const [horse,setHorse]=useState(p.initialHorseId);
 const [cancelling,setCancelling]=useState(false);
 const [returned,setReturned]=useState<{label:string;reason:string|null}[]>([]);
 const needInfo=d.status==='NEED_INFO',closed=['REJECTED','CANCELLED','DELIVERED'].includes(d.status);
 const scrollTo=(id:string)=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'});
 const jumped=useRef(false);
 const onClearance=useCallback((items:{label:string;status:string;invalidReason:string|null}[])=>{
   setReturned(items.filter(i=>i.status==='INVALID').map(i=>({label:i.label,reason:i.invalidReason})));
   if(p.initialSection==='clearance'&&!jumped.current){jumped.current=true;setTimeout(()=>document.getElementById('customer-order-clearance')?.scrollIntoView({block:'start'}),400);}
 },[p.initialSection]);
 const missing=d.documents.filter(doc=>['NOT_SUBMITTED','INVALID','EXPIRED'].includes(doc.status));
 const names=[...new Set(missing.map(doc=>doc.horse_name))];
 const desiredPickupTime = (() => {
   const raw = d.booking_details;
   if (!raw) return null;
   if (typeof raw === 'object') return typeof raw.pickupTime === 'string' && raw.pickupTime.trim() ? raw.pickupTime.trim() : null;
   try { const p = JSON.parse(raw); return typeof p?.pickupTime === 'string' && p.pickupTime.trim() ? p.pickupTime.trim() : null; } catch { return null; }
 })();

 const refreshDetail = useCallback(() => {
   void api.get('/orders/'+d.id).then(r=>setDetail(r.data)).catch(()=>{});
 }, [d.id]);

 useOrderSocket(d.id, {
   onPaymentUpdate: () => {
     refreshDetail();
     p.onSaved();
   },
   onStatusUpdate: () => {
     refreshDetail();
     p.onSaved();
   },
   onReconnect: () => {
     refreshDetail();
   },
 });

 return <section className="customer-order-detail cod-detail"><Button type="text" onClick={p.onBack}>← Quay lại danh sách</Button><header className="cod-header"><div><h2>{d.order_code}</h2><OrderCodeCopy orderCode={d.order_code} /><span className="customer-status">{statuses[d.status]||d.status}</span></div>{['PENDING','NEED_INFO'].includes(d.status)&&<Button danger onClick={()=>setCancelling(true)}>Hủy đơn</Button>}<p>Khách hàng: <strong>{d.customer.full_name}</strong> · {d.customer.email}{d.customer.phone&&' · '+d.customer.phone}</p><p className="cod-share-helper">{ORDER_CODE_SHARE_HELPER}</p></header><div className="cod-layout"><main className="cod-main">
 {needInfo&&<Alert className="cod-need-info" type="warning" showIcon title="Quản lý yêu cầu bổ sung" description={<><span className="preserve-text">{d.manager_note||'Kiểm tra lại thông tin đơn rồi gửi duyệt lại.'}</span><span className="cod-need-info-hint">Sửa thông tin đơn ở nút bên dưới. Giấy tờ của ngựa thay trong Hồ sơ ngựa{d.origin_country!==d.destination_country&&', giấy tờ thông quan thay ngay trên trang này'}. Xong hết thì gửi duyệt lại.</span><span className="cod-need-info-actions hr-action-group"><Button type="primary" onClick={()=>p.onEdit?.(d)}>Chỉnh sửa và gửi duyệt</Button>{p.onOpenHorses&&<Button onClick={p.onOpenHorses}>Thay giấy tờ ngựa</Button>}{d.origin_country!==d.destination_country&&<Button onClick={()=>scrollTo('customer-order-clearance')}>Thay giấy thông quan</Button>}</span></>}/>}
 {returned.length>0&&!closed&&<Alert type="warning" showIcon title={returned.length+' giấy tờ thông quan bị trả về'} description={returned.map(r=>r.label+(r.reason?': '+r.reason:'')).join('; ')} action={<Button onClick={()=>scrollTo('customer-order-clearance')}>Nộp lại ngay</Button>}/>}
 {names.length>0&&!closed&&<Alert type="warning" showIcon title={names.length+' ngựa cần bổ sung giấy tờ'} description={names.map(name=>name+' thiếu '+missing.filter(doc=>doc.horse_name===name).length+' giấy tờ').join('; ')+'. Kết quả của các ngựa khác được giữ nguyên.'} action={<Button onClick={()=>{setHorse(d.horses.find(h=>h.name===names[0])?.id);document.getElementById('customer-order-documents')?.scrollIntoView({behavior:'smooth',block:'start'});}}>Bổ sung ngay</Button>}/>}
 {d.status==='CANCELLED'&&<Alert type="warning" showIcon title="Đơn đã hủy" description={d.refund?`Đã thu ${d.refund.paidBefore.toLocaleString('vi-VN')} đ, hoàn lại ${d.refund.amount.toLocaleString('vi-VN')} đ. Lý do: ${d.refund.reason}`:'Đơn không còn được xử lý. Đặt đơn mới nếu bạn vẫn cần vận chuyển.'}/>}
 {cancelling&&<CancelOrderDialog orderId={String(d.id)} orderCode={d.order_code} onClose={()=>setCancelling(false)} onDone={()=>{setCancelling(false);refreshDetail();p.onSaved();}}/>}
 {d.manager_note&&!['PENDING','NEED_INFO'].includes(d.status)&&<Alert type={d.status==='REJECTED'?'error':'info'} showIcon title={d.status==='REJECTED'?'Đơn hàng bị từ chối':'Phản hồi quản lý'} description={d.manager_note}/>}
 <section className="cod-card cod-itinerary"><h3>Hành trình</h3><div className="cod-route"><div><small>Điểm đi</small><p>{d.origin_address} ({d.origin_country})</p></div><div><small>Điểm đến</small><p>{d.destination_address} ({d.destination_country})</p></div></div><footer><span>Ngày đón mong muốn <strong>{d.desired_departure_date?d.desired_departure_date.slice(0,10).split('-').reverse().join('/'):'Chưa chọn'}</strong></span>{desiredPickupTime&&<span>{PICKUP_SLOT_LABEL} ({PICKUP_TIMEZONE_NOTE}) <strong>{desiredPickupTime}</strong></span>}<span>{d.horses.length} ngựa</span></footer>{d.special_requirements&&<p>{d.special_requirements}</p>}</section>
 <section className="cod-card"><h3>Ảnh ngựa</h3><HorsePhotoStrip orderId={String(d.id)}/></section>
 <OrderCustomsCard className="cod-card order-customs" order={d} role="customer" onSaved={refreshDetail}/>{d.origin_country!==d.destination_country&&<section id="customer-order-clearance" className="cod-card cod-anchor"><OrderClearancePanel onLoaded={onClearance} orderId={String(d.id)} status={d.status} mode="customer" onChanged={()=>{p.onSaved();refreshDetail();}}/></section>}{needInfo?<section className="cod-card"><h3>Giấy tờ ngựa</h3><p className="cod-horse-docs">Khi đơn được duyệt, giấy tờ mới nhất trong Hồ sơ ngựa được chuyển cho chuyên viên thẩm định. Cần thay giấy thì tải bản mới ở đó.</p>{p.onOpenHorses&&<Button onClick={p.onOpenHorses}>Mở Hồ sơ ngựa</Button>}</section>:<section className="cod-card"><CustomerOrderDocuments orderId={d.id} status={d.status} horseDetails={d.horses} initialHorseId={horse} initialDocumentId={p.initialDocumentId} onPendingChange={p.onPendingChange} onSaved={()=>{p.onSaved();refreshDetail();}}/></section>}
 <details className="cod-card cod-history"><summary>Lịch sử xử lý</summary>{d.history.length?d.history.map(h=><p key={h.id}><strong>{h.actor_name}</strong> · {new Date(h.occurred_at).toLocaleString('vi-VN')}<br/>{h.reason||({SUBMIT:'Gửi đơn',REVIEW:'Xét duyệt đơn',CREATE:'Tạo đơn',UPDATE:'Cập nhật đơn',REJECT:'Từ chối đơn'} as Record<string,string>)[h.action]||h.action}</p>):<p>Chưa có lịch sử xử lý.</p>}</details>
 </main><aside className="cod-quote"><CustomerQuote orderId={d.id} orderCode={d.order_code} orderStatus={d.status} onPaymentSuccess={()=>{refreshDetail();p.onSaved();}}/></aside></div></section>;
}
