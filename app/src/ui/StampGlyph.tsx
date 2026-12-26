// The sign in a stamp's disc, small (options bar, stamp preview): its icon (lib/stampIcons.ts) when it has one, else
// its built-in symbol. Same rule as on the picture: nothing while the icons load, the symbol for an unknown icon.
import type { StampSymbol } from '../lib/types';
import { stampIconDrawing, useStampIcons } from '../lib/stampIcons';
import { GlyphIcon } from './icons';
import { STAMP_GLYPH } from './toolGlyphs';

export function StampGlyph({ symbol, icon, size }: { symbol: StampSymbol; icon?: string | null; size: number }) {
  const { state, icons } = useStampIcons(!!icon);
  const drawing = stampIconDrawing(icon || null, state, icons);
  return <GlyphIcon g={drawing === 'symbol' ? STAMP_GLYPH[symbol] : drawing === 'wait' ? [] : drawing.map((d) => ({ d }))} size={size} />;
}
