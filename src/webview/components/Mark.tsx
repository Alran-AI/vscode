import { PixelMark } from './icons';

/** Alran's mark: a pixel-A in a violet gradient (#4A1D96 -> #9F67FF). `live` adds the sheen sweep. */
export function AlranMark({ size = 48, live = false }: { readonly size?: number; readonly live?: boolean }) {
  return <PixelMark size={size} live={live} />;
}
