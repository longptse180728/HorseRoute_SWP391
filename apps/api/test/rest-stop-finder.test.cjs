require('reflect-metadata');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_AUTOPLAN_PARAMS: P } = require('../src/features/trips/route-autoplan');
const { placeRealRestStops, toFoundStop, isFound } = require('../src/features/trips/rest-stop-finder');
const { overpass } = require('../src/shared/config/overpass');

// Tuyến thẳng 8 giờ lái dọc vĩ tuyến 15, mỗi tọa độ cách nhau 5 phút.
const coords = Array.from({ length: 97 }, (_, i) => [105 + i * 0.04, 15]);
const times = coords.map((_, i) => i * 5);
const fuel = (longitude, name, extra = {}) => ({ latitude: 15.005, longitude, tags: { amenity: 'fuel', name, ...extra } });

test('không có trạm trong danh mục: dùng cây xăng có thật trên bản đồ, đúng tên và tọa độ', async () => {
  let asked = 0;
  const { rests, found, searchFailed } = await placeRealRestStops(coords, times, [], [], P, async point => { asked++; assert.ok(point.latitude && point.longitude); return [fuel(106.6, 'Petrolimex 12')]; });
  assert.equal(searchFailed, false);
  assert.equal(rests[0].label, 'Cây xăng Petrolimex 12');
  assert.equal(rests[0].latitude, 15.005);
  assert.ok(isFound(rests[0].catalogId) && found.has(rests[0].catalogId));
  assert.ok(asked >= 1 && asked <= 8);
});
test('trạm trong danh mục đủ thì không hỏi bản đồ', async () => {
  const catalog = [{ id: '1', name: 'Trạm A', latitude: 15, longitude: 106.6 }, { id: '2', name: 'Trạm B', latitude: 15, longitude: 108 }];
  const { rests } = await placeRealRestStops(coords, times, [], catalog, P, async () => assert.fail('không được gọi'));
  assert.ok(rests.length && rests.every(r => !isFound(r.catalogId) && r.catalogId));
});
test('bản đồ lỗi hoặc không có trạm: điểm nghỉ vẫn có, không gắn trạm', async () => {
  const down = await placeRealRestStops(coords, times, [], [], P, async () => null);
  assert.equal(down.searchFailed, true); assert.ok(down.rests.length && down.rests.every(r => r.catalogId === null));
  const empty = await placeRealRestStops(coords, times, [], [], P, async () => []);
  assert.equal(empty.searchFailed, false); assert.ok(empty.rests.every(r => r.catalogId === null));
});
test('tên trạm: bỏ trạm không tên, ưu tiên tên đọc được, không lặp chữ "trạm"', () => {
  assert.equal(toFoundStop(fuel(106, '')), null);
  assert.equal(toFoundStop(fuel(106, '中国石化', { 'name:en': 'Sinopec' })).name, 'Cây xăng Sinopec');
  assert.equal(toFoundStop({ latitude: 1, longitude: 1, tags: { highway: 'services', name: 'Trạm dừng nghỉ Km 41' } }).name, 'Trạm dừng nghỉ Km 41');
  assert.equal(toFoundStop({ latitude: 1, longitude: 1, tags: { highway: 'services', name: '南宁服务区' } }).kind, 'REST_STOP');
});
test('Overpass: gửi POST, giữ kết quả trong bộ nhớ, lỗi và kết quả dở dang trả null', async () => {
  const saved = process.env.OVERPASS_URL; process.env.OVERPASS_URL = 'http://overpass.test/api';
  try {
    let calls = 0;
    const ok = async (_url, init) => { calls++; assert.equal(init.method, 'POST'); return new Response(JSON.stringify({ elements: [{ center: { lat: 10, lon: 106 }, tags: { name: 'A' } }, { id: 1 }] })); };
    assert.deepEqual(await overpass('q1;', ok), [{ latitude: 10, longitude: 106, tags: { name: 'A' } }]);
    await overpass('q1;', ok); assert.equal(calls, 1);
    assert.equal(await overpass('q2;', async () => new Response('busy', { status: 504 })), null);
    assert.equal(await overpass('q3;', async () => new Response(JSON.stringify({ elements: [], remark: 'runtime error: timed out' }))), null);
    process.env.OVERPASS_URL = ''; assert.equal(await overpass('q4;', async () => assert.fail('đã tắt')), null);
  } finally { if (saved === undefined) delete process.env.OVERPASS_URL; else process.env.OVERPASS_URL = saved; }
});
