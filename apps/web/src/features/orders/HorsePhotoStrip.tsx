import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/axios';
import AttachmentImage from '../tracking/AttachmentImage';
import PhotoLightbox from '../tracking/PhotoLightbox';
import './horse-photos.css';

type HorsePhotos = { horseId: string; horseName: string; photos: { id: string; slot: string; name: string }[] };
export const HORSE_PHOTO_SLOTS = [['left', 'Bên trái'], ['right', 'Bên phải'], ['front', 'Phía trước'], ['other', 'Góc khác']] as const;
const slotLabel = (slot: string) => HORSE_PHOTO_SLOTS.find(([key]) => key === slot)?.[1] ?? 'Ảnh ngựa';

/** Ảnh nhận dạng các ngựa trong đơn, lấy từ hồ sơ ngựa của khách. Khách, quản lý, điều phối và tổ lái của chuyến xem được. */
export default function HorsePhotoStrip({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback((id: string) => api.get<Blob>(`/orders/${orderId}/horse-photos/${id}`, { responseType: 'blob' }).then(r => r.data), [orderId]);
  const query = useQuery({
    queryKey: ['order-horse-photos', orderId],
    queryFn: async ({ signal }) => (await api.get<HorsePhotos[]>(`/orders/${orderId}/horse-photos`, { signal })).data,
  });
  if (query.isPending) return <p className="horse-photos-note" role="status">Đang tải ảnh ngựa…</p>;
  if (query.isError) return <p className="horse-photos-note" role="alert">Không tải được ảnh ngựa. <button type="button" onClick={() => void query.refetch()}>Thử lại</button></p>;
  if (!query.data.length) return <p className="horse-photos-note">Hồ sơ ngựa chưa có ảnh.</p>;
  const all = query.data.flatMap(horse => horse.photos.map(photo => ({ id: photo.id, name: photo.name, caption: `${horse.horseName} · ${slotLabel(photo.slot)}` })));
  return <div className="horse-photos">
    {query.data.map(horse => <section key={horse.horseId}>
      <h4>{horse.horseName}</h4>
      <div className="horse-photos-row">{horse.photos.map(photo => <button key={photo.id} type="button" aria-label={`Xem ảnh ${horse.horseName}, ${slotLabel(photo.slot).toLowerCase()}`}
        onClick={() => setOpen(all.findIndex(item => item.id === photo.id))}>
        <AttachmentImage id={photo.id} name={`${horse.horseName}, ${slotLabel(photo.slot).toLowerCase()}`} load={load} />
        <span>{slotLabel(photo.slot)}</span>
      </button>)}</div>
    </section>)}
    <PhotoLightbox photos={all} index={open} onClose={() => setOpen(null)} load={load} />
  </div>;
}
