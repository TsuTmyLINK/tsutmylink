// Kiểm bố cục responsive 320 → 3840 px (PLAN P10): mọi trang trong dist/, mỗi khổ, cả Sáng lẫn Tối - không cuộn ngang
// (scrollWidth > innerWidth), không phần tử nào tràn ra ngoài khung nhìn, ảnh nào cũng tải được.
// Đặt BO_CUC_ANH=<thư mục> để lưu ảnh chụp toàn trang (xem bằng mắt). Chạy sau `npm run build`.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { danhSachTrang, moMayChu } from './may-chu-tinh.mjs';

const KHO = (process.env.BO_CUC_KHO ?? '320,360,768,1024,1366,1920,2560,3840').split(',').map(Number);
const anhDir = process.env.BO_CUC_ANH;
const { base, dong } = await moMayChu();
const browser = await chromium.launch();
let loi = 0;
const list = danhSachTrang();
for (const cheDo of ['light', 'dark']) {
  for (const w of KHO) {
    const context = await browser.newContext({ viewport: { width: w, height: Math.round(Math.min(w * 0.62, 2160)) || 640 }, reducedMotion: 'reduce' });
    await context.addInitScript((c) => { try { localStorage.setItem('tsumind-theme', c); } catch { /* bỏ qua */ } }, cheDo);
    for (const path of list) {
      const page = await context.newPage();
      await page.goto(base + path, { waitUntil: 'load' });
      // Ảnh lazy: cuộn hết trang để mọi ảnh tải rồi mới đo
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight && y < 60000; y += innerHeight) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)); }
        scrollTo(0, 0);
        const cho = Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); }))));
        await Promise.race([cho, new Promise((r) => setTimeout(r, 5000))]);
      });
      const kq = await page.evaluate(() => {
        const tran = [];
        const W = document.documentElement.clientWidth;
        for (const el of document.querySelectorAll('body *')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || getComputedStyle(el).position === 'fixed') continue;
          if (el.closest('.menu, pre, .bang, .bo-qua, .an-di')) continue;   // vùng tự cuộn ngang có chủ đích; liên kết bỏ qua ẩn ngoài màn có chủ đích
          if (r.right > W + 1 || r.left < -1) tran.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${Math.round(r.left)}..${Math.round(r.right)})`);
        }
        const hong = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src);
        return { cuon: document.documentElement.scrollWidth - W, tran: tran.slice(0, 4), hong };
      });
      const nhan = `${cheDo} ${w}px ${path}`;
      if (kq.cuon > 0) { loi++; console.error(`[bo-cuc] LỖI ${nhan}: cuộn ngang ${kq.cuon}px`); }
      if (kq.tran.length) { loi++; console.error(`[bo-cuc] LỖI ${nhan}: tràn khung: ${kq.tran.join(', ')}`); }
      if (kq.hong.length) { loi++; console.error(`[bo-cuc] LỖI ${nhan}: ảnh hỏng: ${kq.hong.join(', ')}`); }
      if (anhDir && (path === '/' || path === '/en/' || w === 360)) {
        mkdirSync(anhDir, { recursive: true });
        await page.screenshot({ path: join(anhDir, `${cheDo}-${w}${path.replace(/\//g, '_')}.png`), fullPage: true });
      }
      await page.close();
    }
    await context.close();
  }
}
await browser.close();
dong();
console.log(`[bo-cuc] ${list.length} trang x ${KHO.length} khổ x 2 chế độ màu: ${loi} lỗi`);
process.exit(loi ? 1 : 0);
