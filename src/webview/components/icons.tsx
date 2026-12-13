import { useId } from 'preact/hooks';

/** Custom 18px-grid stroke icon set (stroke 1.5, round caps). Keys: semantic names + sibling chat names (chevR...) + host codicon fallbacks. */
const PATHS: Record<string, string> = {
  "plus": "M12 5v14M5 12h14",
  "add": "M12 5v14M5 12h14",
  "close": "M6 6l12 12M18 6L6 18",
  "ellipsis": "M5 12h.01M12 12h.01M19 12h.01",
  "history": "M4 5v6h6M4.5 11a8 8 0 1 1-.6 4M12 8v4l3 2",
  "clock": "M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z",
  "refresh": "M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5",
  "sync": "M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5",
  "chat": "M4 5h16v11H9l-5 4V5Z",
  "comment": "M4 5h16v11H9l-5 4V5Z",
  "comment-discussion": "M4 4h16v12H9l-5 4V4Z",
  "columns": "M4 4h7v16H4zM13 4h7v16h-7z",
  "people": "M16 19a4 4 0 0 0-8 0M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19 19a4 4 0 0 0-2-3.4M17 4.5a3.5 3.5 0 0 1 0 6.4",
  "organization": "M16 19a4 4 0 0 0-8 0M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19 19a4 4 0 0 0-2-3.4M17 4.5a3.5 3.5 0 0 1 0 6.4",
  "person": "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20a7 7 0 0 1 14 0",
  "account": "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20a7 7 0 0 1 14 0",
  "grid-plus": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM17.5 13.5v7M14 17h7",
  "extensions": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-right": "M9 6l6 6-6 6",
  "chevron-up": "M6 15l6-6 6 6",
  "chevD": "M6 9l6 6 6-6",
  "chevR": "M9 6l6 6-6 6",
  "search": "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16ZM21 21l-4.3-4.3",
  "send": "M4 12L20 4l-4.5 16-3.8-6.2L4 12ZM11.7 13.8L20 4",
  "arrow-up": "M12 19V5M5 12l7-7 7 7",
  "shield": "M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6l7-3Z",
  "logout": "M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9",
  "sign-out": "M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9",
  "sign-in": "M15 20h4a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-4M9 8l-4 4 4 4M5 12h10",
  "check": "M5 12.5l4.5 4.5L19 7.5",
  "pass": "M5 12.5l4.5 4.5L19 7.5",
  "alert-triangle": "M12 4L2.5 20h19L12 4ZM12 10v4M12 17.2h.01",
  "warning": "M12 4L2.5 20h19L12 4ZM12 10v4M12 17.2h.01",
  "alert": "M12 4L2.5 20h19L12 4ZM12 10v4M12 17.2h.01",
  "error": "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v5M12 16.2h.01",
  "file": "M6 2h8l4 4v16H6V2ZM14 2v4h4M9 12h6M9 16h6",
  "file-text": "M6 2h8l4 4v16H6V2ZM14 2v4h4M9 12h6M9 16h6",
  "sparkle": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z",
  "sparkle-filled": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z",
  "star-empty": "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z",
  "star-full": "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z",
  "box": "M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3ZM4 7.5L12 12l8-4.5M12 12v9",
  "eye": "M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  "eye-closed": "M3 12s3-6 9-6c2 0 3.6.7 5 1.6M13 5.2c4.6.6 8.5 6.8 8.5 6.8a16 16 0 0 1-3 3.8M9 20c-4-1.2-6.5-8-6.5-8s1-2 2.7-3.8M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM3 3l18 18",
  "bot": "M5 9h14v8H5zM12 9V5M9 13h.01M15 13h.01M8 17h8",
  "hubot": "M5 9h14v8H5zM12 9V5M9 13h.01M15 13h.01",
  "bulb": "M9 18h6M10 21h4M12 3a6 6 0 0 1 3.5 10.9c-.3.2-.5.6-.5 1.1H9c0-.5-.2-.9-.5-1.1A6 6 0 0 1 12 3Z",
  "lightbulb": "M9 18h6M10 21h4M12 3a6 6 0 0 1 3.5 10.9c-.3.2-.5.6-.5 1.1H9c0-.5-.2-.9-.5-1.1A6 6 0 0 1 12 3Z",
  "checklist": "M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h11",
  "diff": "M8 3v18M6 6l2-3 2 3M14 8h4M14 13h6M14 18h4",
  "git-pull-request": "M7 3v6a4 4 0 0 0 4 4h2M13 13a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM7 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM17 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM15 8h2v5",
  "repo-forked": "M7 3v6a4 4 0 0 0 4 4h2M13 13a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM7 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM19 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 9v-2a2 2 0 0 0-2-2h-2",
  "target": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10ZM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  "fold": "M12 3v6M12 21v-6M5 9l7 5 7-5M5 15l7 5 7-5",
  "export": "M12 3v12M7 10l5 5 5-5M4 21h16",
  "book": "M5 3h13a1 1 0 0 1 1 1v17H6a1 1 0 0 1-1-1V3ZM5 17a2 2 0 0 1 2-2h12",
  "empty-window": "M4 4h16v16H4zM4 8h16",
  "terminal": "M4 5h16v14H4zM7 9l3 3-3 3M12 15h5",
  "terminal-tmux": "M4 5h16v14H4zM4 9h16M7 13l3 2-3 2",
  "settings": "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1",
  "settings-gear": "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1",
  "output": "M4 4h16v16H4zM8 2v4M16 2v4M8 11h8M8 15h5",
  "library": "M5 3h4v18H5zM11 3h4v18h-4zM17 4l4 1-4.5 16-4-1L17 4Z",
  "cloud": "M7 18a4.5 4.5 0 1 1 .6-8.96A6 6 0 0 1 19 11a3.8 3.8 0 0 1-1 7.5H7Z",
  "cloud-download": "M12 3v10M7 9l5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  "cloud-upload": "M12 13V3M7 7l5-5 5 5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  "key": "M14 10a4 4 0 1 1-4 4c.5 0 1-.5 1-1h3l1 1 2-2-1.5-1c.3-.3.5-.6.5-1ZM15 7l.01 0",
  "server": "M4 4h16v6H4zM4 14h16v6H4zM7 7h.01M7 17h.01",
  "plug": "M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6V8ZM12 17v5",
  "loading": "M12 3a9 9 0 1 0 9 9",
  "debug-pause": "M9 5v14M15 5v14",
  "debug-start": "M7 4l13 8-13 8V4Z",
  "debug-stop": "M6 6h12v12H6z",
  "stop": "M6 6h12v12H6z",
  "edit": "M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17l-1 3ZM14.5 7l3 3",
  "trash": "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  "discard": "M4 4l16 16M8 8l8 8M16 8l-3 3",
  "circle-outline": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z",
  "circle-filled": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  "circle-slash": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM5.5 5.5l13 13",
  "info": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM12 11v5M12 8h.01",
  "wand": "M6 21L18 6M15 3l.6 1.8L17.5 5.4l-1.9.6L15 8l-.6-2L12.5 5.4l1.9-.6L15 3ZM19 9l.5 1.5L21 11l-1.5.5L19 13l-.5-1.5L17 11l1.5-.5L19 9ZM20 15l.4 1.1L21.5 16.5l-1.1.4L20 18l-.4-1.1-1.1-.4 1.1-.4L20 15Z",
  "beaker": "M10 3h4M11 3v5L5.5 18a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3L13 8V3M7.5 14h9",
  "credit-card": "M3 6h18v13H3zM3 10h18M6 15h4",
  "graph": "M4 4v16h16M8 16v-5M12 16V8M16 16v-8",
  "globe": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM3 12h18M12 3c2.5 2.6 3.9 5.7 3.9 9S14.5 18.4 12 21c-2.5-2.6-3.9-5.7-3.9-9S9.5 5.6 12 3Z",
  "tools": "M14 7a4 4 0 0 1 5.6-3.6l-3 3 1 2.5 2.9.9A4 4 0 0 1 17 13l-7.5 7.5a2 2 0 0 1-2.8-2.8L14.2 10",
  "copy": "M9 9h11v12H9zM5 15H4V3h11v1",
  "external": "M14 4h6v6M20 4L11 13M18 13v7H4V6h7",
  "selection": "M5 3h14v18H5zM8 8h8M8 12h8M8 16h5",
  "file-media": "M6 2h8l4 4v16H6V2ZM14 2v4h4M9 15l2-3 3 4M15 13h.01",
  "note": "M6 2h12v20H6zM9 7h6M9 11h6M9 15h4",
  "question": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM9.5 9.5A2.5 2.5 0 1 1 12 12.5c0 1-.5 1.5-1 2M11.5 17.5h.01",
  "pass-filled": "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18ZM8.5 12.5l2.5 2.5 4.5-5.5",
  "symbol-event": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z",
  "project": "M4 4h16v16H4zM4 9h16M9 20V9"
};

function pathFor(name: string): string {
  const base = name.replace(/~spin$/u, '');
  if (PATHS[base]) return PATHS[base] as string;
  const lower = base.toLowerCase();
  if (PATHS[lower]) return PATHS[lower] as string;
  if (lower === 'debug' || lower.includes('bug')) return 'M12 3a5 5 0 0 1 5 5c0 3-2 4-2 7H9c0-3-2-4-2-7a5 5 0 0 1 5-5ZM8 13H3M8 17H4M16 13h5M16 17h4M9 5L5 3M15 5l4-2';
  if (lower.includes('search')) return PATHS.search as string;
  if (lower.includes('exten') || lower.includes('plugin')) return PATHS.extensions as string;
  if (lower.includes('history') || lower.includes('clock')) return PATHS.history as string;
  return PATHS.box as string;
}

export function AlranIcon({ name, size = 13, spin = false }: { readonly name: string; readonly size?: number; readonly spin?: boolean }) {
  const spinning = spin || name.endsWith('~spin');
  return (
    <svg class={`alran-icon${spinning ? ' spin' : ''}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={pathFor(name)} />
    </svg>
  );
}

/** Alias matching the brief's `<Icon name=...>` contract. */
export const Icon = AlranIcon;

/** 2x2 grid-of-squares status mark. */
export function SqMark({ state = 'idle', size = 11 }: { readonly state?: 'idle' | 'running' | 'waiting' | 'done' | 'error'; readonly size?: number }) {
  const cls = state === 'running' ? 'on pulse' : state === 'done' ? 'on' : state === 'waiting' ? 'warn' : state === 'error' ? 'err' : 'dim1';
  return (
    <span class="sqmark" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      <span class={`sq ${cls}`} /><span class="sq dim2" /><span class="sq dim2" /><span class="sq off" />
    </span>
  );
}

/** Pixel-A logo: gradient squares (#4A1D96 -> #9F67FF), optional live sheen. */
export function PixelMark({ size = 48, live = false }: { readonly size?: number; readonly live?: boolean }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '') || 'm';
  const cells: Array<[number, number, number]> = [
    [1,0,.55],[2,0,.9],[3,0,.55],[0,1,.35],[4,1,.8],[0,2,.9],[1,2,1],[2,2,1],[3,2,1],[4,2,.9],
    [0,3,.6],[4,3,1],[0,4,.9],[4,4,.9],[1,5,.5],[2,5,.8],[3,5,.5],
  ];
  return (
    <svg class={`pixel-mark${live ? ' live' : ''}`} width={size} height={size} viewBox="0 0 50 50" aria-hidden="true">
      <defs><linearGradient id={`pg${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#4A1D96" /><stop offset="100%" stopColor="#9F67FF" /></linearGradient></defs>
      {cells.map(([x, y, o], i) => <rect key={i} x={x * 10 + 1} y={y * 10 + 1} width={8} height={8} rx={1.5} fill={`url(#pg${id})`} opacity={o} />)}
    </svg>
  );
}
