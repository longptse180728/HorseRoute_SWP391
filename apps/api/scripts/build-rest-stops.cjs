// Tạo src/database/seed/rest-stops.ts: trạm dừng nghỉ và cây xăng CÓ THẬT (OpenStreetMap) dọc các tuyến phục vụ, mỗi ~45 km một trạm.
// Chạy lại khi thêm tuyến: node scripts/build-rest-stops.cjs (cần mạng, vài phút vì Photon/Nominatim chỉ nên gọi 1 yêu cầu/giây).
require('reflect-metadata');
require('ts-node').register({ project: require('path').resolve(__dirname, '../tsconfig.json'), transpileOnly: true });
const fs = require('node:fs'), path = require('node:path');
const { nominatimPlace, photonHealth } = require('../src/shared/config/nominatim');
const { rawRoute } = require('../src/features/trips/trip-map-provider');
const { distanceM } = require('../src/features/trips/route-autoplan');
const { stopsAround, toFoundStop } = require('../src/features/trips/rest-stop-finder');

const P = (latitude, longitude) => ({ latitude, longitude, label: '' });
const HCM = P(10.78, 106.70), HN = P(21.03, 105.85), HUU_NGHI = P(21.9706, 106.705), NAM_NINH = P(22.817, 108.366);
const ROUTES = [
  ['VN', [HCM, P(10.93, 108.10), P(12.24, 109.18), P(13.78, 109.20), P(15.12, 108.80), P(16.05, 108.18), P(17.47, 106.60), P(18.68, 105.68), P(19.81, 105.78), HN]],
  ['VN', [HN, HUU_NGHI]], ['VN', [HN, P(20.95, 107.08), P(21.532, 107.962)]], ['VN', [HN, P(22.505, 103.964)]],
  ['VN', [HCM, P(11.077, 106.149)]], ['VN', [HCM, P(10.03, 105.78), P(10.604, 104.946)]], ['VN', [HCM, P(11.94, 108.44)]],
  ['CN', [P(21.98, 106.7095), NAM_NINH, P(25.27, 110.29), P(28.23, 112.94), P(30.59, 114.30), P(34.75, 113.62), P(38.04, 114.51), P(39.13, 117.20)]],
  ['CN', [P(21.547, 107.972), NAM_NINH]], ['CN', [NAM_NINH, P(23.13, 113.26)]], ['CN', [P(22.513, 103.959), P(25.04, 102.71)]],
  ['KH', [P(11.083, 106.14), P(11.56, 104.92), P(13.36, 103.86)]], ['KH', [P(11.56, 104.92), P(10.61, 103.53)]],
];
const STEP_M = 45_000;
const picked = [];
const far = s => picked.every(p => distanceM([p.longitude, p.latitude], [s.longitude, s.latitude]) > 25_000);
(async () => {
  for (const [country, points] of ROUTES) {
    const coords = (await rawRoute(points)).coordinates, along = [0];
    for (let i = 1; i < coords.length; i++) along.push(along[i - 1] + distanceM(coords[i - 1], coords[i]));
    for (let slot = STEP_M / 2; slot < along.at(-1); slot += STEP_M) {
      const i = along.findIndex(m => m >= slot), [longitude, latitude] = coords[i];
      const near = await stopsAround({ latitude, longitude }, 22);
      await new Promise(r => setTimeout(r, 1000));
      if (!near) { console.error('Bỏ qua', country, Math.round(slot / 1000), 'km'); photonHealth.downUntil = 0; continue; }
      const window = coords.filter((_, k) => Math.abs(along[k] - slot) <= STEP_M / 2);
      const stops = near.map(toFoundStop).filter(Boolean).map(stop => ({ ...stop, country, off: Math.min(...window.map(c => distanceM(c, [stop.longitude, stop.latitude]))) })).filter(s => s.off <= 2000 && far(s));
      // Trạm dừng nghỉ được ưu tiên hơn cây xăng; cùng loại thì lấy trạm sát đường nhất.
      const best = stops.sort((a, b) => (a.kind === b.kind ? a.off - b.off : a.kind === 'REST_STOP' ? -1 : 1))[0];
      if (best) picked.push(best);
      console.log(country, Math.round(slot / 1000), 'km', best?.name ?? '(không có trạm)');
    }
  }
  const names = new Set(), rows = [];
  for (const s of picked) {
    const place = await nominatimPlace(s.latitude, s.longitude);
    let name = (s.kind === 'FUEL_STOP' && place ? `${s.name} (${place})` : s.name).slice(0, 150);
    if (names.has(s.country + name.toLowerCase())) name = `${s.name} (${place ?? 'km'} · ${s.latitude.toFixed(2)})`.slice(0, 150);
    if (names.has(s.country + name.toLowerCase())) continue;
    names.add(s.country + name.toLowerCase());
    rows.push([name, s.kind, s.country, Number(s.latitude.toFixed(6)), Number(s.longitude.toFixed(6)), place]);
  }
  const file = path.resolve(__dirname, '../src/database/seed/rest-stops.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `// Tạo bằng scripts/build-rest-stops.cjs ngày ${new Date().toISOString().slice(0, 10)}. Nguồn: © OpenStreetMap contributors (ODbL).\nexport type RestStopSeed = [name: string, type: 'REST_STOP' | 'FUEL_STOP', country: 'VN' | 'CN' | 'KH', latitude: number, longitude: number, place: string | null];\nexport const REST_STOPS: RestStopSeed[] = [\n${rows.map(r => '  ' + JSON.stringify(r) + ',').join('\n')}\n];\n`);
  console.log('Đã ghi', rows.length, 'trạm vào', file);
})().catch(e => { console.error(e); process.exit(1); });
