/**
 * Cửa khẩu đường bộ cho chuyến quốc tế (kế hoạch điều phối tự động 12/11/2026, mục 4).
 * Mỗi cặp cửa khẩu có hai điểm: phía rời đi (tài xế check-in "đã đến cửa khẩu") và phía bên kia (check-in "đã qua cửa khẩu").
 * Theo quyết định H4, H5 của Long: trong phạm vi đề tài mọi cửa khẩu dưới đây coi như nhận ngựa sống, chỉ kiểm tra giấy tờ.
 * Tọa độ lấy gần đúng từ OpenStreetMap; OSRM tự bám vào đường gần nhất (tối đa 5 km).
 */
export type GateSide = { name: string; country: string; latitude: number; longitude: number };
export type BorderGate = { code: string; name: string; exit: GateSide; entry: GateSide };
/** Một hành lang là chuỗi cặp cửa khẩu phải đi qua theo thứ tự để tới nước nhận. */
export type BorderCorridor = { code: string; name: string; destinationCountry: 'CN' | 'KH'; gates: BorderGate[] };

const VN = 'Việt Nam', CN = 'Trung Quốc', KH = 'Campuchia';
const gate = (code: string, name: string, exit: GateSide, entry: GateSide): BorderGate => ({ code, name, exit, entry });

export const BORDER_GATES = {
  HUU_NGHI: gate('HUU_NGHI', 'Hữu Nghị – Hữu Nghị Quan',
    { name: 'Cửa khẩu Hữu Nghị (Lạng Sơn)', country: VN, latitude: 21.9706, longitude: 106.7050 },
    { name: 'Cửa khẩu Hữu Nghị Quan (Quảng Tây)', country: CN, latitude: 21.9800, longitude: 106.7095 }),
  MONG_CAI: gate('MONG_CAI', 'Móng Cái – Đông Hưng',
    { name: 'Cửa khẩu Móng Cái (Quảng Ninh)', country: VN, latitude: 21.5320, longitude: 107.9620 },
    { name: 'Cửa khẩu Đông Hưng (Quảng Tây)', country: CN, latitude: 21.5470, longitude: 107.9720 }),
  LAO_CAI: gate('LAO_CAI', 'Lào Cai – Hà Khẩu',
    { name: 'Cửa khẩu Lào Cai (Kim Thành)', country: VN, latitude: 22.5050, longitude: 103.9640 },
    { name: 'Cửa khẩu Hà Khẩu (Vân Nam)', country: CN, latitude: 22.5130, longitude: 103.9590 }),
  TA_LUNG: gate('TA_LUNG', 'Tà Lùng – Thủy Khẩu',
    { name: 'Cửa khẩu Tà Lùng (Cao Bằng)', country: VN, latitude: 22.4890, longitude: 106.5660 },
    { name: 'Cửa khẩu Thủy Khẩu (Quảng Tây)', country: CN, latitude: 22.4950, longitude: 106.5640 }),
  THANH_THUY: gate('THANH_THUY', 'Thanh Thủy – Thiên Bảo',
    { name: 'Cửa khẩu Thanh Thủy (Hà Giang)', country: VN, latitude: 22.9020, longitude: 104.8380 },
    { name: 'Cửa khẩu Thiên Bảo (Vân Nam)', country: CN, latitude: 22.9150, longitude: 104.8450 }),
  MOC_BAI: gate('MOC_BAI', 'Mộc Bài – Bavet',
    { name: 'Cửa khẩu Mộc Bài (Tây Ninh)', country: VN, latitude: 11.0770, longitude: 106.1490 },
    { name: 'Cửa khẩu Bavet (Svay Rieng)', country: KH, latitude: 11.0830, longitude: 106.1400 }),
  XA_MAT: gate('XA_MAT', 'Xa Mát – Trapeang Phlong',
    { name: 'Cửa khẩu Xa Mát (Tây Ninh)', country: VN, latitude: 11.6480, longitude: 105.9930 },
    { name: 'Cửa khẩu Trapeang Phlong (Tboung Khmum)', country: KH, latitude: 11.6560, longitude: 105.9860 }),
  TINH_BIEN: gate('TINH_BIEN', 'Tịnh Biên – Phnom Den',
    { name: 'Cửa khẩu Tịnh Biên (An Giang)', country: VN, latitude: 10.6040, longitude: 104.9460 },
    { name: 'Cửa khẩu Phnom Den (Takeo)', country: KH, latitude: 10.6120, longitude: 104.9380 }),
  VINH_XUONG: gate('VINH_XUONG', 'Vĩnh Xương – Kaam Samnor',
    { name: 'Cửa khẩu Vĩnh Xương (An Giang)', country: VN, latitude: 10.9010, longitude: 105.1680 },
    { name: 'Cửa khẩu Kaam Samnor (Kandal)', country: KH, latitude: 10.9150, longitude: 105.1560 }),
  LE_THANH: gate('LE_THANH', 'Lệ Thanh – O Yadav',
    { name: 'Cửa khẩu Lệ Thanh (Gia Lai)', country: VN, latitude: 13.7700, longitude: 107.5350 },
    { name: 'Cửa khẩu O Yadav (Ratanakiri)', country: KH, latitude: 13.7720, longitude: 107.5150 }),
} satisfies Record<string, BorderGate>;

const g = BORDER_GATES;
export const BORDER_CORRIDORS: BorderCorridor[] = [
  { code: 'CN_HUU_NGHI', name: 'Qua cửa khẩu Hữu Nghị', destinationCountry: 'CN', gates: [g.HUU_NGHI] },
  { code: 'CN_MONG_CAI', name: 'Qua cửa khẩu Móng Cái', destinationCountry: 'CN', gates: [g.MONG_CAI] },
  { code: 'CN_LAO_CAI', name: 'Qua cửa khẩu Lào Cai', destinationCountry: 'CN', gates: [g.LAO_CAI] },
  { code: 'CN_TA_LUNG', name: 'Qua cửa khẩu Tà Lùng', destinationCountry: 'CN', gates: [g.TA_LUNG] },
  { code: 'CN_THANH_THUY', name: 'Qua cửa khẩu Thanh Thủy', destinationCountry: 'CN', gates: [g.THANH_THUY] },
  { code: 'KH_MOC_BAI', name: 'Qua cửa khẩu Mộc Bài', destinationCountry: 'KH', gates: [g.MOC_BAI] },
  { code: 'KH_XA_MAT', name: 'Qua cửa khẩu Xa Mát', destinationCountry: 'KH', gates: [g.XA_MAT] },
  { code: 'KH_TINH_BIEN', name: 'Qua cửa khẩu Tịnh Biên', destinationCountry: 'KH', gates: [g.TINH_BIEN] },
  { code: 'KH_VINH_XUONG', name: 'Qua cửa khẩu Vĩnh Xương', destinationCountry: 'KH', gates: [g.VINH_XUONG] },
  { code: 'KH_LE_THANH', name: 'Qua cửa khẩu Lệ Thanh', destinationCountry: 'KH', gates: [g.LE_THANH] },
];

export const corridorsTo = (country: string) => BORDER_CORRIDORS.filter(corridor => corridor.destinationCountry === country);
export const findCorridor = (code: string) => BORDER_CORRIDORS.find(corridor => corridor.code === code);
/** Đi từ CN/KH về Việt Nam: dùng cùng hành lang nhưng đảo chiều, xuất phát phía nước ngoài và vào phía Việt Nam. */
export function corridorsBetween(fromCountry: string, toCountry: string): BorderCorridor[] {
  if (fromCountry === 'VN') return corridorsTo(toCountry);
  if (toCountry !== 'VN') return [];
  return corridorsTo(fromCountry).map(corridor => ({
    ...corridor,
    gates: [...corridor.gates].reverse().map(gate => ({ ...gate, exit: gate.entry, entry: gate.exit })),
  }));
}
