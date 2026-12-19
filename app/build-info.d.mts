/** `define` entries for vite.config.ts: `__BUILD_DATE__` (ISO) and `__BUILD_COMMIT__` (short hash), as JSON. */
export function buildInfo(now?: Date): { __BUILD_DATE__: string; __BUILD_COMMIT__: string };
/** `define` entry for vite.config.ts: `__CLOUD__`, true only when `SKITCHCRAFT_CLOUD=1`, as JSON. */
export function cloudSwitch(env?: Record<string, string | undefined>): { __CLOUD__: string };
