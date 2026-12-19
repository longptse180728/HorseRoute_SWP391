import type { HTMLAttributes } from 'react';

/** Small top-down 3D truck shared by the live Driver and Customer route maps. */
export default function Truck3DMarker({ label, className = '', ...props }: HTMLAttributes<HTMLSpanElement> & { label: string }) {
  return (
    <span {...props} className={`drm-vehicle ${className} drm-truck-3d`.trim()} role="img" aria-label={label} title={label}>
      <img src="/brand/truck-marker.png" alt="" aria-hidden="true" draggable="false" />
    </span>
  );
}
