import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Annotation } from './types';
import { createBackend } from './backend';

vi.mock('./nativeEmoji', () => ({ pendingNativeEmoji: () => [{ glyph: '1f600', png: [1] }], resetNativeEmoji: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

describe('the entry chunk', () => {
  it('does not take in the browser mock or the emoji list: every window loads it first', () => {
    const [source] = Object.values(import.meta.glob('./backend.ts', { eager: true, query: '?raw', import: 'default' })) as string[];
    const loadedWithIt = [...source.matchAll(/^import (?!type\b)[^;]*? from '([^']+)'/gm)].map((m) => m[1]);
    expect(loadedWithIt).toContain('./cloud');
    expect(loadedWithIt.filter((path) => /backendMock|\/web\/|emoji/i.test(path))).toEqual([]);
  });
});

describe('the desktop backend', () => {
  it("sends the system's emoji before the picture that has them is written", async () => {
    const calls: string[] = [];
    vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke: async (cmd: string) => { calls.push(cmd); }, convertFileSrc: () => 'sc://localhost/' } });
    const backend = await createBackend();
    expect(backend.isMock).toBe(false);
    await backend.copyFlattened(1, []);
    expect(calls).toEqual(['copy_flattened']);
    await backend.copyFlattened(1, [{ kind: 'emoji', glyph: '1f600' } as Annotation]);
    expect(calls).toEqual(['copy_flattened', 'register_native_emoji', 'copy_flattened']);
  });
});
