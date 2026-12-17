import { defineConfig } from 'vite';

// SPA tĩnh: không tài nguyên bên thứ ba, không inline (CSP script-src 'self'); ảnh/font luôn thành tệp, không `data:`.
export default defineConfig({
  root: 'web',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2023', sourcemap: false, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
});
