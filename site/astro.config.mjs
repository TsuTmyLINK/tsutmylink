import { defineConfig } from 'astro/config';
import { SITE } from './src/lib/ten-mien.mjs';

// Trang tĩnh; JavaScript phía trình duyệt chỉ có public/theme.js. CSS tách tệp để CSP style-src 'self' cho qua.
export default defineConfig({
  site: SITE,
  trailingSlash: 'always',
  compressHTML: true,
  build: { format: 'directory', inlineStylesheets: 'never' },
  vite: {
    server: { fs: { allow: ['..'] } },
    build: { assetsInlineLimit: 0 },
  },
});
