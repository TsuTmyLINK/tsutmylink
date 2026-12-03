// Sinh favicon + biểu tượng PWA từ public/brand/tmylink-mark.svg (chạy tay khi đổi dấu: `node scripts/tao-bieu-tuong.mjs`;
// kết quả commit vào public/). Dấu tạm của website tới khi có bộ nhận diện chính thức của app (Phase P8, BRAND_ASSETS.md).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const pub = join(dirname(fileURLToPath(import.meta.url)), '../public');
const svg = readFileSync(join(pub, 'brand/tmylink-mark.svg'));
const nen = { r: 248, g: 250, b: 252, alpha: 1 };
async function png(co, ten, { dem = 0, coNen = false } = {}) {
  const trong = co - dem * 2;
  const anh = await sharp(svg, { density: 72 * (trong / 48) * 2 }).resize(trong, trong).png().toBuffer();
  const out = await sharp({ create: { width: co, height: co, channels: 4, background: coNen ? nen : { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: anh, left: dem, top: dem }]).png({ compressionLevel: 9 }).toBuffer();
  if (ten) writeFileSync(join(pub, ten), out);
  return out;
}
await png(16, 'favicon-16x16.png');
const f32 = await png(32, 'favicon-32x32.png');
await png(96, 'favicon-96x96.png');
await png(180, 'apple-touch-icon.png', { dem: 18, coNen: true });
await png(192, 'android-chrome-192x192.png');
await png(512, 'android-chrome-512x512.png');
await png(192, 'android-chrome-maskable-192x192.png', { dem: 38, coNen: true });
await png(512, 'android-chrome-maskable-512x512.png', { dem: 102, coNen: true });
for (const [co, ten] of [[32, 'brand/tmylink-mark-32'], [64, 'brand/tmylink-mark-64']]) {
  const b = await png(co, `${ten}.png`);
  await sharp(b).webp({ lossless: true }).toFile(join(pub, `${ten}.webp`));
  await sharp(b).avif({ lossless: true }).toFile(join(pub, `${ten}.avif`));
}
// favicon.ico: một ảnh PNG 32x32 bọc trong ICO (Windows Vista+ và mọi trình duyệt đọc được)
const dau = Buffer.alloc(22);
dau.writeUInt16LE(0, 0); dau.writeUInt16LE(1, 2); dau.writeUInt16LE(1, 4);
dau.writeUInt8(32, 6); dau.writeUInt8(32, 7); dau.writeUInt8(0, 8); dau.writeUInt8(0, 9);
dau.writeUInt16LE(1, 10); dau.writeUInt16LE(32, 12); dau.writeUInt32LE(f32.length, 14); dau.writeUInt32LE(22, 18);
writeFileSync(join(pub, 'favicon.ico'), Buffer.concat([dau, f32]));
console.log('[bieu-tuong] xong');
