// `for await (const chunk of stream)` on a ReadableStream. pdf.js reads a page's text that way (`getTextContent`), and
// the system web view on macOS (WKWebView, Safari up to 26.x) does not have it: every text read threw, so PDF pages had
// no text layer at all in the app while they did in other engines. Installed before pdf.js is used.

interface Reader<T> { read(): Promise<{ done: boolean; value?: T }>; cancel(reason?: unknown): Promise<void>; releaseLock(): void }
interface StreamLike<T> { getReader(): Reader<T> }

/** The async iterator of a stream, as the Streams standard defines it (`preventCancel`: leaving early keeps the stream open). */
function values<T>(this: StreamLike<T>, { preventCancel = false }: { preventCancel?: boolean } = {}): AsyncIterableIterator<T> {
  const reader = this.getReader();
  let done = false;
  return {
    async next(): Promise<IteratorResult<T>> {
      if (done) return { done: true, value: undefined };
      try {
        const r = await reader.read();
        if (r.done) { done = true; reader.releaseLock(); return { done: true, value: undefined }; }
        return { done: false, value: r.value as T };
      } catch (e) { done = true; reader.releaseLock(); throw e; }
    },
    async return(value?: unknown): Promise<IteratorResult<T>> {
      if (!done) {
        done = true;
        const cancelled = preventCancel ? null : reader.cancel(value);
        reader.releaseLock();
        await cancelled;
      }
      return { done: true, value: value as undefined };
    },
    [Symbol.asyncIterator]() { return this; },
  };
}

/** Gives `stream` (the ReadableStream class) async iteration when it has none. True when it was added. */
export function ensureStreamIteration(stream: { prototype: object } | undefined = (globalThis as { ReadableStream?: { prototype: object } }).ReadableStream): boolean {
  const proto = stream?.prototype as Record<string | symbol, unknown> | undefined;
  if (!proto || typeof proto[Symbol.asyncIterator] === 'function') return false;
  Object.defineProperty(proto, 'values', { value: values, writable: true, configurable: true });
  Object.defineProperty(proto, Symbol.asyncIterator, { value: values, writable: true, configurable: true });
  return true;
}
