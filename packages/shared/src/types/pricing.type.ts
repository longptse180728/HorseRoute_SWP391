export type VehicleClass = 'LIGHT' | 'MEDIUM' | 'HEAVY';
export const vehicleClassNames: Record<VehicleClass, string> = { LIGHT: 'Xe nhẹ', MEDIUM: 'Xe trung', HEAVY: 'Xe nặng' };
export type InsuranceCode = 'NONE' | 'THOROUGHBRED' | 'ARABIAN' | 'QUARTER_HORSE' | 'WARMBLOOD' | 'APPALOOSA' | 'OTHER';
export type ClassRates = { light: number; medium: number; heavy: number };
/** Đơn giá cầu đường theo hạng xe: cao tốc thu theo km, trạm BOT thu theo lượt. */
export interface TollRates { vnExpresswayPerKm: ClassRates; cnExpresswayPerKm: ClassRates; vnStationPerPass: ClassRates }
export interface PricingConfig {
  currency: 'VND';
  distanceRates: { km: number; light: number; medium: number; heavy: number }[];
  fees: { crewPerDay: number; fuelPer100Km: number; extraStallPerHorse: number; premiumFeedPerHorse: number; sportFeedPerHorse: number; water2hPerHorse: number; water1hPerHorse: number; internationalPerTrip: number };
  insurance: Record<Exclude<InsuranceCode, 'NONE'>, number>;
  /** Bảng giá cũ chưa có: khi đó cầu đường nằm trong `fees.fuelPer100Km`. Bảng giá mới có `tolls` và `fuelPer100Km` = 0 vì nhiên liệu đã nằm trong cước xe. */
  tolls?: TollRates;
  depositPercent: number;
  quoteValidityHours: number;
}
export interface PricingVersion {
  id: string; title: string; note: string | null; status: 'DRAFT' | 'PUBLISHED'; revision: number;
  effectiveFrom: string | null; publishedAt: string | null; createdAt: string; updatedAt: string;
  createdByName: string | null; publishedByName: string | null; config: PricingConfig;
}
/** Số ngày công tổ lái: mỗi 500 km một ngày, làm tròn lên, tối đa 60 ngày như giới hạn của đơn. */
export const estimateDurationDays = (distanceKm: number) => Math.min(60, Math.max(1, Math.ceil(distanceKm / 500)));
/** Một đoạn cao tốc hoặc trạm thu phí trên tuyến; `amount` là tiền của mọi xe trong chuyến. */
export interface TollLine { kind: 'EXPRESSWAY' | 'STATION' | 'OTHER'; country: 'VN' | 'CN' | 'KH'; name: string; km?: number; amount: number }
export type TollPassage = Omit<TollLine, 'amount'>;
export interface EstimateInput {
  distanceKm: number; vehicleClass: VehicleClass; vehicleCapacity?: number; horseCount: number; durationDays: number;
  insurance: InsuranceCode; feed: 'STANDARD' | 'PREMIUM' | 'SPORT'; extraStall: boolean;
  international: boolean; water: 'EVERY_2_HOURS' | 'EVERY_HOUR'; waterRounds: number;
  /** Hạng của từng xe đã phân công. Có thì cước và nhân sự tính cho mọi xe, sức chứa đã được kiểm tra lúc phân công. */
  fleet?: VehicleClass[];
  tolls?: TollLine[];
}
export interface PriceEstimate {
  versionId: string; currency: 'VND'; distanceBandKm: number;
  items: { code: string; label: string; quantity: number; unitPrice: number; amount: number; details?: TollLine[] }[];
  total: number; deposit: number; balance: number; depositPercent: number; quoteValidityHours: number;
}
export const vehicleCapacities: Record<VehicleClass, number> = { LIGHT: 2, MEDIUM: 6, HEAVY: 9 };
const classKey = (vehicleClass: VehicleClass) => vehicleClass.toLowerCase() as keyof ClassRates;
/** Phí cầu đường gợi ý cho mọi xe, làm tròn nghìn đồng. Đoạn không có đơn giá (Campuchia) là 0 để quản lý nhập. */
export function suggestTolls(rates: TollRates | undefined, fleet: VehicleClass[], passages: TollPassage[]): TollLine[] {
  return passages.map(passage => {
    const rate = passage.kind === 'STATION' ? (passage.country === 'VN' ? rates?.vnStationPerPass : undefined)
      : passage.kind === 'EXPRESSWAY' ? (passage.country === 'VN' ? rates?.vnExpresswayPerKm : passage.country === 'CN' ? rates?.cnExpresswayPerKm : undefined) : undefined;
    const each = rate ? fleet.reduce((sum, vehicleClass) => sum + rate[classKey(vehicleClass)], 0) : 0;
    return { ...passage, amount: Math.round(each * (passage.kind === 'EXPRESSWAY' ? passage.km ?? 0 : 1) / 1000) * 1000 };
  });
}
export function calculateEstimate(config: PricingConfig, input: EstimateInput, versionId: string): PriceEstimate {
  const fleet = input.fleet?.length ? input.fleet : [input.vehicleClass];
  const capacity = input.vehicleCapacity ?? vehicleCapacities[input.vehicleClass];
  if (!input.fleet?.length && !(input.vehicleClass === 'MEDIUM' ? [4,6] : [vehicleCapacities[input.vehicleClass]]).includes(capacity)) throw new Error('Sức chứa không phù hợp hạng xe.');
  if (!Number.isInteger(input.horseCount) || input.horseCount < 1 || (!input.fleet?.length && input.horseCount > capacity)) throw new Error('Số ngựa vượt sức chứa hạng xe.');
  const rates = config.distanceRates, last = rates[rates.length - 1];
  // Past the last anchor, keep charging the per-km rate of the final segment (linear extrapolation).
  const band = rates.find(row => row.km >= input.distanceKm) ?? (rates.length >= 2 ? last : undefined);
  if (!band) throw new Error('Quãng đường vượt phạm vi bảng giá. Cần báo giá riêng.');
  const items: PriceEstimate['items'] = [];
  const add = (code: string, label: string, quantity: number, unitPrice: number) => items.push({ code, label, quantity, unitPrice, amount: Math.round(quantity * unitPrice) });
  const index = rates.indexOf(band), beyond = input.distanceKm > band.km;
  // Anchor prices remain unchanged; between anchors charge only the excess km.
  const base = index > 0 && input.distanceKm < band.km ? rates[index - 1] : band;
  for (const vehicleClass of [...new Set(fleet)]) {
    const vehicle = classKey(vehicleClass), count = fleet.filter(v => v === vehicleClass).length;
    add('TRANSPORT', `Cước ${vehicleClassNames[vehicleClass].toLowerCase()} · gồm ${base.km} km`, count, base[vehicle]);
    if (input.distanceKm <= base.km) continue;
    const excessKm = input.distanceKm - base.km;
    const from = beyond ? rates[rates.length - 2] : base, to = beyond ? last : band;
    const perKm = (to[vehicle] - from[vehicle]) / (to.km - from.km);
    add('EXCESS_DISTANCE', `Vượt ${excessKm} km × ${perKm.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} đ/km${fleet.length > 1 ? ` · xe ${vehicleClass}` : ''}`, excessKm * count, perKm);
  }
  // Bảng giá mới có crewPerDay = 0 vì tiền tài xế, hộ tống đã nằm trong cước xe.
  if (config.fees.crewPerDay > 0) add('CREW', 'Tài xế + hộ tống / xe / ngày', input.durationDays * fleet.length, config.fees.crewPerDay);
  if (config.fees.fuelPer100Km > 0) add('FUEL', 'Nhiên liệu, cầu đường / 100 km', input.distanceKm / 100 * fleet.length, config.fees.fuelPer100Km);
  if (input.tolls) {
    const amount = input.tolls.reduce((sum, line) => sum + line.amount, 0);
    items.push({ code: 'TOLL', label: 'Phí cầu đường', quantity: 1, unitPrice: amount, amount, details: input.tolls });
  }
  if (input.waterRounds > 0) add('WATER', `Cữ nước ${input.water === 'EVERY_HOUR' ? 'mỗi giờ' : 'mỗi 2 giờ'} / ngựa / cữ`, input.horseCount * input.waterRounds, input.water === 'EVERY_HOUR' ? config.fees.water1hPerHorse : config.fees.water2hPerHorse);
  if (input.extraStall) add('EXTRA_STALL', 'Khoang đơn mở rộng / ngựa', input.horseCount, config.fees.extraStallPerHorse);
  if (input.feed !== 'STANDARD') add('FEED', 'Thức ăn / ngựa / chuyến', input.horseCount, input.feed === 'PREMIUM' ? config.fees.premiumFeedPerHorse : config.fees.sportFeedPerHorse);
  if (input.international) add('INTERNATIONAL', 'Kiểm dịch, hải quan quốc tế / chuyến', 1, config.fees.internationalPerTrip);
  if (input.insurance !== 'NONE') add('INSURANCE', 'Bảo hiểm động vật sống / ngựa', input.horseCount, config.insurance[input.insurance]);
  const total = items.reduce((sum, row) => sum + row.amount, 0), deposit = Math.round(total * config.depositPercent / 100);
  return { versionId, currency: 'VND', distanceBandKm: band.km, items, total, deposit, balance: total - deposit, depositPercent: config.depositPercent, quoteValidityHours: config.quoteValidityHours };
}

export interface CustomerQuoteItems {
  items: { code: string; label: string; amount: number }[];
  toll: { amount: number; lines: TollPassage[] } | null;
  included: string[];
}
const IN_PACKAGE = ['TRANSPORT', 'EXCESS_DISTANCE', 'CREW', 'FUEL', 'TOLL', 'WATER', 'FEED', 'EXTRA_STALL'];
const CARE: Record<string, string> = { WATER: 'Cho ngựa uống nước dọc đường', FEED: 'Thức ăn theo gói đã chọn', EXTRA_STALL: 'Khoang đơn mở rộng' };
/**
 * Giá cho khách xem: một dòng cước trọn gói, kèm phí cầu đường và tên dịch vụ đã gồm.
 * Giá từng hạng mục bên trong là thông tin nội bộ nên không trả ra.
 */
export function customerQuoteItems(items: { code: string; label: string; amount: number; details?: TollLine[] }[]): CustomerQuoteItems {
  const inside = items.filter(i => IN_PACKAGE.includes(i.code)), toll = items.find(i => i.code === 'TOLL');
  return {
    items: [{ code: 'PACKAGE', label: 'Cước vận chuyển trọn gói', amount: inside.reduce((sum, i) => sum + Number(i.amount), 0) },
      ...items.filter(i => !IN_PACKAGE.includes(i.code)).map(({ code, label, amount }) => ({ code, label, amount }))],
    toll: toll ? { amount: toll.amount, lines: (toll.details ?? []).map(({ kind, country, name, km }) => ({ kind, country, name, km })) } : null,
    included: inside.flatMap(i => CARE[i.code] ?? []),
  };
}
