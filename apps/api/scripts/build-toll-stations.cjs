// Tạo src/database/seed/toll-stations.ts: trạm thu phí có tên ở Việt Nam (OpenStreetMap, barrier=toll_booth).
// Chạy lại khi có trạm mới: node scripts/build-toll-stations.cjs [tệp JSON đã tải từ Overpass]
const fs = require('node:fs'), path = require('node:path');
const QUERY = '[out:json][timeout:170];area["ISO3166-1"="VN"][admin_level=2]->.a;nwr[barrier=toll_booth](area.a);out center tags;';
// Bãi xe sân bay, bến phà, vé tham quan không phải phí đường; nút giao và cao tốc đã tính theo km.
const SKIP = /sân bay|bến phà|bến cảng|cave|nút giao|cao tốc|^ic\s*\d|^\d+k$/i;
const SAME_STATION_DEG = 0.03;
const plain = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
(async () => {
  const text = process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') : await (await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST', signal: AbortSignal.timeout(180_000), headers: { 'User-Agent': 'HorseTransport/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ data: QUERY }),
  })).text();
  const groups = [];
  for (const e of JSON.parse(text).elements) {
    const raw = e.tags?.name?.trim(), latitude = e.lat ?? e.center?.lat, longitude = e.lon ?? e.center?.lon;
    if (!raw || !latitude || SKIP.test(raw)) continue;
    const name = raw.replace(/^Trạm\s+thu\s+phí\s+(Trạm\s+)?/i, '').trim(), key = plain(name);
    if (key.length < 2) continue;
    // Mỗi làn, mỗi chiều là một điểm trên bản đồ: gộp theo tên và vị trí gần nhau.
    const group = groups.find(g => g.key === key && Math.abs(g.points[0][0] - latitude) < SAME_STATION_DEG && Math.abs(g.points[0][1] - longitude) < SAME_STATION_DEG);
    if (group) group.points.push([latitude, longitude]); else groups.push({ key, name, points: [[latitude, longitude]] });
  }
  groups.sort((a, b) => a.key.localeCompare(b.key) || a.points[0][0] - b.points[0][0]);
  const rows = groups.map(g => '  ' + JSON.stringify([g.name, g.points.map(p => p.map(v => Number(v.toFixed(5))))]) + ',');
  const file = path.resolve(__dirname, '../src/database/seed/toll-stations.ts');
  fs.writeFileSync(file, `// Tạo bằng scripts/build-toll-stations.cjs ngày ${new Date().toISOString().slice(0, 10)}. Nguồn: © OpenStreetMap contributors (ODbL).\n/** Mỗi trạm gồm các làn thu phí [vĩ độ, kinh độ]. */\nexport type TollStationSeed = [name: string, booths: [latitude: number, longitude: number][]];\nexport const TOLL_STATIONS: TollStationSeed[] = [\n${rows.join('\n')}\n];\n`);
  console.log('Đã ghi', rows.length, 'trạm');
})().catch(e => { console.error(e); process.exit(1); });
