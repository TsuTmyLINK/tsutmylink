#!/usr/bin/env node
/**
 * Dây chuyền nhận diện Tsu Tmy LINK (BRAND_ASSETS mục 15 + 15.1, phiếu HD-0127) - MỘT lệnh sinh mọi logo / icon / favicon của
 * website và app từ logo VECTOR `assets/brand/source/tmylink-logo{,-light}.svg`. Đổi logo = sửa SVG + `brand.json` + chạy lại.
 *
 *   (cd site && npm ci)                          # một lần: dùng sharp đã ghim của website
 *   node site/scripts/brand-assets.mjs           # sinh lại, ghi tệp (chạy ở bất kỳ đâu)
 *   node site/scripts/brand-assets.mjs --check   # CI: báo lỗi nếu tệp đã commit lệch nguồn / công cụ
 *
 * Nguồn (nền trong suốt, không chữ - mục 15.1 điểm 1-2):
 *   tmylink-logo.svg           màu sáng, dùng trên nền Tối (mặc định)
 *   tmylink-logo-light.svg     màu đậm, dùng trên nền Sáng (vàng hổ phách đạt ~3:1 trên trắng)
 *   tmylink-logo-adaptive.svg  một tệp tự đổi theo prefers-color-scheme (favicon SVG, nơi không biết nền)
 *
 * Đầu ra:
 *   site/public/brand/tmylink-logo{,-light,-adaptive}.svg       chép nguyên nguồn - header website, ảnh OG, phiếu WEB thẻ /apps
 *   site/public/favicon.svg                                      bản adaptive
 *   apps/tmylink/assets/brand/{,2.0x/,3.0x/}tmylink-mark{,-light}.png   logo ở thanh bên app (28 dp) theo nền Tối/Sáng
 *   Icon hệ điều hành (nền đặc theo yêu cầu nền tảng, sinh TỪ logo - mục 15.1 điểm 1): "ô" = ô trắng bo góc + logo bản Sáng
 *   site/public/favicon.ico (7 lớp 16-256), favicon-{16,32,96}x.png, android-chrome-{192,512}x.png   ô
 *   site/public/android-chrome-maskable-{192,512}x.png, apple-touch-icon.png                        logo trên nền trắng tràn viền
 *   apps/tmylink/assets/icon/tmylink-icon-1024.png                ô 1024 px (đầu vào ghep-huy-hieu.mjs)
 *   apps/tmylink/windows/runner/resources/app_icon.ico            .ico 8 lớp 16-256 (Runner.rc, NSIS)
 *   apps/tmylink/windows/runner/resources/update-badge/           ô đã ghép huy hiệu "bản cũ" (+ -hc) + overlay của bộ chung
 *   packaging/windows/msix/Assets/*.png                           tile gói MSIX
 *   apps/tmylink/android/app/src/main/res/mipmap-*dpi/ic_launcher.png   launcher Android (bản thường)
 * Ảnh OG (site/public/og-image.png) chụp bằng Playwright ở `site/scripts/tao-og.mjs` (dùng logo SVG ở trên).
 * Tái lập được: cùng SVG + cùng sharp/librsvg (ghim trong site/package-lock.json) ⇒ cùng byte.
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
const RENDER = 1024; // dựng vector ở 1024 px rồi thu nhỏ (lanczos3, sharp nhân alpha trước)

const outputs = new Map(); // đường dẫn tương đối gốc repo -> Buffer
const emit = (rel, buf) => outputs.set(rel, buf);
const pub = (rel) => `site/public/${rel}`;
const app = (rel) => `apps/tmylink/${rel}`;

/** Đọc một SVG nguồn, kiểm SHA-256 ghi trong brand.json (chống sửa lén / sửa nhầm mà quên sinh lại). */
function source(key) {
  const { file, sha256 } = CFG.sources[key];
  const raw = fs.readFileSync(path.join(ROOT, 'assets/brand/source', file));
  const sha = createHash('sha256').update(raw).digest('hex');
  if (sha !== sha256) throw new Error(`${file} lệch SHA-256 ghi trong brand.json (${sha}) - cập nhật brand.json khi cố ý đổi logo`);
  return raw;
}

/** Dựng SVG thành PNG vuông RENDER px, nền trong suốt. */
const render = (svg) => sharp(svg, { density: (72 * RENDER) / 512 }).resize(RENDER, RENDER).png().toBuffer();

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
  const svgDark = source('dark');
  const svgLight = source('light');
  const svgAdaptive = source('adaptive');
  const M = await render(svgDark);
  const ML = await render(svgLight);

  const at = (src, n) => sharp(src).resize(n, n, { fit: 'contain', background: CLEAR, kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
  const icoOf = async (src, sizes) => ico(await Promise.all(sizes.map(async (n) => [n, await at(src, n)])));
  /** Logo bản Sáng thu theo `scale`, đặt giữa nền `bg` (SVG n×n). */
  const onPlate = async (n, scale, bg) => {
    const inner = Math.round(n * scale);
    const pad = Math.round((n - inner) / 2);
    return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}">${bg(n)}</svg>`))
      .composite([{ input: await at(ML, inner), left: pad, top: pad }])
      .png({ compressionLevel: 9 })
      .toBuffer();
  };
  const { color, radius, scale } = CFG.tile;
  const rounded = (n) => `<rect width="${n}" height="${n}" rx="${(n * radius).toFixed(2)}" fill="${color}"/>`;
  const full = (n) => `<rect width="${n}" height="${n}" fill="${color}"/>`;
  // Ô: ô trắng bo góc kín khung, logo bản Sáng ở giữa. Dựng ở RENDER px rồi thu nhỏ như mọi bản khác.
  const T = await onPlate(RENDER, scale, rounded);
  /** Ô thu nhỏ theo `k`, đặt giữa khung trong suốt n×n (launcher Android bản thường chừa lề). */
  const inset = async (n, k) => {
    const inner = Math.round(n * k);
    const pad = Math.round((n - inner) / 2);
    return sharp({ create: { width: n, height: n, channels: 4, background: CLEAR } })
      .composite([{ input: await at(T, inner), left: pad, top: pad }])
      .png({ compressionLevel: 9 })
      .toBuffer();
  };
  const solid = async (n, k) => sharp(await onPlate(n, k, full)).removeAlpha().png({ compressionLevel: 9 }).toBuffer();

  // --- Website: SVG nguồn chép nguyên (header đổi bản theo data-theme, favicon SVG tự theo hệ điều hành).
  emit(pub('brand/tmylink-logo.svg'), svgDark);
  emit(pub('brand/tmylink-logo-light.svg'), svgLight);
  emit(pub('brand/tmylink-logo-adaptive.svg'), svgAdaptive);
  emit(pub('favicon.svg'), svgAdaptive);
  // --- Giao diện app Flutter (thanh bên, 28 dp): ảnh theo mật độ 1x/2x/3x, bản Tối + Sáng.
  for (const [d, n] of [['', 28], ['2.0x/', 56], ['3.0x/', 84]]) {
    emit(app(`assets/brand/${d}tmylink-mark.png`), await at(M, n));
    emit(app(`assets/brand/${d}tmylink-mark-light.png`), await at(ML, n));
  }

  // --- Favicon raster + PWA (ô) + maskable/apple-touch (nền trắng tràn viền).
  emit(pub('favicon.ico'), await icoOf(T, [16, 24, 32, 48, 64, 128, 256]));
  for (const n of [16, 32, 96]) emit(pub(`favicon-${n}x${n}.png`), await at(T, n));
  for (const n of [192, 512]) {
    emit(pub(`android-chrome-${n}x${n}.png`), await at(T, n));
    emit(pub(`android-chrome-maskable-${n}x${n}.png`), await solid(n, CFG.maskableScale));
  }
  emit(pub('apple-touch-icon.png'), await solid(180, CFG.appleScale));

  // --- App Windows: ô 1024 (đầu vào ghép huy hiệu) + .ico 8 lớp.
  emit(app('assets/icon/tmylink-icon-1024.png'), T);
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

  // --- Launcher Android (bản thường).
  const res = (d) => `apps/tmylink/android/app/src/main/res/mipmap-${d}/ic_launcher.png`;
  for (const [d, n] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]])
    emit(res(d), await inset(n, CFG.androidLegacyScale));

  // --- Huy hiệu "bản cũ": ghép bằng công cụ chung (KHÔNG tự vẽ), overlay thanh tác vụ chép nguyên .ico của bộ chung.
  const ra = 'apps/tmylink/windows/runner/resources/update-badge';
  const tam = fs.mkdtempSync(path.join(os.tmpdir(), 'tmylink-brand-'));
  try {
    const vao = path.join(tam, 'icon-1024.png');
    fs.writeFileSync(vao, T);
    const out = path.join(tam, 'ra');
    execFileSync(process.execPath, [path.join(BADGE, 'ghep-huy-hieu.mjs'), '--icon', vao, '--ra', out, '--ten', CFG.id, '--hc'], { cwd: SITE, stdio: 'ignore' });
    for (const f of fs.readdirSync(out).sort()) emit(`${ra}/${f}`, fs.readFileSync(path.join(out, f)));
  } finally {
    fs.rmSync(tam, { recursive: true, force: true });
  }
  for (const f of fs.readdirSync(path.join(BADGE, 'ico')).sort()) emit(`${ra}/${f}`, fs.readFileSync(path.join(BADGE, 'ico', f)));

  // --- Thư mục do dây chuyền sở hữu: tệp lạ trong đó = lệch (sót từ bộ cũ).
  // site/public/brand còn logo thương hiệu mẹ (tsumind-symbol-*) ⇒ chỉ sở hữu tệp tiền tố `tmylink-`.
  const owned = [
    [ra, ''],
    ['packaging/windows/msix/Assets', ''],
    ['site/public/brand', `${CFG.id}-`],
    ['apps/tmylink/assets/brand', ''],
    ['apps/tmylink/assets/brand/2.0x', ''],
    ['apps/tmylink/assets/brand/3.0x', ''],
  ];
  const thua = owned.flatMap(([d, tien]) =>
    fs.existsSync(path.join(ROOT, d))
      ? fs
          .readdirSync(path.join(ROOT, d), { withFileTypes: true })
          .filter((e) => e.isFile() && e.name.startsWith(tien))
          .map((e) => `${d}/${e.name}`)
          .filter((r) => !outputs.has(r))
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
