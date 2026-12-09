const path = require('node:path');
const Module = require('node:module');
const web = path.resolve(__dirname, '..');
const esbuild = require(require.resolve('esbuild', { paths: [require.resolve('vite', { paths: [web] })] }));
async function bundle(entry, plugins = []) {
  const result = await esbuild.build({ entryPoints: [path.join(web, entry)], bundle: true, write: false,
    platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', logLevel: 'silent', metafile: true, plugins });
  const mod = new Module(path.join(web, 'journey-test.cjs'), module);
  mod.filename = path.join(web, 'journey-test.cjs'); mod.paths = [path.join(web, 'node_modules'), ...module.paths];
  mod._compile(result.outputFiles[0].text, mod.filename);
  Object.defineProperty(mod.exports, '__inputs', { value: Object.keys(result.metafile.inputs) });
  return mod.exports;
}
const now = Date.parse('2026-12-09T12:00:00Z');
function customerCases() {
  const base = { orderCode: 'VCN-SYNTHETIC', orderStatus: 'READY', plannedArrivalAt: '2026-12-10T10:00:00Z',
    legs: [{ seqNo: 1, fromLocationName: 'Điểm A', toLocationName: 'Điểm B', status: 'NOT_STARTED', milestones: [], waypointCheckins: [] }] };
  const departed = structuredClone(base); departed.orderStatus = 'IN_TRANSIT'; departed.legs[0].status = 'MOVING';
  departed.legs[0].milestones.push({ milestoneType: 'DEPARTED', occurredAt: '2026-12-09T08:00:00Z' });
  const border = structuredClone(departed); border.legs[0].waypointCheckins.push({ waypointId: 'synthetic-gate',
    label: 'Cửa khẩu thử nghiệm', borderStage: 'ARRIVED', occurredAt: '2026-12-09T09:00:00Z' });
  const cleared = structuredClone(border); cleared.legs[0].waypointCheckins.push({ waypointId: 'synthetic-entry',
    label: 'Điểm thử nghiệm – đã qua cửa khẩu', borderStage: 'CLEARED', occurredAt: '2026-12-09T10:00:00Z' });
  const delivered = structuredClone(cleared); delivered.orderStatus = 'DELIVERED'; delivered.legs[0].status = 'COMPLETED';
  delivered.legs[0].milestones.push({ milestoneType: 'ARRIVED_AT_STOP', occurredAt: '2026-12-09T11:00:00Z' },
    { milestoneType: 'DELIVERED', occurredAt: '2026-12-09T11:30:00Z' });
  return { empty: base, departed, border, cleared, delivered };
}
function publicMap() {
  return { coverage: 'PUBLIC_CHECKPOINTS_ONLY',
    plannedSegments: [{ key: 'safe-1', coordinates: [[106.149, 11.077], [106.14, 11.083]] },
      { key: 'safe-2', coordinates: [[107, 12], [107.01, 12.01]] }],
    confirmedSegments: [{ key: 'confirmed-1', coordinates: [[106.149, 11.077], [106.14, 11.083]], confirmedAt: '2026-12-09T08:00:00Z', evidence: 'CHECKIN' }],
    waypoints: [{ key: 'origin', sequence: 0, kind: 'ORIGIN', label: 'Điểm gửi (Việt Nam)', lat: null, lng: null, confirmedAt: null },
      { key: 'public-1', sequence: 1, kind: 'BORDER', label: 'Mốc công khai', lat: 11.077, lng: 106.149, confirmedAt: '2026-12-09T08:00:00Z' }],
    position: { lat: 11.077, lng: 106.149, label: 'Mốc công khai đã xác nhận', confirmedAt: '2026-12-09T08:00:00Z' } };
}
module.exports = { bundle, now, customerCases, publicMap };
