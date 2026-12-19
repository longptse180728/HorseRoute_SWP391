import { randomBytes } from 'crypto';
import { paymentUrl, queryVnp, verifyVnp, vnpayConfigured, vnpConfig, vnpDate, vnpFailure, VnpParams } from './vnpay';
import { DataSource, EntityManager } from 'typeorm';
import { User } from '../users/users.model';
import { Role } from '@my-project/shared';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '../../shared/core/error.response';
import { socketService, PaymentEventPayload } from '../../shared/socket/socket.service';
import { CreatePaymentSessionDto, CompletePaymentSessionDto } from './payments.validation';
import { settleReceipt } from './payment-notices';
import { Logger, safeError } from '../../shared/utils/logger.util';

const logger = new Logger('Payments');
const MINUTE = 60_000;
/** Khách có 15 phút để trả; thêm thời gian cho ngân hàng phản hồi rồi mới coi là bỏ dở. */
const VNPAY_ABANDON_MS = 30 * MINUTE;
const VNPAY_QUERY_GAP_MS = 10_000;
const REVIEW_PREFIX = 'Cần đối soát: ';

export class PaymentsService {
  constructor(private readonly db: DataSource) { }

  private access(user: User, owner: unknown, write = false) {
    if ((!write && user.role === Role.MANAGER) || (user.role === Role.CUSTOMER && String(owner) === String(user.id))) return;
    throw new ForbiddenException('Bạn không có quyền thực hiện thao tác thanh toán này.');
  }
  private payable(status: string) {
    if (!['APPROVED', 'PREPARING', 'READY', 'IN_TRANSIT', 'DELIVERED'].includes(status)) throw new ConflictException('Đơn hàng không còn cho phép thanh toán.');
  }
  private validQuote(quote: any, paid: number) {
    if (paid < Number(quote.deposit) && quote.expires_at && new Date(quote.expires_at).getTime() <= Date.now()) throw new ConflictException('Báo giá đã hết hạn đặt cọc.');
  }
  async createSession(user: User, dto: CreatePaymentSessionDto) { return this.buildSession(user, dto, false); }
  async createVnpay(user: User, dto: CreatePaymentSessionDto, ip: string) {
    vnpConfig();
    // Khách có thể vừa trả xong ở lần trước mà IPN chưa tới: hỏi lại VNPAY trước để không thu hai lần.
    const open = await this.db.query(
      "SELECT * FROM payment_sessions WHERE order_id=? AND customer_id=? AND status='PENDING' AND session_code LIKE 'VNP%' AND created_at > UTC_TIMESTAMP(3) - INTERVAL 1 DAY ORDER BY id DESC LIMIT 3",
      [dto.orderId, user.id]
    );
    await Promise.all(open.map((row: any) => this.reconcile(row)));
    const session = await this.buildSession(user, dto, true);
    const [{ created_at: createdAt }] = await this.db.query('SELECT created_at FROM payment_sessions WHERE id=?', [session.sessionId]);
    return { sessionCode: session.sessionCode, paymentUrl: paymentUrl(session.sessionCode, session.amount, ip, new Date(createdAt)) };
  }
  private async buildSession(user: User, dto: CreatePaymentSessionDto, gateway: boolean) {
    const [order] = await this.db.query('SELECT * FROM orders WHERE id=?', [dto.orderId]);
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');

    this.access(user, order.customer_id, true);
    this.payable(order.status);

    const [quote] = await this.db.query(
      "SELECT * FROM order_quotes WHERE order_id=? AND status='APPROVED' ORDER BY id DESC LIMIT 1",
      [dto.orderId]
    );
    if (!quote) throw new ConflictException('Đơn hàng chưa có báo giá được phê duyệt.');

    const [paidRow] = await this.db.query(
      'SELECT COALESCE(SUM(amount), 0) AS paid FROM order_receipts WHERE order_id=?',
      [dto.orderId]
    );

    const total = Number(quote.total);
    const paid = Number(paidRow.paid);
    const deposit = Number(quote.deposit);
    this.validQuote(quote, paid);
    const balance = Math.max(0, total - paid);

    let amount = 0;
    if (dto.paymentType === 'DEPOSIT') {
      if (paid >= deposit) {
        throw new BadRequestException('Đơn hàng đã hoàn tất đặt cọc.');
      }
      amount = deposit - paid;
    } else {
      if (paid < deposit) {
        throw new BadRequestException('Đơn hàng cần hoàn tất đặt cọc trước khi thanh toán phần còn lại.');
      }
      if (balance <= 0) {
        throw new BadRequestException('Đơn hàng đã được thanh toán đầy đủ.');
      }
      amount = balance;
    }

    // Bấm lại khi phiên mô phỏng còn hạn thì dùng tiếp phiên đó. Phiên VNPay luôn tạo mới vì mỗi mã chỉ mở cổng được một lần.
    const [open] = gateway ? [] : await this.db.query(
      `SELECT id, session_code FROM payment_sessions
       WHERE order_id=? AND quote_id=? AND payment_type=? AND payment_method=? AND amount=? AND status='PENDING'
         AND session_code NOT LIKE 'VNP%' AND created_at > UTC_TIMESTAMP(3) - INTERVAL 10 MINUTE
       ORDER BY id DESC LIMIT 1`,
      [dto.orderId, quote.id, dto.paymentType, dto.paymentMethod, amount]
    );
    const rand = Math.floor(1000 + Math.random() * 9000);
    const sessionCode: string = open?.session_code ?? (gateway ? "VNP" + randomBytes(16).toString("hex") : `PAY-${order.order_code}-${Date.now().toString(36).toUpperCase()}-${rand}`);

    const insertResult = open ? { insertId: open.id } : await this.db.query(
      `INSERT INTO payment_sessions (session_code, order_id, quote_id, customer_id, payment_type, payment_method, amount, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [sessionCode, dto.orderId, quote.id, order.customer_id, dto.paymentType, dto.paymentMethod, amount]
    );

    const mockInfo = this.getMockPaymentDetails(dto.paymentMethod, order.order_code, amount, sessionCode);

    return {
      sessionId: String(insertResult.insertId),
      sessionCode,
      orderId: String(dto.orderId),
      orderCode: order.order_code,
      paymentType: dto.paymentType,
      paymentMethod: dto.paymentMethod,
      amount,
      total,
      paid,
      balance,
      deposit,
      ...mockInfo,
    };
  }

  async completeSession(user: User, sessionCode: string, dto: CompletePaymentSessionDto) {
    return this.settle(user, sessionCode, dto);
  }
  private async settle(user: User, sessionCode: string, dto: CompletePaymentSessionDto, verified?: VnpParams) {
    let event: PaymentEventPayload | undefined;
    const result = await this.db.transaction(async (m: EntityManager) => {
      const [identity] = await m.query('SELECT order_id FROM payment_sessions WHERE session_code=?', [sessionCode]);
      if (!identity) throw new NotFoundException('Không tìm thấy phiên thanh toán.');
      await m.query('SELECT id FROM orders WHERE id=? FOR UPDATE', [identity.order_id]);
      const [session] = await m.query(
        'SELECT s.*, o.order_code, o.customer_id AS order_customer_id, o.status AS order_status FROM payment_sessions s JOIN orders o ON o.id=s.order_id WHERE s.session_code=? FOR UPDATE',
        [sessionCode]
      );

      if (!session) {
        throw new NotFoundException('Không tìm thấy phiên thanh toán.');
      }

      this.access(user, session.customer_id, true);
      if (sessionCode.startsWith('VNP') && !verified) throw new ForbiddenException('Chỉ VNPAY được xác nhận giao dịch này.');
      if (verified && verified.vnp_Amount !== String(Number(session.amount) * 100)) throw new BadRequestException('Sai số tiền giao dịch.');

      // Idempotency check: duplicate submissions must never charge twice
      if (session.status !== 'PENDING') {
        throw new ConflictException(`Phiên thanh toán đã được xử lý với kết quả "${session.status}". Không ghi nhận lại.`);
      }

      if (!verified && dto.result === 'SUCCESS' && Date.now() - new Date(session.created_at).getTime() >= 15 * 60 * 1000) throw new ConflictException('Phiên thanh toán đã hết hạn. Vui lòng tạo phiên mới.');
      const amount = Number(session.amount);

      if (dto.result === 'FAILED' || dto.result === 'CANCELLED') {
        await m.query(
          `UPDATE payment_sessions SET status=?, failure_reason=?, completed_at=UTC_TIMESTAMP(3) WHERE id=?`,
          [dto.result, dto.failureReason || (dto.result === 'CANCELLED' ? 'Khách hàng hủy giao dịch' : 'Mô phỏng thanh toán thất bại'), session.id]
        );

        const [paidRow] = await m.query(
          'SELECT COALESCE(SUM(amount), 0) AS paid FROM order_receipts WHERE order_id=?',
          [session.order_id]
        );
        const [quote] = await m.query('SELECT total FROM order_quotes WHERE id=?', [session.quote_id]);
        const total = Number(quote?.total || 0);
        const paid = Number(paidRow?.paid || 0);

        event = {
          orderId: String(session.order_id),
          orderCode: session.order_code,
          customerId: String(session.customer_id),
          paymentType: session.payment_type,
          paymentMethod: session.payment_method,
          amount,
          status: dto.result,
          paid,
          total,
          balance: Math.max(0, total - paid),
          message: dto.result === 'CANCELLED' ? 'Giao dịch đã được hủy.' : 'Thanh toán không thành công.',
        };

        return {
          sessionCode,
          status: dto.result,
          orderId: String(session.order_id),
          amount,
          paid,
          total,
          balance: Math.max(0, total - paid),
        };
      }

      this.payable(session.order_status);
      // Result is SUCCESS
      const [quote] = await m.query('SELECT * FROM order_quotes WHERE id=? FOR UPDATE', [session.quote_id]);
      if (!quote || quote.status !== 'APPROVED') {
        throw new ConflictException('Báo giá không còn hiệu lực.');
      }

      const [paidRow] = await m.query(
        'SELECT COALESCE(SUM(amount), 0) AS paid FROM order_receipts WHERE order_id=? FOR UPDATE',
        [session.order_id]
      );
      const paidBefore = Number(paidRow.paid);
      const total = Number(quote.total);
      const deposit = Number(quote.deposit);

      if (!verified) this.validQuote(quote, paidBefore);
      const due = session.payment_type === 'DEPOSIT' ? deposit - paidBefore : total - paidBefore;
      if (amount <= 0 || due !== amount || (session.payment_type === 'BALANCE' && paidBefore < deposit)) throw new ConflictException('Số tiền cần trả đã thay đổi. Vui lòng tạo phiên thanh toán mới.');
      if (paidBefore + amount > total) {
        throw new BadRequestException('Số tiền thanh toán vượt quá số dư cần trả.');
      }

      const reference = verified ? `VNPAY-${verified.vnp_TransactionNo}` : `SIM-${session.session_code}`;
      const [dup] = await m.query('SELECT id FROM order_receipts WHERE reference=?', [reference]);
      if (dup) {
        throw new ConflictException('Giao dịch đã được ghi nhận trước đó.');
      }

      // Mark session SUCCESS
      await m.query(
        `UPDATE payment_sessions SET status='SUCCESS', completed_at=UTC_TIMESTAMP(3) WHERE id=?`,
        [session.id]
      );

      // Insert order receipt
      await m.query(
        `INSERT INTO order_receipts (order_id, quote_id, amount, method, source, session_id, reference, received_at, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), ?)`,
        [session.order_id, session.quote_id, amount, verified ? (verified.vnp_CardType === 'QRCODE' ? 'BANK_TRANSFER' : verified.vnp_CardType === 'INTCARD' ? 'CARD' : session.payment_method) : session.payment_method, verified ? 'VNPAY_SANDBOX' : 'ONLINE_SIMULATION', session.id, reference, user.id]
      );

      const newPaid = paidBefore + amount;
      const newBalance = Math.max(0, total - newPaid);

      // Check order status updates:
      // If paid >= deposit and current order is APPROVED, advance to PREPARING
      const nextOrderStatus = await settleReceipt(m, {
        orderId: session.order_id, orderCode: session.order_code, orderStatus: session.order_status,
        deposit, total, paidAfter: newPaid, actorId: user.id,
      });

      // Record audit for receipt
      await m.query(
        "INSERT INTO audit_logs (actor_id, entity_type, entity_id, action, new_value, reason) VALUES (?, 'RECEIPT', ?, ?, ?, ?)",
        [user.id, session.order_id, verified ? 'VNPAY_PAYMENT' : 'SIMULATION_PAYMENT', JSON.stringify({ sessionCode, amount, method: session.payment_method, type: session.payment_type }), verified ? 'VNPAY Sandbox đã xác nhận giao dịch' : 'Khách thanh toán trực tuyến mô phỏng']
      );

      // In-app notifications for Manager and Customer
      const managers = await m.query("SELECT id FROM users WHERE role='MANAGER' AND account_status='ACTIVE'");
      const paymentLabel = session.payment_type === 'DEPOSIT' ? 'đặt cọc' : 'thanh toán phần còn lại';
      const notifContent = `Đơn ${session.order_code} vừa được ${paymentLabel} thành công: ${amount.toLocaleString('vi-VN')} đ (${verified ? 'VNPAY Sandbox' : 'Mô phỏng'}).`;

      for (const mgr of managers) {
        await m.query(
          "INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel) VALUES (?, 'PAYMENT_RECEIVED', ?, 'ORDER', ?, 'IN_APP')",
          [mgr.id, notifContent, session.order_id]
        );
      }

      await m.query(
        "INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel) VALUES (?, 'PAYMENT_SUCCESS', ?, 'ORDER', ?, 'IN_APP')",
        [session.customer_id, `Bạn đã ${paymentLabel} thành công ${amount.toLocaleString('vi-VN')} đ cho đơn ${session.order_code}.`, session.order_id]
      );

      // Broadcast WebSocket
      event = {
        orderId: String(session.order_id),
        orderCode: session.order_code,
        customerId: String(session.customer_id),
        paymentType: session.payment_type,
        paymentMethod: session.payment_method,
        amount,
        status: 'SUCCESS',
        paid: newPaid,
        total,
        balance: newBalance,
        orderStatus: nextOrderStatus,
        message: 'Thanh toán thành công.',
      };

      return {
        sessionCode,
        status: 'SUCCESS',
        orderId: String(session.order_id),
        orderCode: session.order_code,
        amount,
        paid: newPaid,
        total,
        balance: newBalance,
        orderStatus: nextOrderStatus,
      };
    });
    if (event) socketService.notifyPayment(event);
    return result;
  }

  async vnpayIpn(query: unknown) {
    const p = verifyVnp(query); if (!p) return { RspCode: '97', Message: 'Invalid signature' };
    const [session] = await this.db.query('SELECT * FROM payment_sessions WHERE session_code=?', [p.vnp_TxnRef]);
    if (!session || !String(session.session_code).startsWith('VNP')) return { RspCode: '01', Message: 'Order not found' };
    return this.confirmVnpay(session, p);
  }

  /** Ghi nhận kết quả VNPAY đã kiểm chữ ký, dùng chung cho IPN, trang trả về và lệnh tra cứu. Gọi lại nhiều lần không ghi hai lần. */
  private async confirmVnpay(session: any, p: VnpParams) {
    if (p.vnp_Amount !== String(Number(session.amount) * 100)) return { RspCode: '04', Message: 'Invalid amount' };
    if (session.status !== 'PENDING') return { RspCode: '02', Message: 'Already confirmed' };
    const success = p.vnp_ResponseCode === '00' && p.vnp_TransactionStatus === '00';
    const created = new Date(session.created_at).getTime();
    if (success && (!/^\d{14}$/.test(p.vnp_PayDate || '') || p.vnp_PayDate < vnpDate(new Date(created - MINUTE)) || p.vnp_PayDate > vnpDate(new Date(created + VNPAY_ABANDON_MS)) || !/^\d+$/.test(p.vnp_TransactionNo || '') || p.vnp_TransactionNo === '0')) return { RspCode: '99', Message: 'Invalid transaction time or reference' };
    // 04: ngân hàng đã trừ tiền nhưng VNPAY chưa hoàn tất; 07: đã trừ tiền, nghi ngờ gian lận.
    const held = !success && (p.vnp_ResponseCode === '07' || ['04', '07'].includes(p.vnp_TransactionStatus));
    try {
      if (held) await this.holdForReview(session, p, 'VNPAY đang giữ giao dịch để kiểm tra.');
      else await this.settle({ id: String(session.customer_id), role: Role.CUSTOMER } as User, session.session_code, { result: success ? 'SUCCESS' : p.vnp_ResponseCode === '24' ? 'CANCELLED' : 'FAILED', failureReason: success ? undefined : vnpFailure(p.vnp_ResponseCode) }, p);
      return { RspCode: '00', Message: 'Confirmed' };
    } catch (error) {
      const [current] = await this.db.query('SELECT status FROM payment_sessions WHERE id=?', [session.id]);
      if (current?.status !== 'PENDING') return { RspCode: '02', Message: 'Already confirmed' };
      // Tiền đã vào nhưng đơn không còn nhận được (đã trả ở lần khác, đơn hủy, báo giá đổi): không được để mất dấu.
      if (success && (error instanceof ConflictException || error instanceof BadRequestException)) {
        try { await this.holdForReview(session, p, error.message); return { RspCode: '00', Message: 'Confirmed' }; }
        catch (inner) { logger.error('vnpay_review_failed', { ...safeError(inner), sessionId: session.id }); }
      } else logger.error('vnpay_confirm_failed', { ...safeError(error), sessionId: session.id });
      return { RspCode: '99', Message: 'Unable to confirm' };
    }
  }

  /** Đóng phiên và báo quản lý đối soát, hoàn tiền; không ghi vào công nợ của đơn. */
  private async holdForReview(session: any, p: VnpParams, why: string) {
    await this.db.transaction(async (m: EntityManager) => {
      const [current] = await m.query('SELECT s.status, o.order_code FROM payment_sessions s JOIN orders o ON o.id=s.order_id WHERE s.id=? FOR UPDATE', [session.id]);
      if (current?.status !== 'PENDING') return;
      const amount = Number(session.amount).toLocaleString('vi-VN'), no = p.vnp_TransactionNo || session.session_code;
      await m.query("UPDATE payment_sessions SET status='FAILED', failure_reason=?, completed_at=UTC_TIMESTAMP(3) WHERE id=?", [`${REVIEW_PREFIX}${why}`.slice(0, 500), session.id]);
      await m.query("INSERT INTO audit_logs (actor_id, entity_type, entity_id, action, new_value, reason) VALUES (?, 'ORDER', ?, 'VNPAY_REVIEW_REQUIRED', ?, ?)",
        [session.customer_id, session.order_id, JSON.stringify({ sessionCode: session.session_code, amount: Number(session.amount), transactionNo: p.vnp_TransactionNo }), why.slice(0, 500)]);
      const notify = (to: unknown, content: string) => m.query("INSERT INTO notifications (recipient_id, event_type, content, related_type, related_id, channel) VALUES (?, 'PAYMENT_REVIEW', ?, 'ORDER', ?, 'IN_APP')", [to, content, session.order_id]);
      const managers = await m.query("SELECT id FROM users WHERE role='MANAGER' AND account_status='ACTIVE'");
      for (const mgr of managers) await notify(mgr.id, `Đơn ${current.order_code}: VNPAY nhận ${amount} đ (giao dịch ${no}) nhưng không ghi vào đơn được. ${why} Cần đối soát và hoàn tiền cho khách.`);
      await notify(session.customer_id, `Khoản ${amount} đ cho đơn ${current.order_code} (giao dịch ${no}) đang chờ quản lý đối soát. Vui lòng không thanh toán lại khoản này.`);
    });
  }

  private readonly lastQuery = new Map<string, number>();
  /** Hỏi VNPAY kết quả một phiên còn treo. Mỗi phiên hỏi cách nhau ít nhất 10 giây. Trả về false khi VNPAY không trả lời được. */
  private async reconcile(session: any) {
    const code = String(session.session_code), now = Date.now();
    if (now - (this.lastQuery.get(code) ?? 0) < VNPAY_QUERY_GAP_MS) return;
    for (const [key, at] of this.lastQuery) if (now - at >= VNPAY_QUERY_GAP_MS) this.lastQuery.delete(key);
    this.lastQuery.set(code, now);
    const p = await queryVnp(code, new Date(session.created_at));
    if (!p) return false;
    const status = p.vnp_ResponseCode === '00' && p.vnp_TransactionType === '01' ? p.vnp_TransactionStatus : '';
    if (['00', '02', '04', '07'].includes(status)) { await this.confirmVnpay(session, p); return; }
    // Chưa trả (01) hoặc VNPAY không có giao dịch (91): quá hạn thì đóng, chưa quá hạn thì chờ tiếp.
    if ((status === '01' || p.vnp_ResponseCode === '91') && now - new Date(session.created_at).getTime() > VNPAY_ABANDON_MS) {
      await this.db.query("UPDATE payment_sessions SET status='FAILED', failure_reason=?, completed_at=UTC_TIMESTAMP(3) WHERE id=? AND status='PENDING'", [vnpFailure('11'), session.id]);
    }
  }

  async checkVnpay(user: User, sessionCode: string, returned?: Record<string, string>) {
    const [session] = await this.db.query('SELECT * FROM payment_sessions WHERE session_code=?', [sessionCode]);
    if (!session) throw new NotFoundException('Không tìm thấy phiên thanh toán.');
    this.access(user, session.customer_id);
    if (session.status === 'PENDING' && sessionCode.startsWith('VNP') && vnpayConfigured()) {
      // Địa chỉ trả về có chữ ký VNPAY đủ để kết luận hủy hoặc lỗi. Kết quả thành công thì hỏi lại VNPAY trước;
      // dịch vụ tra cứu không trả lời được mới dùng chính kết quả đã ký (cùng khóa, cùng các bước kiểm tra như IPN).
      const p = returned ? verifyVnp(returned) : null, signed = p?.vnp_TxnRef === sessionCode && p.vnp_ResponseCode ? p : null;
      if (signed && signed.vnp_ResponseCode !== '00') await this.confirmVnpay(session, signed);
      else if (await this.reconcile(session) === false && signed) await this.confirmVnpay(session, signed);
    }
    return this.getSession(user, sessionCode);
  }

  /** Khách đóng trình duyệt trước khi quay về và IPN không tới: định kỳ hỏi lại các phiên còn treo. */
  async reconcilePending() {
    if (!vnpayConfigured()) return;
    const rows = await this.db.query("SELECT * FROM payment_sessions WHERE status='PENDING' AND session_code LIKE 'VNP%' AND created_at < UTC_TIMESTAMP(3) - INTERVAL 2 MINUTE AND created_at > UTC_TIMESTAMP(3) - INTERVAL 1 DAY ORDER BY id LIMIT 20");
    for (const row of rows) {
      try { await this.reconcile(row); } catch (error) { logger.error('vnpay_reconcile_failed', { ...safeError(error), sessionId: row.id }); }
    }
  }
  private timer?: NodeJS.Timeout; private run?: Promise<void>;
  startVnpayReconcileJob() {
    if (this.timer) return;
    const tick = () => { this.run ??= this.reconcilePending().catch(error => logger.error('vnpay_reconcile_failed', safeError(error))).finally(() => { this.run = undefined; }); };
    this.timer = setInterval(tick, 5 * MINUTE); this.timer.unref(); tick();
  }
  async stopVnpayReconcileJob() { if (this.timer) clearInterval(this.timer); this.timer = undefined; await this.run; }

  async getSession(user: User, sessionCode: string) {
    const [session] = await this.db.query(
      `SELECT s.*, o.order_code, q.total, q.deposit
       FROM payment_sessions s
       JOIN orders o ON o.id=s.order_id
       JOIN order_quotes q ON q.id=s.quote_id
       WHERE s.session_code=?`,
      [sessionCode]
    );

    if (!session) throw new NotFoundException('Không tìm thấy phiên thanh toán.');

    this.access(user, session.customer_id);

    const mockInfo = this.getMockPaymentDetails(
      session.payment_method,
      session.order_code,
      Number(session.amount),
      session.session_code
    );

    return {
      sessionCode: session.session_code,
      orderId: String(session.order_id),
      orderCode: session.order_code,
      paymentType: session.payment_type,
      paymentMethod: session.payment_method,
      amount: Number(session.amount),
      status: session.status,
      createdAt: session.created_at,
      expiresAt: new Date(new Date(session.created_at).getTime() + 15 * 60 * 1000).toISOString(),
      completedAt: session.completed_at,
      failureReason: session.failure_reason,
      needsReview: String(session.failure_reason ?? '').startsWith(REVIEW_PREFIX),
      ...mockInfo,
    };
  }

  async getOrderPayments(user: User, orderId: string) {
    const [order] = await this.db.query('SELECT * FROM orders WHERE id=?', [orderId]);
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');

    this.access(user, order.customer_id);

    const [quote] = await this.db.query(
      "SELECT id, total, deposit, deposit_percent, expires_at FROM order_quotes WHERE order_id=? AND status='APPROVED' ORDER BY id DESC LIMIT 1",
      [orderId]
    );

    const receipts = await this.db.query(
      `SELECT r.id, r.amount, r.reference, r.method, r.source, r.received_at, u.full_name AS recorder_name
       FROM order_receipts r
       LEFT JOIN users u ON u.id=r.recorded_by
       WHERE r.order_id=?
       ORDER BY r.received_at DESC, r.id DESC`,
      [orderId]
    );

    const total = quote ? Number(quote.total) : 0;
    const deposit = quote ? Number(quote.deposit) : 0;
    const paid = receipts.reduce((sum: number, r: any) => sum + Number(r.amount), 0);
    const balance = Math.max(0, total - paid);

    return {
      orderId: String(orderId),
      orderCode: order.order_code,
      orderStatus: order.status,
      quote: quote ? { ...quote, total, deposit } : null,
      total,
      deposit,
      paid,
      balance,
      isDepositPaid: paid >= deposit && deposit > 0,
      isFullyPaid: paid >= total && total > 0,
      receipts: receipts.map((r: any) => ({
        id: String(r.id),
        amount: Number(r.amount),
        reference: r.reference,
        method: r.method,
        source: r.source,
        receivedAt: r.received_at,
        recorderName: r.recorder_name,
      })),
    };
  }

  private getMockPaymentDetails(method: string, orderCode: string, amount: number, sessionCode: string) {
    if (method === 'BANK_TRANSFER') {
      const content = `CK ${orderCode}`;
      const qrUrl = `https://img.vietqr.io/image/MB-0988889999-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(content)}`;
      return {
        bankDetails: {
          bankName: 'Ngân hàng TMCP Quân Đội (MB Bank)',
          accountNumber: '0988889999',
          accountHolder: 'CONG TY CP VAN CHUYEN NGUA VIET NAM',
          content,
          qrUrl,
        },
      };
    }

    if (method === 'E_WALLET') {
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(`VNPAY_SIM_${orderCode}_${amount}`)}`;
      return {
        walletDetails: {
          provider: 'Ví điện tử (MoMo / VNPay mô phỏng)',
          qrUrl,
          openAppUrl: `vnd.vnpay://simulate?code=${sessionCode}`,
        },
      };
    }

    return {
      cardDetails: {
        cardNumber: '4532 •••• •••• 8899',
        cardHolder: 'NGUYEN VAN A',
        expiry: '12/28',
        cvv: '888',
        cardBrand: 'VISA / MASTERCARD',
        mockNotice: 'Thông tin thẻ thử nghiệm mô phỏng. Không yêu cầu nhập thẻ thật.',
      },
    };
  }
}

