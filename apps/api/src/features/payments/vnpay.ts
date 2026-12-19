import {createHmac,randomBytes,timingSafeEqual} from 'crypto';
import {ConflictException} from '../../shared/core/error.response';
export type VnpParams=Record<string,string>;
const encode=(s:string)=>encodeURIComponent(s).replace(/%20/g,'+');
export const canonical=(p:VnpParams)=>Object.keys(p).sort().map(k=>encode(k)+'='+encode(p[k])).join('&');
export const sign=(p:VnpParams,secret:string)=>createHmac('sha512',secret).update(canonical(p)).digest('hex');
/** Đã cấu hình VNPay Sandbox (đủ mã website, khóa bí mật, địa chỉ trả về) chưa. */
export const vnpayConfigured=()=>!!(process.env.VNPAY_TMN_CODE?.trim()&&process.env.VNPAY_HASH_SECRET?.trim()&&process.env.VNPAY_RETURN_URL?.trim());
/**
 * A1: thanh toán mô phỏng (bấm Thành công/Thất bại) chỉ dùng khi thử nghiệm.
 * PAYMENT_SIMULATION_ENABLED=true|false; không đặt thì bật khi không phải production, tắt ở production.
 */
export function simulationEnabled(){const v=process.env.PAYMENT_SIMULATION_ENABLED?.trim().toLowerCase();if(v==='true')return true;if(v==='false')return false;return process.env.NODE_ENV!=='production';}
export function vnpConfig(){
 const tmn=process.env.VNPAY_TMN_CODE,secret=process.env.VNPAY_HASH_SECRET,returnUrl=process.env.VNPAY_RETURN_URL;
 if(!tmn||!secret||!returnUrl)throw new ConflictException('Chưa cấu hình tài khoản VNPAY Sandbox. Cần TmnCode, HashSecret và Return URL ở backend.');
 const url=new URL(returnUrl);if(!['http:','https:'].includes(url.protocol))throw new ConflictException('Return URL không hợp lệ.');
 return {tmn,secret,returnUrl};
}
export function vnpDate(date:Date){return new Date(date.getTime()+7*60*60*1000).toISOString().replace(/[-:T]/g,'').slice(0,14);}
export function verifyVnp(query:unknown):VnpParams|null{
 const {secret,tmn}=vnpConfig();if(!query||typeof query!=='object')return null;
 const p:VnpParams={};let hash='';
 for(const [key,value] of Object.entries(query)){if(typeof value!=='string')return null;if(key==='vnp_SecureHash')hash=value;else if(key!=='vnp_SecureHashType'){if(!key.startsWith('vnp_'))return null;p[key]=value;}}
 if(!/^[a-f0-9]{128}$/i.test(hash)||p.vnp_TmnCode!==tmn)return null;
 return timingSafeEqual(Buffer.from(hash,'hex'),Buffer.from(sign(p,secret),'hex'))?p:null;
}
/** `createdAt` là giờ tạo phiên đã lưu: lệnh tra cứu giao dịch phải gửi lại đúng vnp_CreateDate này. */
export function paymentUrl(ref:string,amount:number,ip:string,createdAt=new Date()){
 const {tmn,secret,returnUrl}=vnpConfig();const now=createdAt;
 const p:VnpParams={vnp_Version:'2.1.0',vnp_Command:'pay',vnp_TmnCode:tmn,vnp_Amount:String(amount*100),vnp_CurrCode:'VND',vnp_TxnRef:ref,vnp_OrderInfo:'Thanh toan don van chuyen '+ref,vnp_OrderType:'other',vnp_Locale:'vn',vnp_ReturnUrl:returnUrl,vnp_IpAddr:ip.replace(/^::ffff:/,'')==='::1'?'127.0.0.1':ip.replace(/^::ffff:/,''),vnp_CreateDate:vnpDate(now),vnp_ExpireDate:vnpDate(new Date(now.getTime()+15*60*1000))};
 return 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?'+canonical(p)+'&vnp_SecureHash='+sign(p,secret);
}

const QUERY_URL='https://sandbox.vnpayment.vn/merchant_webapi/api/transaction';
const pipeSign=(values:string[],secret:string)=>createHmac('sha512',secret).update(values.join('|')).digest('hex');
const REPLY_FIELDS=['vnp_ResponseId','vnp_Command','vnp_ResponseCode','vnp_Message','vnp_TmnCode','vnp_TxnRef','vnp_Amount','vnp_BankCode','vnp_PayDate','vnp_TransactionNo','vnp_TransactionType','vnp_TransactionStatus','vnp_OrderInfo','vnp_PromotionCode','vnp_PromotionAmount'];
/**
 * Máy chủ tự hỏi VNPAY kết quả giao dịch (querydr), dùng khi IPN chưa tới hoặc không tới được (máy chạy localhost).
 * Trả về null khi không liên lạc được hoặc câu trả lời không đúng chữ ký, mã website, mã giao dịch: khi đó chưa kết luận gì.
 */
export async function queryVnp(ref:string,createdAt:Date):Promise<VnpParams|null>{
 const {tmn,secret}=vnpConfig();
 const body:VnpParams={vnp_RequestId:randomBytes(16).toString('hex'),vnp_Version:'2.1.0',vnp_Command:'querydr',vnp_TmnCode:tmn,vnp_TxnRef:ref,vnp_TransactionDate:vnpDate(createdAt),vnp_CreateDate:vnpDate(new Date()),vnp_IpAddr:'127.0.0.1',vnp_OrderInfo:'Tra cuu giao dich '+ref};
 const vnp_SecureHash=pipeSign(['vnp_RequestId','vnp_Version','vnp_Command','vnp_TmnCode','vnp_TxnRef','vnp_TransactionDate','vnp_CreateDate','vnp_IpAddr','vnp_OrderInfo'].map(k=>body[k]),secret);
 let reply:unknown;
 try{
  const response=await fetch(QUERY_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,vnp_SecureHash}),signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!response.ok)return null;reply=await response.json();
 }catch{return null;}
 if(!reply||typeof reply!=='object')return null;
 const p:VnpParams=Object.fromEntries(Object.entries(reply).map(([k,v])=>[k,v==null?'':String(v)]));
 const hash=p.vnp_SecureHash||'';delete p.vnp_SecureHash;
 if(!/^[a-f0-9]{128}$/i.test(hash)||p.vnp_TmnCode!==tmn||p.vnp_TxnRef!==ref)return null;
 return timingSafeEqual(Buffer.from(hash,'hex'),Buffer.from(pipeSign(REPLY_FIELDS.map(k=>p[k]??''),secret),'hex'))?p:null;
}
const FAILURES:Record<string,string>={'09':'Thẻ hoặc tài khoản chưa đăng ký Internet Banking.','10':'Xác thực thông tin thẻ hoặc tài khoản sai quá 3 lần.','11':'Đã hết thời gian chờ thanh toán.','12':'Thẻ hoặc tài khoản bị khóa.','13':'Nhập sai mã OTP.','24':'Khách hàng đã hủy giao dịch.','51':'Tài khoản không đủ số dư.','65':'Tài khoản vượt hạn mức giao dịch trong ngày.','75':'Ngân hàng thanh toán đang bảo trì.','79':'Nhập sai mật khẩu thanh toán quá số lần quy định.'};
export const vnpFailure=(code:string)=>FAILURES[code]??`VNPAY báo giao dịch không thành công${code&&code!=='00'?' (mã '+code+')':''}.`;
