#!/usr/bin/env node
// Sinh biểu tượng app Windows + bộ biểu tượng ghép huy hiệu "bản cũ" (APP_INTEGRITY.md mục 2.6, P8 M5).
//
//   (cd site && npm ci)                                   # một lần: dùng sharp của website (cùng bản ghim)
//   node apps/tmylink/tool/tao-bieu-tuong.mjs             # chạy ở gốc repo; kết quả commit vào repo
//
// Nguồn: site/public/brand/tmylink-mark.svg (dấu TẠM tới khi chủ dự án duyệt logo riêng - BRAND_ASSETS.md mục 15) đặt trên
// ô nền sáng bo góc. Đầu ra:
//   apps/tmylink/assets/icon/tmylink-icon-1024.png          ảnh gốc 1024 px (đầu vào của ghep-huy-hieu.mjs)
//   apps/tmylink/windows/runner/resources/app_icon.ico      .ico nhiều lớp 16/20/24/32/48/64/128/256 (BRAND_ASSETS mục 6)
//   apps/tmylink/windows/runner/resources/update-badge/     biểu tượng đã ghép huy hiệu (+ -hc) và overlay thanh tác vụ
//                                                         chép nguyên từ bộ chung .standards/templates/update-badge/ico/
//   packaging/windows/msix/Assets/*.png                     ảnh tile của gói MSIX (Square44/71/150/310, Wide310x150, StoreLogo)
// Tái lập được: cùng đầu vào ⇒ cùng byte.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const goc = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const site = join(goc, 'site');
const sharp = createRequire(join(site, 'package.json'))('sharp');
const app = join(goc, 'apps/tmylink');
const res = join(app, 'windows/runner/resources');
const ra = join(res, 'update-badge');
const bo = join(goc, '.standards/templates/update-badge');

// Ô nền sáng bo góc (bán kính 22 %), viền mảnh để tách nền sáng của thanh tác vụ; dấu chiếm 72 % cạnh.
const mark = readFileSync(join(site, 'public/brand/tmylink-mark.svg'), 'utf8')
  .replace(/^<svg[^>]*>/, '')
  .replace(/<\/svg>\s*$/, '')
  .replace(/<title>.*?<\/title>/, '');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<rect x="16" y="16" width="992" height="992" rx="224" fill="#F8FAFC" stroke="#786740" stroke-opacity="0.35" stroke-width="12"/>
<g transform="translate(143.36 143.36) scale(15.36)" fill="none" stroke="#786740" stroke-width="3" stroke-linecap="round">${mark}</g>
</svg>`;

mkdirSync(join(app, 'assets/icon'), { recursive: true });
const png1024 = join(app, 'assets/icon/tmylink-icon-1024.png');
writeFileSync(png1024, await sharp(Buffer.from(svg), { density: 72 }).png({ compressionLevel: 9 }).toBuffer());

// .ico nhiều lớp, ảnh PNG nhúng (Windows Vista+).
const CO = [16, 20, 24, 32, 48, 64, 128, 256];
const anh = [];
for (const n of CO) {
  anh.push([n, await sharp(Buffer.from(svg), { density: (72 * n) / 1024 }).resize(n, n).png({ compressionLevel: 9 }).toBuffer()]);
}
const dau = Buffer.alloc(6 + 16 * anh.length);
dau.writeUInt16LE(1, 2);
dau.writeUInt16LE(anh.length, 4);
let off = dau.length;
anh.forEach(([n, b], i) => {
  const p = 6 + 16 * i;
  dau.writeUInt8(n >= 256 ? 0 : n, p);
  dau.writeUInt8(n >= 256 ? 0 : n, p + 1);
  dau.writeUInt16LE(1, p + 4);
  dau.writeUInt16LE(32, p + 6);
  dau.writeUInt32LE(b.length, p + 8);
  dau.writeUInt32LE(off, p + 12);
  off += b.length;
});
writeFileSync(join(res, 'app_icon.ico'), Buffer.concat([dau, ...anh.map(([, b]) => b)]));

// Ảnh tile gói MSIX (packaging/windows/msix/Assets, P8 M6): vuông = cả biểu tượng; rộng 310x150 = biểu tượng 150 px giữa nền trong.
const msix = join(goc, 'packaging/windows/msix/Assets');
rmSync(msix, { recursive: true, force: true });
mkdirSync(msix, { recursive: true });
const vuong = { Square44x44Logo: 44, Square71x71Logo: 71, Square150x150Logo: 150, Square310x310Logo: 310, StoreLogo: 50 };
for (const [ten, n] of Object.entries(vuong)) {
  const b = await sharp(Buffer.from(svg), { density: (72 * n) / 1024 }).resize(n, n).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(join(msix, `${ten}.png`), b);
}
const giua = await sharp(Buffer.from(svg), { density: (72 * 150) / 1024 }).resize(150, 150).png().toBuffer();
writeFileSync(
  join(msix, 'Wide310x150Logo.png'),
  await sharp({ create: { width: 310, height: 150, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: giua, left: 80, top: 0 }])
    .png({ compressionLevel: 9 })
    .toBuffer(),
);

// Ghép huy hiệu bằng công cụ chung (KHÔNG tự vẽ huy hiệu - README bộ huy hiệu).
rmSync(ra, { recursive: true, force: true });
mkdirSync(ra, { recursive: true });
execFileSync(process.execPath, [join(bo, 'ghep-huy-hieu.mjs'), '--icon', png1024, '--ra', ra, '--ten', 'tmylink', '--hc'], {
  cwd: site,
  stdio: 'inherit',
});
// Overlay thanh tác vụ: dùng nguyên .ico của bộ chung.
for (const f of readdirSync(join(bo, 'ico'))) copyFileSync(join(bo, 'ico', f), join(ra, f));
console.log('[bieu-tuong] xong');
