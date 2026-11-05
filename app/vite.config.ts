import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // fs.allow: the emoji artwork lives in ../assets (shared with the Rust renderer).
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] }, fs: { allow: ['..'] } },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  // Emoji SVGs stay separate files (fetched when shown) instead of base64-inlined into the main chunk.
  build: { target: ['es2022', 'safari16', 'chrome105'], sourcemap: false, assetsInlineLimit: (file) => (file.endsWith('.svg') ? false : undefined) },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
