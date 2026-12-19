/** `define` entries for vite.config.ts: `__BUILD_DATE__` (ISO) and `__BUILD_COMMIT__` (short hash), as JSON. */
export function buildInfo(now?: Date): { __BUILD_DATE__: string; __BUILD_COMMIT__: string };
/** Whether a build offers SkitchCraft Cloud when `SKITCHCRAFT_CLOUD` is neither 1 nor 0. */
export const CLOUD_DEFAULT: boolean;
/** `define` entry for vite.config.ts: `__CLOUD__` (`SKITCHCRAFT_CLOUD` 1: true, 0: false, else the default), as JSON. */
export function cloudSwitch(env?: Record<string, string | undefined>, fallback?: boolean): { __CLOUD__: string };
