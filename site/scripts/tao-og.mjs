// Sinh public/og-image.png (1200x630, BRAND_ASSETS mục 12): tên + một câu + ảnh app thật (dữ liệu giả). Chạy tay khi đổi
// nội dung: `node scripts/tao-og.mjs` (cần Chromium của Playwright). Kết quả commit.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const goc = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = pathToFileURL(join(goc, 'public')).href;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Inter; font-weight: 700; src: url('${pub}/fonts/inter-700-vietnamese.woff2'); unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB; }
@font-face { font-family: Inter; font-weight: 700; src: url('${pub}/fonts/inter-700-latin.woff2'); }
@font-face { font-family: Inter; font-weight: 400; src: url('${pub}/fonts/inter-400-vietnamese.woff2'); unicode-range: U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB; }
@font-face { font-family: Inter; font-weight: 400; src: url('${pub}/fonts/inter-400-latin.woff2'); }
html, body { margin: 0; width: 1200px; height: 630px; background: #0A0A0A; color: #EDEDED; font-family: Inter; overflow: hidden; }
.chu { position: absolute; left: 72px; top: 92px; width: 520px; }
.dau { display: flex; align-items: center; gap: 16px; font-weight: 700; font-size: 34px; }
.dau img { width: 56px; height: 56px; background: #F8FAFC; border-radius: 14px; padding: 6px; box-sizing: border-box; }
h1 { font-size: 50px; line-height: 1.12; letter-spacing: -1.5px; margin: 44px 0 22px; }
p { font-size: 23px; line-height: 1.45; color: #B4B4B4; margin: 0; }
.mien { position: absolute; left: 72px; bottom: 60px; font-size: 22px; color: #C4B491; }
.anh { position: absolute; left: 640px; top: 86px; width: 860px; border-radius: 14px; border: 1px solid #2C323C; box-shadow: 0 30px 80px rgba(0,0,0,.6); }
</style></head><body>
<div class="chu"><div class="dau"><img src="${pub}/brand/tmylink-mark.svg" alt="">Tsu Tmy LINK</div>
<h1>Mọi hệ thống, văn bản và hạn xử lý trên một bàn làm việc.</h1>
<p>Miễn phí cho cán bộ xã, phường. Dữ liệu chỉ nằm trên thiết bị của bạn.</p></div>
<img class="anh" src="${pub}/anh/vi/tong-quan-dark-1366.webp" alt="">
<div class="mien">tmylink.tsumind.com</div>
</body></html>`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
// setContent chạy ở about:blank nên không nạp được tệp file:// - ghi HTML ra thư mục tạm rồi mở bằng file://
const tam = mkdtempSync(join(tmpdir(), 'og-'));
writeFileSync(join(tam, 'og.html'), html);
await page.goto(pathToFileURL(join(tam, 'og.html')).href, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
writeFileSync(join(goc, 'public/og-image.png'), await page.screenshot({ type: 'png' }));
await browser.close();
rmSync(tam, { recursive: true, force: true });
console.log('[og] public/og-image.png');
