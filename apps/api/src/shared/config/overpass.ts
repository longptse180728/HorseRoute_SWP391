/**
 * Overpass (truy vấn dữ liệu OpenStreetMap): tìm trạm dừng nghỉ, cây xăng và trạm thu phí có thật dọc tuyến.
 * Máy chủ công khai chỉ nên gọi lần lượt, nên mọi yêu cầu qua một hàng đợi cách nhau 1,1 giây và kết quả được giữ trong bộ nhớ.
 * Đặt OVERPASS_URL rỗng để tắt. Mọi lỗi đều trả null: thiếu dữ liệu phụ trợ không được làm hỏng việc lập tuyến.
 */
import { MAP_REQUEST_HEADERS } from './map-services';

const PUBLIC_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const overpassUrl = () => {
  const value = process.env.OVERPASS_URL;
  return value === undefined ? PUBLIC_OVERPASS_URL : value.trim();
};

export type OsmPlace = { latitude: number; longitude: number; tags: Record<string, string> };
const GAP_MS = 1_100, TIMEOUT_MS = 20_000, CACHE_MS = 24 * 3_600_000, CACHE_MAX = 200, MAX_BYTES = 5_000_000;
const cache = new Map<string, { at: number; places: OsmPlace[] }>();
let queue: Promise<unknown> = Promise.resolve();
let last = 0;

type Element = { lat?: number; lon?: number; center?: { lat?: number; lon?: number }; tags?: Record<string, string> };
function places(data: unknown): OsmPlace[] | null {
  const elements = (data as { elements?: Element[]; remark?: string } | null)?.elements;
  // `remark` báo truy vấn hết giờ giữa chừng: danh sách trả về thiếu nên coi như lỗi, không lưu lại.
  if (!Array.isArray(elements) || (data as { remark?: string }).remark) return null;
  return elements.flatMap(e => {
    const latitude = Number(e.lat ?? e.center?.lat), longitude = Number(e.lon ?? e.center?.lon);
    return Number.isFinite(latitude) && Number.isFinite(longitude) ? [{ latitude, longitude, tags: e.tags ?? {} }] : [];
  });
}

/** `body` là các câu lệnh tìm, ví dụ `nwr[amenity=fuel](around:5000,10.8,106.7);`. */
export async function overpass(body: string, fetchImpl: typeof fetch = fetch): Promise<OsmPlace[] | null> {
  const url = overpassUrl();
  if (!url) return null;
  const hit = cache.get(body);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.places;
  const work = queue.then(async () => {
    await new Promise(resolve => setTimeout(resolve, Math.max(0, GAP_MS - (Date.now() - last))));
    last = Date.now();
    const response = await fetchImpl(url, {
      method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { ...MAP_REQUEST_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: `[out:json][timeout:18];(${body});out center tags 600;` }).toString(),
    });
    if (!response.ok) return null;
    const text = await response.text();
    return text.length > MAX_BYTES ? null : places(JSON.parse(text));
  });
  queue = work.catch(() => undefined);
  let found: OsmPlace[] | null = null;
  try { found = await work; } catch { return null; }
  if (!found) return null;
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(body, { at: Date.now(), places: found });
  return found;
}
