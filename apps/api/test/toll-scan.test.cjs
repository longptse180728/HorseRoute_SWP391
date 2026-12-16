const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
require('ts-node').register({ project: require('node:path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const { decodePolyline, expressway, legCountries, tollPassages } = require('../src/features/trips/toll-scan');
const { TOLL_STATIONS } = require('../src/database/seed/toll-stations');
const { tollRates } = require('../src/features/pricing/pricing.seed');
const { suggestTolls, customerQuoteItems } = require('@my-project/shared');

const encode = points => {
  let out = '', last = [0, 0];
  for (const p of points) for (const k of [0, 1]) {
    const now = Math.round(p[k] * 1e5); let v = (now - last[k]) << 1; if (now - last[k] < 0) v = ~v; last[k] = now;
    while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } out += String.fromCharCode(v + 63);
  }
  return out;
};
const step = (ref, km, points = [[10, 106], [10.01, 106]], name = '') => ({ ref, name, distance: km * 1000, geometry: encode(points) });

test('giải mã polyline theo mẫu chuẩn của Google', () => {
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});
test('nhận đúng cao tốc, quốc lộ không tính', () => {
  for (const ref of ['CT.01', 'CT.01; QL.1', 'CT 29']) assert.ok(expressway(ref, 'VN'), ref);
  for (const ref of ['QL.1', 'ĐT.657I', undefined]) assert.equal(expressway(ref, 'VN'), null);
  for (const ref of ['G72', 'G7211', 'S63']) assert.ok(expressway(ref, 'CN'), ref);
  for (const ref of ['G321', 'S311', 'X012']) assert.equal(expressway(ref, 'CN'), null, ref);
  assert.equal(expressway('CT.01', 'KH'), null);
});
test('nước của chặng đổi sau điểm đã qua cửa khẩu', () => {
  const through = [{}, { borderStage: 'ARRIVED', gateCode: 'MONG_CAI' }, { borderStage: 'CLEARED', gateCode: 'MONG_CAI' }, {}];
  assert.deepEqual(legCountries(through, 'VN'), ['VN', 'VN', 'CN']);
  assert.deepEqual(legCountries(through, 'CN'), ['CN', 'CN', 'VN'], 'chiều về Việt Nam');
});
test('cộng km cao tốc theo tên, tính trạm BOT trên quốc lộ một lần, bỏ trạm ở nhánh cao tốc', () => {
  const [name, [[lat, lng]]] = TOLL_STATIONS.find(([n]) => /Quốc Lộ 51/i.test(n)), through = [[lat - 0.01, lng], [lat + 0.01, lng]];
  const passages = tollPassages([[step('CT.01', 60, undefined, 'Đường cao tốc A'), step('QL.51', 2, through), step('QL.51', 2, through)], [step('CT.01', 3, undefined, 'Hầm đèo'), step('CT.01', 37.4, undefined, 'Đường dẫn cao tốc A'), step('G72', 99)], [step('G72', 120.6), step('G321', 30)]], ['VN', 'VN', 'CN']);
  assert.deepEqual(passages.slice(0, 2), [{ kind: 'EXPRESSWAY', country: 'VN', name: 'Cao tốc A', km: 100 }, { kind: 'EXPRESSWAY', country: 'CN', name: 'Cao tốc G72', km: 121 }]);
  assert.equal(passages.filter(p => p.name === `Trạm ${name}`).length, 1);
  assert.ok(!tollPassages([[step(undefined, 2, through), step('CT.01', 2, through)]], ['VN']).some(p => p.kind === 'STATION'));
});
test('đoạn cao tốc thiếu số hiệu vẫn được cộng vào đúng tuyến', () => {
  assert.deepEqual(tollPassages([[step(undefined, 153, undefined, '南友高速'), step('G322', 8), step(undefined, 24, undefined, '民族大道')], [step('G7211', 47, undefined, '南友高速'), step(undefined, 9, undefined, '甲乙高速公路')]], ['CN', 'CN']),
    [{ kind: 'EXPRESSWAY', country: 'CN', name: 'Cao tốc G7211', km: 200 }, { kind: 'EXPRESSWAY', country: 'CN', name: 'Cao tốc 甲乙高速公路', km: 9 }]);
});
test('gợi ý phí nhân theo từng xe, đoạn không có đơn giá là 0', () => {
  const lines = suggestTolls(tollRates, ['LIGHT', 'HEAVY'], [{ kind: 'EXPRESSWAY', country: 'VN', name: 'A', km: 100 }, { kind: 'STATION', country: 'VN', name: 'B' }, { kind: 'EXPRESSWAY', country: 'KH', name: 'C', km: 50 }]);
  assert.deepEqual(lines.map(l => l.amount), [100 * (1950 + 3250), 55000 + 140000, 0]);
});
test('báo giá cũ có dòng nhiên liệu vẫn gộp được cho khách', () => {
  const shown = customerQuoteItems([{ code: 'TRANSPORT', label: 'x', amount: 5 }, { code: 'FUEL', label: 'x', amount: 3 }, { code: 'INSURANCE', label: 'Bảo hiểm', amount: 2 }]);
  assert.deepEqual(shown, { items: [{ code: 'PACKAGE', label: 'Cước vận chuyển trọn gói', amount: 8 }, { code: 'INSURANCE', label: 'Bảo hiểm', amount: 2 }], toll: null, included: [] });
});

test('tuyến qua Campuchia báo phải nhập tay phí cầu đường', async () => {
  const { manualTollCountries } = require('../src/features/trips/toll-scan');
  const point = (kind, more = {}) => ({ id: kind, kind, label: kind, note: '', latitude: 11, longitude: 106, ...more });
  const db = waypoints => ({ query: async () => [{ routePlan: JSON.stringify({ version: 1, waypoints, selectedRoute: null }), origin: 'VN' }] });
  const ends = [point('ORIGIN'), point('DESTINATION')];
  assert.deepEqual(await manualTollCountries(db(ends), '1'), []);
  const { BORDER_GATES } = require('../src/features/trips/border-gates');
  const gateCode = Object.values(BORDER_GATES).find(g => [g.entry, g.exit].some(side => ['KH', 'Campuchia', 'Cambodia'].includes(side.country))).code;
  assert.deepEqual(await manualTollCountries(db([ends[0], point('BORDER', { borderStage: 'CLEARED', gateCode }), ends[1]]), '1'), ['KH']);
});
