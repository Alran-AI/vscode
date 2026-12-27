/** The icons of the approved boards: 18×18, 1.5 stroke, round, coloured by `currentColor`. */

const PATHS = {
  close: <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" />,
  plus: <path d="M9 3.5v11M3.5 9h11" />,
  history: <path d="M3 9a6 6 0 1 0 2-4.5M3 3v3h3M9 5.5V9l2.5 1.5" />,
  more: <path d="M4 9h.01M9 9h.01M14 9h.01" stroke-width="2.4" />,
  chat: <path d="M3 4.5h12v8H8.5L5 15.5v-3H3z" />,
  changes: (
    <>
      <rect x="2.5" y="3" width="5.5" height="12" rx="1.5" />
      <rect x="10" y="3" width="5.5" height="12" rx="1.5" />
    </>
  ),
  agents: (
    <>
      <circle cx="6.5" cy="6.5" r="2.2" />
      <circle cx="12.5" cy="7" r="1.8" />
      <path d="M2.5 14.5c.4-2.3 2-3.5 4-3.5s3.6 1.2 4 3.5M11.5 11.2c1.6 0 2.7 1 3 3" />
    </>
  ),
  capabilities: (
    <>
      <rect x="2.5" y="2.5" width="5.5" height="5.5" rx="1" />
      <rect x="10" y="2.5" width="5.5" height="5.5" rx="1" />
      <rect x="2.5" y="10" width="5.5" height="5.5" rx="1" />
      <path d="M12.75 10v5.5M10 12.75h5.5" />
    </>
  ),
  account: (
    <>
      <circle cx="9" cy="9" r="6.5" />
      <circle cx="9" cy="7.5" r="2" />
      <path d="M5 14c.8-2 2.3-3 4-3s3.2 1 4 3" />
    </>
  ),
  branch: (
    <>
      <circle cx="5" cy="4.5" r="1.8" />
      <circle cx="5" cy="13.5" r="1.8" />
      <circle cx="13" cy="7" r="1.8" />
      <path d="M5 6.3v5.4M13 8.8c0 2.6-3 2.4-8 3.8" />
    </>
  ),
  book: <path d="M9 4.5C7.5 3.5 5 3.3 2.5 3.8v10c2.5-.5 5-.3 6.5.7 1.5-1 4-1.2 6.5-.7v-10c-2.5-.5-5-.3-6.5.7zM9 4.5v10" />,
  bug: (
    <>
      <rect x="5.5" y="5.5" width="7" height="8" rx="3.5" />
      <path d="M9 5.5v8M3 8.5h2.5M12.5 8.5H15M3.5 13l2-1.5M14.5 13l-2-1.5M6.5 3.5L7.5 5M11.5 3.5L10.5 5" />
    </>
  ),
  flask: <path d="M7 2.5h4M7.7 2.5v4.2L3.8 13.6c-.6 1 .1 2 1.2 2h8c1.1 0 1.8-1 1.2-2L10.3 6.7V2.5M5.5 11h7" />,
  'file-lines': (
    <>
      <path d="M4.5 2.5h6l3 3v10h-9z" />
      <path d="M10.5 2.5v3h3M7 9h4M7 12h4" />
    </>
  ),
  plan: <path d="M3 5l1.5 1.5L7 4M3 12l1.5 1.5L7 11M9.5 5H15M9.5 12H15" />,
  model: (
    <>
      <rect x="3.5" y="5" width="11" height="8" rx="2" />
      <path d="M9 2.5V5M6.5 9h.01M11.5 9h.01M6.5 15.5h5" />
    </>
  ),
  effort: <path d="M6.5 13.5h5M7.5 15.5h3M9 2.5a4.5 4.5 0 0 0-2.6 8.2c.4.4.6.9.6 1.3h4c0-.4.2-.9.6-1.3A4.5 4.5 0 0 0 9 2.5z" />,
  shield: <path d="M9 2l6 2.3v4.4c0 3.4-2.4 5.7-6 7.3-3.6-1.6-6-3.9-6-7.3V4.3z" />,
  send: (
    <>
      <path d="M3 3l12 6-12 6 2.5-6z" />
      <path d="M5.5 9H15" />
    </>
  ),
  stop: <rect x="4.5" y="4.5" width="9" height="9" rx="1" fill="currentColor" />,
  file: (
    <>
      <path d="M4.5 2.5h6l3 3v10h-9z" />
      <path d="M10.5 2.5v3h3" />
    </>
  ),
  'chevron-right': <path d="M7 4.5L11.5 9 7 13.5" />,
  'chevron-down': <path d="M4.5 7L9 11.5 13.5 7" />,
  'arrow-down': <path d="M9 3.5v11M4.5 10L9 14.5 13.5 10" />,
  eye: (
    <>
      <path d="M1.5 9S4.2 4 9 4s7.5 5 7.5 5-2.7 5-7.5 5S1.5 9 1.5 9z" />
      <circle cx="9" cy="9" r="2.2" />
    </>
  ),
  find: (
    <>
      <circle cx="8" cy="8" r="4.5" />
      <path d="M11.5 11.5L15 15M6.5 8h3" />
    </>
  ),
  search: (
    <>
      <circle cx="8" cy="8" r="4.5" />
      <path d="M11.5 11.5L15 15" />
    </>
  ),
  refresh: <path d="M14.5 9a5.5 5.5 0 1 1-1.8-4M14.5 3.5v3h-3" />,
  wand: <path d="M3 15l8-8M10 4l1-2 1 2 2 1-2 1-1 2-1-2-2-1z" />,
  plug: <path d="M6.5 2.5v3M11.5 2.5v3M4.5 5.5h9v3a4.5 4.5 0 0 1-9 0zM9 13v2.5" />,
  sparkle: <path d="M9 2.5l1.6 4.4 4.4 1.6-4.4 1.6L9 14.5 7.4 10.1 3 8.5l4.4-1.6z" />,
  card: (
    <>
      <rect x="2.5" y="4" width="13" height="10" rx="2" />
      <path d="M2.5 8h13" />
    </>
  ),
  key: (
    <>
      <circle cx="6" cy="11" r="3" />
      <path d="M8.2 8.8L15 2M12.5 4.5l2 2" />
    </>
  ),
  gauge: (
    <>
      <path d="M3 12.5a6 6 0 1 1 12 0" />
      <path d="M9 12.5l3-4" />
    </>
  ),
  terminal: <path d="M3.5 5.5l4 3.5-4 3.5M10 13h4.5" />,
  package: (
    <>
      <path d="M9 2.5l6 3v7l-6 3-6-3v-7z" />
      <path d="M3 5.5l6 3 6-3M9 8.5v7" />
    </>
  ),
  'sign-out': <path d="M7 3H4.5A1.5 1.5 0 0 0 3 4.5v9A1.5 1.5 0 0 0 4.5 15H7M11 6l3 3-3 3M14 9H7" />,
  'arrow-right': <path d="M3.5 9h11M9.5 4.5L14 9l-4.5 4.5" />,
  'arrow-up': <path d="M9 14.5v-11M4.5 8L9 3.5 13.5 8" />,
  pencil: <path d="M3 15l.8-3.2L12 3.6a1.6 1.6 0 0 1 2.3 2.3l-8.2 8.3zM11 4.8l2.2 2.2" />,
  globe: (
    <>
      <circle cx="9" cy="9" r="6.5" />
      <path d="M2.5 9h13M9 2.5c2 1.8 2.8 4 2.8 6.5S11 13.7 9 15.5C7 13.7 6.2 11.5 6.2 9S7 4.3 9 2.5z" />
    </>
  ),
  trash: <path d="M3.5 5h11M7 5V3.5h4V5M5 5l.7 10h6.6L13 5" />,
  check: <path d="M3.5 9.5l3.5 3.5 7.5-8" />,
  copy: (
    <>
      <rect x="6.5" y="6.5" width="9" height="9" rx="1.5" />
      <path d="M11.5 4V3.8A1.3 1.3 0 0 0 10.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v6.4a1.3 1.3 0 0 0 1.3 1.3H4" />
    </>
  ),
  info: (
    <>
      <circle cx="9" cy="9" r="6.5" />
      <path d="M9 8.5v4M9 5.8h.01" />
    </>
  ),
  target: (
    <>
      <circle cx="9" cy="9" r="6.5" />
      <circle cx="9" cy="9" r="3" />
    </>
  ),
  pause: <path d="M6.5 4v10M11.5 4v10" />,
  play: <path d="M5.5 3.5l9 5.5-9 5.5z" />,
  image: (
    <>
      <rect x="2.5" y="3.5" width="13" height="11" rx="2" />
      <circle cx="6.5" cy="7" r="1.2" />
      <path d="M3 13l4-3.5 3 2.5 2.5-2 3 2.5" />
    </>
  ),
  upload: <path d="M9 12V3.5M5.5 7L9 3.5 12.5 7M3.5 14.5h11" />,
  undo: <path d="M3 10.5a6 6 0 1 1 6-6M9 4.5l-3 3 3 3" />,
  split: <path d="M3 4.5h12v9H3zM9 4.5v9" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 14 }: { readonly name: IconName; readonly size?: number }) {
  return (
    <svg
      class="a-icon"
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

/** The Alran pixel "A" of the start screen. */
export function PixelMark({ height = 50 }: { readonly height?: number }) {
  return (
    <svg class="a-pixel-mark" width={(height * 5) / 7} height={height} viewBox="0 0 5 7" shape-rendering="crispEdges" aria-hidden="true">
      <defs>
        <linearGradient id="a-pixel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#4A1D96" />
          <stop offset="1" stop-color="#9F67FF" />
        </linearGradient>
      </defs>
      <path fill="url(#a-pixel)" d="M1 0h3v1H1zM0 1h1v2H0zM4 1h1v2H4zM0 3h5v1H0zM0 4h1v3H0zM4 4h1v3H4z" />
    </svg>
  );
}
