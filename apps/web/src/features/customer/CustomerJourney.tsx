import ValidatedField from '../../components/ValidatedField';
import { fileErrorMessage } from '../../lib/file-error';
import { bookingDraftKey, readBookingDraft } from './booking-draft';
import { localizeInvalid, clearValidation } from '../../lib/form-validation';
import {useFeedback} from '../../components/useFeedback';
import useRouteDistance from './useRouteDistance';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Empty, Modal, Spin } from '../../components/ui';
import { EnvironmentIcon, GlobalIcon, BankIcon, WalletIcon, CreditCardIcon } from '../../components/ui/icons';
import { isAxiosError } from 'axios';
import { customerQuoteItems, estimateDurationDays, requiredClearance, samePlace, type HorseDelivery, type PriceEstimate, type EstimateInput } from '@my-project/shared';
import { api } from '../../lib/axios';
import DocumentPreview from '../documents/DocumentPreview';
import HorseProfiles from './HorseProfiles';
import BookingSteps from './BookingSteps';
import BookingHorsePicker from './BookingHorsePicker';
import BookingServices from './BookingServices';
import BookingClearance, { missingClearance, type ClearanceFiles } from './BookingClearance';
import './booking-estimate.css';
import { horseLocationPrompt, submitOrder } from './horse-location';
import BookingContacts, { contactAddress, type BookingContact } from './BookingContacts';
import {
  ONGOING_PICKUP_SLOT_WARNING,
  PICKUP_SLOT_LABEL,
  PICKUP_TIMEZONE_NOTE,
  evaluateBookingSchedule,
  usePickupClock,
} from '../orders/pickup-schedule.ui';

type StoredFile={id:string;kind:'PHOTO'|'DOCUMENT';slot:string;original_name:string};
type ProfileDocument={id:string;document_type_id:string;status:string;invalid_reason:string|null;expiry_date:string|null;order_id:string;order_code:string;order_status:string;attachment_id:string|null};
export type Profile={activeOrderId?:string|null;activeOrderCode?:string|null;id?:string;revision?:number;name:string;passportNo:string;breed:string;birthDate:string;sex:string;coatColor:string;microchip:string;weightKg:number|null;heightCm:number|null;ownerName:string;feed:string;note:string;documentNote:string;files:StoredFile[];documents:ProfileDocument[];lastDelivery?:HorseDelivery|null};
type Contact=BookingContact;
type Booking=Omit<EstimateInput,'horseCount'|'international'>&{sender:Contact;recipient:Contact;pickupTime:string;documentLanguage:string;paymentMethod:'BANK'|'WALLET'|'CARD';termsAccepted:boolean};
type TripDraft={booking:Booking;date:string;notes:string;selected:string[]};
const emptyProfile:Profile={name:'',passportNo:'',breed:'',birthDate:'',sex:'',coatColor:'',microchip:'',weightKg:null,heightCm:null,ownerName:'',feed:'',note:'',documentNote:'',files:[],documents:[]};
const emptyContact:Contact={name:'',phone:'',address:'',city:'',ward:'',identityNumber:'',country:'VN'};
const initialTrip:TripDraft={date:'',notes:'',selected:[],booking:{sender:{...emptyContact},recipient:{...emptyContact},pickupTime:'08:00 – 10:00',vehicleClass:'LIGHT',vehicleCapacity:2,distanceKm:0,durationDays:1,insurance:'NONE',feed:'STANDARD',extraStall:false,water:'EVERY_2_HOURS',waterRounds:0,documentLanguage:'',paymentMethod:'BANK',termsAccepted:false}};
const money=(n:number)=>n.toLocaleString('vi-VN')+' đ';
import {vehicleLabel,vehicleOptions} from '../../lib/vehicle-labels';
const countries=[['VN','Việt Nam'],['CN','Trung Quốc'],['KH','Campuchia']];
function Field({label,children}:{label:string;children:ReactNode}){return <ValidatedField className="cj-field" label={label}>{children}</ValidatedField>;}
function Heading({title,subtitle,children}:{title:string;subtitle?:string;children?:ReactNode}){return <div className="customer-heading"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{children}</div>;}
export function RouteDrawing({from,to}:{from:string;to:string}){return <div className="cj-map" aria-label={`Sơ đồ tuyến ${from} đến ${to}`}><svg viewBox="0 0 300 120" aria-hidden="true"><path d="M-10 48L65 5 126 35 200-5 310 33V130H-10Z" fill="#dcece4"/><path d="M250-10C185 20 280 50 230 90S220 120 240 140" fill="none" stroke="#c4dde4" strokeWidth="24"/><path d="M0 25H300M0 55H300M0 90H300M40 0L55 120M100 0L115 120M165 0L180 120M280 0L295 120" fill="none" stroke="#fff" strokeWidth="4"/><path d="M55 78C105 78 130 30 175 40S235 72 252 37" fill="none" stroke="#deb447" strokeWidth="4" strokeDasharray="7 5"/><circle cx="55" cy="78" r="9" fill="#164f57" stroke="white" strokeWidth="4"/><circle cx="252" cy="37" r="9" fill="#e4ad2b" stroke="white" strokeWidth="4"/></svg><span>{from||'Điểm đón'} <b>→</b> {to||'Điểm đến'}</span></div>;}
export default function CustomerJourney({view,orderId,account,go,register,onSaved}:{view:string;orderId?:string;account:{id:string;fullName:string;phone?:string|null;address?:string|null};go:(view:string,id?:string)=>Promise<void>;register:(fn:(()=>Promise<boolean>)|null)=>void;onSaved:()=>void}){
 const {message,modal}=useFeedback();
 const [profiles,setProfiles]=useState<Profile[]>([]),[types,setTypes]=useState<{id:string;name:string;description:string}[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [dirty,setDirty]=useState(false);
 const [bookingStep,setBookingStep]=useState(0);
 const [restored]=useState(()=>{try{return readBookingDraft(localStorage,String(account.id));}catch{return null;}});
 const [restoreNotice,setRestoreNotice]=useState(!!restored),[draftStorageError,setDraftStorageError]=useState(false);
 const [draft,setDraft]=useState<TripDraft>(()=>restored ? restored.draft as TripDraft : {...initialTrip,booking:{...initialTrip.booking,sender:{...emptyContact},recipient:{...emptyContact}}});
 const [storedEstimate,setEstimate]=useState<PriceEstimate|null>(null),[estimateError,setEstimateError]=useState(''),[international,setInternational]=useState(()=>!!restored&&restored.draft.booking.sender.country!==restored.draft.booking.recipient.country),[savedId,setSavedId]=useState<string|undefined>(restored?.savedId),[requestId,setRequestId]=useState(()=>restored?.requestId??crypto.randomUUID());
 const [preview,setPreview]=useState<{file:Blob;name:string}|null>(null),[terms,setTerms]=useState(false);
 const [clearanceFiles,setClearanceFiles]=useState<ClearanceFiles>({}); const [scheduleServerError,setScheduleServerError]=useState('');
 const now=usePickupClock();
 const formRef=useRef<HTMLFormElement>(null),dirtyRef=useRef(false);
 dirtyRef.current=dirty;
 const report=(e:unknown)=>{
  const fields=isAxiosError(e)?(e.response?.data?.fields as Record<string,string>|undefined):undefined;
  const fieldMsg=fields?.['booking.pickupTime']||fields?.desiredDepartureDate;
  if(fieldMsg){
   setScheduleServerError(fieldMsg);
   void message.error(fieldMsg);
   setBookingStep(fields?.desiredDepartureDate?0:1);
   if(view!=='booking')void go('booking');
   return;
  }
  void message.error(isAxiosError(e)?String(e.response?.data?.message||'Không kết nối được máy chủ. Nội dung nhập vẫn được giữ lại.'):'Không thực hiện được thao tác.');
 };
 const reload=useCallback(async()=>{try{const [p,t]=await Promise.all([api.get<Profile[]>('/customer/profiles'),api.get('/customer/document-types')]);setProfiles(p.data.map(x=>({...emptyProfile,...x})));setTypes(t.data);setError('');}catch{setError('Không tải được hồ sơ ngựa. Vui lòng thử lại.');}finally{setLoading(false);}},[]);
 useEffect(()=>{void reload();},[reload]);
 useEffect(()=>{if(view==='orders'&&orderId)return;const check=()=>!dirtyRef.current?Promise.resolve(true):new Promise<boolean>(resolve=>modal.confirm({title:'Bạn có thay đổi chưa lưu',content:'Rời trang sẽ bỏ nội dung đang sửa. Bạn muốn tiếp tục?',okText:'Rời trang',cancelText:'Ở lại',onOk:()=>{setDirty(false);resolve(true);},onCancel:()=>resolve(false)}));register(check);const unload=(e:BeforeUnloadEvent)=>{if(dirtyRef.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',unload);return()=>{register(null);window.removeEventListener('beforeunload',unload);};},[modal,register,view,orderId]);
 const b=draft.booking,selected=profiles.filter(p=>draft.selected.includes(p.id!));
 /** Ảnh ngựa dùng để nhận dạng khi đón và giao, nên hồ sơ cũ thiếu ảnh phải bổ sung trước khi đặt. */
 const withoutPhoto=selected.filter(p=>!p.files.some(f=>f.kind==='PHOTO')).map(p=>p.name).join(', '),photoWarning=`Tải ít nhất một ảnh cho ngựa ${withoutPhoto} trong Hồ sơ ngựa trước khi đặt chuyến.`;
 /** Điểm đón khác nơi giao gần nhất thì khách xác nhận một lần cho mỗi bộ ngựa và điểm đón. */
 const origin={address:contactAddress(b.sender),country:b.sender.country};
 const moved=selected.filter(p=>p.lastDelivery&&!samePlace(p.lastDelivery,origin)),movedKey=JSON.stringify([origin,moved.map(p=>p.id)]);
 const [confirmedMove,setConfirmedMove]=useState('');
 async function confirmLocation(){
  if(!moved.length||confirmedMove===movedKey)return true;
  if(!await modal.confirm(horseLocationPrompt(moved,origin.address)))return false;
  setConfirmedMove(movedKey);return true;
 }
 // F-13: chuyến quốc tế có thêm bước 2 "Giấy tờ thông quan", nên bước dịch vụ lùi thành 3.
 const SERVICES=international?3:2;
 const missingDocs=international?missingClearance(b.sender.country,b.recipient.country,clearanceFiles):[]; const schedule=evaluateBookingSchedule(draft.date,b.pickupTime,now);
 const scheduleFieldError=scheduleServerError||(draft.date?schedule.validationError:null);
 const route=useRouteDistance(b.sender,b.recipient);
 const [estimatedKey,setEstimatedKey]=useState('');
 useEffect(()=>{if(route.result)setDraft(d=>({...d,booking:{...d.booking,distanceKm:route.result!.distanceKm,durationDays:estimateDurationDays(route.result!.distanceKm)}}));},[route.result]);
 const input:EstimateInput={distanceKm:route.result?.distanceKm||0,durationDays:estimateDurationDays(route.result?.distanceKm||0),vehicleClass:b.vehicleClass,vehicleCapacity:b.vehicleCapacity,horseCount:Math.max(1,selected.length),insurance:b.insurance,feed:b.feed,extraStall:b.extraStall,water:b.water,waterRounds:b.waterRounds,international};
 const estimateKey=JSON.stringify(input);
 const estimate=route.result&&estimatedKey===estimateKey?storedEstimate:null;
 useEffect(()=>{let alive=true;setEstimate(null);setEstimateError('');if(!route.result)return;const timer=window.setTimeout(()=>{void api.post<PriceEstimate>('/pricing/estimate',JSON.parse(estimateKey)).then(r=>{if(alive){setEstimate(r.data);setEstimatedKey(estimateKey);setEstimateError('');}}).catch(e=>{if(alive)setEstimateError(isAxiosError(e)?String(e.response?.data?.message||'Chưa tải được bảng giá.'):'Chưa tính được giá.');});},250);return()=>{alive=false;window.clearTimeout(timer);};},[estimateKey,route.result]);
 function setBooking(patch:Partial<Booking>){setDraft(d=>({...d,booking:{...d.booking,...patch}}));}
 function changeRoute(from:string,to:string){
  if(!((from==='VN'&&['CN','KH'].includes(to))||(to==='VN'&&['CN','KH'].includes(from))))return;
  setBooking({sender:{...b.sender,country:from,...(b.sender.country!==from?{city:'',ward:''}:{})},recipient:{...b.recipient,country:to,...(b.recipient.country!==to?{city:'',ward:''}:{})}});
 }
 function changeTripType(next:boolean){
  if(next===international)return;
  setInternational(next);
  const recipientCountry=next?'CN':'VN';
  setBooking({sender:{...b.sender,country:'VN',...(b.sender.country!=='VN'?{city:'',ward:''}:{})},recipient:{...b.recipient,country:recipientCountry,...(b.recipient.country!==recipientCountry?{city:'',ward:''}:{})}});
 }
 function setTrip(patch:Partial<TripDraft>){setDraft(d=>({...d,...patch}));}
 useEffect(()=>{
  for(const el of Array.from(formRef.current?.elements??[])){
   if('setCustomValidity' in el&&(el as HTMLInputElement).validity.customError){(el as HTMLInputElement).setCustomValidity('');el.removeAttribute('aria-invalid');}
  }
 },[draft.date,b.sender,b.recipient]);
 // Save per account. Invalid/expired snapshots are ignored; no credentials are stored.
 useEffect(()=>{
  const meaningful=!!(draft.date||draft.notes||draft.selected.length||draft.booking.sender.name||draft.booking.recipient.name);
  try {if(meaningful)localStorage.setItem(bookingDraftKey(String(account.id)),JSON.stringify({savedAt:Date.now(),draft,requestId,savedId}));else localStorage.removeItem(bookingDraftKey(String(account.id)));setDraftStorageError(false);}
  catch{setDraftStorageError(true);}
 },[account.id,draft,requestId,savedId]);
 const resetBooking=useCallback(()=>{
  setDirty(false);dirtyRef.current=false;
  setDraft({...initialTrip,booking:{...initialTrip.booking,sender:{...emptyContact},recipient:{...emptyContact}}});
  setRestoreNotice(false);setBookingStep(0);setInternational(false);setSavedId(undefined);setRequestId(crypto.randomUUID());setTerms(false);setClearanceFiles({});setScheduleServerError('');
 },[account.fullName,account.phone,account.address]);

 async function cancelBooking(){
  if(busy)return;
  if(!await modal.confirm({title:'Bỏ bản nháp đặt chuyến?',content:'Thông tin của yêu cầu đang đặt sẽ bị bỏ. Các hồ sơ ngựa đã lưu vẫn được giữ lại.',okText:'Bỏ bản nháp',cancelText:'Tiếp tục đặt'}))return;
  setBusy(true);
  try{if(savedId)await api.delete('/orders/'+savedId);resetBooking();await go('booking');void message.success('Đã bỏ bản nháp đặt chuyến.');}
  catch(e){report(e);}finally{setBusy(false);}
 }
 async function showFile(path:string,name:string){try{const r=await api.get(path,{responseType:'blob'});setPreview({file:r.data,name});}catch(e){void message.error(await fileErrorMessage(e));}}
 async function continueBooking(){
  if(!formRef.current?.checkValidity()){setBookingStep(0);requestAnimationFrame(()=>formRef.current?.reportValidity());return;}
  const fresh=evaluateBookingSchedule(draft.date,b.pickupTime,new Date());
  if(fresh.validationError){void message.warning(fresh.validationError);setBookingStep(fresh.allExpiredToday||!draft.date||draft.date<fresh.todayVn?0:1);return;}
  if(international&&b.sender.country===b.recipient.country){void message.warning('Chọn hai quốc gia khác nhau cho chuyến quốc tế.');return;}
  if(!selected.length){void message.warning('Chọn ít nhất một ngựa từ hồ sơ.');return;}
  if(selected.some(p=>!p.passportNo)){void message.warning('Bổ sung số hộ chiếu cho ngựa trước khi đặt chuyến.');return;}if(withoutPhoto){void message.warning(photoWarning);return;}if(missingDocs.length){setBookingStep(2);void message.warning('Tải lên đủ giấy tờ thông quan: '+missingDocs.map(d=>d.label).join(', ')+'.');return;}if(!estimate){void message.warning(estimateError||'Đang tính giá, vui lòng chờ.');return;}
  setDirty(false);dirtyRef.current=false;await go('confirm');
 }
 async function submit(){
  const fresh=evaluateBookingSchedule(draft.date,b.pickupTime,new Date());
  if(fresh.validationError){void message.warning(fresh.validationError);setBookingStep(fresh.allExpiredToday||!draft.date||draft.date<fresh.todayVn?0:1);await go('booking');return;}
  if(!route.result||!estimate){void message.warning('Cần tính được quãng đường và chi phí trước khi gửi đơn.');return;}
  if(!b.termsAccepted){void message.warning('Bạn cần đồng ý điều khoản vận chuyển.');return;}if(!selected.length||!draft.date||missingDocs.length){await go('booking');return;}
  setBusy(true);setScheduleServerError('');
  try{const horses=selected.map(p=>({profileId:p.id,name:p.name,passportNo:p.passportNo,breed:p.breed,birthDate:p.birthDate||undefined,sex:p.sex||undefined,coatColor:p.coatColor,note:p.note}));const payload={requestId,originAddress:contactAddress(b.sender),originCountry:b.sender.country,destinationAddress:contactAddress(b.recipient),destinationCountry:b.recipient.country,desiredDepartureDate:draft.date,specialRequirements:draft.notes,booking:{...b,pickupTime:fresh.normalizedSlot??b.pickupTime,distanceKm:route.result.distanceKm,durationDays:estimateDurationDays(route.result.distanceKm)},horses};const r=await(savedId?api.put('/orders/'+savedId,payload):api.post('/orders',payload));const id=String(r.data.id);setSavedId(id);for(const need of requiredClearance(b.sender.country,b.recipient.country)){const file=clearanceFiles[need.kind];if(!file)continue;const form=new FormData();form.append('file',file);await api.post(`/clearance/orders/${id}/${need.kind}`,form);}if(!await submitOrder(id,modal.confirm,moved.length>0&&confirmedMove===movedKey)){setBookingStep(0);await go('booking');return;}setDirty(false);dirtyRef.current=false;resetBooking();onSaved();void message.success('Đã gửi đơn. Quản lý sẽ kiểm tra và gửi báo giá chính thức.');await go('orders');}catch(e){report(e);}finally{setBusy(false);}
 }
 if(!['horses','booking','confirm'].includes(view))return null;
 return <Spin spinning={loading||busy}><div className="cj">{error&&<Alert type="error" showIcon title={error} action={<Button onClick={()=>void reload()}>Thử lại</Button>}/>} {preview&&<DocumentPreview file={preview.file} name={preview.name} onClose={()=>setPreview(null)}/>}
 {(view==='booking'||view==='confirm')&&<Alert type={draftStorageError?'warning':'info'} showIcon title={draftStorageError?'Trình duyệt chưa lưu được bản nháp':restoreNotice?'Đã khôi phục bản nháp của bạn':'Bản nháp được lưu trên trình duyệt này trong 24 giờ'} description={draftStorageError?'Giữ trang này mở để tránh mất nội dung đang nhập.':'Chỉ tài khoản này sử dụng bản nháp. Kiểm tra lại thông tin và giá trước khi gửi.'} action={restoreNotice?<Button onClick={()=>modal.confirm({title:'Bỏ bản nháp đã khôi phục?',content:'Thông tin đang đặt sẽ được xóa khỏi bản nháp trên trình duyệt.',okText:'Bỏ bản nháp',cancelText:'Giữ lại',onOk:()=>{resetBooking();void go('booking');}})}>Bỏ bản nháp</Button>:undefined}/>}
 {view==='horses'&&<HorseProfiles profiles={profiles} types={types} ownerName={account.fullName} reload={reload} onDirty={setDirty} showFile={showFile} preview={file=>setPreview({file,name:file.name})}/>}
 {(view==='booking'||(view==='confirm'&&selected.length>0))&&<BookingSteps withClearance={international} current={view==='confirm'?SERVICES+1:bookingStep} onBack={step=>{setBookingStep(step);if(view!=='booking')void go('booking');}}/>}
 {view==='booking'&&<form onInvalidCapture={localizeInvalid} onInputCapture={clearValidation} ref={formRef} className="customer-card cj-sheet customer-booking-form" onSubmit={e=>{e.preventDefault();const fresh=evaluateBookingSchedule(draft.date,b.pickupTime,new Date());if(bookingStep===0){if(!draft.date||draft.date<fresh.todayVn){void message.warning(fresh.validationError||'Vui lòng chọn ngày đón mong muốn hợp lệ.');return;}if(fresh.allExpiredToday){void message.warning(fresh.validationError!);return;}setBookingStep(1);window.scrollTo(0,0);}else if(bookingStep===1){if(fresh.validationError){void message.warning(fresh.validationError);return;}if(!selected.length){void message.warning('Chọn ít nhất một ngựa từ hồ sơ.');return;}if(selected.some(p=>!p.passportNo)){void message.warning('Bổ sung số hộ chiếu cho ngựa trước khi đặt chuyến.');return;}if(withoutPhoto){void message.warning(photoWarning);return;}void confirmLocation().then(ok=>{setBookingStep(ok?2:0);window.scrollTo(0,0);});}else if(bookingStep<SERVICES){if(missingDocs.length){void message.warning('Tải lên đủ giấy tờ thông quan: '+missingDocs.map(d=>d.label).join(', ')+'.');return;}setBookingStep(SERVICES);window.scrollTo(0,0);}else void continueBooking();}}><Heading title="Thông tin chuyến" subtitle={bookingStep===0?'Nhập hành trình, thông tin người gửi và người nhận.':bookingStep===1?'Chọn ngựa và hạng xe cho chuyến đi.':bookingStep<SERVICES?'Nộp giấy tờ để qua cửa khẩu và thông quan.':'Chọn dịch vụ, bảo hiểm và kiểm tra chi phí dự kiến.'}><div className="bc-trip-type" role="group" aria-label="Loại chuyến" hidden={bookingStep!==0}>{([false,true] as const).map(value=><button type="button" key={String(value)} aria-label={value?"Quốc tế":"Trong nước"} aria-pressed={international===value} className={international===value?"active":""} onClick={()=>changeTripType(value)}><span className="bc-type-icon" aria-hidden="true">{value?<GlobalIcon/>:<EnvironmentIcon/>}</span><span className="bc-type-copy"><strong>{value?"Quốc tế":"Trong nước"}</strong><small>{value?"Việt Nam ↔ Trung Quốc, Campuchia":"Việt Nam → Việt Nam"}</small></span></button>)}</div></Heading><div className="booking-step bc-shell" hidden={bookingStep!==0}><BookingContacts date={draft.date} now={now} onDate={date=>{setScheduleServerError('');setTrip({date});}} sender={b.sender} recipient={b.recipient} onContact={(key,patch)=>setBooking({[key]:{...b[key],...patch}})} account={account} international={international} countries={countries} onRoute={changeRoute}/>{draft.date&&schedule.allExpiredToday&&<Alert style={{marginTop:12}} type="warning" showIcon title={schedule.validationError!}/>}<div className="bc-step-footer hr-action-group"><Button danger disabled={busy} onClick={()=>void cancelBooking()}>Bỏ bản nháp</Button><Button htmlType="submit" type="primary">Tiếp tục: Chọn ngựa →</Button></div></div><div className="booking-step" hidden={bookingStep===0}><div className="bc-summary">Ngày đón mong muốn: {draft.date.split('-').reverse().join('/')} · {b.sender.city} → {b.recipient.city} <Button type="link" onClick={()=>setBookingStep(0)}>Sửa hành trình</Button></div><div className="cj-booking-grid" style={bookingStep!==SERVICES?{gridTemplateColumns:"1fr"}:undefined}><section className="cj-panel" hidden={bookingStep!==1}><h3>Thông tin chuyến</h3><div className="cj-grid two"><Field label={`${PICKUP_SLOT_LABEL} (${PICKUP_TIMEZONE_NOTE})`}><select aria-label={PICKUP_SLOT_LABEL} aria-invalid={Boolean(scheduleFieldError)} value={b.pickupTime} onChange={e=>{setScheduleServerError('');setBooking({pickupTime:e.target.value});}}>{schedule.slots.map(item=><option key={item.slot.value} value={item.slot.value} disabled={!item.selectable}>{item.slot.value}{!item.selectable?' (Đã kết thúc)':''}</option>)}</select>{schedule.showOngoingWarning&&<Alert style={{marginTop:8}} type="info" showIcon role="status" title={ONGOING_PICKUP_SLOT_WARNING}/>}{scheduleFieldError&&<Alert style={{marginTop:8}} type="warning" showIcon role="alert" title={scheduleFieldError}/>}</Field><Field label="Hạng xe"><select value={b.vehicleCapacity??vehicleOptions.find(v=>v.vehicleClass===b.vehicleClass&&v.capacity!==4)?.capacity} onChange={e=>{const option=vehicleOptions.find(v=>v.capacity===Number(e.target.value))!;setBooking({vehicleClass:option.vehicleClass,vehicleCapacity:option.capacity});}}>{vehicleOptions.map(v=><option key={v.capacity} value={v.capacity}>{v.label}</option>)}</select></Field></div><BookingHorsePicker profiles={profiles} types={types} selected={draft.selected} onChange={selected=>setTrip({selected})} onAdd={()=>void go("horses")} showFile={showFile}/><div className="bc-step-footer hr-action-group"><Button danger disabled={busy} onClick={()=>void cancelBooking()}>Bỏ bản nháp</Button><Button onClick={()=>setBookingStep(0)}>← Chuyến đi</Button><Button type="primary" htmlType="submit">{international?'Tiếp tục: Giấy tờ thông quan →':'Tiếp tục: Dịch vụ & bảo hiểm →'}</Button></div></section>{international&&<section className="cj-panel" hidden={bookingStep!==2}><BookingClearance origin={b.sender.country} destination={b.recipient.country} files={clearanceFiles} onChange={files=>{setClearanceFiles(files);setDirty(true);}} onReject={text=>void message.warning(text)}/><div className="bc-step-footer"><Button danger disabled={busy} onClick={()=>void cancelBooking()}>Hủy chuyến đang đặt</Button><Button onClick={()=>setBookingStep(1)}>← Chọn ngựa</Button><Button type="primary" htmlType="submit">Tiếp tục: Dịch vụ & bảo hiểm →</Button></div></section>}<section className="cj-panel" hidden={bookingStep!==SERVICES}><BookingServices value={b} onChange={setBooking} horses={selected}/><Field label="Yêu cầu thêm cho ngựa"><textarea rows={3} maxLength={5000} value={draft.notes} onChange={e=>setTrip({notes:e.target.value})} placeholder="Thói quen, chế độ ăn, lưu ý trong hành trình…"/></Field><div className="bs-back-action"><Button onClick={()=>setBookingStep(SERVICES-1)}>{international?'← Giấy tờ thông quan':'← Chọn ngựa'}</Button></div></section><aside className="cj-panel cj-estimate" hidden={bookingStep!==SERVICES}><header className="be-heading"><h3>Tóm tắt & ước tính</h3><span>Chi phí dự kiến</span></header><div className="be-route"><div><i aria-hidden="true"/><span><small>Điểm đón</small><strong>{b.sender.city||"Chưa chọn điểm đón"}</strong></span></div><div><i aria-hidden="true"/><span><small>Điểm giao</small><strong>{b.recipient.city||"Chưa chọn điểm giao"}</strong></span></div></div><div className="be-trip-meta"><span>{draft.date?draft.date.split("-").reverse().join("/"):"Chưa chọn ngày"}</span><span>{selected.length} ngựa · {vehicleLabel(b)}</span></div><div className="be-distance" aria-live="polite"><span>Quãng đường dự kiến</span><strong>{route.result?'Khoảng '+route.result.distanceKm.toLocaleString('vi-VN')+' km':route.loading?'Đang tìm tuyến đường…':route.complete?'Chưa tính được':'Chọn đủ điểm đón và điểm giao'}</strong>{route.error&&<><small>{route.error}</small><Button type="link" onClick={route.retry}>Thử lại</Button></>}{route.result&&<small>Đường bộ giữa {route.result.precision==='ward'?'khu vực xã/phường':'khu vực tỉnh/thành'}. Địa chỉ trại và tuyến thực tế có thể làm thay đổi quãng đường.</small>}<small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · OSRM</small></div>{estimate?<><dl>{customerQuoteItems(estimate.items).items.map(i=><div key={i.code}><dt>{i.label}</dt><dd>{money(i.amount)}</dd></div>)}</dl><div className="cj-total"><span>Tổng ước tính</span><strong>{money(estimate.total)}</strong></div><p className="cj-muted">Giá tạm tính theo quãng đường ước lượng. Phí cầu đường và giá chính thức được chốt sau khi có lộ trình và xe. Báo giá có hiệu lực {estimate.quoteValidityHours} giờ.</p></>:<Alert type={estimateError?"warning":"info"} showIcon title={estimateError||(!route.result?'Chi phí sẽ được tính khi có quãng đường dự kiến.':'Đang tính giá…')}/>}<Button htmlType="submit" block type="primary" disabled={!estimate} className="be-continue">Tiếp tục: Xác nhận & gửi →</Button><Button block danger disabled={busy} onClick={()=>void cancelBooking()}>Bỏ bản nháp</Button></aside></div></div></form>}
 {view==='confirm'&&<section className="customer-card cj-sheet"><Heading title="Xác nhận đơn hàng" subtitle={savedId?'Đơn nháp đã lưu · #'+savedId:'Kiểm tra thông tin chuyến trước khi gửi'}><span className="customer-status status-draft">Bản nháp</span></Heading>{!selected.length?<Empty description="Bạn chưa chọn chuyến vận chuyển"><Button className="customer-gold" onClick={()=>void go('booking')}>Đặt chuyến →</Button></Empty>:<><Alert className="cj-info" type="info" showIcon title="Sau khi gửi, quản lý sẽ duyệt đơn và báo giá chính thức. Bạn chỉ đặt cọc khi đã nhận báo giá."/><div className="cj-grid two">{([['sender','Người gửi'],['recipient','Người nhận']] as const).map(([key,label])=><section className="cj-panel" key={key}><h3><EnvironmentIcon/> {label}</h3><dl>{[['Họ và tên',b[key].name],['Điện thoại',b[key].phone],['Địa chỉ',contactAddress(b[key])],['CCCD / MST / Hộ chiếu',b[key].identityNumber],['Quốc gia',countries.find(c=>c[0]===b[key].country)?.[1]||b[key].country]].map(([l,v])=><div key={l}><dt>{l}</dt><dd>{v||'—'}</dd></div>)}</dl></section>)}</div>{international&&<><h3>Giấy tờ thông quan</h3><div className="customer-table"><table><thead><tr><th>Giấy tờ</th><th>File</th></tr></thead><tbody>{requiredClearance(b.sender.country,b.recipient.country).map(need=><tr key={need.kind}><td>{need.label}</td><td>{clearanceFiles[need.kind]?.name||<span className="customer-status">Chưa tải lên</span>}</td></tr>)}</tbody></table></div></>}<h3>Ngựa trong chuyến</h3><div className="customer-table cj-horse-table"><table><thead><tr>{['Tên ngựa','Giống','Microchip','Giấy tờ'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{selected.map(p=><tr key={p.id}><td><b>{p.name}</b></td><td>{p.breed||'—'}</td><td>{p.microchip||'—'}</td><td><span className="customer-status">{p.files.some(f=>f.kind==='DOCUMENT')?'Đã tải hồ sơ':'Chờ bổ sung'}</span></td></tr>)}</tbody></table></div><div className="cj-grid two cj-review-summary"><section className="cj-panel"><h3>Lịch & dịch vụ</h3><dl><div><dt>Ngày & {PICKUP_SLOT_LABEL.toLowerCase()}</dt><dd>{draft.date.split('-').reverse().join('/')} · {b.pickupTime} ({PICKUP_TIMEZONE_NOTE})</dd></div><div><dt>Thời gian dự kiến</dt><dd>{b.durationDays} ngày</dd></div><div><dt>Hạng xe</dt><dd>{vehicleLabel(b)}</dd></div><div><dt>Dịch vụ</dt><dd>{[b.insurance!=='NONE'&&'Bảo hiểm',b.feed!=='STANDARD'&&(b.feed==='SPORT'?'Thức ăn thể thao':'Thức ăn nâng cao'),b.extraStall&&'Khoang đơn mở rộng',b.waterRounds>0&&'Cữ nước'].filter(Boolean).join(', ')||'Tiêu chuẩn'}</dd></div></dl>{schedule.showOngoingWarning&&<Alert style={{marginTop:10}} type="info" showIcon role="status" title={ONGOING_PICKUP_SLOT_WARNING}/>}{scheduleFieldError&&<Alert style={{marginTop:10}} type="warning" showIcon role="alert" title={scheduleFieldError}/>}</section><section className="cj-panel cj-cost"><h3>Chi phí dự kiến</h3>{estimate?<><dl>{customerQuoteItems(estimate.items).items.map(i=><div key={i.code}><dt>{i.label}</dt><dd>{money(i.amount)}</dd></div>)}</dl><div className="cj-total"><span>Tổng ước tính</span><strong>{money(estimate.total)}</strong></div><p>Đặt cọc {estimate.depositPercent}% sau khi duyệt <b>{money(estimate.deposit)}</b></p><p className="cj-muted">Giá tạm tính theo quãng đường ước lượng. Phí cầu đường và giá chính thức được chốt sau khi có lộ trình và xe.</p></>:<p>{estimateError||'Đang tính giá…'}</p>}</section></div><h3>Phương thức đặt cọc</h3><div className="cj-payments">{([['BANK',<BankIcon/>,'Chuyển khoản','Thanh toán theo hướng dẫn trong báo giá'],['WALLET',<WalletIcon/>,'Ví điện tử','Yêu cầu phương thức ví điện tử'],['CARD',<CreditCardIcon/>,'Thẻ quốc tế','Yêu cầu phương thức thanh toán thẻ']] as const).map(([value,icon,label,hint])=><label className={b.paymentMethod===value?'selected':''} key={value}><input type="radio" name="payment" checked={b.paymentMethod===value} onChange={()=>setBooking({paymentMethod:value})}/>{icon}<div><b>{label}</b><small>{hint}</small></div></label>)}</div><p className="cj-muted">Đây là lựa chọn dự kiến; phương thức khả dụng sẽ được xác nhận trong báo giá.</p><label className="cj-consent"><input type="checkbox" checked={b.termsAccepted} onChange={e=>setBooking({termsAccepted:e.target.checked})}/><span>Tôi đã đọc và đồng ý <button onClick={()=>setTerms(true)}>điều khoản vận chuyển động vật sống</button>.</span></label><div className="cj-actions hr-action-group"><Button danger disabled={busy} onClick={()=>void cancelBooking()}>Bỏ bản nháp</Button><Button onClick={()=>{setDirty(false);dirtyRef.current=false;void go('booking');}}>← Sửa thông tin chuyến</Button><Button className="customer-gold" disabled={!b.termsAccepted||!estimate} onClick={()=>void submit()}>Gửi đơn chờ duyệt</Button></div></>}</section>}
 <Modal open={terms} title="Điều kiện gửi yêu cầu vận chuyển" footer={<Button onClick={()=>setTerms(false)}>Đã đọc</Button>} onCancel={()=>setTerms(false)}><p>Bạn xác nhận thông tin người gửi, người nhận, ngựa và giấy tờ cung cấp là chính xác. Đơn gửi đi là yêu cầu vận chuyển, chưa phải xác nhận chuyến.</p><p>Quản lý sẽ kiểm tra lịch trình, điều kiện kiểm dịch và báo giá. Phí, mức đặt cọc và phương thức thanh toán thực hiện theo báo giá chính thức được hai bên xác nhận.</p><p>Vui lòng khai báo tình trạng sức khỏe và yêu cầu chăm sóc đặc biệt trước chuyến đi.</p></Modal>
 </div></Spin>;
}
