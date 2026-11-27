/** `define` entries for vite.config.ts: `__BUILD_DATE__` (ISO) and `__BUILD_COMMIT__` (short hash), as JSON. */
export function buildInfo(now?: Date): { __BUILD_DATE__: string; __BUILD_COMMIT__: string };
