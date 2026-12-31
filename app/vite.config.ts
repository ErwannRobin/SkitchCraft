import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildInfo, cloudSwitch } from './build-info.mjs';

/** The built page's stylesheet goes to the end of <body>: in <head> it would hold back the first paint, so the start screen
 * of index.html too. The app's modules still wait for it, as for any stylesheet before them. */
const stylesAfterStartScreen: Plugin = {
  name: 'styles-after-start-screen',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const links = html.match(/[ \t]*<link rel="stylesheet"[^>]*>\n?/g) ?? [];
      const rest = links.reduce((page, link) => page.replace(link, ''), html);
      return rest.replace(/[ \t]*<\/body>/, (end) => links.map((l) => `${l.trimEnd()}\n`).join('') + end);
    },
  },
};

export default defineConfig({
  plugins: [react(), stylesAfterStartScreen],
  // __BUILD_DATE__ and __BUILD_COMMIT__, shown in About (src/lib/buildInfo.ts); __CLOUD__ (src/lib/cloudSwitch.ts)
  define: { ...buildInfo(), ...cloudSwitch() },
  clearScreen: false,
  // fs.allow: the emoji artwork lives in ../assets (shared with the Rust renderer).
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] }, fs: { allow: ['..'] } },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  // Emoji SVGs stay separate files (fetched when shown) instead of base64-inlined into the main chunk.
  // One stylesheet for all windows: those of lazy chunks would be added to <head>, before the page's own at the end of
  // <body>, and lose to it where they must win.
  build: { cssCodeSplit: false, target: ['es2022', 'safari16', 'chrome105'], sourcemap: false, assetsInlineLimit: (file) => (file.endsWith('.svg') ? false : undefined) },
  // css: Vitest empties every stylesheet it is not told to keep; startScreen.test.ts reads the text of this one
  test: { environment: 'node', include: ['src/**/*.test.ts'], css: { include: [/\/styles\.css\?raw$/] } },
});
