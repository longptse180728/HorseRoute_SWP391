import type { HTMLAttributes } from 'react';

/** Small isometric truck shared by the live Driver and Customer route maps. */
export default function Truck3DMarker({ label, className = '', ...props }: HTMLAttributes<HTMLSpanElement> & { label: string }) {
  return (
    <span {...props} className={`drm-vehicle ${className} drm-truck-3d`.trim()} role="img" aria-label={label} title={label}>
      {/* Truck illustration based on the user-selected Flaticon icon by Magnific.
          Attribution/source: https://www.flaticon.com/free-icons/3d-truck */}
      <img src="/brand/truck-marker.svg" alt="" aria-hidden="true" draggable="false" />
    </span>
  );
}
