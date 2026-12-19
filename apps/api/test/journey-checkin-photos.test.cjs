'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');

const { Role, CrewRole, LegStatus, MilestoneType, OrderStatus, PlanStatus } = require('../../../packages/shared/dist');
const { TrackingService } = require('../dist/features/tracking/tracking.service');
const { trackingRoutes } = require('../dist/features/tracking/tracking.routes');
const { MAX_PHOTOS, MAX_CHECKIN_PHOTOS } = require('../dist/features/tracking/tracking.upload');
const { PublicTrackingService } = require('../dist/features/public-tracking/public-tracking.service');
const { errorHandler } = require('../dist/shared/middlewares/error.middleware');

const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

const makeFile = (name = 'proof.png', buf = PNG_BYTES) => ({ buffer: buf, originalname: name, size: buf.length });

const driverAccount = { id: '10', role: Role.DRIVER_ESCORT, email: 'driver@test.local', fullName: 'Tài xế A' };
const escortAccount = { id: '11', role: Role.DRIVER_ESCORT, email: 'escort@test.local', fullName: 'Hộ tống B' };
const outsiderDriver = { id: '99', role: Role.DRIVER_ESCORT, email: 'other@test.local', fullName: 'Tài xế khác' };
const customerOwner = { id: '20', role: Role.CUSTOMER, email: 'cust@test.local', fullName: 'Khách chủ đơn' };
const customerOther = { id: '21', role: Role.CUSTOMER, email: 'other-cust@test.local', fullName: 'Khách khác' };
const managerAccount = { id: '30', role: Role.MANAGER, email: 'mgr@test.local', fullName: 'Quản lý' };

function createMockRepo(overrides = {}) {
  const state = {
    milestones: [],
    checkins: [],
    attachments: [],
    audits: [],
    notifications: [],
    legStatus: overrides.legStatus ?? LegStatus.NOT_STARTED,
    orderStatus: overrides.orderStatus ?? OrderStatus.READY,
    actualDepartureAt: overrides.actualDepartureAt ?? null,
    actualArrivalAt: overrides.actualArrivalAt ?? null,
    nextMilestoneId: 100,
    nextCheckinId: 200,
    nextAttachmentId: 300,
  };

  const legSeq = overrides.seqNo ?? 1;
  const totalLegs = overrides.totalLegs ?? 1;
  const toLocationType = overrides.toLocationType ?? 'REST_STOP';

  const repo = {
    state,
    transaction: async work => work(repo),
    getMaxRetroactiveMinutes: async () => 1440,
    lockLegForUpdate: async legId => ({
      id: legId,
      tripId: '50',
      orderId: '500',
      orderCode: 'VCN-20261215-0001',
      orderStatus: state.orderStatus,
      planStatus: PlanStatus.APPROVED,
      seqNo: legSeq,
      toLocationType,
      status: state.legStatus,
      actualDepartureAt: state.actualDepartureAt,
      actualArrivalAt: state.actualArrivalAt,
      plannedBy: '40',
      customerId: customerOwner.id,
      desiredDepartureDate: null,
      bookingDetails: null,
    }),
    getDriverAssignment: async (_tripId, userId) => {
      if (userId === driverAccount.id) return { role: CrewRole.DRIVER };
      if (userId === escortAccount.id) return { role: CrewRole.ESCORT };
      return null;
    },
    hasMilestone: async (_legId, type) => state.milestones.some(m => m.milestoneType === type),
    lockAllTripLegs: async () => Array.from({ length: totalLegs }, (_, idx) => ({
      id: String(idx + 1),
      seqNo: idx + 1,
      status: idx + 1 < legSeq ? LegStatus.COMPLETED : idx + 1 === legSeq ? state.legStatus : LegStatus.NOT_STARTED,
    })),
    getDepartureBlockers: async () => overrides.blockers ?? [],
    getDeliveryClearance: async () => ({ orderId: '500', fullyPaid: true, cleared: overrides.cleared ?? true, exception: null }),
    updateOrderStatus: async (_orderId, status) => { state.orderStatus = status; },
    updateLegDeparture: async (_legId, at) => { state.legStatus = LegStatus.MOVING; state.actualDepartureAt = new Date(at); },
    updateLegArrival: async (_legId, at) => { state.legStatus = LegStatus.AT_STOP; state.actualArrivalAt = new Date(at); },
    updateLegStatus: async (_legId, status) => { state.legStatus = status; },
    touchLeg: async () => {},
    insertMilestone: async (legId, milestoneType, occurredAt, recordedBy) => {
      if (overrides.failInsertMilestone) throw new Error('DB_INSERT_FAILED');
      const id = String(++state.nextMilestoneId);
      state.milestones.push({ id, legId, milestoneType, occurredAt: new Date(occurredAt), recordedBy, recordedByName: driverAccount.fullName, actualRecipientName: null, actualRecipientPhone: null });
      return id;
    },
    getRestStops: async () => overrides.restStops ?? [
      { id: 'wp-rest-1', label: 'Điểm nghỉ 1', kind: 'REST_STOP', borderStage: null },
      { id: 'wp-border-1', label: 'Cửa khẩu Mộc Bài', kind: 'BORDER', borderStage: 'ARRIVED' },
    ],
    getWaypointCheckins: async () => state.checkins,
    insertWaypointCheckin: async (legId, waypointId, label, occurredAt) => {
      const id = String(++state.nextCheckinId);
      state.checkins.push({ id, legId, waypointId, label, occurredAt: new Date(occurredAt), recordedByName: driverAccount.fullName, kind: waypointId.includes('border') ? 'BORDER' : 'REST_STOP', borderStage: waypointId.includes('border') ? 'ARRIVED' : null });
      return id;
    },
    insertAttachmentRecord: async (originalName, fileType, sizeBytes, storagePath, uploadedBy, horseLogId, incidentId, caption, careActivityId, legMilestoneId, waypointCheckinId) => {
      if (overrides.failInsertAttachment) throw new Error('ATTACHMENT_INSERT_FAILED');
      const id = String(++state.nextAttachmentId);
      state.attachments.push({ id, originalName, fileType, sizeBytes, storagePath, uploadedBy, uploadedAt: new Date(), horseLogId, incidentId, caption, careActivityId, legMilestoneId, waypointCheckinId });
      return id;
    },
    getMilestoneAttachments: async ids => state.attachments.filter(a => a.legMilestoneId && ids.includes(a.legMilestoneId)),
    getWaypointCheckinAttachments: async ids => state.attachments.filter(a => a.waypointCheckinId && ids.includes(a.waypointCheckinId)),
    findAttachment: async id => {
      const found = state.attachments.find(a => a.id === id);
      if (!found) return undefined;
      return { ...found, tripId: '50' };
    },
    findTrip: async tripId => ({ id: tripId, orderId: '500', orderCode: 'VCN-20261215-0001', orderStatus: state.orderStatus, planStatus: PlanStatus.APPROVED, plannedBy: '40', plannedDepartureAt: null, plannedArrivalAt: null }),
    isJourneyPhotoVisibleToCustomer: async (attachmentId, customerId) => {
      const found = state.attachments.find(a => a.id === attachmentId && (a.legMilestoneId || a.waypointCheckinId));
      return Boolean(found && customerId === customerOwner.id);
    },
    findOrderForTimeline: async orderId => ({
      orderId,
      orderCode: 'VCN-20261215-0001',
      customerId: customerOwner.id,
      orderStatus: state.orderStatus,
      tripId: '50',
      planStatus: PlanStatus.APPROVED,
      plannedDepartureAt: new Date('2026-12-15T08:00:00Z'),
      plannedArrivalAt: new Date('2026-12-16T08:00:00Z'),
    }),
    getTripLegs: async () => [{
      id: '1', seqNo: 1, fromLocationId: '1', fromLocationName: 'TP.HCM', toLocationId: '2', toLocationName: 'Hà Nội',
      toLocationType, vehicleId: '1', vehicleCode: '51A-12345',
      plannedDepartureAt: new Date('2026-12-15T08:00:00Z'), plannedArrivalAt: new Date('2026-12-16T08:00:00Z'),
      status: state.legStatus, actualDepartureAt: state.actualDepartureAt, actualArrivalAt: state.actualArrivalAt,
      updatedAt: new Date(), updatedByName: driverAccount.fullName,
    }],
    getLegMilestones: async () => state.milestones,
    getLegMilestoneRecords: async () => state.milestones,
    hasMilestoneAttachments: async ids => state.attachments.some(a => a.legMilestoneId && ids.includes(a.legMilestoneId)),
    hasStoredAttachmentKeys: async keys => {
      if (overrides.failVerifyKeys) throw new Error('DB_CONN_LOST');
      if (typeof overrides.verifyKeysResult === 'boolean') return overrides.verifyKeysResult;
      return state.attachments.some(a => keys.includes(a.storagePath));
    },
    deleteMilestones: async ids => { state.milestones = state.milestones.filter(m => !ids.includes(m.id)); },
    updateLegCorrection: async (_legId, status, dep, arr) => { state.legStatus = status; state.actualDepartureAt = dep; state.actualArrivalAt = arr; },
    notifyStakeholders: async () => {},
    audit: async (...args) => { state.audits.push(args); },
    notify: async (...args) => { state.notifications.push(args); return '1'; },
  };
  return repo;
}

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hr-task09-'));
const prevProvider = process.env.DOCUMENT_STORAGE_PROVIDER;
const prevDir = process.env.DOCUMENT_STORAGE_DIR;

test.before(() => {
  process.env.DOCUMENT_STORAGE_PROVIDER = 'local';
  process.env.DOCUMENT_STORAGE_DIR = tempDir;
});

test.after(() => {
  if (prevProvider === undefined) delete process.env.DOCUMENT_STORAGE_PROVIDER;
  else process.env.DOCUMENT_STORAGE_PROVIDER = prevProvider;
  if (prevDir === undefined) delete process.env.DOCUMENT_STORAGE_DIR;
  else process.env.DOCUMENT_STORAGE_DIR = prevDir;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const storedFiles = () => fs.readdirSync(tempDir);

test('1. DEPARTED chặng 1 từ chối 0 ảnh, 6 ảnh, PDF và >5MB; không đổi trạng thái', async () => {
  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const now = new Date().toISOString();

  await assert.rejects(() => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, []), /1 đến 5 ảnh/);
  assert.equal(repo.state.orderStatus, OrderStatus.READY);
  assert.equal(repo.state.legStatus, LegStatus.NOT_STARTED);

  const six = Array.from({ length: 6 }, (_, i) => makeFile(`p${i}.png`));
  await assert.rejects(() => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, six), /Tối đa 5 ảnh/);

  await assert.rejects(() => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('bad.pdf', PDF_BYTES)]), /JPG hoặc PNG/);

  const tooBig = Buffer.concat([PNG_BYTES, Buffer.alloc(5 * 1024 * 1024)]);
  await assert.rejects(() => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('huge.png', tooBig)]), /5 MB/);

  assert.equal(storedFiles().length, 0, 'không để lại file mồ côi sau các request bị từ chối');
});

test('2. DEPARTED chặng 1 với 1 ảnh hợp lệ thành công và gắn leg_milestone_id; lặp lại bị 409 và dọn file', async () => {
  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const now = new Date().toISOString();

  const res = await service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('start.jpg', JPG_BYTES)]);
  assert.equal(res.orderStatus, OrderStatus.IN_TRANSIT);
  assert.equal(res.legStatus, LegStatus.MOVING);
  assert.equal(res.photos.length, 1);
  assert.equal(repo.state.attachments[0].legMilestoneId, res.milestoneId);
  assert.equal(repo.state.attachments[0].careActivityId, null);
  const filesAfterSuccess = storedFiles().length;

  // Retry / double-click: 409 Conflict và phải xóa file vừa upload thừa
  await assert.rejects(() => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('dup.png', PNG_BYTES)]), /đã được ghi nhận/);
  assert.equal(storedFiles().length, filesAfterSuccess, 'double-click không để lại file mồ côi');
});

test('3. Rollback xóa sạch file trên storage khi DB thất bại hoặc departure blocker từ chối', async () => {
  const beforeCount = storedFiles().length;
  const repoBlocker = createMockRepo({ blockers: [{ code: 'DOC', message: 'Thiếu giấy tờ' }] });
  const svcBlocker = new TrackingService(repoBlocker);
  await assert.rejects(
    () => svcBlocker.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('a.png'), makeFile('b.jpg', JPG_BYTES)]),
    /Thiếu giấy tờ/
  );
  assert.equal(storedFiles().length, beforeCount, 'blocker phải dọn sạch toàn bộ ảnh đã lưu');

  const repoDbErr = createMockRepo({ failInsertAttachment: true });
  const svcDbErr = new TrackingService(repoDbErr);
  await assert.rejects(
    () => svcDbErr.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('a.png')]),
    /ATTACHMENT_INSERT_FAILED/
  );
  assert.equal(storedFiles().length, beforeCount, 'lỗi DB phải dọn sạch file đã lưu');
});

test('4. Phân quyền: Driver không được phân công & Escort bị từ chối và không để lại file', async () => {
  const beforeCount = storedFiles().length;
  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const now = new Date().toISOString();

  await assert.rejects(() => service.recordMilestone(outsiderDriver, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('x.png')]), /không được phân công/);
  await assert.rejects(() => service.recordMilestone(escortAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('x.png')]), /Chỉ tài xế/);
  assert.equal(storedFiles().length, beforeCount);
});

test('5. Waypoint check-in: REST_STOP và BORDER đều bắt buộc 1–5 ảnh', async () => {
  const depAt = new Date(Date.now() - 60_000);
  const repo = createMockRepo({ legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt });
  const service = new TrackingService(repo);
  const now = new Date().toISOString();

  // REST_STOP với 0 ảnh -> 400
  await assert.rejects(() => service.recordWaypointCheckin(driverAccount, '1', 'wp-rest-1', { occurredAt: now }, []), /1 đến 5 ảnh/);

  // REST_STOP với 2 ảnh -> thành công, liên kết đúng waypoint_checkin_id
  const restRes = await service.recordWaypointCheckin(driverAccount, '1', 'wp-rest-1', { occurredAt: now }, [makeFile('r1.png'), makeFile('r2.jpg', JPG_BYTES)]);
  assert.equal(restRes.photos.length, 2);
  assert.equal(repo.state.attachments.filter(a => a.waypointCheckinId === restRes.checkinId).length, 2);

  await assert.rejects(() => service.recordWaypointCheckin(driverAccount, '1', 'wp-border-1', { occurredAt: now }, []), /1 đến 5 ảnh/);
  const borderRes = await service.recordWaypointCheckin(driverAccount, '1', 'wp-border-1', { occurredAt: new Date(Date.now() + 1000).toISOString() }, [makeFile('border.png')]);
  assert.equal(borderRes.photos.length, 1);
  assert.equal(repo.state.attachments.at(-1).waypointCheckinId, borderRes.checkinId);
});

test('6. DELIVERED chặng cuối bắt buộc 1–5 ảnh (test 5 ảnh); ARRIVED_AT_STOP điểm giao cuối không bắt buộc ảnh', async () => {
  const depAt = new Date(Date.now() - 120_000);
  const repo = createMockRepo({ legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt, toLocationType: 'REST_STOP' });
  const service = new TrackingService(repo);

  // ARRIVED_AT_STOP ở chặng cuối (điểm giao cuối): 0 ảnh vẫn thành công
  const arrived = await service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.ARRIVED_AT_STOP, occurredAt: new Date(Date.now() - 30_000).toISOString() }, []);
  assert.equal(arrived.legStatus, LegStatus.AT_STOP);

  // DELIVERED với 0 ảnh -> 400
  await assert.rejects(() => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DELIVERED, occurredAt: new Date().toISOString() }, []), /1 đến 5 ảnh/);

  // DELIVERED với đúng 5 ảnh -> thành công
  const five = Array.from({ length: 5 }, (_, i) => makeFile(`del-${i}.png`));
  const delivered = await service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DELIVERED, occurredAt: new Date().toISOString() }, five);
  assert.equal(delivered.orderStatus, OrderStatus.DELIVERED);
  assert.equal(delivered.photos.length, 5);
});

test('7. Multi-leg: ARRIVED_AT_STOP chặng trung gian REST_STOP bắt buộc ảnh; completeLeg & DEPARTED chặng 2 không bắt buộc ảnh', async () => {
  const depAt = new Date(Date.now() - 120_000);
  const repoMid = createMockRepo({ seqNo: 1, totalLegs: 2, legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt, toLocationType: 'REST_STOP' });
  const svcMid = new TrackingService(repoMid);

  await assert.rejects(() => svcMid.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.ARRIVED_AT_STOP, occurredAt: new Date().toISOString() }, []), /1 đến 5 ảnh/);
  const okMid = await svcMid.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.ARRIVED_AT_STOP, occurredAt: new Date().toISOString() }, [makeFile('mid.png')]);
  assert.equal(okMid.photos.length, 1);

  // Rời trạm nghỉ (completeIntermediateLeg) không yêu cầu ảnh
  const completed = await svcMid.completeIntermediateLeg(driverAccount, '1', { occurredAt: new Date().toISOString() });
  assert.equal(completed.status, LegStatus.COMPLETED);

  // DEPARTED chặng 2 không yêu cầu ảnh
  const repoLeg2 = createMockRepo({ seqNo: 2, totalLegs: 2, legStatus: LegStatus.NOT_STARTED, orderStatus: OrderStatus.IN_TRANSIT });
  const svcLeg2 = new TrackingService(repoLeg2);
  const dep2 = await svcLeg2.recordMilestone(driverAccount, '2', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, []);
  assert.equal(dep2.legStatus, LegStatus.MOVING);
  assert.equal(dep2.photos.length, 0);
});

test('8. Phân quyền xem ảnh & Timeline: chủ đơn + Manager xem được, khách khác bị 404, mốc cũ trả photos: []', async () => {
  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const res = await service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('timeline.png')]);
  const photoId = res.photos[0].id;

  const ownerFile = await service.getAttachmentFile(customerOwner, photoId);
  assert.equal(ownerFile.fileType, 'PNG');
  const mgrFile = await service.getAttachmentFile(managerAccount, photoId);
  assert.equal(mgrFile.fileType, 'PNG');
  await assert.rejects(() => service.getAttachmentFile(customerOther, photoId), /Không tìm thấy tệp đính kèm/);

  // Timeline trả ảnh đúng mốc; mốc cũ không có ảnh trả []
  repo.state.milestones.push({ id: '999', legId: '1', milestoneType: MilestoneType.ARRIVED_AT_STOP, occurredAt: new Date(), recordedBy: driverAccount.id, recordedByName: driverAccount.fullName, actualRecipientName: null, actualRecipientPhone: null });
  const orderTl = await service.getOrderTimeline(customerOwner, '500');
  assert.equal(orderTl.legs[0].milestones[0].photos.length, 1);
  assert.equal(orderTl.legs[0].milestones[0].photos[0].id, photoId);
  assert.deepEqual(orderTl.legs[0].milestones[1].photos, []);
});

test('9. HTTP multipart middleware: nhận 1–5 ảnh, chặn 6 ảnh bằng 400 qua Express errorHandler', async () => {
  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const app = express();
  app.use((req, _res, next) => { req.account = driverAccount; next(); });
  app.use('/api/v1/tracking', trackingRoutes(service));
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    // 6 ảnh -> 400 từ multer
    const form6 = new FormData();
    form6.set('milestoneType', MilestoneType.DEPARTED);
    form6.set('occurredAt', new Date().toISOString());
    for (let i = 0; i < 6; i++) form6.append('photos', new Blob([PNG_BYTES], { type: 'image/png' }), `p${i}.png`);
    const res6 = await fetch(`http://127.0.0.1:${port}/api/v1/tracking/legs/1/milestones`, { method: 'POST', body: form6 });
    assert.equal(res6.status, 400);

    // 1 ảnh hợp lệ -> 201
    const form1 = new FormData();
    form1.set('milestoneType', MilestoneType.DEPARTED);
    form1.set('occurredAt', new Date().toISOString());
    form1.append('photos', new Blob([PNG_BYTES], { type: 'image/png' }), 'ok.png');
    const res1 = await fetch(`http://127.0.0.1:${port}/api/v1/tracking/legs/1/milestones`, { method: 'POST', body: form1 });
    assert.equal(res1.status, 201);
    const body1 = await res1.json();
    assert.equal(body1.photos.length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('10. Từ chối ảnh gửi thừa tại mốc không yêu cầu ảnh (ARRIVED_AT_STOP điểm đích, DEPARTED chặng 2) và dọn file', async () => {
  const beforeCount = storedFiles().length;
  const depAt = new Date(Date.now() - 60_000);
  const repoDest = createMockRepo({ legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt });
  const svcDest = new TrackingService(repoDest);
  await assert.rejects(
    () => svcDest.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.ARRIVED_AT_STOP, occurredAt: new Date().toISOString() }, [makeFile('extra.png')]),
    /không nhận ảnh bằng chứng/
  );
  assert.equal(repoDest.state.legStatus, LegStatus.MOVING);

  const repoLeg2 = createMockRepo({ seqNo: 2, totalLegs: 2, legStatus: LegStatus.NOT_STARTED, orderStatus: OrderStatus.IN_TRANSIT });
  const svcLeg2 = new TrackingService(repoLeg2);
  await assert.rejects(
    () => svcLeg2.recordMilestone(driverAccount, '2', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('extra2.png')]),
    /không nhận ảnh bằng chứng/
  );

  assert.equal(storedFiles().length, beforeCount, 'không để lại file thừa sau khi từ chối');
});

test('BORDER ARRIVED/CLEARED: validate photos, permissions, sequence, linkage and duplicate cleanup', async () => {
  const depAt = new Date(Date.now() - 60_000);
  const repo = createMockRepo({
    legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt,
    restStops: [
      { id: 'wp-border-arrived', label: 'Mộc Bài', kind: 'BORDER', borderStage: 'ARRIVED' },
      { id: 'wp-border-cleared', label: 'Mộc Bài – đã qua cửa khẩu', kind: 'BORDER', borderStage: 'CLEARED' },
    ],
  });
  const svc = new TrackingService(repo);
  const input = { occurredAt: new Date().toISOString() };
  const before = storedFiles().length;
  for (const account of [escortAccount, outsiderDriver]) {
    await assert.rejects(() => svc.recordWaypointCheckin(account, '1', 'wp-border-arrived', input, [makeFile()]), /Chỉ tài xế|không được phân công/);
  }
  await assert.rejects(() => svc.recordWaypointCheckin(driverAccount, '1', 'wp-border-cleared', input, [makeFile()]), /Cần check-in/);
  for (const files of [[], Array.from({ length: 6 }, () => makeFile()), [makeFile('bad.pdf', PDF_BYTES)]]) {
    await assert.rejects(() => svc.recordWaypointCheckin(driverAccount, '1', 'wp-border-arrived', input, files), /1 đến 5 ảnh|Tối đa 5 ảnh|JPG hoặc PNG/);
  }
  assert.equal(repo.state.checkins.length, 0);
  assert.equal(storedFiles().length, before);
  const arrived = await svc.recordWaypointCheckin(driverAccount, '1', 'wp-border-arrived', input, [makeFile()]);
  const afterArrival = storedFiles().length;
  await assert.rejects(() => svc.recordWaypointCheckin(driverAccount, '1', 'wp-border-arrived', input, [makeFile()]), /đã được check-in/);
  assert.equal(storedFiles().length, afterArrival);
  await assert.rejects(() => svc.recordWaypointCheckin(driverAccount, '1', 'wp-border-cleared', input, []), /1 đến 5 ảnh/);
  const cleared = await svc.recordWaypointCheckin(driverAccount, '1', 'wp-border-cleared', input, Array.from({ length: 5 }, () => makeFile()));
  assert.equal(cleared.photos.length, 5);
  assert.equal(repo.state.attachments.filter(a => a.waypointCheckinId === arrived.checkinId).length, 1);
  assert.equal(repo.state.attachments.filter(a => a.waypointCheckinId === cleared.checkinId).length, 5);
});

test('Legacy BORDER milestones require evidence on arrival and customs clearance', async () => {
  const repo = createMockRepo({ totalLegs: 2, toLocationType: 'BORDER', legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: new Date(Date.now() - 60_000) });
  const svc = new TrackingService(repo);
  const input = { milestoneType: MilestoneType.ARRIVED_AT_STOP, occurredAt: new Date().toISOString() };
  await assert.rejects(() => svc.recordMilestone(driverAccount, '1', input, []), /1 đến 5 ảnh/);
  assert.equal(repo.state.legStatus, LegStatus.MOVING);
  const arrived = await svc.recordMilestone(driverAccount, '1', input, [makeFile('arrival.png')]);
  const customs = { milestoneType: MilestoneType.CUSTOMS_CLEARED, occurredAt: new Date().toISOString() };
  await assert.rejects(() => svc.recordMilestone(driverAccount, '1', customs, []), /1 đến 5 ảnh/);
  assert.equal(repo.state.milestones.length, 1);
  const cleared = await svc.recordMilestone(driverAccount, '1', customs, [makeFile('cleared.png')]);
  assert.equal(repo.state.attachments.find(a => a.id === arrived.photos[0].id).legMilestoneId, arrived.milestoneId);
  assert.equal(repo.state.attachments.find(a => a.id === cleared.photos[0].id).legMilestoneId, cleared.milestoneId);
  assert.equal(repo.state.legStatus, LegStatus.AT_STOP);
});

test('11. File giả MIME/extension và danh sách trộn ảnh hợp lệ + không hợp lệ đều bị từ chối và không lưu file', async () => {
  const beforeCount = storedFiles().length;
  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const now = new Date().toISOString();

  // Giả đuôi .jpg nhưng nội dung là text
  await assert.rejects(
    () => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('fake.jpg', Buffer.from('not-an-image'))]),
    /không phải PDF\/JPG\/PNG/
  );

  // 1 ảnh PNG hợp lệ + 1 file PDF -> từ chối toàn bộ, không cập nhật trạng thái
  await assert.rejects(
    () => service.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: now }, [makeFile('ok.png', PNG_BYTES), makeFile('bad.pdf', PDF_BYTES)]),
    /JPG hoặc PNG/
  );
  assert.equal(repo.state.orderStatus, OrderStatus.READY);
  assert.equal(storedFiles().length, beforeCount);
});

test('12. DELIVERED chưa thanh toán (402) & check-in sai thứ tự (409) dù có ảnh vẫn bị từ chối và dọn sạch file', async () => {
  const beforeCount = storedFiles().length;
  const depAt = new Date(Date.now() - 120_000);
  const arrAt = new Date(Date.now() - 30_000);
  const repoUnpaid = createMockRepo({ legStatus: LegStatus.AT_STOP, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt, actualArrivalAt: arrAt, cleared: false });
  const svcUnpaid = new TrackingService(repoUnpaid);
  await assert.rejects(
    () => svcUnpaid.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DELIVERED, occurredAt: new Date().toISOString() }, [makeFile('del.png')]),
    e => e.getStatus() === 402
  );
  assert.equal(repoUnpaid.state.orderStatus, OrderStatus.IN_TRANSIT);

  const repoOrder = createMockRepo({
    legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt,
    restStops: [
      { id: 'wp-rest-1', label: 'Điểm nghỉ 1', kind: 'REST_STOP', borderStage: null },
      { id: 'wp-rest-2', label: 'Điểm nghỉ 2', kind: 'REST_STOP', borderStage: null },
    ],
  });
  const svcOrder = new TrackingService(repoOrder);
  await assert.rejects(
    () => svcOrder.recordWaypointCheckin(driverAccount, '1', 'wp-rest-2', { occurredAt: new Date().toISOString() }, [makeFile('r2.png')]),
    e => e.getStatus() === 409 && /Điểm nghỉ 1/.test(e.message)
  );
  assert.equal(storedFiles().length, beforeCount);
});

test('13. Nhiều trạm nghỉ liên kết đúng từng mốc và API response không chứa storagePath', async () => {
  const depAt = new Date(Date.now() - 120_000);
  const repo = createMockRepo({
    legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: depAt,
    restStops: [
      { id: 'wp-rest-1', label: 'Điểm nghỉ 1', kind: 'REST_STOP', borderStage: null },
      { id: 'wp-rest-2', label: 'Điểm nghỉ 2', kind: 'REST_STOP', borderStage: null },
    ],
  });
  const service = new TrackingService(repo);
  const r1 = await service.recordWaypointCheckin(driverAccount, '1', 'wp-rest-1', { occurredAt: new Date(Date.now() - 30_000).toISOString() }, [makeFile('s1.png')]);
  const r2 = await service.recordWaypointCheckin(driverAccount, '1', 'wp-rest-2', { occurredAt: new Date().toISOString() }, [makeFile('s2a.png'), makeFile('s2b.jpg', JPG_BYTES)]);

  const tl = await service.getOrderTimeline(customerOwner, '500');
  const wps = tl.legs[0].waypointCheckins;
  assert.equal(wps[0].photos.length, 1);
  assert.equal(wps[0].photos[0].id, r1.photos[0].id);
  assert.equal(wps[1].photos.length, 2);
  assert.deepEqual(wps[1].photos.map(p => p.id), r2.photos.map(p => p.id));
  assert.equal(JSON.stringify(tl).includes('storagePath'), false, 'không lộ storagePath trong response');
  assert.equal(JSON.stringify(r1).includes('storagePath'), false, 'không lộ storagePath trong response check-in');
});

test('14. Escort giữ giới hạn tối đa 3 ảnh; Driver tối đa 5 ảnh; request chưa xác thực bị chặn 401', async () => {
  assert.equal(MAX_PHOTOS, 3);
  assert.equal(MAX_CHECKIN_PHOTOS, 5);

  const repo = createMockRepo();
  const service = new TrackingService(repo);
  const app = express();
  app.use('/api/v1/tracking', trackingRoutes(service));
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/tracking/attachments/301`);
    assert.equal(res.status, 401);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('15. Public Tracking isolation: ảnh check-in dùng token mã hóa v2, không lộ internal ID, filename hay storagePath', async () => {
  const approvedAt = new Date('2026-12-15T01:00:00Z');
  const store = {
    read: async work => work({
      order: async () => ({
        id: '500', status: 'IN_TRANSIT', recipientPhone: '0901239712', bookingPhone: '0901239712',
        originCountry: 'VN', destinationCountry: 'VN', originCity: 'TP.HCM', destinationCity: 'Hà Nội',
        reviewedBy: '30', reviewedAt: approvedAt, tripId: '50', plannedBy: '40',
        plannedDepartureAt: approvedAt, plannedArrivalAt: new Date('2026-12-16T08:00:00Z'),
      }),
      approvals: async () => [{
        actorId: '30', occurredAt: approvedAt,
        oldValue: JSON.stringify({ status: 'PENDING' }),
        newValue: JSON.stringify({ status: 'APPROVED', coordinatorId: '40' }),
      }],
      overview: async () => ({ horseCount: 1, actualDepartureAt: approvedAt, actualArrivalAt: null, deliveredAt: null, lastMilestoneAt: approvedAt }),
      events: async () => [
        { kind: 'WAYPOINT_CHECKIN', at: approvedAt, waypointLabel: 'Điểm nghỉ 1', waypointKind: 'REST_STOP', borderStage: null, sourceKind: 'WAYPOINT_CHECKIN', sourceId: '88' },
        { kind: 'DEPARTED', at: approvedAt, sourceKind: 'MILESTONE', sourceId: '77' },
      ],
      welfare: async () => [{ conditionStatus: null, loggedAt: null }],
      care: async () => [],
      carePhotos: async () => [],
      checkinPhotos: async () => [
        { attachmentId: '999001', sourceKind: 'MILESTONE', sourceId: '77', uploadedAt: approvedAt },
      ],
      journey: async () => null,
    }),
  };
  const pub = new PublicTrackingService(store, () => Date.parse('2026-12-15T02:00:00Z'));
  const snapshot = await pub.lookup({ orderCode: 'VCN-20261215-0001', phoneLast4: '9712' });
  assert.ok(snapshot);
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes('999001'), false);
  assert.equal(serialized.includes('storagePath'), false);
  assert.equal(serialized.includes('leg_milestone_id'), false);
  assert.equal(serialized.includes('waypoint_checkin_id'), false);
  assert.equal(serialized.includes('sourceId'), false);
  assert.equal(snapshot.care, undefined);
  assert.equal(snapshot.events[0].photos?.length, 1);
  assert.match(snapshot.events[0].photos[0].url, /^\/public\/tracking\/photos\/v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  for (const seg of snapshot.events[0].photos[0].url.split('/').pop().split('.')) {
    const decoded = Buffer.from(seg, 'base64url').toString('utf8');
    assert.equal(decoded.includes('999001'), false);
    assert.equal(decoded.includes('500'), false);
  }
  assert.equal('photos' in snapshot.events[1], false);
});

test('16. Correction Option B: xóa mốc không có ảnh được phép; xóa mốc có ảnh bị 409 và bảo toàn toàn bộ trạng thái + ảnh', async () => {
  // Case A: mốc chưa có ảnh -> cho phép lùi trạng thái MOVING -> NOT_STARTED
  const repoNoPhoto = createMockRepo({ legStatus: LegStatus.MOVING, orderStatus: OrderStatus.IN_TRANSIT, actualDepartureAt: new Date() });
  repoNoPhoto.state.milestones.push({ id: '701', legId: '1', milestoneType: MilestoneType.DEPARTED, occurredAt: new Date(), recordedBy: driverAccount.id, recordedByName: driverAccount.fullName, actualRecipientName: null, actualRecipientPhone: null });
  const svcNoPhoto = new TrackingService(repoNoPhoto);
  const ok = await svcNoPhoto.correctLeg(managerAccount, '1', { status: LegStatus.NOT_STARTED, reason: 'Ghi nhầm mốc cũ' });
  assert.equal(ok.status, LegStatus.NOT_STARTED);
  assert.equal(ok.orderStatus, OrderStatus.READY);
  assert.equal(repoNoPhoto.state.milestones.length, 0);

  // Case B: mốc đã có ảnh -> từ chối 409, không xóa mốc/ảnh, không đổi trạng thái
  const repoWithPhoto = createMockRepo();
  const svcWithPhoto = new TrackingService(repoWithPhoto);
  const dep = await svcWithPhoto.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('evidence.png')]);
  const filesBefore = storedFiles().length;

  await assert.rejects(
    () => svcWithPhoto.correctLeg(managerAccount, '1', { status: LegStatus.NOT_STARTED, reason: 'Muốn lùi lại' }),
    e => e.getStatus() === 409 && /ảnh check-in làm bằng chứng/.test(e.message)
  );
  assert.equal(repoWithPhoto.state.legStatus, LegStatus.MOVING);
  assert.equal(repoWithPhoto.state.orderStatus, OrderStatus.IN_TRANSIT);
  assert.equal(repoWithPhoto.state.milestones.length, 1);
  assert.equal(repoWithPhoto.state.attachments[0].legMilestoneId, dep.milestoneId);
  assert.equal(storedFiles().length, filesBefore, 'không xóa file ảnh khi Correction bị từ chối');
});

test('17. Correction không xóa mốc có ảnh (MOVING -> AT_STOP giữ nguyên DEPARTED có ảnh) vẫn được phép', async () => {
  const repo = createMockRepo();
  const svc = new TrackingService(repo);
  const dep = await svc.recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date(Date.now() - 60_000).toISOString() }, [makeFile('dep.png')]);

  const res = await svc.correctLeg(managerAccount, '1', { status: LegStatus.AT_STOP, reason: 'Bổ sung đến điểm giao' });
  assert.equal(res.status, LegStatus.AT_STOP);
  assert.equal(repo.state.milestones.some(m => m.id === dep.milestoneId), true, 'mốc DEPARTED có ảnh vẫn giữ nguyên');
  assert.equal(repo.state.attachments[0].legMilestoneId, dep.milestoneId);
});

test('18. Transaction commit safety: không xóa ảnh khi commit outcome không xác định hoặc không thể xác minh; vẫn xóa khi chắc chắn rollback', async () => {
  // Case A: mất kết nối sau commit (DB đã có row -> hasStoredAttachmentKeys = true) => GIỮ file
  const beforeA = storedFiles().length;
  const repoCommitted = createMockRepo({ verifyKeysResult: true });
  repoCommitted.transaction = async work => { await work(repoCommitted); throw new Error('ECONNRESET_AFTER_COMMIT'); };
  await assert.rejects(
    () => new TrackingService(repoCommitted).recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('kept.png')]),
    /ECONNRESET_AFTER_COMMIT/
  );
  assert.equal(storedFiles().length, beforeA + 1, 'phải giữ file khi DB đã commit');

  // Case B: không xác minh được (DB down khi verify) => GIỮ file an toàn, không che lỗi gốc
  const beforeB = storedFiles().length;
  const repoUnverified = createMockRepo({ failVerifyKeys: true });
  repoUnverified.transaction = async () => { throw new Error('ETIMEDOUT_UNKNOWN'); };
  await assert.rejects(
    () => new TrackingService(repoUnverified).recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('unverified.png')]),
    /ETIMEDOUT_UNKNOWN/
  );
  assert.equal(storedFiles().length, beforeB + 1, 'phải giữ file khi không thể xác minh an toàn');

  // Case C: xác minh được DB chưa ghi (verifyKeysResult = false) => DỌN file
  const beforeC = storedFiles().length;
  const repoRolledBack = createMockRepo({ verifyKeysResult: false });
  repoRolledBack.transaction = async () => { throw new Error('DEADLOCK_ROLLBACK'); };
  await assert.rejects(
    () => new TrackingService(repoRolledBack).recordMilestone(driverAccount, '1', { milestoneType: MilestoneType.DEPARTED, occurredAt: new Date().toISOString() }, [makeFile('cleaned.png')]),
    /DEADLOCK_ROLLBACK/
  );
  assert.equal(storedFiles().length, beforeC, 'phải dọn file khi đã xác minh chắc chắn rollback');
});
