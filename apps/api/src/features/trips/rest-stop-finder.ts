import { MAP_REQUEST_HEADERS, geocodingUrl } from '../../shared/config/map-services';
import { photonHealth } from '../../shared/config/nominatim';
import { AutoplanParams, CatalogStop, LngLat, PlannedRest, distanceM, placeRestStops } from './route-autoplan';

type OsmPlace = { latitude: number; longitude: number; tags: Record<string, string> };
/** Trạm có thật tìm thấy trên bản đồ, chưa có trong danh mục. */
export type FoundStop = CatalogStop & { kind: 'REST_STOP' | 'FUEL_STOP' };
const SEARCH_RADIUS_KM = 12, MAX_ROUNDS = 4, SAME_PLACE_M = 300;
const FOUND_PREFIX = 'osm:';
export const isFound = (id: string | null) => !!id?.startsWith(FOUND_PREFIX);

/** Tên tiếng Việt hoặc tiếng Anh nếu bản đồ có; không thì tên gốc tại chỗ. Không có tên thì không dùng trạm đó. */
const osmName = (tags: Record<string, string>) => (tags['name:vi'] || (/^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{M}]+$/u.test(tags.name ?? '') ? tags.name : '') || tags['name:en'] || tags.name || '').trim();
/** Trạm cân, trạm sạc điện, phòng hút thuốc… bị gắn nhãn nhầm là trạm dừng trên bản đồ; hoặc tên chung chung không chỉ ra trạm nào. */
const NOT_A_STOP = /trạm cân|检测站|electric|charging|smoking|^trạm dừng nghỉ$|^cây xăng$/i;
export function toFoundStop(place: OsmPlace): FoundStop | null {
  const name = osmName(place.tags), rest = ['services', 'rest_area'].includes(place.tags.highway);
  if (!name || NOT_A_STOP.test(name) || (!rest && place.tags.amenity !== 'fuel')) return null;
  // Tên đã nói rõ loại thì giữ nguyên; tên chữ bản địa (Trung Quốc, Campuchia) vẫn thêm loại trạm để người đọc hiểu.
  const says = /trạm|cây xăng|cửa hàng|chxd|xăng|dừng|station|service|rest/i.test(name);
  return { id: `${FOUND_PREFIX}${place.latitude.toFixed(5)},${place.longitude.toFixed(5)}`, kind: rest ? 'REST_STOP' : 'FUEL_STOP',
    name: (says ? name : `${rest ? 'Trạm dừng nghỉ' : 'Cây xăng'} ${name}`).slice(0, 120), latitude: place.latitude, longitude: place.longitude };
}

type PhotonFeature = { geometry?: { coordinates?: number[] }; properties?: Record<string, string> };
/** Trạm dừng nghỉ và cây xăng quanh một vị trí (Photon, dữ liệu OpenStreetMap); null khi dịch vụ lỗi hoặc đã tắt. */
export async function stopsAround(point: { latitude: number; longitude: number }, radiusKm = SEARCH_RADIUS_KM): Promise<OsmPlace[] | null> {
  const base = geocodingUrl();
  if (!base || photonHealth.isDown()) return null;
  const url = new URL(base.replace(/\/api\/?$/, '/reverse'));
  for (const [key, value] of [['lat', point.latitude.toFixed(5)], ['lon', point.longitude.toFixed(5)], ['radius', String(radiusKm)], ['limit', '40'], ['lang', 'default'],
    ['osm_tag', 'highway:services'], ['osm_tag', 'highway:rest_area'], ['osm_tag', 'amenity:fuel']]) url.searchParams.append(key, value);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8_000), headers: MAP_REQUEST_HEADERS });
    if (!response.ok) return null;
    const features = ((await response.json()) as { features?: PhotonFeature[] }).features;
    if (!Array.isArray(features)) return null;
    return features.flatMap(({ geometry, properties: p = {} }) => {
      const [longitude, latitude] = (geometry?.coordinates ?? []).map(Number);
      return Number.isFinite(latitude) && Number.isFinite(longitude) ? [{ latitude, longitude, tags: { [p.osm_key ?? '']: p.osm_value ?? '', name: p.name ?? '' } }] : [];
    });
  } catch { photonHealth.markDown(); return null; }
}

/**
 * Đặt điểm nghỉ; chỗ nào danh mục không có trạm thì tìm trạm có thật trên bản đồ rồi đặt lại. Dời một điểm làm các điểm sau dời theo
 * nên lặp vài vòng. Bản đồ lỗi hoặc thật sự không có trạm thì điểm đó giữ `catalogId = null`.
 */
export async function placeRealRestStops(coords: LngLat[], times: number[], fixedRestMin: number[], catalog: CatalogStop[], params: AutoplanParams,
  search: (point: { latitude: number; longitude: number }) => Promise<OsmPlace[] | null> = stopsAround): Promise<{ rests: PlannedRest[]; found: Map<string, FoundStop>; searchFailed: boolean }> {
  const found = new Map<string, FoundStop>();
  const place = () => placeRestStops(coords, times, fixedRestMin, [...catalog, ...found.values()], params);
  let rests = place(), searchFailed = false;
  const asked = new Set<string>();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const points = rests.filter(rest => !rest.catalogId && !asked.has(`${rest.latitude.toFixed(2)},${rest.longitude.toFixed(2)}`));
    if (!points.length) break;
    const result: OsmPlace[] = [];
    let next = 0;
    // Hai yêu cầu cùng lúc như khi tra địa danh, để không bị dịch vụ công khai từ chối vì gọi dồn.
    const worker = async () => {
      while (next < points.length) {
        const point = points[next++], places = await search(point);
        asked.add(`${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}`);
        if (places) result.push(...places); else searchFailed = true;
      }
    };
    await Promise.all([worker(), worker()]);
    const before = found.size;
    for (const item of result) {
      const stop = toFoundStop(item);
      if (stop && ![...catalog, ...found.values()].some(c => distanceM([c.longitude, c.latitude], [stop.longitude, stop.latitude]) < SAME_PLACE_M)) found.set(stop.id, stop);
    }
    if (found.size === before) break;
    rests = place();
  }
  return { rests, found, searchFailed };
}
