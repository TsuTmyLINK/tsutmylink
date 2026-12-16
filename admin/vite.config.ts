import { defineConfig } from 'vite';

// SPA tĩnh: không tài nguyên bên thứ ba, không inline (CSP script-src 'self').
export default defineConfig({
  root: 'web',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2023', sourcemap: false, modulePreload: { polyfill: false } },
});
