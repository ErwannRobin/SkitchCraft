// SkitchCraft Cloud is in the code, but only a build made with SKITCHCRAFT_CLOUD=1 offers it (vite.config.ts
// `define`; the Rust side reads the same variable: src-tauri/src/cloud_switch.rs). Off, no menu item, command,
// shortcut, setting or link leads to it.

declare const __CLOUD__: boolean;

/** Whether this build offers SkitchCraft Cloud. */
export const CLOUD_ENABLED: boolean = __CLOUD__;
