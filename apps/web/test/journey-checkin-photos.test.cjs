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
  if (request === 'react-i18next') {
    return {
      useTranslation: () => ({
        t: (key, opts) =>
          opts && typeof opts === 'object'
            ? Object.entries(opts).reduce((acc, [k, v]) => acc.replace(`{{${k}}}`, String(v)), String(key))
            : String(key),
        i18n: { language: 'vi' },
      }),
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

let PhotoPicker;
let CheckInDialog;
let milestoneActionRequiresPhotos;
let isMilestoneConfirmedOnServer;
let waypointRequiresPhotos;
let isWaypointConfirmedOnServer;
let trackingApi;
let apiCalls;

before(async () => {
  apiCalls = [];

  const mockAxios = {
    name: 'mock-axios',
    setup(build) {
      build.onResolve({ filter: /lib\/axios$/ }, () => ({ path: 'mock-axios', namespace: 'mock-axios' }));
      build.onLoad({ filter: /.*/, namespace: 'mock-axios' }, () => ({
        contents: `
          export const axiosInstance = {
            async post(url, body, config) {
              globalThis.__TASK09_API_CALLS__.push({ method: 'POST', url, body, config });
              return { data: { data: { ok: true } } };
            },
            async get(url, config) {
              globalThis.__TASK09_API_CALLS__.push({ method: 'GET', url, config });
              return { data: { data: [] } };
            },
          };
          export const api = axiosInstance;
          export default axiosInstance;
        `,
        loader: 'js',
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
          export function Button({ children, variant, size, danger, loading, shape, icon, type, ...props }) {
            return React.createElement('button', props, children);
          }
          export function Alert({ children, tone, ...props }) {
            return React.createElement('div', { role: 'alert', ...props }, children);
          }
          export function Modal({ open, title, onClose, footer, children }) {
            if (!open) return null;
            return React.createElement('div', { role: 'dialog' },
              React.createElement('h2', null, title),
              React.createElement('div', null, children),
              footer ? React.createElement('div', null, footer) : null,
            );
          }
          export const Dialog = Modal;
          export function DatePicker(props) {
            return React.createElement('input', { type: 'date', value: props.value || '', readOnly: true });
          }
        `,
        loader: 'js',
        resolveDir: webRoot,
      }));
      build.onResolve({ filter: /lib\/use-now$/ }, () => ({ path: 'use-now', namespace: 'mock-ui' }));
      build.onLoad({ filter: /^use-now$/, namespace: 'mock-ui' }, () => ({
        contents: `export function useNow() { return Date.parse('2026-12-15T10:00:00Z'); }`,
        loader: 'js',
      }));
    },
  };

  globalThis.__TASK09_API_CALLS__ = apiCalls;
  globalThis.URL.createObjectURL = () => 'blob:mock-preview';
  globalThis.URL.revokeObjectURL = () => {};

  const noCss = {
    name: 'no-css',
    setup(build) {
      build.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
    },
  };

  const [photoMod, dialogMod, legActionMod, waypointMod, apiMod] = await Promise.all([
    bundle('src/features/tracking/driver/PhotoPicker.tsx', [noCss, mockUi]),
    bundle('src/features/tracking/driver/CheckInDialog.tsx', [noCss, mockUi]),
    bundle('src/features/tracking/driver/useLegAction.tsx', [noCss, mockUi, mockAxios]),
    bundle('src/features/tracking/driver/useWaypointCheckins.tsx', [noCss, mockUi, mockAxios]),
    bundle('src/features/tracking/tracking.api.ts', [noCss, mockAxios]),
  ]);

  PhotoPicker = photoMod.default;
  CheckInDialog = dialogMod.default;
  milestoneActionRequiresPhotos = legActionMod.milestoneActionRequiresPhotos;
  isMilestoneConfirmedOnServer = legActionMod.isMilestoneConfirmedOnServer;
  waypointRequiresPhotos = waypointMod.waypointRequiresPhotos;
  isWaypointConfirmedOnServer = waypointMod.isWaypointConfirmedOnServer;
  trackingApi = apiMod.trackingApi;
});

test('BR-FE-CI-01 / 03 / 04 / 05: milestoneActionRequiresPhotos matches approved Backend rules', () => {
  const firstLeg = { seqNo: 1, toLocationType: 'REST_STOP' };
  const secondLeg = { seqNo: 2, toLocationType: 'DESTINATION' };
  const borderMidLeg = { seqNo: 1, toLocationType: 'BORDER' };
  const singleLeg = { seqNo: 1, toLocationType: 'DESTINATION' };
  const singleLegRestDest = { seqNo: 1, toLocationType: 'REST_STOP' };

  // BR-FE-CI-01: DEPARTED leg 1 requires photos; leg 2+ does not
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DEPARTED' }, firstLeg, 2), true);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DEPARTED' }, secondLeg, 2), false);

  // Intermediate rest stops and borders require photos; the final arrival keeps its existing rule.
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'ARRIVED_AT_STOP' }, firstLeg, 2), true);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'ARRIVED_AT_STOP' }, borderMidLeg, 2), true);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'CUSTOMS_CLEARED' }, borderMidLeg, 2), true);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'CUSTOMS_CLEARED' }, firstLeg, 2), false);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'ARRIVED_AT_STOP' }, secondLeg, 2), false);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'ARRIVED_AT_STOP' }, singleLeg, 1), false);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'ARRIVED_AT_STOP' }, singleLegRestDest, 1), false);

  // BR-FE-CI-04: DELIVERED on last leg requires photos
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DELIVERED' }, secondLeg, 2), true);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DELIVERED' }, singleLeg, 1), true);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DELIVERED' }, firstLeg, 2), false);

  // BR-FE-CI-05: complete intermediate leg & null states do not require photos
  assert.equal(milestoneActionRequiresPhotos({ kind: 'complete' }, firstLeg, 2), false);
  assert.equal(milestoneActionRequiresPhotos(null, firstLeg, 2), false);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DEPARTED' }, undefined, 2), false);
  assert.equal(milestoneActionRequiresPhotos({ kind: 'milestone', milestone: 'DEPARTED' }, null, 2), false);
});

test('waypointRequiresPhotos requires photos for REST_STOP and both BORDER stages only', () => {
  assert.equal(waypointRequiresPhotos('REST_STOP'), true);
  assert.equal(waypointRequiresPhotos('BORDER'), true);
  assert.equal(waypointRequiresPhotos('ORIGIN'), false);
  assert.equal(waypointRequiresPhotos('DESTINATION'), false);
  assert.equal(waypointRequiresPhotos(undefined), false);
});

test('PhotoPicker preserves Escort default max=3 and supports Driver maxPhotos=5', () => {
  const escortHtml = renderToStaticMarkup(
    React.createElement(PhotoPicker, { files: [], onChange: () => {} }),
  );
  assert.match(escortHtml, /0\/3/);
  assert.match(escortHtml, /accept="image\/jpeg,image\/png"/);
  assert.match(escortHtml, /multiple/);

  const driverHtml = renderToStaticMarkup(
    React.createElement(PhotoPicker, { files: [], onChange: () => {}, maxPhotos: 5 }),
  );
  assert.match(driverHtml, /0\/5/);
  assert.match(driverHtml, /accept="image\/jpeg,image\/png"/);
  assert.match(driverHtml, /multiple/);

  const fiveFiles = Array.from({ length: 5 }, (_, i) => new File(['x'], `p${i}.jpg`, { type: 'image/jpeg' }));
  const fullHtml = renderToStaticMarkup(
    React.createElement(PhotoPicker, { files: fiveFiles, onChange: () => {}, onError: () => {}, maxPhotos: 5 }),
  );
  assert.match(fullHtml, /tối đa 5 ảnh/);
  assert.equal(fullHtml.includes('drv-photo-add'), false);
  assert.equal((fullHtml.match(/aria-label="Bỏ ảnh /g) || []).length, 5);
});

test('CheckInDialog renders PhotoPicker and disables confirm when requirePhotos=true and 0 photos', () => {
  const requiredHtml = renderToStaticMarkup(
    React.createElement(CheckInDialog, {
      open: true,
      title: 'Bắt đầu chuyến đi',
      confirmLabel: 'Xác nhận khởi hành',
      tapAt: new Date('2026-12-15T10:00:00Z'),
      busy: false,
      error: null,
      requirePhotos: true,
      onConfirm: () => {},
      onClose: () => {},
    }),
  );
  assert.match(requiredHtml, /drv-dialog-photos/);
  assert.match(requiredHtml, /0\/5/);
  assert.match(requiredHtml, /type="file"/);
  assert.match(requiredHtml, /<button[^>]*disabled=""[^>]*>Xác nhận khởi hành<\/button>/);

  const optionalHtml = renderToStaticMarkup(
    React.createElement(CheckInDialog, {
      open: true,
      title: 'Đã đến cửa khẩu',
      confirmLabel: 'Xác nhận cửa khẩu',
      tapAt: new Date('2026-12-15T10:00:00Z'),
      busy: false,
      error: null,
      requirePhotos: false,
      onConfirm: () => {},
      onClose: () => {},
    }),
  );
  assert.equal(optionalHtml.includes('drv-dialog-photos'), false);
  assert.equal(optionalHtml.includes('type="file"'), false);
  assert.match(optionalHtml, /<button[^>]*>Xác nhận cửa khẩu<\/button>/);
  assert.equal(/<button[^>]*disabled=""[^>]*>Xác nhận cửa khẩu<\/button>/.test(optionalHtml), false);
});

test('trackingApi sends FormData when photos are attached and plain JSON when no photos', async () => {
  apiCalls.length = 0;
  const f1 = new File(['abc'], 'start-1.jpg', { type: 'image/jpeg' });
  const f2 = new File(['def'], 'start-2.png', { type: 'image/png' });

  await trackingApi.recordMilestone('leg-1', 'DEPARTED', '2026-12-15T10:00:00.000Z', [f1, f2]);
  assert.equal(apiCalls.length, 1);
  assert.equal(apiCalls[0].url, '/tracking/legs/leg-1/milestones');
  assert.ok(apiCalls[0].body instanceof FormData);
  assert.equal(apiCalls[0].body.get('milestoneType'), 'DEPARTED');
  assert.equal(apiCalls[0].body.get('occurredAt'), '2026-12-15T10:00:00.000Z');
  assert.equal(apiCalls[0].body.getAll('photos').length, 2);

  await trackingApi.recordMilestone('leg-1', 'ARRIVED_AT_STOP', '2026-12-15T12:00:00.000Z');
  assert.equal(apiCalls.length, 2);
  assert.equal(apiCalls[1].body instanceof FormData, false);
  assert.deepEqual(apiCalls[1].body, {
    milestoneType: 'ARRIVED_AT_STOP',
    occurredAt: '2026-12-15T12:00:00.000Z',
  });

  await trackingApi.recordWaypointCheckin('leg-1', 'wp-rest-1', '2026-12-15T11:00:00.000Z', [f1]);
  assert.equal(apiCalls.length, 3);
  assert.equal(apiCalls[2].url, '/tracking/legs/leg-1/waypoints/wp-rest-1/checkin');
  assert.ok(apiCalls[2].body instanceof FormData);
  assert.equal(apiCalls[2].body.get('occurredAt'), '2026-12-15T11:00:00.000Z');
  assert.equal(apiCalls[2].body.getAll('photos').length, 1);

  await trackingApi.recordWaypointCheckin('leg-1', 'wp-border-1', '2026-12-15T11:30:00.000Z');
  assert.equal(apiCalls.length, 4);
  assert.equal(apiCalls[3].body instanceof FormData, false);
  assert.deepEqual(apiCalls[3].body, { occurredAt: '2026-12-15T11:30:00.000Z' });

  // Escort non-regression: createCareActivity continues to work with FormData
  await trackingApi.createCareActivity('trip-1', { activityType: 'WATERING', occurredAt: '2026-12-15T11:05:00.000Z' }, [f1]);
  assert.equal(apiCalls.length, 5);
  assert.equal(apiCalls[4].url, '/tracking/trips/trip-1/care-activities');
  assert.ok(apiCalls[4].body instanceof FormData);
  assert.equal(apiCalls[4].body.getAll('photos').length, 1);
});

test('Offline/retry, memory cleanup, and double-submit safety contracts hold in source', () => {
  const pickerSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/driver/PhotoPicker.tsx'), 'utf8');
  assert.match(pickerSrc, /URL\.revokeObjectURL/);
  assert.match(pickerSrc, /input\.current\.value\s*=\s*''/);
  assert.match(pickerSrc, /MAX_PHOTO_BYTES/);
  assert.match(pickerSrc, /\['image\/jpeg',\s*'image\/png'\]/);
  assert.match(pickerSrc, /onChange\(next\);\s*if\s*\(\s*err\s*\)\s*onError\(err\);/);

  const dialogSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/driver/CheckInDialog.tsx'), 'utf8');
  assert.match(dialogSrc, /if\s*\(\s*busy\s*\)\s*return/);
  assert.match(dialogSrc, /setFiles\(\[\]\)/);
  assert.match(dialogSrc, /\[open,\s*tapAt\]/);

  const legSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/driver/useLegAction.tsx'), 'utf8');
  assert.match(legSrc, /if\s*\(\s*inFlightRef\.current\s*\)\s*return/);
  assert.match(legSrc, /if\s*\(\s*isNetworkError\(e\)\s*\)\s*\{\s*if\s*\(\s*requiresPhoto\s*\)/);
  assert.match(legSrc, /pendingStore\.set\(keep\)/);
  assert.match(legSrc, /await onChanged\(\)/);

  const wpSrc = fs.readFileSync(path.join(webRoot, 'src/features/tracking/driver/useWaypointCheckins.tsx'), 'utf8');
  assert.match(wpSrc, /if\s*\(\s*!confirming\s*\|\|\s*inFlightRef\.current\s*\)\s*return/);
  assert.match(wpSrc, /isWaypointConfirmedOnServer/);
  assert.match(wpSrc, /await onChanged\(\)/);

  // Reconciliation correctness: photo-required milestones/waypoints must have photos on server to be considered confirmed
  const legWithoutPhotos = [{ id: 'leg-1', status: 'MOVING', milestones: [{ milestoneType: 'DEPARTED', photos: [] }] }];
  const legWithPhotos = [{ id: 'leg-1', status: 'MOVING', milestones: [{ milestoneType: 'DEPARTED', photos: [{ id: 'a1' }] }] }];
  assert.equal(isMilestoneConfirmedOnServer(legWithoutPhotos, 'leg-1', { kind: 'milestone', milestone: 'DEPARTED' }, true), false);
  assert.equal(isMilestoneConfirmedOnServer(legWithPhotos, 'leg-1', { kind: 'milestone', milestone: 'DEPARTED' }, true), true);
  assert.equal(isMilestoneConfirmedOnServer(legWithoutPhotos, 'leg-1', { kind: 'milestone', milestone: 'DEPARTED' }, false), true);
  assert.equal(isWaypointConfirmedOnServer([{ waypointId: 'wp-1', photos: [] }], 'wp-1', true), false);
  assert.equal(isWaypointConfirmedOnServer([{ waypointId: 'wp-1', photos: [{ id: 'a1' }] }], 'wp-1', true), true);
  assert.equal(isWaypointConfirmedOnServer([{ waypointId: 'wp-1', photos: [] }], 'wp-1', false), true);
});
