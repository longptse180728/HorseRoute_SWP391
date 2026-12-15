import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Button } from '../../../components/ui';
import { CloseIcon, PictureIcon, UploadIcon } from '../../../components/ui/icons';

export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * Chọn tối đa 3 ảnh JPG/PNG ≤ 5 MB (khớp giới hạn backend). Ảnh chỉ giữ trong bộ nhớ, không lưu vào localStorage.
 * `variant="tiles"` (màn D2): ô ảnh lớn, `renderCaption` chèn ô nhãn dưới mỗi ảnh, `onRemove` để cha xóa cả nhãn đi kèm.
 */
export default function PhotoPicker({ files, onChange, onError, disabled, variant, renderCaption, onRemove, maxPhotos = MAX_PHOTOS }: {
  files: File[];
  onChange: (files: File[]) => void;
  onError: (message: string) => void;
  disabled?: boolean;
  variant?: 'tiles';
  renderCaption?: (index: number) => ReactNode;
  onRemove?: (index: number) => void;
  maxPhotos?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const urls = useMemo(() => files.map(file => URL.createObjectURL(file)), [files]);
  useEffect(() => () => urls.forEach(url => URL.revokeObjectURL(url)), [urls]);

  function add(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    let err = '';
    for (const file of Array.from(list)) {
      if (!['image/jpeg', 'image/png'].includes(file.type)) {
        err = 'Chỉ nhận ảnh JPG hoặc PNG.';
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        err = `Ảnh "${file.name}" lớn hơn 5 MB.`;
        continue;
      }
      if (next.length >= maxPhotos) {
        err = `Tối đa ${maxPhotos} ảnh.`;
        break;
      }
      next.push(file);
    }
    onChange(next);
    if (err) onError(err);
    if (input.current) input.current.value = '';
  }

  return (
    <div className={'drv-photos' + (variant ? ' is-' + variant : '')}>
      <input ref={input} type="file" accept="image/jpeg,image/png" multiple hidden onChange={event => add(event.target.files)} />
      <div className="drv-photos-row">
        {files.map((file, index) => (
          <figure key={file.name + index} className="drv-photo">
            <img src={urls[index]} alt={file.name} />
            <Button size="small" shape="circle" danger icon={<CloseIcon />} aria-label={`Bỏ ảnh ${file.name}`} disabled={disabled}
              onClick={() => (onRemove ? onRemove(index) : onChange(files.filter((_, i) => i !== index)))} />
            {renderCaption && <figcaption>{renderCaption(index)}</figcaption>}
          </figure>
        ))}
        {files.length < maxPhotos && (variant === 'tiles' ? (
          <Button className="drv-photo-add" disabled={disabled} onClick={() => input.current?.click()} aria-label={`Chụp thêm ảnh (${files.length}/${maxPhotos})`}>
            <UploadIcon />
            <span>Chụp thêm</span>
          </Button>
        ) : (
          <Button className="drv-photo-add" icon={<PictureIcon />} disabled={disabled} onClick={() => input.current?.click()}>
            Thêm ảnh ({files.length}/{maxPhotos})
          </Button>
        ))}
      </div>
      <span className="drv-muted">JPG hoặc PNG, tối đa {maxPhotos} ảnh, mỗi ảnh ≤ 5 MB.</span>
    </div>
  );
}
