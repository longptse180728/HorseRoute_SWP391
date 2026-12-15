import { randomUUID } from 'crypto';
import { z } from 'zod';
import { getEarliestAllowedPickupAt, normalizePickupTimeSlot, suggestInitialPlannedDeparture } from '@my-project/shared';
import { BadRequestException, ServiceUnavailableException } from '../../shared/core/error.response';
import { MAP_REQUEST_HEADERS, geocodingUrl } from '../../shared/config/map-services';
import { RouteDistanceService, nativeName } from '../customer/route-distance';
import { nominatimPlace, nominatimSearch, photonHealth } from '../../shared/config/nominatim';
import { BORDER_CORRIDORS, BORDER_GATES, BorderCorridor, corridorsBetween, findCorridor } from './border-gates';
import { rawRoute, routeWithLegs, searchAddresses } from './trip-map-provider';
import { MAX_ROUTE_WAYPOINTS, RouteWaypoint, routeWaypointsSchema } from './trip-route-plan';
import {
  AutoplanParams, CatalogStop, LngLat, Schedule, computeSchedule, customerDeparture, distanceM, routeTimeline,
} from './route-autoplan';
import { FoundStop, isFound, placeRealRestStops } from './rest-stop-finder';
import { isSameVietnamCalendarDate } from './trips.validation';
import { firstExit, ql1Anchors, westOfVietnam } from './vn-territory';

const position = z.object({ latitude: z.number().finite().min(-90).max(90), longitude: z.number().finite().min(-180).max(180) }).strict();
export const autoRoutePlanSchema = z.object({
  /** Giờ xuất phát điều phối viên nhập hoặc sửa; bỏ trống thì lấy theo ngày và khung giờ khách chọn. */
  plannedDepartureAt: z.string().datetime({ offset: true }).optional(),
  /** Vị trí điều phối viên đã kéo ghim lại; bỏ trống thì hệ thống tự tra từ địa chỉ trong đơn. */
  origin: position.optional(),
  destination: position.optional(),
  /** Đổi hành lang cửa khẩu (đơn quốc tế). */
  corridorCode: z.string().trim().max(40).optional(),
  /** Điều phối viên đã sửa tay các điểm: chỉ tính lại tuyến và lịch, không đặt lại điểm nghỉ. */
  waypoints: routeWaypointsSchema.optional(),
}).strict();
export type AutoRoutePlanInput = z.infer<typeof autoRoutePlanSchema>;

type Contact = { address?: string; city?: string; ward?: string; country?: string };
export type AutoplanSource = {
  originAddress: string | null; destinationAddress: string | null; originCountry: string | null; destinationCountry: string | null;
  desiredDepartureDate: string | null; bookingDetails: unknown;
};
export type Precision = 'MANUAL' | 'ADDRESS' | 'WARD' | 'CITY' | 'SEARCH';

const COUNTRY: Record<string, 'VN' | 'CN' | 'KH'> = { vn: 'VN', 'viet nam': 'VN', vietnam: 'VN', cn: 'CN', 'trung quoc': 'CN', china: 'CN', kh: 'KH', campuchia: 'KH', cambodia: 'KH' };
const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
export const countryCode = (...values: (string | null | undefined)[]) => {
  for (const value of values) { const code = value ? COUNTRY[plain(value)] : undefined; if (code) return code; }
  return null;
};
const parseBooking = (value: unknown): { sender?: Contact; recipient?: Contact; pickupTime?: string; border?: string } => {
  if (!value) return {};
  try { return (typeof value === 'string' ? JSON.parse(value) : value) as never; } catch { return {}; }
};

/** Nước ở bên kia cửa khẩu. Danh mục ghi theo chiều từ Việt Nam ra, nên chiều về phải lấy phía còn lại. */
export const acrossGate = (code: string | undefined, from: string): string => {
  const gate = Object.values(BORDER_GATES).find(item => item.code === code);
  return (gate && [gate.entry, gate.exit].map(side => countryCode(side.country)).find(country => country && country !== from)) ?? from;
};
const distance = new RouteDistanceService();
/** Tọa độ một đầu tuyến: ưu tiên địa chỉ đầy đủ nếu nằm gần phường/tỉnh trong đơn; không thì lấy tâm phường hoặc tỉnh. */
async function locateContact(contact: Contact | undefined, fallbackText: string | null, country: 'VN' | 'CN' | 'KH' | null, side: string) {
  let area: { point: LngLat; precision: Precision } | null = null;
  // Phân biệt "không tìm thấy" với "dịch vụ bản đồ không phản hồi" để báo đúng nguyên nhân cho điều phối viên.
  let serviceDown = false;
  if (contact?.city && country) {
    try { const found = await distance.locate({ country, city: contact.city, ward: contact.ward ?? '' }); area = { point: found.coordinates, precision: found.precision === 'ward' ? 'WARD' : 'CITY' }; }
    catch (error) { if (!(error instanceof BadRequestException)) serviceDown = true; /* thử tìm theo địa chỉ bên dưới */ }
  }
  const text = [contact?.address, contact?.ward, contact?.city].filter(Boolean).join(', ') || fallbackText?.trim() || '';
  if (text.length >= 3) {
    const accept = (point: LngLat | null) => point && (!area || distanceM(point, area.point) <= 25_000)
      ? { latitude: point[1], longitude: point[0], precision: (area ? 'ADDRESS' : 'SEARCH') as Precision } : null;
    if (!photonHealth.isDown()) {
      try {
        const results = await searchAddresses(text.slice(0, 200), fetch, country ?? undefined);
        const near = results.map(result => accept([result.longitude, result.latitude])).find(Boolean);
        if (near) return near;
      } catch (error) { if (!(error instanceof BadRequestException)) { serviceDown = true; photonHealth.markDown(); } }
    }
    // Photon không phản hồi: tra địa chỉ đầy đủ bằng Nominatim; không có thì dùng tâm khu vực nếu có.
    if (photonHealth.isDown() && country) {
      serviceDown = true;
      const near = accept(await nominatimSearch(text, country));
      if (near) return near;
    }
  }
  if (area) return { latitude: area.point[1], longitude: area.point[0], precision: area.precision };
  // Photon không phản hồi: thử Nominatim (phường + tỉnh, rồi chỉ tỉnh) trước khi báo lỗi.
  if (serviceDown && country) {
    const ward = contact?.ward ? nativeName(contact.ward) : '', city = contact?.city ? nativeName(contact.city) : '';
    const byWard = ward && city ? await nominatimSearch(`${ward}, ${city}`, country) : null;
    const point = byWard ?? (city ? await nominatimSearch(city, country) : null) ?? (fallbackText ? await nominatimSearch(fallbackText, country) : null);
    if (point) return { latitude: point[1], longitude: point[0], precision: (byWard ? 'WARD' : 'CITY') as Precision };
  }
  if (serviceDown) throw new ServiceUnavailableException(`Dịch vụ bản đồ công khai đang chậm hoặc không phản hồi nên chưa tra được ${side}. Thử lại sau ít phút, hoặc tìm, chọn vị trí trên bản đồ.`);
  throw new BadRequestException(`Chưa xác định được ${side} trên bản đồ từ địa chỉ trong đơn. Hãy tìm hoặc chọn vị trí trên bản đồ.`);
}

/** Nhãn địa danh cho điểm nghỉ tự sinh (Photon reverse); lỗi thì giữ nhãn có sẵn. */
async function placeName(latitude: number, longitude: number): Promise<string | null> {
  const base = geocodingUrl();
  if (!base) return null;
  if (photonHealth.isDown()) return latinPlace(await nominatimPlace(latitude, longitude));

  const lookup = async (lang: string) => {
    const url = new URL(base.replace(/\/api\/?$/, '/reverse'));
    url.searchParams.set('lat', String(latitude)); url.searchParams.set('lon', String(longitude)); url.searchParams.set('lang', lang);
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000), headers: MAP_REQUEST_HEADERS });
    if (!response.ok) return null;
    const props = ((await response.json()) as { features?: { properties?: Record<string, string> }[] }).features?.[0]?.properties;
    const place = [props?.district || props?.city || props?.county || props?.name, props?.state].filter(Boolean);
    return place.length ? place.join(', ').slice(0, 200) : null;
  };
  try {
    // Tên gốc giữ dấu tiếng Việt; ở Campuchia, Trung Quốc tên gốc là chữ bản địa nên lấy tên tiếng Anh.
    const local = await lookup('default');
    if (!local || LATIN.test(local)) return local;
    // Bản tiếng Anh vẫn có thể còn tên bản địa (làng nhỏ): chỉ giữ phần đọc được, không có thì bỏ tên.
    return latinPlace((await lookup('en')) ?? local);
  } catch {
    photonHealth.markDown();
    return latinPlace(await nominatimPlace(latitude, longitude));
  }
}
/** Chỉ giữ phần tên đọc được bằng chữ Latin (tên làng nhỏ ở Campuchia có thể chỉ có chữ bản địa). */
function latinPlace(place: string | null) {
  if (!place) return null;
  const latin = place.split(', ').filter(part => LATIN.test(part));
  return latin.length ? latin.join(', ') : null;
}
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{M}]*$/u;

/** Xếp hành lang theo đường chim bay qua các cửa khẩu (rẻ, không gọi bản đồ); khách đã ghi cửa khẩu dự kiến thì ưu tiên. */
function rankCorridors(corridors: BorderCorridor[], origin: LngLat, destination: LngLat, preferred: string | undefined) {
  const wish = preferred ? plain(preferred) : '';
  return corridors.map(corridor => {
    const points: LngLat[] = [origin, ...corridor.gates.flatMap(g => [[g.exit.longitude, g.exit.latitude], [g.entry.longitude, g.entry.latitude]] as LngLat[]), destination];
    let km = 0; for (let i = 1; i < points.length; i++) km += distanceM(points[i - 1], points[i]) / 1000;
    const named = !!wish && corridor.gates.some(g => wish.includes(plain(g.exit.name.replace(/^Cửa khẩu\s+/i, '').replace(/\s*\(.*$/, ''))));
    return { corridor, km: Math.round(km), named };
  }).sort((a, b) => Number(b.named) - Number(a.named) || a.km - b.km);
}

/** Tuyến thô qua các điểm, kèm phút lái xe tải ở từng tọa độ và ở từng điểm cố định (`fixedIdx` là vị trí của chúng trong `points`). */
async function timedRoute(points: Parameters<typeof rawRoute>[0], fixedIdx: number[], truckFactor: number) {
  const raw = await rawRoute(points);
  const times = routeTimeline(raw.coordinates, raw.legs, truckFactor);
  const cumulative = [0];
  for (const leg of raw.legs) cumulative.push(cumulative.at(-1)! + leg.durationS * truckFactor / 60);
  return { raw, times, fixedAt: fixedIdx.map(i => cumulative[i] ?? cumulative.at(-1)!) };
}

/** Đoạn tuyến trước cửa khẩu đầu tiên (cả tuyến nếu đi trong nước) có đi sâu sang Lào/Campuchia không. Chỉ xét tuyến đi từ Việt Nam. */
function outsideVietnam(waypoints: RouteWaypoint[], coords: LngLat[]) {
  const origin = waypoints[0];
  if (!origin || westOfVietnam([origin.longitude, origin.latitude])) return false;
  const gate = waypoints.find(w => w.kind === 'BORDER');
  let end = coords.length;
  if (gate) {
    let best = Infinity;
    coords.forEach((c, i) => { const d = distanceM(c, [gate.longitude, gate.latitude]); if (d < best) { best = d; end = i + 1; } });
  }
  return !!firstExit(coords.slice(0, end));
}

/** Trạm vừa tìm thấy trên bản đồ và được đưa vào tuyến: service lưu vào danh mục địa điểm cho lần sau. */
export type NewRestStop = Pick<FoundStop, 'name' | 'kind' | 'latitude' | 'longitude'> & { country: string; address: string | null };
export type AutoplanDeps = { source: AutoplanSource; params: AutoplanParams; catalog: CatalogStop[]; now?: Date; saveStops?: (stops: NewRestStop[]) => Promise<void> };
export type AutoplanResult = {
  waypoints: RouteWaypoint[];
  route: Awaited<ReturnType<typeof routeWithLegs>>;
  schedule: Schedule | null;
  departure: { at: string | null; source: 'INPUT' | 'CUSTOMER' | 'MISSING'; customerDate: string | null; pickupTime: string | null };
  locate: { origin: Precision; destination: Precision } | null;
  corridor: { chosen: string | null; options: { code: string; name: string; km: number }[] };
  warnings: string[];
};

export async function buildAutoRoutePlan(tripId: string, input: AutoRoutePlanInput, deps: AutoplanDeps): Promise<AutoplanResult> {
  const { source, params } = deps;
  const currentNow = deps.now ?? new Date();
  const booking = parseBooking(source.bookingDetails);
  const warnings: string[] = [];
  const rawPickup = booking.pickupTime?.trim() || null;
  const hasStandardOrEmptyPickup = !rawPickup || normalizePickupTimeSlot(rawPickup) !== null;
  const customerEarliest = source.desiredDepartureDate
    ? (hasStandardOrEmptyPickup
      ? getEarliestAllowedPickupAt(source.desiredDepartureDate, rawPickup ?? undefined)
      : customerDeparture(source.desiredDepartureDate, rawPickup))
    : null;
  const suggestedFromCustomer = source.desiredDepartureDate
    ? (hasStandardOrEmptyPickup
      ? suggestInitialPlannedDeparture(source.desiredDepartureDate, rawPickup ?? undefined, currentNow)
      : (customerEarliest ? new Date(Math.max(customerEarliest.getTime(), Math.ceil(currentNow.getTime() / 1000) * 1000)) : null))
    : null;
  const departureAt = input.plannedDepartureAt ? new Date(input.plannedDepartureAt) : suggestedFromCustomer;
  const departure = { at: departureAt?.toISOString() ?? null, source: (input.plannedDepartureAt ? 'INPUT' : suggestedFromCustomer ? 'CUSTOMER' : 'MISSING') as AutoplanResult['departure']['source'], customerDate: source.desiredDepartureDate, pickupTime: rawPickup };
  if (!departureAt) warnings.push('Đơn chưa có ngày khởi hành mong muốn. Hãy nhập giờ xuất phát để hệ thống tính giờ đến.');
  else if (departure.source === 'CUSTOMER' && customerEarliest && currentNow.getTime() >= customerEarliest.getTime()) {
    warnings.push('Khung giờ đón mong muốn đã bắt đầu hoặc đã kết thúc. Hệ thống tạm gợi ý từ thời điểm hiện tại; hãy điều chỉnh giờ đón phù hợp với thời gian chuẩn bị và các điều kiện vận chuyển.');
  }

  let waypoints: RouteWaypoint[];
  let locate: AutoplanResult['locate'] = null;
  let corridor: AutoplanResult['corridor'] = { chosen: null, options: [] };
  if (input.waypoints) {
    waypoints = input.waypoints;
  } else {
    const fromCountry = countryCode(booking.sender?.country, source.originCountry) ?? 'VN';
    const toCountry = countryCode(booking.recipient?.country, source.destinationCountry) ?? fromCountry;
    const origin = input.origin ? { ...input.origin, precision: 'MANUAL' as Precision } : await locateContact(booking.sender, source.originAddress, fromCountry, 'điểm gửi');
    const destination = input.destination ? { ...input.destination, precision: 'MANUAL' as Precision } : await locateContact(booking.recipient, source.destinationAddress, toCountry, 'điểm nhận');
    locate = { origin: origin.precision, destination: destination.precision };
    const start: RouteWaypoint = { id: `wp-${randomUUID()}`, kind: 'ORIGIN', label: (source.originAddress || 'Điểm gửi').slice(0, 255), latitude: origin.latitude, longitude: origin.longitude, note: '' };
    const end: RouteWaypoint = { id: `wp-${randomUUID()}`, kind: 'DESTINATION', label: (source.destinationAddress || 'Điểm nhận').slice(0, 255), latitude: destination.latitude, longitude: destination.longitude, note: '' };
    const gates: RouteWaypoint[] = [];
    if (fromCountry !== toCountry) {
      const ranked = rankCorridors(corridorsBetween(fromCountry, toCountry), [origin.longitude, origin.latitude], [destination.longitude, destination.latitude], booking.border);
      if (!ranked.length) throw new BadRequestException(`Chưa có hành lang cửa khẩu cho tuyến ${fromCountry} → ${toCountry}.`);
      const picked = input.corridorCode ? ranked.find(r => r.corridor.code === input.corridorCode) : ranked[0];
      if (!picked) throw new BadRequestException(findCorridor(input.corridorCode!) ? 'Hành lang cửa khẩu không đi tới nước nhận của đơn.' : 'Không có hành lang cửa khẩu này.');
      corridor = { chosen: picked.corridor.code, options: ranked.map(r => ({ code: r.corridor.code, name: r.corridor.name, km: r.km })) };
      for (const gate of picked.corridor.gates) {
        gates.push({ id: `wp-${randomUUID()}`, kind: 'BORDER', borderStage: 'ARRIVED', gateCode: gate.code, label: gate.exit.name, latitude: gate.exit.latitude, longitude: gate.exit.longitude, note: `Dừng kiểm tra giấy tờ (khoảng ${params.borderDwellMin} phút)` });
        gates.push({ id: `wp-${randomUUID()}`, kind: 'BORDER', borderStage: 'CLEARED', gateCode: gate.code, label: `${gate.entry.name} – đã qua cửa khẩu`, latitude: gate.entry.latitude, longitude: gate.entry.longitude, note: `Đã thông quan, vào ${gate.entry.country}` });
      }
    }
    const fixed = [start, ...gates, end];
    let { raw, times, fixedAt } = await timedRoute(fixed, fixed.map((_, i) => i), params.truckFactor);
    // Đoạn đầu (từ điểm gửi tới cửa khẩu phía Việt Nam, hoặc cả tuyến trong nước) phải nằm trong lãnh thổ Việt Nam.
    if (fromCountry === 'VN' && firstExit(raw.coordinates.filter((_, i) => times[i] <= fixedAt[1] + 1e-6))) {
      const anchors = ql1Anchors([start.longitude, start.latitude], [fixed[1].longitude, fixed[1].latitude]);
      if (anchors.length) {
        const via = anchors.map(([longitude, latitude]) => ({ latitude, longitude, label: 'Quốc lộ 1' }));
        ({ raw, times, fixedAt } = await timedRoute([start, ...via, ...fixed.slice(1)], fixed.map((_, i) => i ? i + via.length : 0), params.truckFactor));
      }
    }
    const { rests, found, searchFailed } = await placeRealRestStops(raw.coordinates, times, fixed.flatMap((p, i) => p.borderStage === 'ARRIVED' ? [fixedAt[i]] : []), deps.catalog, params);
    // Cần tra địa danh cho điểm không có trạm, và cho trạm mới tìm thấy (nhiều cây xăng trùng tên hãng).
    const unnamed = rests.filter(rest => !rest.catalogId || isFound(rest.catalogId)).slice(0, 24);
    const placeOf = new Map<typeof rests[number], string>();
    // Hai yêu cầu cùng lúc: nhanh hơn tra lần lượt mà không bị Photon công khai từ chối vì gọi dồn.
    let next = 0;
    const worker = async () => {
      while (next < unnamed.length) {
        const rest = unnamed[next++];
        const place = await placeName(rest.latitude, rest.longitude);
        if (!place) continue;
        placeOf.set(rest, place);
        rest.label = (rest.catalogId ? `${rest.label} (${place})` : `${rest.label} gần ${place}`).slice(0, 150);
      }
    };
    await Promise.all([worker(), worker()]);
    const missing = rests.filter(rest => !rest.catalogId).length;
    if (missing) warnings.push(searchFailed
      ? `Chưa tra được trạm thật trên bản đồ cho ${missing} điểm nghỉ (dịch vụ bản đồ không phản hồi). Hãy tạo lại lộ trình sau ít phút hoặc chọn trạm bằng tay.`
      : `Có ${missing} điểm nghỉ không tìm thấy trạm thật gần tuyến. Hãy kiểm tra và đặt lại bằng tay.`);
    const countryAt = (atMin: number) => fixed.reduce((code, p, i) => p.borderStage === 'CLEARED' && atMin > fixedAt[i - 1] ? acrossGate(p.gateCode, code) : code, fromCountry as string);
    const fresh = rests.filter(rest => isFound(rest.catalogId));
    if (fresh.length) await deps.saveStops?.(fresh.map(rest => ({ name: rest.label, kind: found.get(rest.catalogId!)!.kind, latitude: rest.latitude, longitude: rest.longitude, country: countryAt(rest.atMin), address: placeOf.get(rest) ?? null })));
    waypoints = [start];
    for (let i = 1; i < fixed.length; i++) {
      // Hai điểm của một cửa khẩu phải liền nhau: điểm nghỉ rơi giữa "đến" và "qua" cửa khẩu được xếp sau điểm "qua".
      const after = fixed[i - 1].borderStage === 'CLEARED' ? fixedAt[i - 2] : fixedAt[i - 1];
      if (fixed[i].borderStage !== 'CLEARED') for (const rest of rests) if (rest.atMin > after && rest.atMin <= fixedAt[i]) {
        waypoints.push({ id: `wp-${randomUUID()}`, kind: 'REST_STOP', label: rest.label.slice(0, 255), latitude: Number(rest.latitude.toFixed(7)), longitude: Number(rest.longitude.toFixed(7)),
          note: !rest.catalogId ? 'Chưa có trạm thật, cần kiểm tra' : isFound(rest.catalogId) ? 'Trạm thật, mới tìm thấy trên bản đồ' : 'Trạm trong danh mục' });
      }
      waypoints.push(fixed[i]);
    }
    if (waypoints.length > MAX_ROUTE_WAYPOINTS) throw new BadRequestException(`Tuyến cần ${waypoints.length} điểm, quá giới hạn ${MAX_ROUTE_WAYPOINTS}. Hãy chia chuyến hoặc lập tay.`);
  }
  const route = await routeWithLegs(tripId, waypoints);
  if (outsideVietnam(waypoints, route.geometry.coordinates as LngLat[])) warnings.push('Tuyến tìm được có đoạn trong nước đi qua lãnh thổ Lào hoặc Campuchia. Hãy thêm hoặc kéo điểm nghỉ dọc Quốc lộ 1 để tuyến đi trong nước.');
  const schedule = departureAt ? computeSchedule(waypoints, route.legs.map(leg => leg.durationS * params.truckFactor / 60), departureAt, params) : null;
  if (schedule) {
    warnings.push(...schedule.warnings);
    if (isSameVietnamCalendarDate(schedule.departureAt, schedule.arrivalAt)) warnings.push('Giờ đến dự kiến cùng ngày với giờ xuất phát, nhưng quy định hiện tại yêu cầu ngày giao khác ngày đi. Hãy chỉnh giờ đến trước khi lưu kế hoạch.');
  }
  return { waypoints, route, schedule, departure, locate, corridor, warnings };
}

export const ALL_CORRIDORS = BORDER_CORRIDORS.map(c => ({ code: c.code, name: c.name, destinationCountry: c.destinationCountry }));
