// Ngân sách tốc độ (tsumind-standards LANGUAGE_SELECTION.md 5.1, PRODUCT_POLICY 5.1 điểm 5): mọi trang trong dist/, giả
// lập "4G chậm, máy tầm trung" như Lighthouse di động (RTT 150 ms, tải xuống 1,6 Mbit/s, tải lên 750 kbit/s, CPU chậm 4 lần),
// bộ nhớ đệm trống:
//   - LCP <= 2,5 giây (largest-contentful-paint)
//   - JS tải ban đầu (gzip) <= 170 KB: tổng mọi script tải tới lúc "load", nén gzip mức 9 tại đây (máy chủ thử không nén;
//     Cloudflare nén Brotli nên số thật còn nhỏ hơn)
//   - CLS <= 0,1 (layout-shift không do thao tác người dùng)
// Chạy sau `npm run build`: `npm run check:perf` (CI: website.yml). Cần Chromium của Playwright.
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { danhSachTrang, moMayChu } from './may-chu-tinh.mjs';

const NGAN_SACH = { lcpMs: 2500, jsGzipKb: 170, cls: 0.1 };
const MANG = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const CPU = 4;

const { base, dong } = await moMayChu();
const browser = await chromium.launch();
const list = danhSachTrang();
let loi = 0;
const bang = [];

for (const path of list) {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
  await context.addInitScript(() => {
    // Gom LCP + CLS từ trước khi trang vẽ khung đầu (buffered không đủ với layout-shift ở một số bản Chromium)
    const w = /** @type {any} */ (window);
    w.__perf = { lcp: 0, cls: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.lcp = Math.max(w.__perf.lcp, e.startTime); })
      .observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of /** @type {any[]} */ (l.getEntries())) if (!e.hadRecentInput) w.__perf.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', MANG);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

  const scripts = [];
  page.on('response', (r) => { if (r.request().resourceType() === 'script') scripts.push(r.body().catch(() => Buffer.alloc(0))); });
  await page.goto(base + path, { waitUntil: 'load', timeout: 60_000 });
  // Sau "load" mọi tài nguyên không lười đã về; chờ thêm 1 giây cho khung vẽ cuối rồi đọc (networkidle không dùng được:
  // ảnh loading="lazy" dưới màn đầu tải tiếp rất lâu ở mạng giả lập chậm)
  await page.waitForTimeout(1000);
  const { lcp, cls } = await page.evaluate(() => /** @type {any} */ (window).__perf);
  const jsKb = (await Promise.all(scripts)).reduce((t, b) => t + gzipSync(b, { level: 9 }).length, 0) / 1024;

  const vuot = [];
  if (!(lcp > 0)) vuot.push('không đo được LCP');
  else if (lcp > NGAN_SACH.lcpMs) vuot.push(`LCP ${Math.round(lcp)} ms > ${NGAN_SACH.lcpMs}`);
  if (jsKb > NGAN_SACH.jsGzipKb) vuot.push(`JS ${jsKb.toFixed(1)} KB > ${NGAN_SACH.jsGzipKb}`);
  if (cls > NGAN_SACH.cls) vuot.push(`CLS ${cls.toFixed(3)} > ${NGAN_SACH.cls}`);
  for (const v of vuot) { loi++; console.error(`[perf] LỖI ${path}: ${v}`); }
  bang.push(`${path.padEnd(24)} LCP ${String(Math.round(lcp)).padStart(5)} ms · JS ${jsKb.toFixed(1).padStart(5)} KB gzip · CLS ${cls.toFixed(3)}`);
  await context.close();
}
await browser.close();
dong();
for (const d of bang) console.log(`[perf] ${d}`);
console.log(`[perf] ${list.length} trang, ngân sách LCP <= ${NGAN_SACH.lcpMs} ms, JS <= ${NGAN_SACH.jsGzipKb} KB gzip, CLS <= ${NGAN_SACH.cls}: ${loi} lỗi`);
process.exit(loi ? 1 : 0);
