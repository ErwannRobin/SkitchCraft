// The start screen of index.html repeats a few things of the app (it runs before any of its code): this checks that they
// still agree. Its script runs here on a small stand-in for the page.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectiveTheme, type ThemePref } from './ui/theme';

const only = (files: Record<string, unknown>): string => {
  const [text] = Object.values(files) as string[];
  return text;
};
const html = only(import.meta.glob('../index.html', { eager: true, query: '?raw', import: 'default' }));
const css = only(import.meta.glob('./styles.css', { eager: true, query: '?raw', import: 'default' }));
const mainSource = only(import.meta.glob('./main.tsx', { eager: true, query: '?raw', import: 'default' }));
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

interface El { id: string; style: { cssText: string }; children: El[]; attributes: Record<string, string>; appendChild(e: El): El; setAttribute(k: string, v: string): void }
const element = (): El => ({
  id: '', style: { cssText: '' }, children: [], attributes: {},
  appendChild(e) { this.children.push(e); return e; },
  setAttribute(k, v) { this.attributes[k] = v; },
});

interface Page { ua?: string; label?: string; search?: string; saved?: Record<string, string>; systemDark?: boolean; seeThrough?: boolean; width?: number }
/** Runs the script on a page; `label`: a desktop window's label (absent: a browser). */
function start({ ua = WINDOWS, label, search = '', saved = {}, systemDark = false, seeThrough, width = 800 }: Page) {
  const root = element();
  const classes = new Set<string>();
  const page = {
    window: { __SC_SEE_THROUGH__: seeThrough, ...(label == null ? {} : { __TAURI_INTERNALS__: { metadata: { currentWindow: { label } } } }) },
    document: {
      documentElement: { dataset: {} as Record<string, string>, classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } } },
      getElementById: () => root, createElement: element,
    },
    location: { search }, navigator: { userAgent: ua }, innerWidth: width,
    localStorage: { getItem: (k: string) => saved[k] ?? null },
    matchMedia: () => ({ matches: systemDark }),
  };
  new Function(...Object.keys(page), scripts[0])(...Object.values(page));
  const all = (e: El): string[] => [e.style.cssText, ...e.children.flatMap(all)];
  return { screen: root.children[0] as El | undefined, classes: [...classes].sort(), theme: page.document.documentElement.dataset.theme, css: root.children.flatMap(all).join('\n') };
}

/** The design tokens of styles.css for a theme. */
function tokens(theme: 'light' | 'dark'): (name: string) => string {
  const read = (selector: string) => [...css.matchAll(new RegExp(`^${selector} \\{([^}]*)\\}`, 'gm'))].map((m) => m[1]).join(';');
  const block = read(':root') + (theme === 'dark' ? `;${read(':root\\[data-theme="dark"\\]')}` : '');
  return (name) => {
    const values = [...block.matchAll(new RegExp(`--${name}:\\s*([^;]+);`, 'g'))].map((m) => m[1].trim());
    if (!values.length) throw new Error(`no --${name} in styles.css`);
    return values[values.length - 1];
  };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('start screen of index.html', () => {
  it('is one script, with no <style> (Tauri would give it a nonce, which turns \'unsafe-inline\' off)', () => {
    expect(scripts).toHaveLength(1);
    expect(html).not.toMatch(/<style[\s>]/);
    // in the page's order: the script needs #root
    expect(html.indexOf('<div id="root">')).toBeLessThan(html.indexOf('<script>'));
  });

  it('shows in workspace windows, hidden from assistive technology and without text', () => {
    for (const label of ['main', 'w1', 'w12']) {
      const { screen } = start({ label });
      expect(screen?.id).toBe('start-screen');
      expect(screen?.attributes['aria-hidden']).toBe('true');
    }
    expect(start({}).screen).toBeDefined();
  });

  it('never shows in recording helpers and pinned pictures, and leaves their page alone', () => {
    const helpers = [...mainSource.matchAll(/'(rec-[a-z-]+)'/g)].map((m) => m[1]);
    expect(helpers).toContain('rec-bar');
    for (const name of [...helpers, 'rec-region-0', 'rec-screen-1', 'pin-1', 'pin-23']) {
      const label = name.endsWith('-') ? `${name}0` : name;
      for (const page of [{ label }, { search: `?window=${label}` }]) {
        const { screen, classes, theme } = start(page);
        expect(screen, label).toBeUndefined();
        expect(classes).toEqual([]);
        expect(theme).toBeUndefined();
      }
    }
  });

  it('follows the theme preference as theme.ts does', () => {
    for (const systemDark of [false, true]) {
      vi.stubGlobal('matchMedia', () => ({ matches: systemDark }));
      for (const pref of [undefined, 'system', 'light', 'dark'] as (ThemePref | undefined)[]) {
        const saved: Record<string, string> = pref ? { 'sc.theme': pref } : {};
        vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null });
        expect(start({ label: 'main', saved, systemDark }).theme).toBe(effectiveTheme());
      }
    }
  });

  it.each(['light', 'dark'] as const)('has the colors and sizes of styles.css (%s)', (theme) => {
    const token = tokens(theme);
    const page = { label: 'main', saved: { 'sc.theme': theme, 'skitch.stickersOpen': 'true' } };
    const windows = start(page).css, opaque = start({ ...page, ua: LINUX }).css, mac = start({ ...page, ua: MAC }).css;
    for (const name of ['window', 'bar-top', 'bar-grad', 'foot-grad', 'sep', 'hi-line', 'strip', 'strip-edge', 'canvas', 'palette']) {
      expect(windows, name).toContain(token(name));
    }
    expect(opaque).toContain(token('tab-strip'));
    const rule = (selector: string, property: string) => {
      const block = css.split('\n').find((l) => l.startsWith(`${selector} {`)) ?? '';
      return new RegExp(`[ ;{]${property}: ([^;]+);`).exec(block)?.[1];
    };
    expect(windows).toContain(`height: ${rule('.titlebar', 'height')}; background: ${token('bar-top')}`);
    expect(windows).toContain(`height: ${rule('.topbar', 'height')}; background: ${token('bar-grad')}`);
    expect(windows).toContain(`height: ${rule('.statusbar', 'height')}; background: ${token('foot-grad')}`);
    expect(windows).toContain(`width: ${rule('.palette', 'width')}; background: ${token('strip')}`);
    expect(windows).toContain(`width: ${rule('.panel-wrap.open', 'width')}; background: ${token('palette')}`);
    expect(windows).toContain(`inset: 0 0 ${token('tab-drop')}`);
    expect(windows).toContain(`border-radius: ${/html\.win-chrome \{ --win-radius: ([^;]+);/.exec(css)?.[1]}`);
    expect(mac).toContain(`border-radius: ${token('win-radius')}`);
  });

  it('gives the page the classes App.tsx gives it, so nothing moves when the app takes over', () => {
    expect(start({ label: 'main' }).classes).toEqual(['overhang', 'win-chrome']);
    expect(start({ label: 'main', ua: MAC }).classes).toEqual(['overhang']);
    expect(start({ label: 'main', ua: LINUX, seeThrough: true }).classes).toEqual(['overhang', 'win-chrome']);
    expect(start({ label: 'main', ua: LINUX, seeThrough: false }).classes).toEqual(['tab-strip', 'win-chrome']);
    expect(start({}).classes).toEqual(['tab-strip', 'web']);
  });

  it('shows the right panel as it was left, else in a wide window only', () => {
    const panel = (page: Page) => start({ label: 'main', ...page }).css.includes('width: 264px');
    expect(panel({ width: 800 })).toBe(false);
    expect(panel({ width: 1000 })).toBe(true);
    expect(panel({ width: 1000, saved: { 'skitch.stickersOpen': 'false' } })).toBe(false);
    expect(panel({ width: 800, saved: { 'skitch.stickersOpen': 'true' } })).toBe(true);
  });
});
