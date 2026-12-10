import { fileErrorMessage } from '../../lib/file-error';
import { DateInput } from '../../components/DateInput';
import {useFeedback} from '../../components/useFeedback';
import { useEffect, useState, useRef } from 'react';
import { Alert, Button, Input, Modal } from '../../components/ui';
import { api } from '../../lib/axios';
import DocumentPreview from '../documents/DocumentPreview';
import OrderCustomsCard from '../orders/OrderCustomsCard';
import OrderClearancePanel from '../documents/OrderClearancePanel';
import { DossierCard } from '../documents/DocumentsWorkspace';
import { horseAge,assessmentLabels,displayDate,documentLabels,Icon,type SpecialistDetail,type SpecialistDocument,type Horse } from './types';

function HorsePhoto({horse,orderId}:{horse:Horse;orderId:string}){
 const [url,setUrl]=useState('');
 useEffect(()=>{let active=true,object='';setUrl('');if(horse.photo_id)void api.get(`/specialist/orders/${orderId}/photos/${horse.photo_id}`,{responseType:'blob'}).then(r=>{if(active){object=URL.createObjectURL(r.data);setUrl(object);}}).catch(()=>{});return()=>{active=false;if(object)URL.revokeObjectURL(object);};},[orderId,horse.photo_id]);
 return <div className="sp-horse-photo">{url?<img className="sp-horse-image" src={url} alt={horse.name}/>:<><Icon file="6eb82"/><span>{horse.name}</span></>}</div>;
}
function DocumentThumbnail({orderId,attachmentId,name}:{orderId:string;attachmentId?:string;name:string}){
 const [url,setUrl]=useState('');
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();let object='';let active=true;
  setUrl('');setFailed(false);
  if(attachmentId)void api.get<Blob>(`/documents/orders/${orderId}/files/${attachmentId}`,{responseType:'blob',signal:controller.signal}).then(({data})=>{
   if(!active)return;
   if(data.type.startsWith('image/')){object=URL.createObjectURL(data);setUrl(object);}else setFailed(true);
  }).catch(()=>{if(active)setFailed(true);});
  return()=>{active=false;controller.abort();if(object)URL.revokeObjectURL(object);};
 },[orderId,attachmentId]);
 return url&&!failed?<img src={url} alt={'Ảnh thu nhỏ '+name} onError={()=>setFailed(true)}/>:<span className="sp-doc-thumbnail-fallback">{!attachmentId?'Chưa có tệp':!failed?'Đang tải…':/\.pdf$/i.test(name)?'PDF':'Không tải được ảnh xem trước'}</span>;
}
export default function SpecialistReview({detail,onReload,onDirty}:{detail:SpecialistDetail;onReload:()=>Promise<void>;onDirty:(dirty:boolean)=>void}){
 const {message,modal}=useFeedback();const [horseId,setHorseId]=useState(String(detail.horses[0]?.id||''));
 const [note,setNote]=useState(detail.assessment?.note||''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false);
 const previousAssessment=useRef(detail.assessment?.status);
 useEffect(()=>{if(previousAssessment.current==='NEED_INFO'&&detail.assessment?.status==='IN_REVIEW'){setNote('');setDirty(false);}previousAssessment.current=detail.assessment?.status;},[detail.assessment?.status]);
 const [review,setReview]=useState<{doc:SpecialistDocument;kind:'VALID'|'INVALID'|'REQUEST'}>(),[reason,setReason]=useState(''),[expiry,setExpiry]=useState('');
 const [fileError,setFileError]=useState(''),[lastFile,setLastFile]=useState<{id:string;name:string}|null>(null);
 const [preview,setPreview]=useState<{file:Blob;name:string}|null>(null),[full,setFull]=useState(false);
 useEffect(()=>{onDirty(dirty||busy||!!review);return()=>onDirty(false);},[dirty,busy,review,onDirty]);
 const horse=detail.horses.find(h=>String(h.id)===horseId)||detail.horses[0];
 const docs=detail.documents.filter(d=>String(d.horse_id)===String(horse?.id));
 const reviewed=docs.filter(d=>['VALID','INVALID','EXPIRED'].includes(d.status)).length;
 const concluded=!!detail.assessment&&detail.assessment.status!=='IN_REVIEW';
 const mutable=!!detail.assessment&&!concluded&&['APPROVED','PREPARING','READY'].includes(detail.order.status);
 const report=(e:any)=>{void message.error(e.response?.data?.message||'Không thực hiện được thao tác. Vui lòng thử lại.');};
 async function action(work:()=>Promise<unknown>){if(busy)return false;setBusy(true);try{await work();await onReload();return true;}catch(e){report(e);return false;}finally{setBusy(false);}}
 async function download(id:string,name:string){setLastFile({id,name});setFileError('');setBusy(true);try{const r=await api.get(`/documents/orders/${detail.order.id}/files/${id}`,{responseType:'blob'});setPreview({file:r.data,name});}catch(e){setFileError(await fileErrorMessage(e));}finally{setBusy(false);}}
 function openReview(doc:SpecialistDocument,kind:'VALID'|'INVALID'|'REQUEST'){setReview({doc,kind});setReason(doc.invalid_reason||'');setExpiry(doc.expiry_date?.slice(0,10)||'');}
 async function submitReview(){if(!review)return;const {doc,kind}=review;const ok=await action(()=>kind==='REQUEST'?api.post(`/documents/orders/${detail.order.id}/items/${doc.id}/request`,{reason}):api.post(`/documents/orders/${detail.order.id}/items/${doc.id}/review`,{status:kind,versionId:doc.latest_version_id,...(kind==='INVALID'?{reason}:{}),...(expiry?{expiryDate:expiry}:{})}));if(ok){setReview(undefined);void message.success(kind==='VALID'?'Đã ghi nhận giấy tờ hợp lệ.':'Đã gửi yêu cầu bổ sung đúng giấy tờ cho khách hàng.');}}
 async function conclude(decision:'APPROVED'|'NEED_INFO'|'REJECTED'){
  if(!detail.assessment)return;const accepted=await modal.confirm({title:decision==='APPROVED'?'Duyệt hồ sơ của toàn bộ ngựa?':decision==='NEED_INFO'?'Gửi kết luận cần bổ sung?':'Từ chối hồ sơ?',content:'Kết quả và nhận xét sẽ được gửi cho khách hàng và quản lý.',okText:'Xác nhận',cancelText:'Quay lại'});if(!accepted)return;
  const ok=await action(()=>api.post(`/specialist/orders/${detail.order.id}/conclude`,{decision,note,revision:Number(detail.assessment!.revision)}));if(ok){setDirty(false);void message.success('Đã lưu kết luận và gửi thông báo.');}
 }
 const canApprove=detail.horses.every(h=>detail.documents.some(d=>String(d.horse_id)===String(h.id)))&&detail.documents.length>0&&detail.documents.every(d=>d.status==='VALID'&&(!d.has_expiry||!!d.expiry_date)&&(!d.expiry_date||d.expiry_date.slice(0,10)>=new Date().toISOString().slice(0,10)));
 const canSupplement=detail.documents.some(d=>['NOT_SUBMITTED','INVALID','EXPIRED'].includes(d.status));
 const checklist=<><div className="sp-section-heading"><h3>Giấy tờ ({reviewed}/{docs.length} đã kiểm tra · {docs.filter(d=>d.status==='VALID').length}/{docs.length} hợp lệ)</h3><Button type="link" onClick={()=>setFull(!full)}>{full?'Thu gọn':'Xem toàn màn hình'}</Button></div>{docs.map(doc=>{
   const latest=detail.versions.find(v=>String(v.document_id)===String(doc.id));const locked=detail.dossiers.some(d=>String(d.horse_id)===String(doc.horse_id)&&['SUBMITTED','REVIEWING','APPROVED'].includes(d.status));
   return <article className="sp-document" key={doc.id}><button className="sp-doc-preview" aria-label={'Xem '+doc.document_name} disabled={!latest||busy} onClick={()=>latest&&void download(latest.attachment_id,latest.original_name)}><DocumentThumbnail key={latest?.attachment_id||doc.id} orderId={String(detail.order.id)} attachmentId={latest?.attachment_id} name={latest?.original_name||doc.document_name}/></button><div className="sp-doc-text"><strong>{doc.document_name}</strong><small>{latest?latest.original_name:'Chưa có tệp'}{doc.expiry_date?' · Hết hạn '+displayDate(doc.expiry_date):''}</small>{doc.invalid_reason&&<p>{doc.invalid_reason}</p>}</div><div className="sp-doc-actions">{doc.status!=='SUBMITTED'&&<><span className={'sp-badge '+(doc.status==='VALID'?'green':['INVALID','EXPIRED'].includes(doc.status)?'red':'teal')}>{documentLabels[doc.status]}</span>{mutable&&!locked&&<Button disabled={busy} onClick={()=>openReview(doc,'REQUEST')}>Yêu cầu bổ sung</Button>}</>}{mutable&&!locked&&doc.status==='SUBMITTED'&&<div className="hr-action-group"><Button danger disabled={busy} onClick={()=>openReview(doc,'INVALID')}>Không hợp lệ</Button><Button type="primary" disabled={busy} onClick={()=>openReview(doc,'VALID')}>Hợp lệ</Button></div>}</div></article>;
 })}{!docs.length&&<p>Ngựa chưa có checklist giấy tờ.</p>}</>;
 return <div className="sp-assessment">{fileError&&<Alert type="error" showIcon title={fileError} action={<Button onClick={()=>lastFile&&void download(lastFile.id,lastFile.name)}>Tải lại tệp</Button>}/>}
  <section className="sp-card"><div className="sp-section-heading"><div><h2>{detail.order.order_code} · {detail.customer.full_name}</h2><small>Tiếp nhận lúc {detail.assessment?.accepted_at?new Date(detail.assessment.accepted_at).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'}):'—'} · {detail.order.origin_country===detail.order.destination_country?'Trong nước':'Quốc tế'} · {detail.order.origin_address} → {detail.order.destination_address} · đón {displayDate(detail.order.desired_departure_date)}</small></div><span className={'sp-badge '+(detail.assessment?.status==='APPROVED'?'green':detail.assessment?.status==='REJECTED'?'red':'gold')}>{assessmentLabels[detail.assessment?.status||'IN_REVIEW']}</span></div><div className="sp-contact-grid"><dl><div><dt>Người gửi</dt><dd>{detail.order.booking?.sender?.name||detail.customer.full_name} · {detail.order.booking?.sender?.phone||detail.customer.phone||'Chưa có số điện thoại'}</dd></div><div><dt>Địa chỉ gửi</dt><dd>{detail.order.origin_address}</dd></div></dl><dl><div><dt>Người nhận</dt><dd>{detail.order.booking?.recipient?.name||'Chưa cung cấp'} · {detail.order.booking?.recipient?.phone||'Chưa có số điện thoại'}</dd></div><div><dt>Địa chỉ nhận</dt><dd>{detail.order.destination_address}</dd></div></dl></div></section><OrderCustomsCard className="sp-card order-customs" role="specialist" order={{...detail.order,booking_details:detail.order.booking}} onSaved={()=>void onReload()}/>{detail.order.origin_country!==detail.order.destination_country&&<section className="sp-card"><OrderClearancePanel orderId={String(detail.order.id)} status={detail.order.status} mode="specialist" onChanged={()=>void onReload()}/></section>}
  <section className="sp-card"><div className="sp-section-heading"><h3>Hồ sơ ngựa</h3><div className="sp-tabs sp-horse-tabs">{detail.horses.map(h=><button key={h.id} className={String(h.id)===String(horse?.id)?'active':''} onClick={()=>setHorseId(String(h.id))}>{h.name}</button>)}</div></div>{horse&&<div className="sp-horse"><HorsePhoto horse={horse} orderId={detail.order.id}/><div className="sp-horse-info"><div className="sp-contact-grid"><dl>{[['Giống',horse.breed],['Tuổi · Giới tính',horseAge(horse.birth_date)+' · '+(horse.sex||'Chưa cung cấp')],['Màu lông',horse.coat_color]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Chưa cung cấp'}</dd></div>)}</dl><dl>{[['Microchip',horse.profile.microchip],['Hộ chiếu FEI',horse.passport_no],['Cân nặng',horse.profile.weightKg?horse.profile.weightKg+' kg':null]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'Chưa cung cấp'}</dd></div>)}</dl></div><p className="sp-horse-note"><Icon file="c0b8c"/>Khách ghi chú: {horse.note||horse.profile.note||'Không có ghi chú bổ sung.'}</p></div></div>}</section>
  <section className="sp-card">{!full&&checklist}</section><Modal rootClassName="sp-modal" title="Checklist giấy tờ" open={full} width="95vw" onCancel={()=>setFull(false)} footer={null}>{full&&checklist}</Modal>
  <section className="sp-card"><h3>Kết luận thẩm định</h3>{concluded?<div className="sp-approved-result"><span className={'sp-badge '+(detail.assessment?.status==='APPROVED'?'green':detail.assessment?.status==='REJECTED'?'red':'gold')}>{assessmentLabels[detail.assessment?.status||'']}</span><p>{detail.assessment?.note||'Đã lưu kết luận thẩm định.'}</p>{detail.assessment?.status==='NEED_INFO'&&<small>Đang chờ khách bổ sung giấy tờ. Bạn có thể thẩm định lại sau khi khách gửi hồ sơ mới.</small>}</div>:<><label>Nhận xét gửi khách hàng<Input.TextArea aria-label="Nhận xét gửi khách hàng" value={note} maxLength={2000} rows={3} disabled={!mutable||busy} onChange={e=>{setNote(e.target.value);setDirty(true);}}/></label><div className="sp-conclusion-actions hr-action-group"><Button danger disabled={!mutable||busy||!note.trim()} onClick={()=>void conclude('REJECTED')}>Từ chối hồ sơ</Button><Button disabled={!mutable||busy||!note.trim()||!canSupplement} onClick={()=>void conclude('NEED_INFO')}>Yêu cầu bổ sung</Button><Button className="sp-gold" disabled={!mutable||busy||!canApprove} onClick={()=>void conclude('APPROVED')}>Duyệt hồ sơ</Button></div></>}</section>
  {detail.dossiers.length>0&&<details className="sp-card sp-authorities"><summary>Theo dõi hồ sơ cơ quan</summary><div className="sp-dossiers">{detail.dossiers.map(d=><DossierCard key={d.id+'-'+d.status} item={d} role={mutable?'SPECIALIST':'MANAGER'} url={'/documents/orders/'+detail.order.id} busy={busy} action={action} download={(id,name)=>void download(id,name)}/>)}</div>{!detail.dossiers.length&&<p>Chưa có hồ sơ cơ quan.</p>}</details>}
  <Modal rootClassName="sp-modal" title={review?.kind==='VALID'?'Xác nhận giấy tờ hợp lệ':'Yêu cầu bổ sung giấy tờ'} open={!!review} onCancel={()=>{if(!busy)setReview(undefined);}} confirmLoading={busy} onOk={()=>void submitReview()} okText="Gửi kết quả" cancelText="Quay lại" okButtonProps={{disabled:!review||(review.kind!=='VALID'&&!reason.trim())||(review.kind==='VALID'&&!!review.doc.has_expiry&&!expiry)}}><p>{review?.doc.horse_name} · {review?.doc.document_name}</p>{review?.kind==='VALID'?!!review.doc.has_expiry&&<label>Ngày hết hạn<DateInput aria-label="Ngày hết hạn" type="date" min={new Date().toISOString().slice(0,10)} value={expiry} onChange={e=>setExpiry(e.target.value)}/></label>:<label>Lý do cần bổ sung<Input.TextArea aria-label="Lý do cần bổ sung" rows={3} maxLength={255} value={reason} onChange={e=>setReason(e.target.value)}/></label>}</Modal>
  {preview&&<DocumentPreview file={preview.file} name={preview.name} onClose={()=>setPreview(null)}/>}
 </div>;
}
