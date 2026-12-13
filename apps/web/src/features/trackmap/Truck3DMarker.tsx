import type { HTMLAttributes } from 'react';

/** Small isometric truck shared by the live Driver and Customer route maps. */
export default function Truck3DMarker({ label, className = '', ...props }: HTMLAttributes<HTMLSpanElement> & { label: string }) {
  return (
    <span {...props} className={`drm-vehicle ${className} drm-truck-3d`.trim()} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 72 72" aria-hidden="true" focusable="false">
        <ellipse cx="38" cy="57" rx="24" ry="7" fill="#15362e" opacity=".28" />

        {/* Rear cargo body: visibly separate from the driver's cab. */}
        <path d="m12 21 22-13 21 12-23 13z" fill="#f1d49b" stroke="#fff6df" strokeLinejoin="round" strokeWidth="1.5" />
        <path d="m12 21 20 12v21L12 42z" fill="#805c3b" stroke="#f0d7a8" strokeLinejoin="round" strokeWidth="1.2" />
        <path d="m32 33 23-13v20L32 54z" fill="#a87848" stroke="#f0d7a8" strokeLinejoin="round" strokeWidth="1.2" />
        <path d="m17 25 11 7v14l-11-7z" fill="#916a44" opacity=".8" />
        <path d="m34 35 17-10v3L34 38zM34 42l17-10v2L34 44z" fill="#e4bd80" opacity=".8" />

        {/* Cab roof, windshield and two distinct side faces. */}
        <path d="m29 37 15-9 19 10-16 10z" fill="#e9bd65" stroke="#fff0c8" strokeLinejoin="round" strokeWidth="1.5" />
        <path d="m29 37 18 11v14L29 51z" fill="#285548" stroke="#d9c18e" strokeLinejoin="round" strokeWidth="1.2" />
        <path d="m47 48 16-10v14L47 62z" fill="#193e32" stroke="#d9c18e" strokeLinejoin="round" strokeWidth="1.2" />
        <path d="m34 38 10-6 11 6-9 6z" fill="#b8dfe2" stroke="#e6f5ed" strokeLinejoin="round" strokeWidth="1" />
        <path d="m49 47 9-6v7l-9 6z" fill="#a8d5d8" stroke="#d9efeb" strokeLinejoin="round" strokeWidth=".8" />
        <path d="m53 53 7-4v4l-7 4z" fill="#d8e3dc" />
        <path d="m59 46 3-2v3l-3 2z" fill="#ffd66c" />
        <path d="m47 55 3-2v4l-3 2z" fill="#ffd66c" />
        <path d="m34 47 7 4v2l-7-4z" fill="#e9bd65" />

        {/* Chunky tires and bright hubs make the vehicle read clearly at map size. */}
        <path d="m13 37 5 3v9l-5-3zM29 48l5 3v9l-5-3zM33 46l5-3v9l-5 3zM47 56l5-3v9l-5 3z" fill="#17231f" stroke="#101a17" strokeLinejoin="round" strokeWidth="1" />
        <path d="m15 40 2 1.2v3.5L15 43.5zM31 51l2 1.2v3.5L31 54.5zM34.5 46.7l2-1.2v3.5l-2 1.2zM48.5 56.8l2-1.2v3.5l-2 1.2z" fill="#d6b166" />
      </svg>
    </span>
  );
}
