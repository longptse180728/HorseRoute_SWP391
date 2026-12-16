import { isAxiosError } from 'axios';
import type { HorseDelivery } from '@my-project/shared';
import { countryName } from '../orders/CountrySelect';
import { api } from '../../lib/axios';

export type HorseLocationCheck = { confirmedAt: string; horses: (HorseDelivery & { name: string; passportNo: string })[] };
type Prompt = { title: string; content: React.ReactNode; okText: string; cancelText: string };
type Confirm = (options: Prompt) => Promise<boolean>;

export const deliveryLabel = (d: HorseDelivery) => [`${d.address}, ${countryName(d.country)}`, d.deliveredAt && new Date(d.deliveredAt).toLocaleDateString('vi-VN'), `đơn ${d.orderCode}`].filter(Boolean).join(' · ');

const prompt = (content: React.ReactNode): Prompt => ({ title: 'Xác nhận nơi ngựa đang ở', content, okText: 'Ngựa đang ở điểm đón', cancelText: 'Sửa điểm đón' });
export const horseLocationPrompt = (horses: { name: string; lastDelivery?: HorseDelivery | null }[], origin: string) => prompt(<>
  <p>Điểm đón bạn nhập khác nơi HorseRoute giao ngựa lần gần nhất.</p>
  <ul>{horses.map(h => h.lastDelivery && <li key={h.name}><strong>{h.name}</strong>: {deliveryLabel(h.lastDelivery)}</li>)}</ul>
  <p>Điểm đón lần này: <strong>{origin}</strong></p>
  <p>HorseRoute không theo dõi ngựa sau khi giao. Hãy xác nhận ngựa đang ở điểm đón này để tiếp tục đặt đơn.</p>
</>);

/** Gửi đơn; máy chủ đòi xác nhận nơi ngựa đang ở thì hỏi khách rồi gửi lại. Trả về false khi khách chọn sửa điểm đón. */
export async function submitOrder(id: string, confirm: Confirm, confirmed = false): Promise<boolean> {
  const send = (confirmHorseLocation: boolean) => api.post(`/orders/${id}/submit`, { confirmHorseLocation });
  try { await send(confirmed); return true; } catch (e) {
    if (!isAxiosError(e) || e.response?.data?.code !== 'HORSE_LOCATION_UNCONFIRMED') throw e;
    if (!await confirm(prompt(<p>{String(e.response.data.message)}</p>))) return false;
    await send(true); return true;
  }
}
