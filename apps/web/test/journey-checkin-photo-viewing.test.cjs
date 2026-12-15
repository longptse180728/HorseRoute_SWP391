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

  const [stripMod, customerMod, stopMod, publicMod] = await Promise.all([
    bundle('src/features/tracking/CheckinPhotoStrip.tsx', [noCss, mockAttachmentImage, mockUi]),
    bundle('src/features/tracking/customer/CustomerJourneyTimeline.tsx', [noCss, mockAttachmentImage, mockUi]),
    bundle('src/features/tracking/driver/StopTimeline.tsx', [noCss, mockAttachmentImage, mockUi]),
    bundle('src/features/journey/PublicJourneyTimeline.tsx', [noCss]),
  ]);

  CheckinPhotoStrip = stripMod.default;
  evidenceForWaypoint = stripMod.evidenceForWaypoint;
  CustomerJourneyTimeline = customerMod.default;
  StopTimeline = stopMod.default;
  PublicJourneyTimeline = publicMod.default;
  publicBundleInputs = publicMod.__inputs;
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
});

test('BR-PV-05: PublicJourneyTimeline stays isolated with zero photo code or tracking API in dependency graph', () => {
  assert.equal(publicBundleInputs.some(f => /CheckinPhotoStrip|AttachmentImage|PhotoLightbox|tracking\.api/.test(f)), false);

  const html = renderToStaticMarkup(
    React.createElement(PublicJourneyTimeline, {
      language: 'vi',
      timeline: {
        plannedDepartureAt: '2026-12-15T06:00:00Z',
        actualDepartureAt: '2026-12-15T06:05:00Z',
        estimatedArrivalAt: '2026-12-16T10:00:00Z',
        events: [{ key: 'e1', at: '2026-12-15T06:05:00Z', label: 'Đã khởi hành', detail: null }],
      },
    }),
  );
  assert.equal(html.includes('trk-thumbs'), false);
  assert.equal(html.includes('Ảnh bằng chứng'), false);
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
