// Trước khi dựng: chép gói cấu hình MẪU đã ký từ packs/ (nguồn sự thật, ADR-0005) vào public/goi/ và ghi siêu dữ liệu để
// trang /goi-cau-hinh/ hiện: tên tệp, cỡ, SHA-256 tệp, vân tay khoá ký (16 byte đầu SHA-256 của khoá công khai thô, hex hoa,
// 8 nhóm 4 ký tự - cùng công thức `pack::fingerprint_of` của lõi; đối chiếu với vân tay ghi trong packs/README.md).
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const goc = join(dirname(fileURLToPath(import.meta.url)), '..');
const nguon = join(goc, '../packs');
const dich = join(goc, 'public/goi');
mkdirSync(dich, { recursive: true });
const readme = readFileSync(join(nguon, 'README.md'), 'utf8');
const ds = [];
for (const ten of readdirSync(nguon).filter((t) => t.endsWith('.tmypack')).sort()) {
  const tep = join(nguon, ten);
  const raw = readFileSync(tep);
  const env = JSON.parse(raw.toString('utf8'));
  if (env.format !== 'tmypack' || env.alg !== 'Ed25519') throw new Error(`${ten}: không phải phong bì tmypack Ed25519`);
  const khoa = Buffer.from(env.key, 'base64url');
  if (khoa.length !== 32) throw new Error(`${ten}: khoá công khai không đủ 32 byte`);
  const hex = createHash('sha256').update(khoa).digest('hex').slice(0, 32).toUpperCase();
  const vanTay = hex.match(/.{4}/g).join('-');
  if (!readme.includes(vanTay)) throw new Error(`${ten}: vân tay ${vanTay} không khớp packs/README.md`);
  copyFileSync(tep, join(dich, ten));
  ds.push({ ten, co: statSync(tep).size, sha256: createHash('sha256').update(raw).digest('hex'), vanTay, phienBanPhongBi: env.version });
}
mkdirSync(join(goc, 'src/data'), { recursive: true });
writeFileSync(join(goc, 'src/data/goi.generated.json'), JSON.stringify(ds, null, 2) + '\n');
console.log(`[chep-goi] ${ds.length} gói: ${ds.map((g) => `${g.ten} (${g.vanTay})`).join(', ')}`);
