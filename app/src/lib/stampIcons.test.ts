import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import data from '../../../assets/icons/fluent-filled-24.json';
import { AnnotationItem } from '../annotate/AnnotationItem';
import { stampIconTransform, STAMP_ICON_BOX } from '../annotate/geometry';
import { buildSidecar } from './cloud';
import { iconLabel, iconOf, loadStampIcons, searchStampIcons, stampIconDrawing, stampIconSet, stampIconsSettled, stampIconsState } from './stampIcons';
import type { Annotation } from './types';

type Stamp = Extract<Annotation, { kind: 'stamp' }>;
const stamp = (extra: Partial<Stamp> = {}): Stamp => ({
  kind: 'stamp', id: 's', position: { x: 100, y: 100 }, symbol: 'check', color: { r: 10, g: 132, b: 255, a: 255 }, radius: 50, label: null, ...extra,
});
const draw = (a: Annotation) => renderToStaticMarkup(createElement('svg', null, createElement(AnnotationItem, { a, scale: 1, filters: false, doc: null, fetchRef: { current: null } as never })));

describe('the bundled icon file', () => {
  const rows = data.icons as string[][];
  it('names its source and holds the whole set', () => {
    expect(data.source).toBe('https://github.com/microsoft/fluentui-system-icons');
    expect(data.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(rows.length).toBeGreaterThan(2500);
  });
  it('has rows the two renderers can read', () => {
    const ids = rows.map((r) => r[0]);
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
    // what crates/sc-annotate/src/icons.rs parses: absolute M L H V C Z, plain decimals, parts separated by |
    const part = /^(?:M[\d. -]+(?:[LHVC][\d. -]+)*Z?)+$/;
    for (const [id, name, keywords, path] of rows) {
      expect(id, id).toMatch(/^[a-z0-9_]+$/);
      expect(name.trim(), id).not.toBe('');
      expect(keywords, id).toMatch(/^[a-z0-9 ]*$/);
      for (const p of path.split('|')) expect(part.test(p), `${id}: ${p.slice(0, 40)}`).toBe(true);
    }
  });
  it('leaves out right-to-left variants and keeps the left-to-right ones', () => {
    const ids = new Set(rows.map((r) => r[0]));
    expect([...ids].some((id) => id.split('_').includes('rtl'))).toBe(false);
    expect(ids.has('text_bullet_list_ltr')).toBe(true);
    expect(ids.has('rocket') && ids.has('add_circle') && ids.has('chat_off')).toBe(true);
  });
});

describe('stampIconSet', () => {
  it('keeps well-formed rows only and splits the parts', () => {
    const set = stampIconSet([['a_b', 'A B', 'x y', 'M0 0H1|M2 2H3'], ['bad'], null, ['c', '', '', 'M0 0H1'], [1, 2, 3, 4], ['', 'n', '', 'M0 0'], ['d', 'D', '', '']]);
    expect(set.list.map((i) => i.id)).toEqual(['a_b', 'c']);
    expect(set.byId.get('a_b')?.parts).toEqual(['M0 0H1', 'M2 2H3']);
    expect(set.byId.get('c')?.name).toBe('c');
    expect(stampIconSet('nope').list).toEqual([]);
  });
});

describe('searchStampIcons', () => {
  const set = stampIconSet(data.icons);
  const ids = (q: string) => searchStampIcons(set, q).map((i) => i.id);
  it('gives every icon for an empty query, in file order', () => {
    expect(ids('  ')).toEqual((data.icons as string[][]).map((r) => r[0]));
  });
  it('matches names, best first', () => {
    const found = ids('rocket');
    expect(found[0]).toBe('rocket');
    expect(found.length).toBeLessThan(10);
    expect(ids('arrow circle down')[0]).toBe('arrow_circle_down');
    expect(ids('Arrow_Circle')).toContain('arrow_circle_up');
  });
  it('matches upstream keywords and word starts', () => {
    expect(ids('favorite')).toContain('star');
    expect(ids('check')).toContain('checkmark_circle');
    expect(ids('rock').includes('rocket')).toBe(true);
  });
  it('needs every word, and finds nothing for nonsense', () => {
    expect(ids('rocket zzzz')).toEqual([]);
    expect(ids('zzzzqqq')).toEqual([]);
    // names and keywords are English: a word of another language finds nothing
    expect(ids('Rakete')).toEqual([]);
  });
});

describe('a stamp with an icon', () => {
  it('reads the icon name from untrusted annotations', () => {
    expect(iconOf(stamp())).toBeNull();
    expect(iconOf(stamp({ icon: '' }))).toBeNull();
    expect(iconOf(stamp({ icon: 'rocket' }))).toBe('rocket');
    expect(iconOf({ ...stamp(), icon: 5 } as unknown as Stamp)).toBeNull();
    expect(iconOf({ ...stamp(), icon: ['rocket'] } as unknown as Stamp)).toBeNull();
  });
  it('draws nothing in the disc while the icons load, then the icon; the symbol when there is no such icon', async () => {
    const set = stampIconSet([['rocket', 'Rocket', '', 'M1 1H2']]);
    expect(stampIconDrawing(null, 'idle', null)).toBe('symbol');
    expect(stampIconDrawing('rocket', 'idle', null)).toBe('wait');
    expect(stampIconDrawing('rocket', 'loading', null)).toBe('wait');
    expect(stampIconDrawing('rocket', 'failed', null)).toBe('symbol');
    expect(stampIconDrawing('rocket', 'ready', set)).toEqual(['M1 1H2']);
    expect(stampIconDrawing('gone_upstream', 'ready', set)).toBe('symbol');
    expect(stampIconDrawing('__proto__', 'ready', set)).toBe('symbol');
  });
  it('is drawn by the annotation layer in the icon box, with the symbol as fallback', async () => {
    const plain = draw(stamp());
    expect(plain).toContain('<polyline'); // the check mark
    // not loaded yet: the disc alone, no symbol flashing
    expect(stampIconsState()).toBe('idle');
    const waiting = draw(stamp({ icon: 'rocket' }));
    expect(waiting).toContain('<circle');
    expect(waiting).not.toContain('<polyline');
    expect(waiting).not.toContain('<path');
    // the disc says what it shows, for the web export, which copies the layer: nothing on a stamp without an icon
    expect(plain).not.toContain('data-stamp-icon');
    expect(waiting).toContain('data-stamp-icon="wait"');
    const set = await loadStampIcons();
    await stampIconsSettled();
    expect(stampIconsState()).toBe('ready');
    const rocket = draw(stamp({ icon: 'rocket' }));
    expect(rocket).toContain('data-stamp-icon="loaded"');
    expect(rocket).not.toContain('<polyline');
    expect(rocket).toContain(`<g transform="${stampIconTransform({ x: 100, y: 100 }, 50)}" fill="#fff"><path d="${set!.byId.get('rocket')!.parts[0]}"`);
    // every part of an icon made of several
    expect(draw(stamp({ icon: 'chat_off' })).match(/<path /g)).toHaveLength(set!.byId.get('chat_off')!.parts.length);
    expect(set!.byId.get('chat_off')!.parts.length).toBeGreaterThan(1);
    // an icon this build does not have, or a field that is not a name: the built-in symbol
    // (drawn like a stamp without an icon, apart from the mark: the icons are loaded, this is what the stamp shows for good)
    expect(draw(stamp({ icon: 'no_such_icon' })).replace(' data-stamp-icon="loaded"', '')).toBe(plain);
    expect(draw({ ...stamp(), icon: 7 } as unknown as Stamp)).toBe(plain);
  });
  it('maps the 24 px grid to a square of 1.2 radius centered on the disc', () => {
    expect(STAMP_ICON_BOX).toBe(1.2);
    expect(stampIconTransform({ x: 100, y: 100 }, 50)).toBe('translate(70 70) scale(2.5)');
  });
  it('is named after its icon in the cloud sidecar when it has no text', () => {
    const s = (a: Stamp) => buildSidecar([a], null, 200, 200).annotations[0].label;
    expect(s(stamp())).toBe('check');
    expect(s(stamp({ icon: 'arrow_circle_down' }))).toBe('arrow circle down');
    expect(s(stamp({ icon: 'rocket', label: 'Launch' }))).toBe('Launch');
    expect(iconLabel('text_bullet_list_ltr')).toBe('text bullet list ltr');
  });
});
