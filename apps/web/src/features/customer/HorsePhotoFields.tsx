import { useEffect, useState } from 'react';
import { UploadIcon } from '../../components/ui/icons';
import { api } from '../../lib/axios';
import AttachmentImage from '../tracking/AttachmentImage';
import { HORSE_PHOTO_SLOTS } from '../orders/HorsePhotoStrip';
import '../orders/horse-photos.css';

const loadProfileFile = (id: string) => api.get<Blob>('/customer/files/' + id, { responseType: 'blob' }).then(r => r.data);

function LocalImage({ file, alt }: { file: File; alt: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const object = URL.createObjectURL(file); setUrl(object); return () => URL.revokeObjectURL(object); }, [file]);
  return url ? <img src={url} alt={alt} /> : null;
}

/** Bốn góc ảnh nhận dạng ngựa trong form hồ sơ. Ảnh vừa chọn chỉ được gửi khi bấm lưu hồ sơ. */
export default function HorsePhotoFields({ stored, pending, disabled, onChoose }: {
  stored: { id: string; kind: string; slot: string; original_name: string }[];
  pending: (slot: string) => File | undefined;
  disabled: boolean;
  onChoose: (file: File, slot: string) => void;
}) {
  return <div className="hp-photos">{HORSE_PHOTO_SLOTS.map(([slot, label]) => {
    const queued = pending(slot), saved = stored.find(f => f.kind === 'PHOTO' && f.slot === slot);
    return <div className="hp-photo" key={slot}>
      <div className={'hp-photo-tile' + (queued || saved ? ' has-file' : '')}>
        {queued ? <LocalImage file={queued} alt={`Ảnh ngựa ${label.toLowerCase()}`} />
          : saved ? <AttachmentImage key={saved.id} id={saved.id} name={saved.original_name} load={loadProfileFile} />
            : <><UploadIcon /><small>Chọn ảnh</small></>}
        <input type="file" accept="image/jpeg,image/png" disabled={disabled} aria-label={`${queued || saved ? 'Đổi' : 'Tải'} ảnh ngựa ${label.toLowerCase()}`}
          onChange={e => { const file = e.target.files?.[0]; if (file) onChoose(file, slot); e.target.value = ''; }} />
      </div>
      <span>{label}{queued && <small> · Chưa lưu</small>}</span>
    </div>;
  })}</div>;
}
