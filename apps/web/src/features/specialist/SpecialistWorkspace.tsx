import BrandLogo from '../../components/BrandLogo';
import AccountProfile from '../../components/AccountProfile';
import {useFeedback} from '../../components/useFeedback';
import SpecialistWaiting from './SpecialistWaiting';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Button, Empty, Modal, Spin } from '../../components/ui';
import type { DashboardProps } from '../auth/pages/components/DashboardLayout';
import { api } from '../../lib/axios';
import NotificationsPanel, { type Notice } from '../notifications/NotificationsPanel';
import NotificationCountBadge from '../notifications/NotificationCountBadge';
import SpecialistReview from './SpecialistReview';
import LocationsWorkspace from '../locations/LocationsWorkspace';
import { EnvironmentIcon } from '../../components/ui/icons';
import { Icon, assessmentLabels, displayDate, type QueueOrder, type SpecialistDetail } from './types';
import './specialist.css';

export default function SpecialistWorkspace({account,logout}:DashboardProps){
 const [params,setParams]=useSearchParams(),{message,modal}=useFeedback();
 const view=params.get('view')==='notifications'?'notifications':params.get('view')==='locations'?'locations':['assessments','documents','submissions'].includes(params.get('view')||'')?'assessments':'waiting';
 const orderId=params.get('order')||'';
 const [orders,setOrders]=useState<QueueOrder[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[detail,setDetail]=useState<SpecialistDetail|null>(null),[detailError,setDetailError]=useState(''),[detailLoading,setDetailLoading]=useState(false);
 const [search,setSearch]=useState(''),[trip,setTrip]=useState('all'),[sort,setSort]=useState('nearest'),[accepting,setAccepting]=useState(''),[quick,setQuick]=useState<QueueOrder|null>(null);
 const [notices,setNotices]=useState<Notice[]>([]),[noticeError,setNoticeError]=useState(''),[unread,setUnread]=useState(false),[marking,setMarking]=useState<string|null>(null);
 const dirty=useRef(false),sequence=useRef(0);const onDirty=useCallback((value:boolean)=>{dirty.current=value;},[]);
 const report=(e:any)=>void message.error(e.response?.data?.message||'Không tải được dữ liệu. Vui lòng thử lại.');
 const load=useCallback(async()=>{setLoading(true);try{const {data}=await api.get('/specialist/orders');setOrders(data);setError('');}catch{setError('Không tải được danh sách hồ sơ.');}finally{setLoading(false);}},[]);
 const loadNotices=useCallback(async()=>{try{const {data}=await api.get('/notifications');setNotices(data);setNoticeError('');}catch{setNoticeError('Không tải được thông báo.');}},[]);
 useEffect(()=>{void load();void loadNotices();},[load,loadNotices]);
 useEffect(()=>onNoticeChange(()=>void loadNotices()),[loadNotices]);
 useEffect(()=>{const before=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',before);return()=>window.removeEventListener('beforeunload',before);},[]);
 const waiting=orders.filter(o=>!o.specialist_id),mine=orders.filter(o=>String(o.specialist_id)===String(account.id));
 const unreadCount=notices.filter(n=>!n.is_read).length;
 const completed = (o:QueueOrder) => ['APPROVED','REJECTED'].includes(o.assessment_status||'') || ['DELIVERED','CANCELLED','REJECTED'].includes(o.status);
 const activeMine=mine.filter(o=>!completed(o)), completedMine=mine.filter(completed);
 const selectedOrder=mine.find(o=>String(o.id)===orderId);
 const group=params.get('group') || (selectedOrder&&completed(selectedOrder)?'completed':'active');
 const shownMine=group==='completed'?completedMine:activeMine;
 const selectedId=view==='assessments'?(orderId||String(shownMine[0]?.id||'')):'';
 const reloadDetail=useCallback(async()=>{if(!selectedId)return;const token=++sequence.current;setDetailLoading(true);try{const {data}=await api.get('/specialist/orders/'+selectedId);if(token===sequence.current){setDetail(data);setDetailError('');}}catch(e:any){if(token===sequence.current){setDetail(null);setDetailError(e.response?.data?.message||'Không tải được hồ sơ.');}}finally{if(token===sequence.current)setDetailLoading(false);}},[selectedId]);
 useEffect(()=>{setDetail(null);void reloadDetail();return()=>{sequence.current++;};},[reloadDetail]);
 async function leave(work:()=>void){if(accepting)return;if(dirty.current&&!await modal.confirm({title:'Rời hồ sơ đang chỉnh sửa?',content:'Nhận xét chưa gửi sẽ không được lưu. Các giấy tờ đã gửi kết quả vẫn được giữ nguyên.',okText:'Rời hồ sơ',cancelText:'Ở lại'}))return;dirty.current=false;work();}
 function go(next:string,id?:string,nextGroup?:string){void leave(()=>setParams({view:next,...(id?{order:id}:{}),...(next==='assessments'?{group:nextGroup||(id&&mine.find(o=>String(o.id)===id)?completed(mine.find(o=>String(o.id)===id)!)?'completed':'active':group)}:{})}));}
 async function accept(o:QueueOrder){if(accepting)return;setAccepting(String(o.id));try{await api.post('/specialist/orders/'+o.id+'/accept',{});await load();setQuick(null);setParams({view:'assessments',order:String(o.id)});void message.success('Đã tiếp nhận hồ sơ.');}catch(e){report(e);await load();}finally{setAccepting('');}}
 async function markRead(id:string){setMarking(id);try{await api.post('/notifications/'+id+'/read');await loadNotices();}catch(e){report(e);}finally{setMarking(null);}}
 function openNotice(n:Notice){const id=String(n.order_id||(n.related_type==='ORDER'?n.related_id:'')||'');const o=orders.find(x=>String(x.id)===id);if(!o){void message.info('Đơn không nằm trong danh sách đang xử lý của bạn. Hãy làm mới danh sách.');return;}if(o.specialist_id)go('assessments',id);else{go('waiting');setQuick(o);}void markRead(n.id);}
 const filtered=(view==='assessments'?shownMine:waiting).filter(o=>(trip==='all'||(trip==='domestic')===(o.origin_country===o.destination_country))&&`${o.order_code} ${o.customer_name} ${o.origin_address} ${o.destination_address}`.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'))).sort((a,b)=>sort==='newest'?Number(b.id)-Number(a.id):(new Date(a.assessment_due_at||'').getTime()||Infinity)-(new Date(b.assessment_due_at||'').getTime()||Infinity));
 const title=view==='waiting'?'Chờ tiếp nhận':view==='assessments'?'Hồ sơ của tôi':view==='locations'?'Địa điểm & trạm nghỉ':'Thông báo';
 return <div className={'sp sp-'+view}><aside className="sp-sidebar"><button className="sp-brand" onClick={()=>go('waiting')}><b><BrandLogo size={32}/></b><strong>HorseRoute</strong></button><span className="sp-role"><Icon file="e8bb3"/>SPECIALIST · Thẩm định viên</span><small className="sp-nav-label">ĐIỀU HƯỚNG</small><nav>{[{id:'waiting',label:'Chờ tiếp nhận',icon:view==='waiting'?'ba01e':'7a7b1',count:waiting.length},{id:'assessments',label:'Hồ sơ của tôi',icon:view==='assessments'?'19b0b':'b9998',count:mine.length}].map(n=><button className={view===n.id?'active':''} key={n.id} onClick={()=>go(n.id)}><Icon file={n.icon}/><span>{n.label}</span><em>{n.count}</em></button>)}<button className={view==='locations'?'active':''} onClick={()=>go('locations')}><EnvironmentIcon style={{fontSize:20}}/><span>Địa điểm & trạm nghỉ</span></button></nav><AccountProfile account={account} roleName="Thẩm định viên"><button aria-label="Đăng xuất" onClick={()=>void leave(()=>{modal.confirm({title:'Đăng xuất khỏi tài khoản?',okText:'Đăng xuất',cancelText:'Ở lại',onOk:logout});})}><Icon file="f82a3"/></button></AccountProfile></aside>
 <main className="sp-main"><header className="sp-header"><div><small>Thẩm định viên / {title}</small><h1>{title}</h1><p>{view==='waiting'?'Hồ sơ ngựa và giấy tờ do khách hàng gửi lên, chưa có người phụ trách':view==='assessments'?'Đọc kỹ đơn khách gửi, kiểm tra từng giấy tờ rồi kết luận':view==='locations'?'Trại, cửa khẩu, cảng, sân bay và trạm nghỉ để điều phối chọn khi lập tuyến':'Các cập nhật về đơn hàng và giấy tờ'}</p></div><div className="sp-tools">{view!=='notifications'&&view!=='locations'&&<label className="sp-search"><Icon file="c2183"/><input aria-label="Tìm mã đơn, khách hàng" placeholder="Tìm mã đơn, khách hàng..." value={search} onChange={e=>setSearch(e.target.value)}/></label>}<NotificationCountBadge count={unreadCount}><button className="sp-bell" aria-label={`Thông báo${unreadCount ? `, ${unreadCount} chưa đọc` : ''}`} onClick={()=>go('notifications')}><Icon file="0494e"/></button></NotificationCountBadge><span className="sp-date"><Icon file="85cb1"/>{new Date().toLocaleDateString('vi-VN',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'})}</span></div></header>
 {view==='locations'?<div className="sp-card"><LocationsWorkspace canEdit/></div>:view==='notifications'?<NotificationsPanel notifications={notices} loading={false} error={noticeError} unreadOnly={unread} markingId={marking} onUnreadChange={setUnread} onRefresh={()=>void loadNotices()} onMarkRead={id=>void markRead(id)}/>:<>
 <div className="sp-toolbar"><div className="sp-tabs"><button className={view==='waiting'?'active':''} onClick={()=>go('waiting')}>Chờ tiếp nhận ({waiting.length})</button><button className={view==='assessments'?'active':''} onClick={()=>go('assessments')}>Hồ sơ của tôi ({mine.length})</button></div>{view==='waiting'&&<div className="sp-filters"><select aria-label="Loại chuyến" value={trip} onChange={e=>setTrip(e.target.value)}><option value="all">Tất cả loại chuyến</option><option value="domestic">Trong nước</option><option value="international">Quốc tế</option></select><select aria-label="Sắp xếp" value={sort} onChange={e=>setSort(e.target.value)}><option value="nearest">Hạn xử lý gần nhất</option><option value="newest">Đơn mới nhất</option></select></div>}</div>
 {error&&<Alert type="error" showIcon title={error} action={<Button onClick={()=>void load()}>Thử lại</Button>}/>}
 {view==='assessments'&&<div className="sp-tabs" role="group" aria-label="Nhóm hồ sơ"><button aria-pressed={group==='active'} className={group==='active'?'active':''} onClick={()=>go('assessments',undefined,'active')}>Đang xử lý ({activeMine.length})</button><button aria-pressed={group==='completed'} className={group==='completed'?'active':''} onClick={()=>go('assessments',undefined,'completed')}>Đã hoàn tất ({completedMine.length})</button></div>}
 <Spin spinning={loading}>{view==='waiting'?<SpecialistWaiting orders={filtered} selected={quick} onSelect={setQuick} accepting={accepting} onAccept={o=>void accept(o)}/>:<div className="sp-review-layout"><aside className="sp-accepted-list"><h3>{group==='completed'?'Đã hoàn tất':'Đang xử lý'} ({shownMine.length})</h3>{filtered.map(o=><button key={o.id} className={'sp-card sp-accepted '+(selectedId===String(o.id)?'selected':'')} onClick={()=>go('assessments',String(o.id))}><div className="sp-section-heading"><strong>{o.order_code}</strong><span className={'sp-badge '+(o.assessment_status==='APPROVED'?'green':o.assessment_status==='REJECTED'?'red':'gold')}><Icon file={o.assessment_status==='APPROVED'?'d9d72':o.assessment_status==='REJECTED'?'68b26':'35b82'}/>{assessmentLabels[o.assessment_status||'IN_REVIEW']}</span></div><p>{o.customer_name} · {o.horse_count} ngựa</p><div className="sp-progress-row"><div className="sp-progress"><span style={{width:(Number(o.document_count)?Number(o.reviewed_count)/Number(o.document_count)*100:0)+'%'}}/></div><small>{o.reviewed_count}/{o.document_count} đã kiểm tra</small></div></button>)}</aside><Spin spinning={detailLoading}><div>{detailError&&<Alert type="error" title={detailError} action={<Button onClick={()=>void reloadDetail()}>Thử lại</Button>}/ >}{detail&&<SpecialistReview key={String(detail.order.id)} detail={detail} onDirty={onDirty} onReload={async()=>{await reloadDetail();await load();await loadNotices();}}/>}{!detail&&!detailLoading&&!detailError&&<Empty description="Chọn hồ sơ đã tiếp nhận để thẩm định"/>}</div></Spin></div>}{!filtered.length&&!loading&&<Empty description={search||trip!=='all'?'Không có hồ sơ phù hợp':view==='waiting'?'Không có đơn chờ tiếp nhận':'Không có hồ sơ trong nhóm này'}/>}</Spin>
 </>}
 </main></div>;
}

import './specialist-figma.css';
import { onNoticeChange } from '../notifications/notice-meta';
