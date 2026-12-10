import type { HTMLAttributes } from 'react';

/** Small isometric truck shared by the live Driver and Customer route maps. */
export default function Truck3DMarker({ label, className = '', ...props }: HTMLAttributes<HTMLSpanElement> & { label: string }) {
  return (
    <span {...props} className={`drm-vehicle ${className} drm-truck-3d`.trim()} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 64 60" aria-hidden="true" focusable="false">
        <ellipse cx="33" cy="49" rx="21" ry="6" fill="#15362e" opacity=".24" />
        <path d="m13 25 5-3v17l-5 3zM47 22l5-3v17l-5 3z" fill="#17231f" />
        <path d="m16 23 17-10 17 9-17 10z" fill="#e7c17e" />
        <path d="m16 23 17 9v19l-17-10z" fill="#805c3b" />
        <path d="m33 32 17-10v19l-17 10z" fill="#a87848" />
        <path d="m20 15 13-8 14 8-14 8z" fill="#f1d49b" />
        <path d="m20 15 13 8v12l-13-8z" fill="#23483d" />
        <path d="m33 23 14-8v12l-14 8z" fill="#356657" />
        <path d="m35 23 9-5v7l-9 5z" fill="#b8d6d7" />
        <path d="m22 17 9 5v3l-9-5z" fill="#d8e9df" />
        <path d="m22 15 11-7 11 6-11 7z" fill="#f4dcaa" />
        <path d="m18 24 14 8v2l-14-8z" fill="#c99a5f" opacity=".9" />
        <path d="m35 32 13-8v2l-13 8z" fill="#e3ba7b" />
        <path d="m19 36 3 2v5l-3-2zM44 39l3-2v5l-3 2z" fill="#18231f" stroke="#f0c66e" strokeWidth="1.5" />
        <path d="m21 28 3 2v4l-3-2z" fill="#f4c96a" />
        <path d="m15 23 18 10v19M50 22 33 32" fill="none" stroke="#f4d9a2" strokeOpacity=".55" strokeWidth="1" />
      </svg>
    </span>
  );
}
