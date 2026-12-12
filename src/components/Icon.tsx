import type { CSSProperties, ReactNode } from 'react';

export type IconName =
  | 'select'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'resize'
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'mesh'
  | 'ruler'
  | 'model'
  | 'undo'
  | 'redo'
  | 'copy'
  | 'trash'
  | 'group'
  | 'ungroup'
  | 'eye'
  | 'eye-off'
  | 'lock'
  | 'unlock'
  | 'folder'
  | 'download'
  | 'upload'
  | 'grid'
  | 'magnet'
  | 'focus'
  | 'camera'
  | 'chevron'
  | 'plus'
  | 'file';

const paths: Record<IconName, ReactNode> = {
  select: <path d="M5 3l14 8.5-6.2 1.4L10 19.5 5 3z" />,
  move: (
    <>
      <path d="M12 3v18M3 12h18" />
      <path d="M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
    </>
  ),
  rotate: (
    <>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v5h-5" />
    </>
  ),
  scale: (
    <>
      <rect x="4" y="4" width="10" height="10" rx="1" />
      <path d="M14 14l6-6M20 14V8h-6" />
    </>
  ),
  resize: (
    <>
      <path d="M4 9V4h5M20 15v5h-5M4 15v5h5M20 9V4h-5" />
      <path d="M7 7l10 10" />
    </>
  ),
  box: (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </>
  ),
  sphere: (
    <>
      <circle cx="12" cy="12" r="8" />
      <ellipse cx="12" cy="12" rx="3.4" ry="8" />
      <path d="M4.5 9.5h15M4.5 14.5h15" />
    </>
  ),
  cylinder: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.66 3.13 3 7 3s7-1.34 7-3V6" />
    </>
  ),
  mesh: (
    <>
      <path d="M12 2l8 6-3 13H7L4 8l8-6z" />
      <path d="M12 2v19M4 8l8 5 8-5M7 21l5-8 5 8" />
    </>
  ),
  ruler: (
    <>
      <path d="M4 17L17 4l3 3L7 20l-3-3z" />
      <path d="M9 12l2 2M12 9l2 2M6 15l2 2M15 6l2 2" />
    </>
  ),
  model: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M8 6V4h8v2M7 11h5M7 15h3M16 11h1M16 15h1" />
    </>
  ),
  undo: (
    <>
      <path d="M9 7H4v-5" />
      <path d="M4 7a8 8 0 1 1-1 8" />
    </>
  ),
  redo: (
    <>
      <path d="M15 7h5v-5" />
      <path d="M20 7a8 8 0 1 0 1 8" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M10 3h4M6 7l1 14h10l1-14" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  group: (
    <>
      <rect x="3.5" y="3.5" width="8" height="8" rx="1" />
      <rect x="12.5" y="12.5" width="8" height="8" rx="1" />
      <path d="M12.5 7.5h8v5M3.5 16.5h8v-5" />
    </>
  ),
  ungroup: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1" />
      <path d="M14 5l5 5M19 5l-5 5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'eye-off': (
    <>
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A9.4 9.4 0 0 1 12 6c6 0 9.5 6 9.5 6a16 16 0 0 1-3.4 4M6.3 7.3A16.5 16.5 0 0 0 2.5 12s3.5 6 9.5 6a9 9 0 0 0 3.6-.75" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 7.5-2" />
    </>
  ),
  folder: <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z" />,
  download: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5" />
      <path d="M4 19h16" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V3M7 8l5-5 5 5" />
      <path d="M4 19h16" />
    </>
  ),
  grid: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="1" />
      <path d="M3.5 9h17M3.5 14.5h17M9 3.5v17M14.5 3.5v17" />
    </>
  ),
  magnet: (
    <>
      <path d="M5 4v8a7 7 0 0 0 14 0V4h-4v8a3 3 0 0 1-6 0V4H5z" />
      <path d="M5 8h4M15 8h4" />
    </>
  ),
  focus: (
    <>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  camera: (
    <>
      <path d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </>
  ),
  chevron: <path d="M8 5l6 7-6 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  file: (
    <>
      <path d="M6 3h8l4 4v14H6V3z" />
      <path d="M14 3v4h4" />
    </>
  ),
};

export function Icon({ name, size = 16, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      {paths[name]}
    </svg>
  );
}
