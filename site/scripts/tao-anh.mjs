// Sinh ảnh website từ PNG gốc do apps/tmylink/test/website_shots_test.dart xuất (mật độ 2): mỗi ảnh ra AVIF + WebP ở
// nhiều bề rộng cho srcset, vào public/anh/vi/ (chỉ tiếng Việt - ADR-0021). PNG gốc không commit (lớn); ảnh đã nén thì commit.
//   node scripts/tao-anh.mjs <thư mục PNG gốc>
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const goc = process.argv[2];
if (!goc) { console.error('Dùng: node scripts/tao-anh.mjs <thư mục PNG gốc>'); process.exit(2); }
const pub = join(dirname(fileURLToPath(import.meta.url)), '../public/anh');
const meta = {};
for (const lang of ['vi']) {
  mkdirSync(join(pub, lang), { recursive: true });
  for (const tep of readdirSync(join(goc, lang)).filter((t) => t.endsWith('.png')).sort()) {
    const ten = tep.replace(/\.png$/, '');
    const anh = sharp(join(goc, lang, tep));
    const { width, height } = await anh.metadata();
    const dt = ten.startsWith('dt-');
    const rongs = dt ? [360, 720] : [800, 1366, 2048];
    for (const w of rongs.filter((r) => r <= width)) {
      const r = sharp(join(goc, lang, tep)).resize({ width: w });
      await r.clone().avif({ quality: 55, effort: 6 }).toFile(join(pub, lang, `${ten}-${w}.avif`));
      await r.clone().webp({ quality: 80 }).toFile(join(pub, lang, `${ten}-${w}.webp`));
    }
    meta[`${lang}/${ten}`] = { rong: width / 2, cao: height / 2, rongs: rongs.filter((r) => r <= width) };
  }
}
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/data/anh.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(`[tao-anh] ${Object.keys(meta).length} ảnh`);
