import { describe, expect, it } from 'vitest';
import { ensureStreamIteration } from './streamIteration';

/** A stream with a reader and nothing else, like the web view's ReadableStream. */
function fakeStream() {
  const log: string[] = [];
  class Bare {
    constructor(private items: number[], private failAt = -1) {}
    getReader() {
      let i = 0;
      const { items, failAt } = this;
      return {
        read: async () => { if (i === failAt) throw new Error('broken'); return i < items.length ? { done: false, value: items[i++] } : { done: true }; },
        cancel: async (reason?: unknown) => { log.push(`cancel:${String(reason)}`); },
        releaseLock: () => { log.push('release'); },
      };
    }
  }
  return { Bare, log };
}

describe('ensureStreamIteration', () => {
  it('adds async iteration to a stream that has none, once', async () => {
    const { Bare, log } = fakeStream();
    expect(ensureStreamIteration(Bare)).toBe(true);
    expect(ensureStreamIteration(Bare)).toBe(false);
    const got: number[] = [];
    for await (const v of new Bare([1, 2, 3]) as unknown as AsyncIterable<number>) got.push(v);
    expect(got).toEqual([1, 2, 3]);
    expect(log).toEqual(['release']);
  });
  it('cancels the stream when the loop is left early', async () => {
    const { Bare, log } = fakeStream();
    ensureStreamIteration(Bare);
    for await (const v of new Bare([1, 2, 3]) as unknown as AsyncIterable<number>) { if (v === 2) break; }
    expect(log).toEqual(['cancel:undefined', 'release']);
  });
  it('passes a read error on and frees the reader', async () => {
    const { Bare, log } = fakeStream();
    ensureStreamIteration(Bare);
    const read = async () => { for await (const v of new Bare([1, 2], 1) as unknown as AsyncIterable<number>) void v; };
    await expect(read()).rejects.toThrow('broken');
    expect(log).toEqual(['release']);
  });
  it('leaves a stream that iterates alone', () => {
    expect(ensureStreamIteration(ReadableStream)).toBe(false);
    expect(ensureStreamIteration(undefined)).toBe(false);
  });
});
