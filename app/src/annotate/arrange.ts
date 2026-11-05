import type { Annotation } from '../lib/types';
import type { ArrangeWhere } from './toolState';

/** Reorders the z-stack (index 0 = bottom) for the annotations in `ids`, keeping their relative order. */
export function arrangeList(list: Annotation[], ids: ReadonlySet<string>, where: ArrangeWhere): Annotation[] {
  const sel = (a: Annotation) => ids.has(a.id);
  if (where === 'front') return [...list.filter((a) => !sel(a)), ...list.filter(sel)];
  if (where === 'back') return [...list.filter(sel), ...list.filter((a) => !sel(a))];
  const out = [...list];
  if (where === 'forward') {
    for (let i = out.length - 2; i >= 0; i--) if (sel(out[i]) && !sel(out[i + 1])) [out[i], out[i + 1]] = [out[i + 1], out[i]];
  } else {
    for (let i = 1; i < out.length; i++) if (sel(out[i]) && !sel(out[i - 1])) [out[i], out[i - 1]] = [out[i - 1], out[i]];
  }
  return out;
}
