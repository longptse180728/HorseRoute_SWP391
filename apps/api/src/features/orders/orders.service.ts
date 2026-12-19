import { customerQuoteItems } from '@my-project/shared';
import { Requirements } from '../readiness/requirements';
import {requiredHorseDocuments} from '../documents/required-horse-documents';
import { OrdersRepository } from './orders.repository';
import { BadRequestException, ConflictException, NotFoundException, ForbiddenException } from '../../shared/core/error.response';
import { DataSource, EntityManager } from 'typeorm';
import { nextOrderCode } from './order-code';
import {
  Role,
  classifyPickupSlot,
  isValidCalendarDate,
  normalizePickupTimeSlot,
  vietnamToday,
  type PickupTimeSlotValue,
} from '@my-project/shared';
import { User } from '../users/users.model';
import { DraftOrderDto, OrderDto, OrderQueryDto, ReviewDto } from './orders.dto';
import { parse } from '../../shared/utils/validation.util';
import { orderSchema } from './orders.validation';
import { cancelOrder } from './order-cancel';
import { removeFile } from '../documents/file-storage';
import { clearanceProblems } from '../clearance/clearance.gate';
import { checkHorseLocation } from './horse-location';
import { customsOf, updateCustoms } from './order-customs';

type Row = Record<string, any>;
const editable = ['DRAFT','NEED_INFO'];
const dateOnly = (v: string | Date | null) => v instanceof Date ? v.toISOString().slice(0,10) : v?.slice(0,10) || '';
function fieldError(fields: Record<string,string>) { return new BadRequestException({message:'Vui lòng kiểm tra các trường được đánh dấu.',fields}); }
function dbCode(e: unknown) { const x=e as {code?:string;driverError?:{code?:string}}; return x.driverError?.code || x.code; }


type SubmittedSchedule = {
  desiredDepartureDate: string;
  hasBooking: boolean;
  pickupTime: PickupTimeSlotValue | null;
};

function parseSubmittedSchedule(raw: unknown): SubmittedSchedule | null {
  if (raw === undefined || raw === null) return null;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw); } catch { return null; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.status !== 'PENDING') return null;
  if (!isValidCalendarDate(record.desiredDepartureDate)) return null;
  const hasBooking = record.booking !== undefined && record.booking !== null;
  if (!hasBooking) {
    return { desiredDepartureDate: record.desiredDepartureDate, hasBooking: false, pickupTime: null };
  }
  if (typeof record.booking !== 'object' || Array.isArray(record.booking)) return null;
  const rawPickup = (record.booking as Record<string, unknown>).pickupTime;
  const hasNonEmptyPickup =
    rawPickup !== undefined &&
    rawPickup !== null &&
    !(typeof rawPickup === 'string' && rawPickup.trim() === '');
  if (!hasNonEmptyPickup) {
    return { desiredDepartureDate: record.desiredDepartureDate, hasBooking: true, pickupTime: null };
  }
  const normalized = normalizePickupTimeSlot(rawPickup);
  if (!normalized) return null;
  return { desiredDepartureDate: record.desiredDepartureDate, hasBooking: true, pickupTime: normalized };
}

/** Kèm nội dung quản lý viết để khách biết ngay cần làm gì; cột thông báo chỉ chứa 500 ký tự. */
export const reviewNotice=(code:string,label:string,reason?:string|null)=>{
  const note=reason?.trim().replace(/\s+/g,' ');
  return `Đơn ${code} ${label}${note?': '+(note.length>300?note.slice(0,299)+'…':note):'. Mở chi tiết để xem.'}`;
};

export class OrdersService {
  constructor(
    private readonly db: DataSource,
    private readonly repository = new OrdersRepository(),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async customerWorkspace(user:User){
    if(user.role!==Role.CUSTOMER)throw new ForbiddenException('Chỉ khách hàng được xem dữ liệu này.');
    const [orders,horses,receipts]=await Promise.all([
      this.db.query(`SELECT o.id,o.order_code,o.status,o.origin_address,o.destination_address,o.origin_country,o.destination_country,o.desired_departure_date,o.created_at,
        (SELECT COUNT(*) FROM horses h WHERE h.order_id=o.id AND h.order_status<>'REMOVED') horse_count,
        (SELECT GROUP_CONCAT(h.name ORDER BY h.id SEPARATOR ', ') FROM horses h WHERE h.order_id=o.id AND h.order_status<>'REMOVED') horse_names,
        (SELECT q.total FROM order_quotes q WHERE q.order_id=o.id AND q.status='APPROVED' ORDER BY q.id DESC LIMIT 1) quote_total,
        (SELECT q.deposit FROM order_quotes q WHERE q.order_id=o.id AND q.status='APPROVED' ORDER BY q.id DESC LIMIT 1) quote_deposit,
        (SELECT q.expires_at FROM order_quotes q WHERE q.order_id=o.id AND q.status='APPROVED' ORDER BY q.id DESC LIMIT 1) quote_expires_at,
        EXISTS(SELECT 1 FROM legs l JOIN trips t ON t.id=l.trip_id WHERE t.order_id=o.id AND t.plan_status='APPROVED' AND l.status='AT_STOP' AND l.seq_no=(SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=l.trip_id)) arrived_at_delivery,
        (SELECT COALESCE(SUM(r.amount),0) FROM order_receipts r WHERE r.order_id=o.id) paid
        FROM orders o WHERE o.customer_id=? ORDER BY o.created_at DESC,o.id DESC`,[user.id]),
      this.db.query(`SELECT h.id,h.order_id,h.name,h.passport_no,h.breed,h.birth_date,h.sex,h.coat_color,h.note,o.order_code,o.status order_status,
        (SELECT COUNT(*) FROM documents d WHERE d.horse_id=h.id) document_count,
        (SELECT COUNT(*) FROM documents d WHERE d.horse_id=h.id AND d.status IN ('NOT_SUBMITTED','INVALID')) missing_documents,
        (SELECT COUNT(*) FROM documents d WHERE d.horse_id=h.id AND d.status='SUBMITTED') pending_documents
        FROM horses h JOIN orders o ON o.id=h.order_id WHERE h.owner_id=? AND o.customer_id=? AND h.order_status<>'REMOVED' ORDER BY h.id DESC`,[user.id,user.id]),
      this.db.query(`SELECT r.id, r.order_id, o.order_code, r.quote_id, r.amount, r.method, r.source, r.reference, r.received_at
        FROM order_receipts r
        JOIN orders o ON o.id=r.order_id
        WHERE o.customer_id=?
        ORDER BY r.received_at DESC, r.id DESC`,[user.id])
    ]);
    // MySQL trả EXISTS dạng chữ "0"/"1": đổi sang true/false để "0" không bị hiểu là xe đã tới.
    return {orders:orders.map((o:Record<string,unknown>)=>({...o,arrived_at_delivery:Number(o.arrived_at_delivery)===1})),horses,receipts};
  }

  async quote(user:User,id:string){
    await this.owned(this.db.manager,user,id);
    const [q]=await this.db.query("SELECT q.id,q.items,q.subtotal,q.adjustment,q.adjustment_reason,q.vat_percent,q.vat_amount,q.total,q.deposit,q.deposit_percent,q.expires_at,(SELECT COALESCE(SUM(amount),0) FROM order_receipts r WHERE r.order_id=q.order_id) paid,o.status order_status,EXISTS(SELECT 1 FROM legs l JOIN trips t ON t.id=l.trip_id WHERE t.order_id=o.id AND t.plan_status='APPROVED' AND l.status='AT_STOP' AND l.seq_no=(SELECT MAX(l2.seq_no) FROM legs l2 WHERE l2.trip_id=l.trip_id)) arrived_at_delivery FROM order_quotes q JOIN orders o ON o.id=q.order_id WHERE q.order_id=? AND q.status='APPROVED' ORDER BY q.id DESC LIMIT 1",[id]);
    const receipts = await this.db.query(`SELECT id, quote_id, amount, reference, method, source, received_at FROM order_receipts WHERE order_id=? ORDER BY received_at DESC, id DESC`, [id]);
    return q?{...q,arrived_at_delivery:Number(q.arrived_at_delivery)===1,...customerQuoteItems(typeof q.items==='string'?JSON.parse(q.items):q.items), receipts}:null;
  }

  /** A4: khách hủy đơn chưa duyệt; quản lý hủy đơn chưa xuất phát và quyết định số tiền hoàn. */
  async cancel(user:User,id:string,body:unknown){
    if(user.role!==Role.CUSTOMER&&user.role!==Role.MANAGER)throw new ForbiddenException('Không đủ quyền hủy đơn.');
    return this.db.transaction(async m=>cancelOrder(m,user,await this.owned(m,user,id,true) as any,body,(tx,recipient,orderId,event,content)=>this.notify(tx,recipient,orderId,event,content)));
  }
  /**
   * "Tôi là người gửi": thông tin người gửi của chủ tài khoản. Tên, số điện thoại, địa chỉ lấy từ tài khoản;
   * tỉnh/thành, xã/phường, CCCD và địa chỉ cụ thể lấy từ đơn gần nhất mà khách là người gửi (cùng số điện thoại hoặc cùng tên).
   */
  async senderProfile(user:User){
    if(user.role!==Role.CUSTOMER)throw new ForbiddenException('Chỉ khách hàng dùng được chức năng này.');
    const [account]=await this.db.query('SELECT full_name,phone,address FROM users WHERE id=?',[user.id]);
    const rows:Row[]=await this.db.query("SELECT booking_details,draft_payload FROM orders WHERE customer_id=? ORDER BY id DESC LIMIT 20",[user.id]);
    const text=(v:unknown)=>typeof v==='string'?v.trim():'';
    const norm=(v:unknown)=>text(v).replace(/\D/g,'');
    let last:Row|undefined;
    for(const row of rows){
      const parse=(v:unknown)=>{try{return typeof v==='string'?JSON.parse(v):v;}catch{return null;}};
      const sender=parse(row.booking_details)?.sender??parse(row.draft_payload)?.booking?.sender;
      if(!sender)continue;
      const samePhone=norm(sender.phone)&&norm(sender.phone)===norm(account?.phone);
      const sameName=text(sender.name).toLowerCase()===text(account?.full_name).toLowerCase();
      if(samePhone||sameName){last=sender;break;}
    }
    return {
      name:text(account?.full_name),phone:text(account?.phone)||text(last?.phone),
      address:text(last?.address)||text(account?.address),
      city:text(last?.city),ward:text(last?.ward),identityNumber:text(last?.identityNumber),country:text(last?.country),
    };
  }
  /** B13: bổ sung, sửa số tờ khai hải quan, giấy phép nhập khẩu, cửa khẩu dự kiến của chuyến quốc tế. */
  async updateCustoms(user:User,id:string,body:unknown){
    return this.db.transaction(m=>updateCustoms(m,user,id,body));
  }
  async deleteDraft(user:User,id:string){
    if(user.role!==Role.CUSTOMER)throw new ForbiddenException('Chỉ khách hàng được xóa đơn nháp.');
    let files:string[]=[];
    try{await this.db.transaction(async m=>{
      const order=await this.owned(m,user,id,true);
      if(order.status!=='DRAFT')throw new ConflictException('Chỉ được xóa đơn ở trạng thái Nháp.');
      await this.audit(m,user,id,'DELETE_DRAFT',{order_code:order.order_code,status:order.status},null);
      files=await this.repository.deleteClearance(m,id);
      await this.repository.deleteDraft(m,[id,user.id]);
    });}catch(e){
      if(dbCode(e)==='ER_ROW_IS_REFERENCED_2')throw new ConflictException('Đơn có dữ liệu liên quan nên không thể xóa.');
      throw e;
    }
    // Đơn đã xóa xong mới dọn file; removeFile tự ghi log nếu dọn lỗi.
    await Promise.all(files.map(removeFile));
    return {id,deleted:true};
  }

  async list(user: User, p: OrderQueryDto) {
    const clauses: string[]=[]; const args: unknown[]=[];
    if(user.role===Role.CUSTOMER){clauses.push('o.customer_id=?');args.push(user.id);}
    else {clauses.push("o.status <> 'DRAFT'");}
    if(p.group==='pending')clauses.push("o.status IN ('PENDING','NEED_INFO')");
    if(p.group==='approved')clauses.push("o.status IN ('APPROVED','PREPARING','READY','IN_TRANSIT','DELIVERED')");
    if(p.group==='documents')clauses.push("o.status IN ('APPROVED','PREPARING','READY') AND EXISTS (SELECT 1 FROM horses gh JOIN documents gd ON gd.horse_id=gh.id WHERE gh.order_id=o.id AND gd.status IN ('NOT_SUBMITTED','INVALID'))");
    if(p.group==='closed')clauses.push("o.status IN ('REJECTED','CANCELLED')");
    if(p.status){clauses.push('o.status=?');args.push(p.status);}
    if(p.search?.trim()){clauses.push('(LOCATE(?,o.order_code)>0 OR EXISTS(SELECT 1 FROM users su WHERE su.id=o.customer_id AND LOCATE(?,su.full_name)>0))');args.push(p.search.trim(),p.search.trim());}
    const where=clauses.length?'WHERE '+clauses.join(' AND '):'';
    const items=await this.repository.list(this.db, [...args,p.limit,(p.page-1)*p.limit], where,user.role===Role.MANAGER);
    const [count]=await this.repository.count(this.db, args, where);
    return {items,total:Number(count.total),page:p.page,limit:p.limit};
  }

  async owned(m: EntityManager,user: User,id: string,lock=false) {
    const [order]=await this.repository.findOrder(m, [id], lock?'FOR UPDATE':'');
    if(order?.status==='DRAFT' && (user.role!==Role.CUSTOMER || String(order.customer_id)!==String(user.id))) throw new NotFoundException('Không tìm thấy đơn.');
    if(!order || (user.role===Role.CUSTOMER && String(order.customer_id)!==String(user.id))) throw new NotFoundException('Không tìm thấy đơn.');
    return order as Row;
  }

  private payload(order: Row,horses: Row[]): DraftOrderDto {
    if(order.draft_payload) return typeof order.draft_payload==='string'?JSON.parse(order.draft_payload):order.draft_payload;
    return {booking:order.booking_details?(typeof order.booking_details==='string'?JSON.parse(order.booking_details):order.booking_details):undefined,originAddress:order.origin_address||'',originCountry:order.origin_country||'',destinationAddress:order.destination_address||'',destinationCountry:order.destination_country||'',desiredDepartureDate:dateOnly(order.desired_departure_date),specialRequirements:order.special_requirements||'',horses:horses.map(h=>({id:String(h.id),name:h.name,passportNo:h.passport_no,breed:h.breed||'',birthDate:dateOnly(h.birth_date),sex:h.sex||'',coatColor:h.coat_color||'',note:h.note||''}))};
  }

  async detail(user: User,id: string) {
    if (user.role === Role.COORDINATOR) {
      const assigned = await this.db.query('SELECT id FROM trips WHERE order_id=? AND planned_by=? LIMIT 1', [id, user.id]);
      if (!assigned.length) throw new NotFoundException('Không tìm thấy đơn.');
    }
    const order=await this.owned(this.db.manager,user,id);
    const horses=await this.repository.findHorses(this.db, [id]);
    const documents=await this.repository.findDocuments(this.db, [id]);
    const [customer]=await this.repository.findCustomer(this.db, [order.customer_id]);
    const history=await this.repository.findHistory(this.db, [id]);
    const {draft_payload,client_request_id,...safe}=order;
    const [refund]=order.status==='CANCELLED'?await this.db.query('SELECT amount,paid_before paidBefore,reason,refunded_at refundedAt FROM order_refunds WHERE order_id=?',[id]):[];
    let lastSubmittedSchedule: { desiredDepartureDate: string; pickupTime: PickupTimeSlotValue | null } | null = null;
    if (order.status === 'NEED_INFO') {
      const [latestSubmit] = await this.repository.findLatestSubmitAudit(this.db, [id]);
      const parsed = parseSubmittedSchedule(latestSubmit?.new_value);
      if (parsed) {
        lastSubmittedSchedule = { desiredDepartureDate: parsed.desiredDepartureDate, pickupTime: parsed.pickupTime };
      }
    }
    return {...safe,refund:refund?{amount:Number(refund.amount),paidBefore:Number(refund.paidBefore),reason:refund.reason,refundedAt:refund.refundedAt}:null,desired_departure_date:dateOnly(order.desired_departure_date),horses,documents,customer,history,draft:editable.includes(order.status)?this.payload(order,horses):null,lastSubmittedSchedule};
  }

  async reviewOptions(user: User,id: string) {
    const order=await this.owned(this.db.manager,user,id);
    const coordinators=await this.repository.findCoordinators(this.db, []);
    const specialists=await this.repository.findSpecialists(this.db, []);
    return {coordinators,specialists};
  }

  async audit(m: EntityManager,user: User,id: string,action: string,oldValue: unknown,newValue: unknown,reason?: string) {
    await this.repository.insertAudit(m, [user.id,id,action,JSON.stringify(oldValue),JSON.stringify(newValue),reason||null]);
  }
  async notify(m: EntityManager,recipient: string,id: string,event: string,content: string) {
    await this.repository.insertNotification(m, [recipient,event,content,id]);
  }

  async save(user: User,dto: DraftOrderDto,id?: string) {
    const {requestId,...payload}=dto;
    const requestedId=id;
    for(let attempt=0;attempt<10;attempt++) {
    id=requestedId;
    let inserting=false;
    try {
      return await this.db.transaction(async m=>{
        let old: Row|null=null;
        // Retries of POST return the original order, never replay an old payload over newer edits.
        if(!id && requestId){const [prior]=await this.repository.findRequest(m, [user.id,requestId]);if(prior)return {id:String(prior.id)};}
        if(id){old=await this.owned(m,user,id,true);if(!editable.includes(old.status))throw new ConflictException('Chỉ sửa đơn nháp hoặc cần bổ sung.');}
        else {
          const code=await nextOrderCode(m);
          inserting=true;
          await this.repository.insertDraft(m, [code,user.id,requestId||null]);
          inserting=false;
          const [row]=await this.repository.findByCode(m, [code]);id=String(row.id);
        }
        const previous=old?this.payload(old,await this.repository.findDraftHorses(m, [id])):null;
        // Keep incomplete values in JSON; only valid calendar dates reach MySQL DATE.
        const date=payload.desiredDepartureDate||'';
        const validDate=/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
        await this.repository.updateDraft(m, [payload.originAddress?.trim()||null,payload.originCountry||null,payload.destinationAddress?.trim()||null,payload.destinationCountry||null,validDate?date:null,payload.specialRequirements||null,JSON.stringify(payload),id]);
        // Khách không tự điền thông quan: giữ số tờ khai, cửa khẩu do chuyên viên, điều phối đã nhập (nếu có).
        const [kept]=await m.query('SELECT booking_details FROM orders WHERE id=?',[id]);
        const keep=customsOf(kept?.booking_details);
        await m.query('UPDATE orders SET booking_details=? WHERE id=?',[payload.booking?JSON.stringify({...payload.booking,...keep}):null,id]);
        await this.audit(m,user,id!,old?'EDIT':'CREATE',previous,payload);
        return {id};
      });
    } catch(e) {
      if(dbCode(e)==='ER_DUP_ENTRY' && inserting && !requestedId){
        if(requestId){const [prior]=await this.repository.findRetriedRequest(this.db, [user.id,requestId]);if(prior)return {id:String(prior.id)};}
        if(attempt<9)continue;
      }
      throw e;
    }
    }
    throw new ConflictException('Chưa cấp được mã đơn. Vui lòng thử lại.');
  }

  private async validated(
    payload: DraftOrderDto,
    context: { status: string; previousSubmission: SubmittedSchedule | null },
  ): Promise<OrderDto> {
    const clean={...payload,horses:payload.horses.map(h=>({...h,birthDate:h.birthDate||undefined}))};
    const dto=parse(orderSchema,clean);
    const fields: Record<string,string>={};
    const serverNow = this.now();
    const todayVn = vietnamToday(serverNow);

    const rawPickup = dto.booking?.pickupTime;
    const hasNonEmptyPickup =
      rawPickup !== undefined &&
      rawPickup !== null &&
      !(typeof rawPickup === 'string' && rawPickup.trim() === '');
    const normalizedPickup = hasNonEmptyPickup ? normalizePickupTimeSlot(rawPickup) : null;

    if (hasNonEmptyPickup && !normalizedPickup) {
      fields['booking.pickupTime'] = 'Khung giờ đón mong muốn không hợp lệ.';
    }

    const prev = context.status === 'NEED_INFO' ? context.previousSubmission : null;
    const keptPreviousRegularSchedule = Boolean(
      prev &&
      prev.pickupTime !== null &&
      dto.desiredDepartureDate === prev.desiredDepartureDate &&
      dto.booking &&
      normalizedPickup === prev.pickupTime,
    );
    const keptPreviousLegacySchedule = Boolean(
      prev &&
      prev.pickupTime === null &&
      dto.desiredDepartureDate === prev.desiredDepartureDate &&
      !hasNonEmptyPickup,
    );

    if (!keptPreviousRegularSchedule && !keptPreviousLegacySchedule) {
      if (!isValidCalendarDate(dto.desiredDepartureDate) || dto.desiredDepartureDate < todayVn) {
        fields.desiredDepartureDate = 'Ngày đón không được ở quá khứ (giờ Việt Nam, UTC+7).';
      }
      if (!fields['booking.pickupTime']) {
        if (!dto.booking || !hasNonEmptyPickup) {
          fields['booking.pickupTime'] = 'Vui lòng chọn khung giờ đón mong muốn hợp lệ.';
        } else if (normalizedPickup) {
          const slotStatus = classifyPickupSlot(dto.desiredDepartureDate, normalizedPickup, serverNow);
          if (slotStatus === 'PAST_DATE' || slotStatus === 'INVALID_DATE') {
            fields.desiredDepartureDate = 'Ngày đón không được ở quá khứ (giờ Việt Nam, UTC+7).';
          } else if (slotStatus === 'EXPIRED') {
            fields['booking.pickupTime'] = 'Khung giờ đón mong muốn đã kết thúc. Vui lòng chọn khung giờ khác.';
          } else if (slotStatus === 'INVALID_SLOT') {
            fields['booking.pickupTime'] = 'Khung giờ đón mong muốn không hợp lệ.';
          }
        }
      }
    }

    if (dto.booking && normalizedPickup) {
      dto.booking.pickupTime = normalizedPickup;
    }

    const seen=new Set<string>();const ids=new Set<string>();
    dto.horses.forEach((h,i)=>{
      const passport=h.passportNo.toLocaleLowerCase();
      if(seen.has(passport))fields[`horses.${i}.passportNo`]='Định danh bị trùng trong đơn.';seen.add(passport);
      if(h.id&&ids.has(h.id))fields[`horses.${i}.name`]='Ngựa bị lặp trong đơn.';if(h.id)ids.add(h.id);
      if(h.birthDate&&h.birthDate>todayVn)fields[`horses.${i}.birthDate`]='Ngày sinh không được ở tương lai.';
      if(h.birthDate&&h.birthDate<'1000-01-01')fields[`horses.${i}.birthDate`]='Ngày sinh không hợp lệ.';
    });
    if(Object.keys(fields).length)throw fieldError(fields);
    return dto;
  }

  async submit(user: User,id: string,confirmHorseLocation=false) {
    try {return await this.db.transaction(async m=>{
      const order=await this.owned(m,user,id,true);
      if(!editable.includes(order.status))throw new ConflictException('Đơn không ở trạng thái được gửi.');
      const previous=await this.repository.findSubmittedHorses(m, [id]);
      let previousSubmission: SubmittedSchedule | null = null;
      if (order.status === 'NEED_INFO') {
        const [latestSubmit] = await this.repository.findLatestSubmitAudit(m, [id]);
        previousSubmission = parseSubmittedSchedule(latestSubmit?.new_value);
      }
      const dto=await this.validated(this.payload(order,previous), { status: order.status, previousSubmission });
      if(dto.booking){
        if(!dto.booking.termsAccepted)throw fieldError({booking:'Bạn cần đồng ý điều khoản vận chuyển.'});
        for(const contact of [dto.booking.sender,dto.booking.recipient])if(!contact.name||!contact.phone||!contact.address)throw fieldError({booking:'Điền đủ tên, điện thoại và địa chỉ của người gửi, người nhận.'});
        const capacity=dto.booking.vehicleCapacity??{LIGHT:2,MEDIUM:6,HEAVY:9}[dto.booking.vehicleClass];
        if(dto.horses.length>capacity)throw fieldError({booking:'Số ngựa vượt sức chứa của hạng xe.'});
        await m.query('UPDATE orders SET booking_details=? WHERE id=?',[JSON.stringify(dto.booking),id]);
      }
      // F-13: chuyến quốc tế phải nộp đủ giấy tờ thông quan nhóm A trước khi gửi đơn.
      const clearance=await clearanceProblems(m,id,'submitted',true);
      if(clearance.length)throw new ConflictException({code:'CLEARANCE_REQUIRED',message:clearance.join(' ')});
      const location=await checkHorseLocation(m,{ownerId:String(user.id),origin:{address:dto.originAddress,country:dto.originCountry},horses:dto.horses,saved:order.horse_location_check,confirmed:confirmHorseLocation});
      if(location||order.horse_location_check)await m.query('UPDATE orders SET horse_location_check=? WHERE id=?',[location&&JSON.stringify(location),id]);
      const kept=new Set<string>();
      for(const [index,h] of dto.horses.entries()) {
        // IDs belong to this order only. Never accept another customer's horse ID.
        const current=h.id?previous.find((x:Row)=>String(x.id)===h.id):previous.find((x:Row)=>x.passport_no.toLowerCase()===h.passportNo.toLowerCase());
        if(h.id&&!current)throw fieldError({[`horses.${index}.name`]:'Ngựa không thuộc đơn này.'});
        if(current&&kept.has(String(current.id)))throw fieldError({[`horses.${index}.passportNo`]:'Ngựa bị lặp trong đơn.'});
        const [profile]=await m.query('SELECT * FROM customer_horse_profiles WHERE passport_no=? FOR UPDATE',[h.passportNo]);
        if(h.profileId){const [owned]=await m.query('SELECT * FROM customer_horse_profiles WHERE id=? AND owner_id=? FOR UPDATE',[h.profileId,user.id]);
          if(!owned||String(owned.passport_no).toLowerCase()!==h.passportNo.toLowerCase())throw fieldError({[`horses.${index}.passportNo`]:'Hồ sơ ngựa đã thay đổi hoặc không thuộc bạn. Hãy chọn lại.'});}
        if(profile&&String(profile.owner_id)!==String(user.id))throw fieldError({[`horses.${index}.passportNo`]:'Định danh này đã được sử dụng.'});
        if(!profile)await m.query('INSERT INTO customer_horse_profiles(owner_id,name,passport_no,payload) VALUES (?,?,?,?)',[user.id,h.name,h.passportNo,JSON.stringify(h)]);
        // Chỉ chặn lần gửi đầu: đơn cũ bị yêu cầu bổ sung vẫn gửi lại được.
        if(order.status==='DRAFT'){
          const [photo]=await m.query("SELECT f.id FROM customer_profile_files f JOIN customer_horse_profiles p ON p.id=f.profile_id WHERE p.passport_no=? AND p.owner_id=? AND f.kind='PHOTO' LIMIT 1",[h.passportNo,user.id]);
          if(!photo)throw fieldError({[`horses.${index}.name`]:`Ngựa ${h.name} chưa có ảnh. Hãy tải ít nhất một ảnh trong Hồ sơ ngựa trước khi gửi đơn.`});
        }
        const [occupied]=await m.query(`SELECT o.order_code FROM horses h JOIN orders o ON o.id=h.order_id LEFT JOIN specialist_assessments a ON a.order_id=o.id WHERE h.passport_no=? AND h.owner_id=? AND h.order_status<>'REMOVED' AND o.id<>? AND o.status NOT IN ('DRAFT','DELIVERED','CANCELLED','REJECTED') AND (a.status IS NULL OR a.status<>'REJECTED') LIMIT 1 FOR UPDATE`,[h.passportNo,user.id,id]);
        if(occupied)throw new ConflictException('Ngựa '+h.name+' đang thuộc đơn '+occupied.order_code+'. Chỉ được đặt chuyến mới khi đơn trước đã hoàn thành, bị hủy hoặc từ chối.');
        if(current){
          kept.add(String(current.id));
          await this.repository.updateHorse(m, [h.name,h.passportNo,h.breed||null,h.birthDate||null,h.sex||null,h.coatColor||null,h.note||null,current.id]);
        }else await this.repository.insertHorse(m, [id,user.id,h.name,h.passportNo,h.breed||null,h.birthDate||null,h.sex||null,h.coatColor||null,h.note||null]);
      }
      for(const horse of previous)if(!kept.has(String(horse.id)))await this.repository.deleteHorse(m, [horse.id]);
      await this.repository.markPending(m, [dto.originAddress,dto.destinationAddress,id]);
      const managers=await this.repository.findManagers(m, []);
      for(const manager of managers)await this.notify(m,manager.id,id,'ORDER_SUBMITTED',`Đơn ${order.order_code} đang chờ duyệt.`);
      await this.audit(m,user,id,'SUBMIT',{status:order.status,horses:previous},{status:'PENDING',...dto});
      return {id,status:'PENDING'};
    });}catch(e){
      if(dbCode(e)==='ER_DUP_ENTRY')throw new ConflictException('Định danh ngựa vừa được dùng ở một đơn khác. Hãy kiểm tra lại.');
      if(dbCode(e)==='ER_ROW_IS_REFERENCED_2')throw new ConflictException('Không thể bỏ ngựa đã có hồ sơ hoặc lịch sử. Các thay đổi chưa được gửi.');
      throw e;
    }
  }

  async review(user: User,id: string,dto: ReviewDto) {
    if(dto.decision!=='APPROVED'&&!dto.reason?.trim())throw fieldError({reason:'Cần nêu lý do hoặc nội dung bổ sung.'});
    return this.db.transaction(async m=>{
      const order=await this.owned(m,user,id,true);
      if(order.status!=='PENDING')throw new ConflictException('Chỉ duyệt đơn đang chờ duyệt.');
      if(dto.decision==='APPROVED'){
        if(!dto.coordinatorId)throw fieldError({coordinatorId:'Chọn điều phối viên phụ trách chuyến.'});
        if(!dto.specialistId)throw fieldError({specialistId:'Chọn thẩm định viên phụ trách hồ sơ.'});
        const [coordinator]=await this.repository.lockCoordinator(m, [dto.coordinatorId]);
        if(!coordinator)throw fieldError({coordinatorId:'Điều phối viên không hoạt động.'});
        const [specialist]=await this.repository.lockSpecialist(m, [dto.specialistId]);
        if(!specialist)throw fieldError({specialistId:'Thẩm định viên không hoạt động.'});
        const horses:Row[]=await this.repository.findActiveHorses(m, [id]);
        if(!horses.length||horses.some(h=>h.order_status!=='NORMAL'))throw new ConflictException('Cần xử lý ngựa bị đánh dấu trước khi duyệt.');
        // Khung giờ/ngày đón là mong muốn của khách: không chặn duyệt đơn hợp lệ khi khung giờ đã kết thúc.
        const snapshot: Requirements = {version:2,horses:horses.map(h=>({horseId:String(h.id),documents:[],authorityIds:[]}))};
        const types=await requiredHorseDocuments(m);
        if(types.length!==3)throw new ConflictException('Chưa cấu hình đủ 3 giấy tờ ngựa bắt buộc.');
        for(const expected of snapshot.horses){
          for(const type of types){
            expected.documents.push({documentTypeId:String(type.id)});
            await this.repository.ensureDocument(m,[expected.horseId,type.id,expected.horseId,type.id]);
          }
        }
        // Staged profile documents enter review; they are never automatically approved.
        const staged=await m.query(`SELECT d.id AS document_id,f.*,p.owner_id,JSON_UNQUOTE(JSON_EXTRACT(p.payload,'$.documentNote')) profile_note FROM documents d JOIN horses h ON h.id=d.horse_id
          JOIN customer_horse_profiles p ON p.passport_no=h.passport_no AND p.owner_id=h.owner_id
          JOIN customer_profile_files f ON f.profile_id=p.id AND f.kind='DOCUMENT' AND f.slot=CAST(d.document_type_id AS CHAR)
          WHERE h.order_id=? AND d.status='NOT_SUBMITTED' AND f.id=(SELECT MAX(f2.id) FROM customer_profile_files f2 WHERE f2.profile_id=p.id AND f2.kind='DOCUMENT' AND f2.slot=f.slot)`,[id]);
        for(const file of staged){
          const attachment=await m.query('INSERT INTO attachments(original_name,file_type,size_bytes,storage_path,uploaded_by) VALUES (?,?,?,?,?)',[file.original_name,file.file_type,file.size_bytes,file.storage_path,file.owner_id]);
          await m.query('INSERT INTO document_versions(document_id,version_no,attachment_id,uploaded_by,uploaded_at) VALUES (?,1,?,?,UTC_TIMESTAMP())',[file.document_id,attachment.insertId,file.owner_id]);
          await m.query("UPDATE documents SET status='SUBMITTED' WHERE id=?",[file.document_id]);
          await m.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,new_value,reason) VALUES (?,'DOCUMENT',?,'UPLOAD_VERSION',?,?)",[user.id,file.document_id,JSON.stringify({status:'SUBMITTED',source:'CUSTOMER_PROFILE',attachmentId:String(attachment.insertId)}),file.profile_note||null]);
        }
        await m.query("INSERT INTO specialist_assessments(order_id,specialist_id,accepted_at) VALUES (?,?,UTC_TIMESTAMP())",[id,specialist.id]);
        await m.query("INSERT INTO audit_logs(actor_id,entity_type,entity_id,action,new_value) VALUES (?,'ORDER',?,'ASSESSMENT_ASSIGNED',?)",[user.id,id,JSON.stringify({specialistId:String(specialist.id)})]);
        await this.notify(m,String(specialist.id),id,'ASSESSMENT_ASSIGNED',`Bạn được phân công thẩm định hồ sơ đơn ${order.order_code}.`);
        await m.query('UPDATE orders SET requirements_snapshot=? WHERE id=?', [JSON.stringify(snapshot), id]);
        await this.repository.insertTrip(m, [id,coordinator.id]);
        await this.notify(m,coordinator.id,id,'ORDER_ASSIGNED',`Bạn phụ trách lập kế hoạch cho đơn ${order.order_code}.`);
      }
      await this.repository.recordReview(m, [dto.decision,dto.reason?.trim()||null,user.id,id]);
      const label={APPROVED:'đã được duyệt',REJECTED:'bị từ chối',NEED_INFO:'cần bổ sung thông tin'}[dto.decision];
      await this.notify(m,order.customer_id,id,'ORDER_REVIEWED',reviewNotice(order.order_code,label,dto.reason));
      if(dto.decision==='REJECTED')await this.notify(m,String(user.id),id,'ORDER_REJECTED',`Đã từ chối đơn ${order.order_code}.`);
      await this.audit(m,user,id,'REVIEW',{status:order.status},{status:dto.decision,coordinatorId:dto.coordinatorId,specialistId:dto.specialistId},dto.reason);
      return {id,status:dto.decision};
    });
  }
}

