import { estimateDurationDays, type PricingConfig, type TollRates } from '@my-project/shared';
/**
 * Bảng giá từ 12/2026: nhiên liệu (đ/100 km theo hạng xe) nằm trong cước xe, cầu đường tách riêng theo tuyến thật.
 * Nguồn số liệu: giá dầu VN và Trung Quốc 12/2026, phí cao tốc Bắc–Nam, biểu phí cao tốc Quảng Tây. Quản lý sửa được ở màn bảng giá.
 */
const FUEL_PER_100KM={light:400000,medium:520000,heavy:670000};
export const tollRates:TollRates={vnExpresswayPerKm:{light:1950,medium:2600,heavy:3250},cnExpresswayPerKm:{light:1578,medium:4930,heavy:6823},vnStationPerPass:{light:55000,medium:80000,heavy:140000}};
export const withRouteTolls=(config:PricingConfig):PricingConfig=>({...config,
 distanceRates:config.distanceRates.map(row=>({km:row.km,light:row.light+row.km/100*FUEL_PER_100KM.light,medium:row.medium+row.km/100*FUEL_PER_100KM.medium,heavy:row.heavy+row.km/100*FUEL_PER_100KM.heavy})),
 fees:{...config.fees,fuelPer100Km:0},tolls:tollRates});
/** Cộng tiền tài xế + hộ tống vào từng mốc cước xe theo số ngày công của mốc đó (500 km một ngày). */
export const withCrewInFare=(config:PricingConfig):PricingConfig=>({...config,
 distanceRates:config.distanceRates.map(row=>{const crew=config.fees.crewPerDay*estimateDurationDays(row.km);return {km:row.km,light:row.light+crew,medium:row.medium+crew,heavy:row.heavy+crew};}),
 fees:{...config.fees,crewPerDay:0}});
// Initial values supplied in the user's v7 HTML; subsequent changes live in MySQL versions.
export const initialPricingConfig: PricingConfig = {
 currency:'VND', distanceRates:[
  {km:50,light:4515000,medium:6321000,heavy:8579000}, {km:150,light:7245000,medium:10143000,heavy:13766000},
  {km:300,light:11340000,medium:15876000,heavy:21546000}, {km:600,light:17640000,medium:24696000,heavy:33516000},
  {km:1000,light:23940000,medium:33516000,heavy:45486000}, {km:1500,light:31815000,medium:44541000,heavy:60449000}],
 fees:{crewPerDay:1890000,fuelPer100Km:992000,extraStallPerHorse:1500000,premiumFeedPerHorse:300000,sportFeedPerHorse:500000,water2hPerHorse:50000,water1hPerHorse:100000,internationalPerTrip:300000},
 insurance:{THOROUGHBRED:20000000,ARABIAN:16000000,QUARTER_HORSE:12000000,WARMBLOOD:18000000,APPALOOSA:10000000,OTHER:8000000},depositPercent:30,quoteValidityHours:24,
};
