import { z } from 'zod';

const contact = z.object({name:z.string(),phone:z.string(),address:z.string(),city:z.string(),ward:z.string(),identityNumber:z.string(),country:z.string()}).passthrough();
const schema = z.object({
  savedAt:z.number().finite(), requestId:z.string().uuid(), savedId:z.string().regex(/^\d+$/).optional(),
  draft:z.object({date:z.string(),notes:z.string(),selected:z.array(z.string()),booking:z.object({
    sender:contact,recipient:contact,pickupTime:z.string(),vehicleClass:z.enum(['LIGHT','MEDIUM','HEAVY']),
    vehicleCapacity:z.number().finite().optional(),distanceKm:z.number().finite(),durationDays:z.number().finite(),
    insurance:z.enum(['NONE','THOROUGHBRED','ARABIAN','QUARTER_HORSE','WARMBLOOD','APPALOOSA','OTHER']),feed:z.enum(['STANDARD','PREMIUM','SPORT']),extraStall:z.boolean(),water:z.enum(['EVERY_2_HOURS','EVERY_HOUR']),waterRounds:z.number().finite(),
    // F-14: khách không còn nhập cửa khẩu, số tờ khai, giấy phép; bản nháp cũ có thể vẫn còn các trường này.
    border:z.string().optional(),documentLanguage:z.string(),customsCode:z.string().optional(),importPermit:z.string().optional(),paymentMethod:z.enum(['BANK','WALLET','CARD']),termsAccepted:z.boolean(),
  }).passthrough()}).passthrough(),
});
export const bookingDraftKey = (accountId:string) => `horseroute:booking:${accountId}`;
export function readBookingDraft(storage:Pick<Storage,'getItem'|'removeItem'>,accountId:string,now=Date.now()) {
  const key=bookingDraftKey(accountId);
  try {
    const raw=storage.getItem(key);
    if(!raw)return null;
    const parsed=schema.safeParse(JSON.parse(raw));
    if(!parsed.success || parsed.data.savedAt>now || now-parsed.data.savedAt>24*60*60*1000) {storage.removeItem(key);return null;}
    // A restored request always requires the customer to review consent again.
    return {...parsed.data,draft:{...parsed.data.draft,booking:{...parsed.data.draft.booking,termsAccepted:false}}};
  } catch {try{storage.removeItem(key);}catch{/* Storage can be unavailable. */}return null;}
}
