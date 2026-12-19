import { useState } from 'react';
import type { ILogAttachment, ITripTimeline } from '@my-project/shared';
import AttachmentImage from './AttachmentImage';
import PhotoLightbox from './PhotoLightbox';

/** Task 09: ánh xạ chính xác ảnh bằng chứng từ ITripTimeline vào từng điểm trong route_plan (không ghép theo tên/giờ). */
export function evidenceForWaypoint(
  timeline: ITripTimeline | undefined,
  waypoint: { id: string; kind: string },
): { photos?: ILogAttachment[]; takenAt?: string | null } {
  if (!timeline?.legs.length) return {};
  if (waypoint.kind === 'ORIGIN') {
    const dep = timeline.legs[0].milestones.find(m => m.milestoneType === 'DEPARTED');
    return { photos: dep?.photos, takenAt: dep?.occurredAt };
  }
  if (waypoint.kind === 'REST_STOP') {
    const wp = timeline.legs.flatMap(l => l.waypointCheckins ?? []).find(c => c.waypointId === waypoint.id);
    return { photos: wp?.photos, takenAt: wp?.occurredAt };
  }
  if (waypoint.kind === 'DESTINATION') {
    const del = timeline.legs[timeline.legs.length - 1].milestones.find(m => m.milestoneType === 'DELIVERED');
    return { photos: del?.photos, takenAt: del?.occurredAt };
  }
  return {};
}

/**
 * Hiển thị ảnh bằng chứng check-in (Task 09, chỉ xem, tối đa 5 ảnh) gắn đúng một mốc hoặc điểm nghỉ.
 * Khi không có ảnh (`undefined`, `null`, `[]`) trả `null` để giữ nguyên hoàn toàn DOM legacy.
 */
export default function CheckinPhotoStrip({ photos, caption, takenAt, place }: {
  photos?: ILogAttachment[] | null;
  caption?: string;
  takenAt?: string | null;
  place?: string | null;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (!photos || photos.length === 0) return null;

  return (
    <div
      className="trk-thumbs"
      role="group"
      aria-label={caption ? `Ảnh bằng chứng: ${caption}` : 'Ảnh bằng chứng check-in'}
      style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}
    >
      {photos.map((photo, index) => (
        <button
          key={photo.id}
          type="button"
          onClick={() => setOpenIndex(index)}
          aria-label={`Xem ảnh bằng chứng ${index + 1}/${photos.length}: ${photo.originalName}`}
          style={{ width: 84, height: 84, overflow: 'hidden', borderRadius: 8, padding: 0, border: 0, background: 'transparent', cursor: 'pointer', lineHeight: 0 }}
        >
          <AttachmentImage id={photo.id} name={photo.originalName} />
        </button>
      ))}
      <PhotoLightbox
        index={openIndex}
        onClose={() => setOpenIndex(null)}
        photos={photos.map(photo => ({
          id: photo.id,
          name: photo.originalName,
          caption,
          takenAt: photo.uploadedAt || takenAt,
          place,
        }))}
      />
    </div>
  );
}
