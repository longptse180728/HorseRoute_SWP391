import {useCallback,useEffect,useState} from 'react';
import {useLocation,useNavigate,useSearchParams} from 'react-router-dom';
import { Alert, Button, Result, Spin } from '../../components/ui';
import {api} from '../../lib/axios';
import {useOrderSocket} from '../../lib/socket';
import './payment-sandbox.css';
export default function VnpayCheckout(){
 const [params]=useSearchParams(),location=useLocation(),navigate=useNavigate();
 const returning=location.pathname.endsWith('/return'),ref=params.get('vnp_TxnRef')||'',order=params.get('order')||'',paymentType=params.get('type')==='BALANCE'?'BALANCE':'DEPOSIT';
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [waitedLong,setWaitedLong]=useState(false);
 useEffect(()=>{if(!returning)return;const id=window.setTimeout(()=>setWaitedLong(true),120000);return()=>clearTimeout(id);},[returning]);
 const load=useCallback(async()=>{try{const r=returning?await api.post('/payments/vnpay/'+encodeURIComponent(ref)+'/check',{params:Object.fromEntries(params)}):await api.get('/payments/orders/'+encodeURIComponent(order));setData(r.data);setError('');}catch(e:any){setError(e.response?.data?.message||'Không tải được thông tin thanh toán.');}finally{setLoading(false);}},[returning,ref,order,params]);
 useEffect(()=>{setData(null);setLoading(true);void load();},[load]);
 useEffect(()=>{if(!returning||data?.status!=='PENDING')return;const id=window.setInterval(()=>void load(),5000);return()=>clearInterval(id);},[returning,data?.status,load]);
 useOrderSocket(data?.orderId||order,{onPaymentUpdate:()=>void load(),onReconnect:()=>void load()});
 async function pay(){if(busy)return;setBusy(true);setError('');try{const r=await api.post('/payments/vnpay',{orderId:order,paymentType,paymentMethod:'BANK_TRANSFER'});const url=new URL(r.data.paymentUrl);if(url.origin!=='https://sandbox.vnpayment.vn')throw Error('Invalid payment URL');window.location.assign(url.href);}catch(e:any){setError(e.response?.data?.message||'Không mở được cổng VNPAY Sandbox.');setBusy(false);}}
 const back=()=>navigate('/dashboard?view=orders&order='+encodeURIComponent(data?.orderId||order));
 const again=()=>navigate(`/payments/vnpay?order=${encodeURIComponent(data.orderId)}&type=${data.paymentType}`);
 const failed=['FAILED','CANCELLED'].includes(data?.status),pending=data?.status==='PENDING';
 const amount=paymentType==='DEPOSIT'?Math.max(0,Number(data?.deposit||0)-Number(data?.paid||0)):Number(data?.balance||0);
 return <main className="sandbox-page"><section className="sandbox-sheet sandbox-choose"><header><h1 style={{fontSize:22,margin:0}}>Thanh toán qua VNPAY</h1><span>Sandbox · Thử nghiệm</span></header><div className="sandbox-content"><Alert type="info" showIcon title="Môi trường thử nghiệm, không thu tiền thật" description="Bạn sẽ chọn phương thức và thực hiện thanh toán trên cổng VNPAY Sandbox."/>{error&&<Alert style={{marginTop:16}} type="error" showIcon title={error}/>}<Spin spinning={loading}>
 {returning?<Result status={data?.status==='SUCCESS'?'success':failed?'warning':'info'} title={data?.status==='SUCCESS'?'Thanh toán thành công':data?.needsReview?'Giao dịch đang chờ đối soát':data?.status==='FAILED'?'Thanh toán không thành công':data?.status==='CANCELLED'?'Giao dịch đã hủy':'Đang chờ VNPAY xác nhận'} subTitle={data?.status==='PENDING'?(waitedLong?`Đã hơn 2 phút mà VNPAY chưa gửi xác nhận cho giao dịch ${ref}. Nếu tài khoản đã bị trừ tiền, đừng thanh toán lại: hãy báo quản lý kèm mã giao dịch này để đối soát. Trang vẫn tự kiểm tra mỗi 5 giây.`:'Hệ thống đang hỏi kết quả từ VNPAY. Tiền chỉ được ghi nhận sau khi xác minh kết quả.'):data?.needsReview?'VNPAY đã báo có giao dịch nhưng hệ thống chưa ghi vào đơn được. Vui lòng không thanh toán lại, quản lý sẽ đối soát và liên hệ với bạn.':failed&&data?.failureReason?`${data.orderCode} · ${data.failureReason}`:data?.orderCode} extra={<div className="hr-action-group"><Button type="primary" onClick={back}>Về đơn hàng</Button>{pending&&<Button onClick={()=>void load()}>Kiểm tra lại</Button>}{failed&&!data.needsReview&&<Button onClick={again}>Thanh toán lại</Button>}</div>}/>:<div className="hr-action-group hr-action-stack"><p className="sandbox-summary">{data?.orderCode}<strong>{amount.toLocaleString('vi-VN')} đ</strong>{paymentType==='DEPOSIT'?'Tiền đặt cọc':'Số tiền còn lại'}</p><Button block type="primary" size="large" loading={busy} disabled={loading||!data||amount<=0} onClick={()=>void pay()}>Tiếp tục đến VNPAY Sandbox</Button><Button block type="text" disabled={busy} onClick={back}>Quay lại đơn hàng</Button></div>}
 </Spin></div></section></main>;
}
