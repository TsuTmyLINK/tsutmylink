#!/usr/bin/env node
/**
 * Dây chuyền nhận diện Tsu Tmy LINK (BRAND_ASSETS mục 15, Phase BR-0001) - MỘT lệnh sinh mọi logo / icon / favicon của
 * website và app từ MỘT ảnh gốc `assets/brand/source/logo-tsutmylink.png`. Đổi logo = thay ảnh gốc + sửa `brand.json` + chạy lại.
 *
 *   (cd site && npm ci)                          # một lần: dùng sharp đã ghim của website
 *   node site/scripts/brand-assets.mjs           # sinh lại, ghi tệp (chạy ở bất kỳ đâu)
 *   node site/scripts/brand-assets.mjs --check   # CI: báo lỗi nếu tệp đã commit lệch ảnh gốc / công cụ
 *
 * Hai bản dựng từ ảnh gốc:
 *   - Ô (`tile`): ô xanh đen bo góc vẽ sẵn - xoá nền trắng NỐI LIỀN mép (flood fill), giữ nguyên ô. Dùng cho icon ứng dụng
 *     của hệ điều hành (.ico Windows, MSIX, Android, PWA) - các nơi quy ước nền tảng cần ô nền đặc.
 *   - Dấu (`mark`): dải lụa xanh + vàng kim trong ô, nền TRONG SUỐT - khoá màu theo khoảng cách tới nền ô (nền chuyển sắc dọc),
 *     alpha mềm, khử pha trộn với nền để biên không viền tối. Dùng cho giao diện (header, favicon) - mục 15.4.
 *
 * Logo là logo MINH HOẠ (chuyển sắc, bóng khối): vector hoá bằng vtracer mất chuyển sắc, viền tối quanh nét vàng, SVG 85 KB
 * sau SVGO ⇒ dùng raster nền trong suốt theo ngoại lệ mục 15.4; bằng chứng ở `assets/brand/README.md`.
 *
 * Đầu ra:
 *   site/public/brand/tmylink-mark-{32,64,128}.{png,webp,avif}   dấu cho <picture> (header, ảnh OG)
 *   apps/tmylink/assets/brand/{,2.0x/,3.0x/}tmylink-mark.png      dấu ở thanh bên app (28 dp)
 *   site/public/favicon.ico (7 lớp 16-256), favicon-{16,32,96}x.png  dấu nền trong suốt
 *   site/public/android-chrome-{192,512}x.png                     ô (PWA "any")
 *   site/public/android-chrome-maskable-{192,512}x.png            dấu trên nền đặc tràn viền, vùng an toàn 80 %
 *   site/public/apple-touch-icon.png                              dấu trên nền đặc 180 px (iOS tự bo góc)
 *   apps/tmylink/assets/icon/tmylink-icon-1024.png                ô 1024 px (đầu vào ghep-huy-hieu.mjs)
 *   apps/tmylink/windows/runner/resources/app_icon.ico            .ico 8 lớp 16-256 (Runner.rc, NSIS)
 *   apps/tmylink/windows/runner/resources/update-badge/           ô đã ghép huy hiệu "bản cũ" (+ -hc) + overlay của bộ chung
 *   packaging/windows/msix/Assets/*.png                           tile gói MSIX
 *   apps/tmylink/android/app/src/main/res/mipmap-*dpi/ic_launcher.png   launcher Android (bản thường; adaptive làm ở P9)
 * Ảnh OG (site/public/og-image.png) chụp bằng Playwright ở `site/scripts/tao-og.mjs` (dùng dấu 128 px ở trên).
 * Tái lập được: cùng ảnh gốc + cùng sharp (ghim trong site/package-lock.json) ⇒ cùng byte.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const sharp = createRequire(path.join(SITE, 'package.json'))('sharp');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/brand/brand.json'), 'utf8'));
const CHECK = process.argv.includes('--check');
const BADGE = path.join(ROOT, '.standards/templates/update-badge');
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

const outputs = new Map(); // đường dẫn tương đối gốc repo -> Buffer
const emit = (rel, buf) => outputs.set(rel, buf);
const pub = (rel) => `site/public/${rel}`;
const app = (rel) => `apps/tmylink/${rel}`;

/** Ô: xoá nền trắng nối liền mép ảnh, khử nhân với trắng, cắt sát rồi chừa lề `tile.padding`. */
async function tile(buf) {
  const { whiteInner: inner, whiteOuter: outer, padding } = CFG.tile;
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const dev = (p) => 255 - Math.min(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
  const bg = new Uint8Array(W * H);
  const st = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const p = y * W + x;
    if (bg[p] || dev(p) > outer) return;
    bg[p] = 1;
    st.push(p);
  };
  for (let x = 0; x < W; x++) (push(x, 0), push(x, H - 1));
  for (let y = 0; y < H; y++) (push(0, y), push(W - 1, y));
  while (st.length) {
    const p = st.pop();
    const x = p % W;
    const y = (p - x) / W;
    push(x + 1, y), push(x - 1, y), push(x, y + 1), push(x, y - 1);
  }
  for (let p = 0; p < W * H; p++) {
    if (!bg[p]) continue;
    const d = dev(p);
    const a = d <= inner ? 0 : Math.round(((d - inner) / (outer - inner)) * 255);
    if (a > 0 && a < 255) {
      const k = a / 255;
      for (let c = 0; c < 3; c++) data[p * 4 + c] = clamp((data[p * 4 + c] - (1 - k) * 255) / k);
    }
    data[p * 4 + 3] = a;
  }
  return square(await sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(), padding);
}

/** Dấu: cắt vùng dải lụa, khoá màu theo khoảng cách tới nền ô (chuyển sắc dọc), khử pha trộn. */
async function mark(buf) {
  const { crop, bgTop, bgBottom, bgY, alphaLo: lo, alphaHi: hi, padding } = CFG.mark;
  const [left, top, width, height] = crop;
  const { data } = await sharp(buf).extract({ left, top, width, height }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < height; y++) {
    const t = Math.max(0, Math.min(1, (y + top - bgY[0]) / (bgY[1] - bgY[0])));
    const bg = bgTop.map((v, i) => v + (bgBottom[i] - v) * t);
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const d = Math.hypot(data[p] - bg[0], data[p + 1] - bg[1], data[p + 2] - bg[2]);
      const a = d <= lo ? 0 : d >= hi ? 1 : (d - lo) / (hi - lo);
      if (a > 0 && a < 1) for (let c = 0; c < 3; c++) data[p + c] = clamp((data[p + c] - (1 - a) * bg[c]) / a);
      data[p + 3] = Math.round(a * 255);
    }
  }
  return square(await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer(), padding);
}

const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));

/** Cắt sát vùng có alpha, đặt giữa ô vuông trong suốt có lề `padding` mỗi bên. */
async function square(png, padding) {
  const trimmed = await sharp(png).trim({ threshold: 1 }).png().toBuffer();
  const m = await sharp(trimmed).metadata();
  const side = Math.round(Math.max(m.width, m.height) * (1 + 2 * padding));
  return sharp({ create: { width: side, height: side, channels: 4, background: CLEAR } })
    .composite([{ input: trimmed, left: Math.round((side - m.width) / 2), top: Math.round((side - m.height) / 2) }])
    .png()
    .toBuffer();
}

/** ICO nhiều lớp, mỗi lớp một PNG (Windows Vista+, mọi trình duyệt). */
function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let off = head.length;
  entries.forEach(([n, b], i) => {
    const p = 6 + 16 * i;
    head.writeUInt8(n >= 256 ? 0 : n, p);
    head.writeUInt8(n >= 256 ? 0 : n, p + 1);
    head.writeUInt16LE(1, p + 4);
    head.writeUInt16LE(32, p + 6);
    head.writeUInt32LE(b.length, p + 8);
    head.writeUInt32LE(off, p + 12);
    off += b.length;
  });
  return Buffer.concat([head, ...entries.map(([, b]) => b)]);
}

async function main() {
  const raw = fs.readFileSync(path.join(ROOT, 'assets/brand', CFG.source));
  const sha = createHash('sha256').update(raw).digest('hex');
  if (sha !== CFG.sha256) throw new Error(`ảnh gốc lệch SHA-256 ghi trong brand.json (${sha}) - cập nhật brand.json khi cố ý đổi logo`);
  const T = await tile(raw);
  const M = await mark(raw);

  const at = (src, n) => sharp(src).resize(n, n, { fit: 'contain', background: CLEAR, kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
  const icoOf = async (src, sizes) => ico(await Promise.all(sizes.map(async (n) => [n, await at(src, n)])));
  const gradient = (n) =>
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="${CFG.solidTop}"/><stop offset="1" stop-color="${CFG.solidBottom}"/></linearGradient></defs><rect width="${n}" height="${n}" fill="url(#g)"/></svg>`);
  /** Dấu đặt giữa nền đặc tràn viền (không alpha). */
  const onSolid = async (n, scale) => {
    const inner = Math.round(n * scale);
    const pad = Math.round((n - inner) / 2);
    return sharp(gradient(n)).composite([{ input: await at(M, inner), left: pad, top: pad }]).removeAlpha().png({ compressionLevel: 9 }).toBuffer();
  };
  /** Ô thu nhỏ theo `scale`, đặt giữa khung trong suốt n×n. */
  const inset = async (src, n, scale) => {
    const inner = Math.round(n * scale);
    const pad = Math.round((n - inner) / 2);
    return sharp({ create: { width: n, height: n, channels: 4, background: CLEAR } })
      .composite([{ input: await at(src, inner), left: pad, top: pad }])
      .png({ compressionLevel: 9 })
      .toBuffer();
  };

  // --- Website: dấu cho giao diện (<picture> AVIF → WebP → PNG).
  for (const n of [32, 64, 128]) {
    const b = await at(M, n);
    emit(pub(`brand/tmylink-mark-${n}.png`), b);
    emit(pub(`brand/tmylink-mark-${n}.webp`), await sharp(b).webp({ lossless: true, effort: 6 }).toBuffer());
    emit(pub(`brand/tmylink-mark-${n}.avif`), await sharp(b).avif({ lossless: true, effort: 9 }).toBuffer());
  }
  // --- Giao diện app Flutter (thanh bên, 28 dp): ảnh theo mật độ 1x/2x/3x.
  for (const [d, n] of [['', 28], ['2.0x/', 56], ['3.0x/', 84]]) emit(app(`assets/brand/${d}tmylink-mark.png`), await at(M, n));

  // --- Favicon (dấu nền trong suốt) + PWA (ô) + maskable/apple-touch (nền đặc).
  emit(pub('favicon.ico'), await icoOf(M, [16, 24, 32, 48, 64, 128, 256]));
  for (const n of [16, 32, 96]) emit(pub(`favicon-${n}x${n}.png`), await at(M, n));
  for (const n of [192, 512]) {
    emit(pub(`android-chrome-${n}x${n}.png`), await at(T, n));
    emit(pub(`android-chrome-maskable-${n}x${n}.png`), await onSolid(n, CFG.maskableScale));
  }
  emit(pub('apple-touch-icon.png'), await onSolid(180, CFG.appleScale));

  // --- App Windows: ô 1024 (đầu vào ghép huy hiệu) + .ico 8 lớp.
  const icon1024 = await at(T, 1024);
  emit(app('assets/icon/tmylink-icon-1024.png'), icon1024);
  emit(app('windows/runner/resources/app_icon.ico'), await icoOf(T, [16, 20, 24, 32, 48, 64, 128, 256]));

  // --- Tile gói MSIX: vuông = cả ô; rộng 310x150 = ô 150 px giữa nền trong.
  const msix = (ten) => `packaging/windows/msix/Assets/${ten}.png`;
  for (const [ten, n] of Object.entries({ Square44x44Logo: 44, Square71x71Logo: 71, Square150x150Logo: 150, Square310x310Logo: 310, StoreLogo: 50 }))
    emit(msix(ten), await at(T, n));
  emit(
    msix('Wide310x150Logo'),
    await sharp({ create: { width: 310, height: 150, channels: 4, background: CLEAR } })
      .composite([{ input: await at(T, 150), left: 80, top: 0 }])
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );

  // --- Launcher Android (bản thường; adaptive + monochrome thuộc Phase P9).
  const res = (d) => `apps/tmylink/android/app/src/main/res/mipmap-${d}/ic_launcher.png`;
  for (const [d, n] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]])
    emit(res(d), await inset(T, n, CFG.androidLegacyScale));

  // --- Huy hiệu "bản cũ": ghép bằng công cụ chung (KHÔNG tự vẽ), overlay thanh tác vụ chép nguyên .ico của bộ chung.
  const ra = 'apps/tmylink/windows/runner/resources/update-badge';
  const tam = fs.mkdtempSync(path.join(os.tmpdir(), 'tmylink-brand-'));
  try {
    const vao = path.join(tam, 'icon-1024.png');
    fs.writeFileSync(vao, icon1024);
    const out = path.join(tam, 'ra');
    execFileSync(process.execPath, [path.join(BADGE, 'ghep-huy-hieu.mjs'), '--icon', vao, '--ra', out, '--ten', CFG.id, '--hc'], { cwd: SITE, stdio: 'ignore' });
    for (const f of fs.readdirSync(out).sort()) emit(`${ra}/${f}`, fs.readFileSync(path.join(out, f)));
  } finally {
    fs.rmSync(tam, { recursive: true, force: true });
  }
  for (const f of fs.readdirSync(path.join(BADGE, 'ico')).sort()) emit(`${ra}/${f}`, fs.readFileSync(path.join(BADGE, 'ico', f)));

  // --- Thư mục do dây chuyền sở hữu: tệp lạ trong đó = lệch (sót từ bộ cũ).
  // site/public/brand còn logo thương hiệu mẹ (tsumind-symbol-*) ⇒ chỉ sở hữu tệp tiền tố `tmylink-`.
  const owned = [[ra, ''], ['packaging/windows/msix/Assets', ''], ['site/public/brand', `${CFG.id}-`]];
  const thua = owned.flatMap(([d, tien]) =>
    fs.existsSync(path.join(ROOT, d))
      ? fs.readdirSync(path.join(ROOT, d)).filter((f) => f.startsWith(tien)).map((f) => `${d}/${f}`).filter((r) => !outputs.has(r))
      : [],
  );

  // --- Ghi hoặc kiểm.
  const lech = [];
  for (const [rel, buf] of outputs) {
    const abs = path.join(ROOT, rel);
    if (CHECK) {
      if (!fs.existsSync(abs) || !fs.readFileSync(abs).equals(buf)) lech.push(rel);
      continue;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
  }
  if (CHECK) {
    if (lech.length || thua.length) {
      console.error(`brand-assets: ${lech.length} tệp lệch nguồn, ${thua.length} tệp thừa - chạy lại không có --check:`);
      for (const r of lech) console.error(`  lệch  ${r}`);
      for (const r of thua) console.error(`  thừa  ${r}`);
      process.exit(1);
    }
    console.log(`brand-assets: khớp nguồn (${outputs.size} tệp).`);
    return;
  }
  for (const r of thua) fs.rmSync(path.join(ROOT, r));
  console.log(`brand-assets: đã ghi ${outputs.size} tệp${thua.length ? `, xoá ${thua.length} tệp thừa (${thua.join(', ')})` : ''}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
