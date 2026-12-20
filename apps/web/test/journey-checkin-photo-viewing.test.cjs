const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { bundle } = require('./journey-fixtures.cjs');

const webRoot = path.resolve(__dirname, '..');

const origLoad = Module._load;
const mockIcon = (props) => React.createElement('span', { 'data-icon': true, ...props });
const iconProxy = new Proxy({}, { get: () => mockIcon });
Module._load = function (request, parent, isMain) {
  if (request.startsWith('@phosphor-icons/react') || request === 'lucide-react') return iconProxy;
  return origLoad.call(this, request, parent, isMain);
};

let CheckinPhotoStrip;
let evidenceForWaypoint;
let CustomerJourneyTimeline;
let StopTimeline;
let PublicJourneyTimeline;
let publicBundleInputs;
let blobCalls;
let PublicPhotoStrip;
let photoAdapter;
let InteractivePhotoStrip;

function photo(id, name) {
  return {
    id,
    originalName: name,
    fileType: 'JPG',
    storagePath: `/internal/secret/storage/${id}.jpg`,
    uploadedAt: '2026-12-15T10:00:00.000Z',
  };
}

before(async () => {
  blobCalls = [];
  globalThis.__TASK09_P3_BLOB_CALLS__ = blobCalls;

  const noCss = {
    name: 'no-css',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
    },
  };

  const mockAttachmentImage = {
    name: 'mock-attachment-image',
    setup(build) {
      build.onResolve({ filter: /AttachmentImage$/ }, () => ({ path: 'mock-attachment-image', namespace: 'mock-p3' }));
      build.onLoad({ filter: /^mock-attachment-image$/, namespace: 'mock-p3' }, () => ({
        contents: `
          import React from 'react';
          export default function AttachmentImage({ id, name }) {
            globalThis.__TASK09_P3_BLOB_CALLS__.push(id);
            return React.createElement('img', { className: 'trk-thumb', 'data-att-id': id, alt: name });
          }
        `,
        loader: 'js',
        resolveDir: webRoot,
      }));
    },
  };

  const mockUi = {
    name: 'mock-ui',
    setup(build) {
      build.onResolve({ filter: /components\/ui$/ }, () => ({ path: 'ui-barrel', namespace: 'mock-ui' }));
      build.onLoad({ filter: /^ui-barrel$/, namespace: 'mock-ui' }, () => ({
        contents: `
          import React from 'react';
          export function Button({ children, ...p }) { return React.createElement('button', p, children); }
          export function Alert({ children, title }) { return React.createElement('div', { role: 'alert' }, title || children); }
          export function Empty({ description }) { return React.createElement('div', null, description); }
          export function Table() { return React.createElement('table'); }
          export function Tag({ children }) { return React.createElement('span', null, children); }
          export function Tooltip({ children }) { return React.createElement('span', null, children); }
        `,
        loader: 'js',
        resolveDir: webRoot,
      }));
    },
  };

  const hookRuntime = { name: 'public-photo-unit-hook-runtime', setup(build) {
    build.onResolve({ filter: /^react$/ }, () => ({ path: 'unit-hooks', namespace: 'task091-hooks' }));
    build.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'unit-portal', namespace: 'task091-hooks' }));
    build.onLoad({ filter: /.*/, namespace: 'task091-hooks' }, ({ path: name }) => ({ loader: 'js', contents: name === 'unit-portal'
      ? 'exports.createPortal=(node)=>node;'
      : ['useState','useEffect','useRef'].map(name => `exports.${name}=(...args)=>globalThis.__TASK091_HOOKS__.${name}(...args);`).join('\n') }));
  } };
  const [stripMod, customerMod, stopMod, publicMod, photoMod, adapterMod, interactiveMod] = await Promise.all([
    bundle('src/features/tracking/CheckinPhotoStrip.tsx', [noCss, mockAttachmentImage, mockUi]),
    bundle('src/features/tracking/customer/CustomerJourneyTimeline.tsx', [noCss, mockAttachmentImage, mockUi]),
    bundle('src/features/tracking/driver/StopTimeline.tsx', [noCss, mockAttachmentImage, mockUi]),
    bundle('src/features/journey/PublicJourneyTimeline.tsx', [noCss]),
    bundle('src/features/journey/PublicCheckinPhotoStrip.tsx', [noCss]),
    bundle('src/features/journey/public-journey-adapter.ts'),
    bundle('src/features/journey/PublicCheckinPhotoStrip.tsx', [noCss, hookRuntime]),
  ]);

  CheckinPhotoStrip = stripMod.default;
  evidenceForWaypoint = stripMod.evidenceForWaypoint;
  CustomerJourneyTimeline = customerMod.default;
  StopTimeline = stopMod.default;
  PublicJourneyTimeline = publicMod.default;
  publicBundleInputs = publicMod.__inputs;
  PublicPhotoStrip = photoMod.default;
  photoAdapter = adapterMod;
  InteractivePhotoStrip = interactiveMod.default;
});

test('BR-PV-01 / 02 / 03: CheckinPhotoStrip renders 1..5 read-only photos, omits storagePath, and returns null when empty', () => {
  blobCalls.length = 0;

  // Legacy empty states: undefined, null, [] -> zero DOM, zero fetches
  assert.equal(renderToStaticMarkup(React.createElement(CheckinPhotoStrip, { photos: undefined })), '');
  assert.equal(renderToStaticMarkup(React.createElement(CheckinPhotoStrip, { photos: null })), '');
  assert.equal(renderToStaticMarkup(React.createElement(CheckinPhotoStrip, { photos: [] })), '');
  assert.equal(blobCalls.length, 0);

  // 1 photo
  const oneHtml = renderToStaticMarkup(
    React.createElement(CheckinPhotoStrip, { photos: [photo('att-1', 'pickup-1.jpg')], caption: 'Khởi hành' }),
  );
  assert.match(oneHtml, /class="trk-thumbs"/);
  assert.match(oneHtml, /data-att-id="att-1"/);
  assert.equal(oneHtml.includes('/internal/secret/storage/'), false);
  assert.equal(/xóa|sửa|thay ảnh|upload/i.test(oneHtml), false);

  // 5 photos
  const five = Array.from({ length: 5 }, (_, i) => photo(`att-${i + 1}`, `p-${i + 1}.jpg`));
  const fiveHtml = renderToStaticMarkup(
    React.createElement(CheckinPhotoStrip, { photos: five, caption: 'Giao ngựa' }),
  );
  for (let i = 1; i <= 5; i++) {
    assert.match(fiveHtml, new RegExp(`data-att-id="att-${i}"`));
    assert.match(fiveHtml, new RegExp(`Xem ảnh bằng chứng ${i}/5`));
  }
});

test('BR-PV-01 / 02: CustomerJourneyTimeline binds photos to exact events without mixing and preserves legacy DOM', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const legacyTimeline = {
    orderId: 'ord-1',
    orderCode: 'VCN-LEGACY',
    orderStatus: 'IN_TRANSIT',
    plannedDepartureAt: '2026-12-15T06:00:00Z',
    plannedArrivalAt: '2026-12-16T10:00:00Z',
    lastUpdatedAt: '2026-12-15T08:00:00Z',
    lastUpdatedByName: 'Driver A',
    legs: [{
      id: 'leg-1', seqNo: 1, fromLocationName: 'TP.HCM', toLocationName: 'Hà Nội',
      status: 'MOVING',
      milestones: [{ id: 'm-1', milestoneType: 'DEPARTED', occurredAt: '2026-12-15T06:05:00Z' }],
      waypointCheckins: [{ waypointId: 'wp-1', label: 'Trạm nghỉ 1', occurredAt: '2026-12-15T09:00:00Z', recordedByName: 'Driver A' }],
    }],
  };

  blobCalls.length = 0;
  const legacyHtml = renderToStaticMarkup(React.createElement(CustomerJourneyTimeline, { timeline: legacyTimeline, now }));
  assert.equal(legacyHtml.includes('trk-thumbs'), false);
  assert.equal(blobCalls.length, 0);

  // Timeline with DEPARTED, 2 REST_STOP waypoints, and DELIVERED photos
  const photoTimeline = {
    ...legacyTimeline,
    orderStatus: 'DELIVERED',
    legs: [{
      id: 'leg-1', seqNo: 1, fromLocationName: 'TP.HCM', toLocationName: 'Hà Nội',
      status: 'COMPLETED',
      milestones: [
        { id: 'm-dep', milestoneType: 'DEPARTED', occurredAt: '2026-12-15T06:05:00Z', photos: [photo('att-dep-1', 'dep.jpg')] },
        { id: 'm-arr', milestoneType: 'ARRIVED_AT_STOP', occurredAt: '2026-12-15T11:30:00Z', photos: [] },
        { id: 'm-del', milestoneType: 'DELIVERED', occurredAt: '2026-12-15T11:50:00Z', photos: [photo('att-del-1', 'del1.jpg'), photo('att-del-2', 'del2.jpg')] },
      ],
      waypointCheckins: [
        { id: 'wpc-1', waypointId: 'wp-rest-1', label: 'Trạm nghỉ Nha Trang', occurredAt: '2026-12-15T08:00:00Z', recordedByName: 'Driver A', kind: 'REST_STOP', photos: [photo('att-rest-1', 'rest1.jpg')] },
        { id: 'wpc-2', waypointId: 'wp-rest-2', label: 'Trạm nghỉ Đà Nẵng', occurredAt: '2026-12-15T10:00:00Z', recordedByName: 'Driver A', kind: 'REST_STOP', photos: [photo('att-rest-2', 'rest2.jpg')] },
      ],
    }],
  };

  const html = renderToStaticMarkup(React.createElement(CustomerJourneyTimeline, { timeline: photoTimeline, now }));
  // Verify exact order (newest first): DELIVERED -> ARRIVED -> REST_STOP 2 -> REST_STOP 1 -> DEPARTED
  const idxDel = html.indexOf('Giao ngựa thành công');
  const idxArr = html.indexOf('Xe đã đến điểm giao');
  const idxRest2 = html.indexOf('Xe đã đến điểm dừng Trạm nghỉ Đà Nẵng');
  const idxRest1 = html.indexOf('Xe đã đến điểm dừng Trạm nghỉ Nha Trang');
  const idxDep = html.indexOf('Tài xế đã bắt đầu chuyến đi');
  assert.ok(idxDel < idxArr && idxArr < idxRest2 && idxRest2 < idxRest1 && idxRest1 < idxDep);

  // Verify each photo appears strictly inside its own <li> segment (no cross-mixing)
  const segDel = html.slice(idxDel, idxArr);
  const segArr = html.slice(idxArr, idxRest2);
  const segRest2 = html.slice(idxRest2, idxRest1);
  const segRest1 = html.slice(idxRest1, idxDep);
  const segDep = html.slice(idxDep);

  assert.match(segDel, /data-att-id="att-del-1"/);
  assert.match(segDel, /data-att-id="att-del-2"/);
  assert.equal(segDel.includes('att-dep-1'), false);

  assert.equal(segArr.includes('trk-thumbs'), false);

  assert.match(segRest2, /data-att-id="att-rest-2"/);
  assert.equal(segRest2.includes('att-rest-1'), false);

  assert.match(segRest1, /data-att-id="att-rest-1"/);
  assert.equal(segRest1.includes('att-rest-2'), false);

  assert.match(segDep, /data-att-id="att-dep-1"/);
  assert.equal(segDep.includes('att-del-1'), false);
});

test('BR-PV-01 / 02: StopTimeline maps route-plan and multi-leg photos to exact stops without mixing', () => {
  const mapStops = [
    { locationId: 'loc-orig', name: 'Chuồng A', locationType: 'ORIGIN', lng: 106, lat: 10 },
    { locationId: 'wp-rest-1', name: 'Trạm nghỉ 1', locationType: 'REST_STOP', lng: 107, lat: 11 },
    { locationId: 'wp-border', name: 'Cửa khẩu Mộc Bài', locationType: 'BORDER', lng: 107.5, lat: 11.2 },
    { locationId: 'loc-dest', name: 'Chuồng B', locationType: 'DESTINATION', lng: 108, lat: 12 },
  ];
  const legs = [{
    id: 'leg-1', seqNo: 1, fromLocationId: 'loc-orig', fromLocationName: 'Chuồng A',
    toLocationId: 'loc-dest', toLocationName: 'Chuồng B', toLocationType: 'DESTINATION',
    vehicleId: 'v1', vehicleCode: '51A-12345',
    plannedDepartureAt: '2026-12-15T06:00:00Z', plannedArrivalAt: '2026-12-15T18:00:00Z',
    status: 'COMPLETED', actualDepartureAt: '2026-12-15T06:00:00Z', actualArrivalAt: '2026-12-15T17:00:00Z',
    updatedAt: null, updatedByName: null,
    milestones: [
      { id: 'm1', milestoneType: 'DEPARTED', occurredAt: '2026-12-15T06:00:00Z', recordedBy: 'u1', recordedByName: 'Driver', photos: [photo('att-start', 'start.jpg')] },
      { id: 'm2', milestoneType: 'DELIVERED', occurredAt: '2026-12-15T17:00:00Z', recordedBy: 'u1', recordedByName: 'Driver', photos: [photo('att-end', 'end.jpg')] },
    ],
    waypointCheckins: [
      { id: 'w1', waypointId: 'wp-rest-1', label: 'Trạm nghỉ 1', occurredAt: '2026-12-15T10:00:00Z', recordedByName: 'Driver', kind: 'REST_STOP', photos: [photo('att-mid', 'mid.jpg')] },
      { id: 'w2', waypointId: 'wp-border', label: 'Cửa khẩu Mộc Bài', occurredAt: '2026-12-15T12:00:00Z', recordedByName: 'Driver', kind: 'BORDER', borderStage: 'ARRIVED', photos: [] },
    ],
  }];

  const html = renderToStaticMarkup(
    React.createElement(StopTimeline, { legs, horseCount: 2, running: false, mapStops, visited: { 'wp-rest-1': '2026-12-15T10:00:00Z', 'wp-border': '2026-12-15T12:00:00Z' } }),
  );
  const idxOrig = html.indexOf('Chuồng A');
  const idxRest = html.indexOf('Trạm nghỉ 1');
  const idxBorder = html.indexOf('Cửa khẩu Mộc Bài');
  const idxDest = html.indexOf('Chuồng B');

  assert.match(html.slice(idxOrig, idxRest), /data-att-id="att-start"/);
  assert.match(html.slice(idxRest, idxBorder), /data-att-id="att-mid"/);
  assert.equal(html.slice(idxBorder, idxDest).includes('trk-thumbs'), false);
  assert.match(html.slice(idxDest), /data-att-id="att-end"/);

  const borderLegs = structuredClone(legs);
  borderLegs[0].waypointCheckins[1].photos = [photo('att-border', 'border.jpg')];
  const borderHtml = renderToStaticMarkup(React.createElement(StopTimeline, { legs: borderLegs, horseCount: 2, running: false, mapStops }));
  const borderSegment = borderHtml.slice(borderHtml.indexOf('Cửa khẩu Mộc Bài'), borderHtml.indexOf('Chuồng B'));
  assert.match(borderSegment, /data-att-id="att-border"/);
  assert.equal(borderSegment.includes('att-mid'), false);

  const legacyBorder = { ...legs[0], id: 'border-leg', toLocationName: 'Cửa khẩu Mộc Bài', toLocationType: 'BORDER', milestones: [
    { milestoneType: 'ARRIVED_AT_STOP', occurredAt: '2026-12-15T12:00:00Z', photos: [photo('att-border-arrived', 'arrived.jpg')] },
  ] };
  const renderLegacy = () => renderToStaticMarkup(React.createElement(StopTimeline, { legs: [legacyBorder, { ...legs[0], id: 'dest-leg', seqNo: 2 }], horseCount: 2, running: false }));
  assert.match(renderLegacy(), /data-att-id="att-border-arrived"/);
  legacyBorder.milestones.push({ milestoneType: 'CUSTOMS_CLEARED', occurredAt: '2026-12-15T13:00:00Z', photos: [photo('att-border-cleared', 'cleared.jpg')] });
  assert.match(renderLegacy(), /data-att-id="att-border-cleared"/);
});

test('BR-PV-05: PublicJourneyTimeline stays isolated from private tracking API, preserves legacy DOM, and renders valid v2 check-in photos per event', () => {
  assert.equal(publicBundleInputs.some(f => /(^|[\\/])CheckinPhotoStrip\.tsx$|AttachmentImage|PhotoLightbox|tracking\.api|public-tracking\.api/.test(f)), false);

  const legacyHtml = renderToStaticMarkup(
    React.createElement(PublicJourneyTimeline, {
      language: 'vi',
      timeline: {
        international: false,
        plannedDepartureAt: '2026-12-15T06:00:00Z',
        actualDepartureAt: '2026-12-15T06:05:00Z',
        plannedArrivalAt: '2026-12-16T10:00:00Z',
        actualArrivalAt: null,
        deliveredAt: null,
        eventsTruncated: false,
        events: [{ key: 'e1', kind: 'DEPARTED', at: '2026-12-15T06:05:00Z', title: 'Đã khởi hành', detail: null }],
      },
    }),
  );
  assert.equal(legacyHtml.includes('trk-thumbs'), false);
  assert.equal(legacyHtml.includes('public-checkin-photo-strip'), false);
  assert.equal(legacyHtml.includes('<img'), false);

  const photoHtml = renderToStaticMarkup(
    React.createElement(PublicJourneyTimeline, {
      language: 'vi',
      timeline: {
        international: false,
        plannedDepartureAt: '2026-12-15T06:00:00Z',
        actualDepartureAt: '2026-12-15T06:05:00Z',
        plannedArrivalAt: '2026-12-16T10:00:00Z',
        actualArrivalAt: null,
        deliveredAt: '2026-12-15T18:00:00Z',
        eventsTruncated: false,
        events: [
          {
            key: 'e-dep', kind: 'DEPARTED', at: '2026-12-15T06:05:00Z', title: 'Tài xế đã bắt đầu chuyến đi', detail: 'Xuất phát',
            photos: [{ key: 'pk-dep-1', url: '/public/tracking/photos/v2.iv1.ct1.tag1', takenAt: '2026-12-15T06:05:00Z' }],
          },
          {
            key: 'e-wp', kind: 'WAYPOINT_CHECKIN', at: '2026-12-15T10:00:00Z', title: 'Xe đã đến điểm dừng Trạm nghỉ 1', detail: 'Điểm nghỉ',
            photos: [
              { key: 'pk-wp-1', url: '/public/tracking/photos/v2.iv2.ct2.tag2', takenAt: '2026-12-15T10:00:00Z' },
              { key: 'pk-bad-ext', url: 'https://evil.example/x.jpg', takenAt: '2026-12-15T10:00:00Z' },
              { key: 'pk-bad-js', url: 'javascript:alert(1)', takenAt: '2026-12-15T10:00:00Z' },
            ],
          },
          {
            key: 'e-legacy-rest', kind: 'ARRIVED_AT_STOP', at: '2026-12-15T12:00:00Z', title: 'Xe đã đến trạm nghỉ cũ', detail: 'Điểm nghỉ cũ',
            photos: [{ key: 'pk-legacy-rest', url: '/public/tracking/photos/v2.ivlegacy.ctlegacy.taglegacy', takenAt: '2026-12-15T12:00:00Z' }],
          },
          {
            key: 'e-del', kind: 'DELIVERED', at: '2026-12-15T18:00:00Z', title: 'Đã bàn giao ngựa thành công', detail: 'Hoàn tất',
            photos: [1, 2, 3, 4, 5, 6].map(i => ({ key: `pk-del-${i}`, url: `/public/tracking/photos/v2.ivd${i}.ctd${i}.tagd${i}`, takenAt: '2026-12-15T18:00:00Z' })),
          },
        ],
      },
    }),
  );
  assert.match(photoHtml, /public-checkin-photo-strip/);
  assert.equal(photoHtml.includes('evil.example'), false);
  assert.equal(photoHtml.includes('javascript:alert'), false);
  assert.equal(photoHtml.includes('v2.ivd6'), false, 'capped at 5 photos per milestone');

  const idxDel = photoHtml.indexOf('Đã bàn giao ngựa thành công');
  const idxWp = photoHtml.indexOf('Trạm nghỉ 1');
  const idxDep = photoHtml.indexOf('Tài xế đã bắt đầu chuyến đi');
  const idxLegacy = photoHtml.indexOf('Xe đã đến trạm nghỉ cũ');
  assert.ok(idxDel < idxWp && idxWp < idxDep);
  assert.ok(idxDel < idxLegacy && idxLegacy < idxWp);
  assert.match(photoHtml.slice(idxLegacy, idxWp), /v2\.ivlegacy\.ctlegacy\.taglegacy/);
  assert.equal(photoHtml.slice(idxWp, idxDep).includes('v2.ivlegacy'), false);
  assert.match(photoHtml.slice(idxDel, idxWp), /v2\.ivd5\.ctd5\.tagd5/);
  assert.equal(photoHtml.slice(idxDel, idxWp).includes('v2.iv2.ct2.tag2'), false);
  assert.match(photoHtml.slice(idxWp, idxDep), /v2\.iv2\.ct2\.tag2/);
  assert.match(photoHtml.slice(idxDep), /v2\.iv1\.ct1\.tag1/);
});

test('BR-PV-03 / 04 / 06 & Section 7: Authenticated attachment access, error safety, and lightbox wiring hold in source', () => {
  const attSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/AttachmentImage.tsx'), 'utf8');
  // Ảnh mặc định vẫn tải qua API có xác thực; nơi khác có thể truyền hàm tải riêng.
  assert.match(attSrc, /load = trackingApi\.attachmentBlob/);
  assert.match(attSrc, /load\(id\)/);
  assert.match(attSrc, /URL\.revokeObjectURL/);
  assert.match(attSrc, /setFailed\(true\)/);
  assert.equal(attSrc.includes('storagePath'), false);

  const stripSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/CheckinPhotoStrip.tsx'), 'utf8');
  assert.match(stripSrc, /<PhotoLightbox/);
  assert.match(stripSrc, /setOpenIndex\(index\)/);
  assert.equal(stripSrc.includes('storagePath'), false);

  const opsSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/ops/TripDetailPanel.tsx'), 'utf8');
  assert.match(opsSrc, /<CheckinPhotoStrip/);

  const histSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/driver/DriverHistory.tsx'), 'utf8');
  assert.match(histSrc, /<CheckinPhotoStrip/);

  const mgrSrc = fs.readFileSync(path.join(webRoot, 'src/features/manager/ManagerTripPlanActions.tsx'), 'utf8');
  assert.match(mgrSrc, /<CheckinPhotoStrip/);
  assert.match(mgrSrc, /evidenceForWaypoint/);

  const coordSrc = fs.readFileSync(path.join(webRoot, 'src/modules/coordinator/pages/TripPlanReadView.tsx'), 'utf8');
  assert.match(coordSrc, /<CheckinPhotoStrip/);
  assert.match(coordSrc, /evidenceForWaypoint/);

  // evidenceForWaypoint maps ORIGIN -> DEPARTED, REST_STOP -> waypointId, DESTINATION -> DELIVERED, BORDER -> empty
  const sampleTl = {
    legs: [{
      id: 'leg-1',
      milestones: [
        { milestoneType: 'DEPARTED', occurredAt: '2026-12-15T06:00:00Z', photos: [photo('a-dep', 'd.jpg')] },
        { milestoneType: 'DELIVERED', occurredAt: '2026-12-15T18:00:00Z', photos: [photo('a-del', 'del.jpg')] },
      ],
      waypointCheckins: [
        { waypointId: 'wp-r1', occurredAt: '2026-12-15T10:00:00Z', photos: [photo('a-r1', 'r1.jpg')] },
        { waypointId: 'wp-r2', occurredAt: '2026-12-15T14:00:00Z', photos: [photo('a-r2', 'r2.jpg')] },
      ],
    }],
  };
  assert.equal(evidenceForWaypoint(sampleTl, { id: 'o', kind: 'ORIGIN' }).photos[0].id, 'a-dep');
  assert.equal(evidenceForWaypoint(sampleTl, { id: 'wp-r1', kind: 'REST_STOP' }).photos[0].id, 'a-r1');
  assert.equal(evidenceForWaypoint(sampleTl, { id: 'wp-r2', kind: 'REST_STOP' }).photos[0].id, 'a-r2');
  assert.equal(evidenceForWaypoint(sampleTl, { id: 'wp-b', kind: 'BORDER' }).photos, undefined);
  assert.equal(evidenceForWaypoint(sampleTl, { id: 'd', kind: 'DESTINATION' }).photos[0].id, 'a-del');
});

function publicPhoto(key, token = 'v2.iv.ct.tag') {
  return { key, url: `/public/tracking/photos/${token}`, takenAt: '2026-12-15T10:00:00Z' };
}

test('Task09.1 public URL containment rejects external schemes, queries and dot path segments', () => {
  for (const url of ['https://evil.example/x', '//evil.example/x', 'javascript:alert(1)', 'data:image/png;base64,x',
    '/public/tracking/photos/.', '/public/tracking/photos/..', '/public/tracking/photos/%2e%2e',
    '/public/tracking/photos/v2.a.b.c?x=1', '/public/tracking/photos/v2.a.b.c#x', '/tracking/photos/token']) {
    assert.equal(photoAdapter.isSafePublicPhotoUrl(url), false, 'must stay inside the public photo endpoint');
    assert.equal(renderToStaticMarkup(React.createElement(PublicPhotoStrip, { photos: [{ ...publicPhoto('safe'), url }] })), '');
  }
  assert.equal(photoAdapter.isSafePublicPhotoUrl(publicPhoto('safe').url), true);
});

test('Task09.1 adapter preserves event order/text/key and emits only unique public photo fields', () => {
  const legacy = { international: true, events: [
    { key: 'opaque', kind: 'DEPARTED', title: 'Đón ngựa', detail: 'Chi tiết công khai', at: '2026-12-15T06:00:00Z' },
    { key: 'later', kind: 'DELIVERED', title: 'Đã giao', detail: null, at: '2026-12-15T18:00:00Z' },
  ] };
  const original = photoAdapter.publicJourneyEvents(legacy, 'vi');
  const enriched = structuredClone(legacy);
  enriched.events[0].photos = [
    { ...publicPhoto('stable'), storagePath: 'PRIVATE_PATH', attachmentId: 'PRIVATE_ID' }, publicPhoto('stable'),
    ...Array.from({length:6},(_,i)=>publicPhoto(`unique-${i}`)),
  ];
  const output = photoAdapter.publicJourneyEvents(enriched, 'vi');
  assert.deepEqual(output.map(({photos,...event})=>event), original);
  assert.equal(output[0].photos, undefined, 'no field or wrapper for a legacy event');
  assert.equal(output[1].photos.length, 5);
  assert.equal(new Set(output[1].photos.map(p=>p.key)).size, 5);
  assert.deepEqual(Object.keys(output[1].photos[0]).sort(), ['key','takenAt','url']);
  assert.doesNotMatch(JSON.stringify(output), /PRIVATE_/);
  const html = renderToStaticMarkup(React.createElement(PublicPhotoStrip,{photos:output[1].photos}));
  assert.equal((html.match(/<img/g)||[]).length,5); assert.equal((html.match(/referrerPolicy="no-referrer"/g)||[]).length,5);
});

/** Unit scheduler for hooks/DOM refs only. Executes the real component and its real event handlers;
 * does not replace the gallery, image markup, effects, navigation or error behavior. No browser/E2E claim.
 */
class PhotoUnit {
  constructor(props) {
    this.props=props; this.slots=[]; this.cursor=0; this.effects=[]; this.hosts=new Map(); this.listeners=new Map();
    this.oldWindow=globalThis.window; this.oldDocument=globalThis.document;
    this.document={activeElement:null,body:{style:{overflow:'scroll'}}};
    globalThis.document=this.document;
    globalThis.window={addEventListener:(key,fn)=>{if(!this.listeners.has(key))this.listeners.set(key,new Set());this.listeners.get(key).add(fn);},
      removeEventListener:(key,fn)=>this.listeners.get(key)?.delete(fn)};
    globalThis.__TASK091_HOOKS__=this; this.render();
  }
  useState(initial) {
    const index=this.cursor++; this.slots[index]??={value:typeof initial==='function'?initial():initial};
    return [this.slots[index].value, next=>{const value=typeof next==='function'?next(this.slots[index].value):next;
      if(!Object.is(value,this.slots[index].value)){this.slots[index].value=value;this.dirty=true;}}];
  }
  useRef(initial) { const index=this.cursor++; this.slots[index]??={current:initial}; return this.slots[index]; }
  useEffect(run,deps) {
    const index=this.cursor++, previous=this.slots[index];
    if(!previous||deps.some((value,i)=>!Object.is(value,previous.deps[i])))this.effects.push({index,run,deps,cleanup:previous?.cleanup});
  }
  render(props=this.props) {
    this.props=props;
    for(let pass=0;pass<10;pass++) {
      this.cursor=0;this.effects=[];this.dirty=false;this.tree=InteractivePhotoStrip(this.props);this.nodes=[];
      for(const host of this.hosts.values())host.isConnected=false;
      const walk=(node,parent='root')=>{
        if(Array.isArray(node)){node.forEach((item,i)=>walk(item,`${parent}.${i}`));return;}
        if(!React.isValidElement(node))return;
        const identity=`${parent}:${String(node.type)}:${node.key??''}`;
        if(typeof node.type==='string'){
          let host=this.hosts.get(identity);if(!host){host={focus:()=>{this.document.activeElement=host;}};this.hosts.set(identity,host);}
          host.isConnected=true;host.element=node;this.nodes.push(host);
          host.querySelectorAll=()=>this.nodes.filter(h=>h.element.type==='button'&&!h.element.props.disabled&&h.element.props.className==='public-checkin-photo-lightbox-btn');
          if(node.ref&&typeof node.ref==='object')node.ref.current=host;
        }
        walk(node.props.children,identity);
      };
      walk(this.tree);
      for(const effect of this.effects){effect.cleanup?.();this.slots[effect.index]={deps:effect.deps,cleanup:effect.run()};}
      if(!this.dirty)return;
    }
    throw new Error('Unit render did not stabilize');
  }
  thumbs(){return this.nodes.filter(h=>h.element.props.className==='public-checkin-photo-thumb');}
  buttons(){return this.nodes.filter(h=>h.element.props.className==='public-checkin-photo-lightbox-btn');}
  click(host){host.focus();host.element.props.onClick();this.render();}
  press(key,shiftKey=false){const event={key,shiftKey,prevented:false,preventDefault(){this.prevented=true;}};
    for(const run of [...(this.listeners.get('keydown')??[])])run(event);this.render();return event;}
  html(){return renderToStaticMarkup(this.tree);}
  dispose(){for(const slot of this.slots)slot?.cleanup?.();globalThis.window=this.oldWindow;globalThis.document=this.oldDocument;delete globalThis.__TASK091_HOOKS__;}
}

test('Task09.1 lightbox opens selected photo, navigates its milestone, traps focus and restores opener', () => {
  const h=new PhotoUnit({photos:[publicPhoto('a','v2.iv.a.tag'),publicPhoto('b','v2.iv.b.tag'),publicPhoto('c','v2.iv.c.tag')],caption:'Mốc thử nghiệm'});
  try {
    const opener=h.thumbs()[1];h.click(opener);
    assert.match(h.html(),/role="dialog"/);assert.match(h.html(),/aria-label="Ảnh 2\/3"/);
    assert.ok(h.nodes.filter(n=>n.element.type==='img').at(-1).element.props.src.endsWith('/v2.iv.b.tag'));
    assert.equal(h.document.body.style.overflow,'hidden');assert.equal(h.document.activeElement,h.buttons()[0]);
    assert.equal(h.press('Tab',true).prevented,true);assert.equal(h.document.activeElement,h.buttons().at(-1));
    assert.equal(h.press('Tab').prevented,true);assert.equal(h.document.activeElement,h.buttons()[0]);
    h.press('ArrowRight');assert.match(h.html(),/aria-label="Ảnh 3\/3"/);
    assert.ok(h.nodes.filter(n=>n.element.type==='img').at(-1).element.props.src.endsWith('/v2.iv.c.tag'));
    h.press('ArrowLeft');assert.match(h.html(),/aria-label="Ảnh 2\/3"/);
    h.press('Escape');assert.doesNotMatch(h.html(),/role="dialog"/);
    assert.equal(h.document.activeElement,opener);assert.equal(h.document.body.style.overflow,'scroll');
    h.click(h.thumbs()[0]);h.click(h.buttons()[0]);assert.doesNotMatch(h.html(),/role="dialog"/);
  } finally {h.dispose();}
});

test('Task09.1 rotated URLs keep stable keys/active photo; new order photos close the previous lightbox', () => {
  const h=new PhotoUnit({photos:[publicPhoto('stable','v2.iv.old.tag')]});
  try {
    const opener=h.thumbs()[0];h.click(opener);
    const close=h.document.activeElement;
    h.render({photos:[publicPhoto('stable','v2.iv.fresh.tag')]});
    assert.equal(h.thumbs()[0],opener);assert.equal(h.document.activeElement,close);
    assert.match(h.html(),/v2.iv.fresh.tag/);assert.doesNotMatch(h.html(),/v2.iv.old.tag/);
    h.render({photos:[publicPhoto('new-order','v2.iv.other.tag')]});
    assert.doesNotMatch(h.html(),/role="dialog"/);assert.doesNotMatch(h.html(),/v2.iv.fresh.tag/);
    assert.equal(h.document.body.style.overflow,'scroll');
  } finally {h.dispose();}
});

test('Task09.1 image errors stay local without retry/lookup, and a new URL can render once', () => {
  const h=new PhotoUnit({photos:[publicPhoto('stable','v2.iv.old.tag')],language:'en'});
  try {
    const image=h.nodes.find(n=>n.element.type==='img').element;
    image.props.onError();h.render();assert.equal(h.thumbs().length,0);
    assert.match(h.html(),/Unable to load photo/);assert.doesNotMatch(h.html(),/expired|hết hạn/);
    h.render();assert.equal(h.thumbs().length,0);
    h.render({photos:[publicPhoto('stable','v2.iv.new.tag')],language:'en'});assert.equal(h.thumbs().length,1);
    image.props.onError();h.render();assert.equal(h.thumbs().length,1,'late error for old URL cannot fail the refreshed photo');
    const source=fs.readFileSync(path.join(webRoot,'src/features/journey/PublicCheckinPhotoStrip.tsx'),'utf8');
    assert.doesNotMatch(source,/\bfetch\(|setInterval|setTimeout|localStorage|sessionStorage|console\.|trackingApi/);
  } finally {h.dispose();}
});
