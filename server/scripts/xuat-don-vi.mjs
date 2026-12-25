// CHỦ DỰ ÁN chạy trên máy của mình: tạo gói dữ liệu trao cho một đơn vị đã ngừng sử dụng (runbook API-HA-TANG mục 5a, thoả thuận Điều 5).
//   set -a; . <tệp khoá production>; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
//   node scripts/xuat-don-vi.mjs --don-vi <mã> --ra <thư mục> [--moi-truong staging] [--chua-ngung]
// Cần: AGE_DANH_TINH (staging: AGE_DANH_TINH_THU), KEK_TEP, CLOUDFLARE_API_TOKEN (chỉ đọc D1 và R2 là đủ). Chỉ ĐỌC máy chủ, không ghi gì lên đó.
// Ra: <thư mục>/tsutmylink-<mã>-<ngày>.zip (AES-256) và một tệp mật khẩu quyền 600 ở ~/.config/tsumind. KHÔNG in mật khẩu hay khoá.
import { createHash, randomInt } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, openAsBlob, renameSync, rmSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { setTimeout as nghi } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { BlobReader } from '@zip.js/zip.js';
import { Decrypter } from 'age-encryption';
import { build } from 'esbuild';
import { unstable_readConfig as docCauHinh } from 'wrangler';

const GOC = path.resolve(import.meta.dirname, '..');
const dung = (m) => {
  console.error(`LỖI: ${m}`);
  process.exit(2);
};

const { values: a } = parseArgs({
  options: { 'don-vi': { type: 'string' }, ra: { type: 'string' }, 'moi-truong': { type: 'string', default: 'production' }, 'chua-ngung': { type: 'boolean', default: false } },
});
const donVi = a['don-vi'] ?? '';
const moiTruong = a['moi-truong'];
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(donVi)) dung('thiếu hoặc sai --don-vi');
if (!a.ra || !existsSync(a.ra)) dung('--ra phải là thư mục có sẵn');
if (moiTruong !== 'production' && moiTruong !== 'staging') dung('--moi-truong chỉ là production hoặc staging');
const danhTinh = moiTruong === 'staging' ? process.env.AGE_DANH_TINH_THU : process.env.AGE_DANH_TINH;
const { KEK_TEP, CLOUDFLARE_API_TOKEN } = process.env;
// Tiến trình con (esbuild) không được thừa hưởng khoá.
for (const k of ['AGE_DANH_TINH', 'AGE_DANH_TINH_THU', 'KEK_TEP', 'CLOUDFLARE_API_TOKEN', 'KHOA_THU']) Reflect.deleteProperty(process.env, k);
if (!danhTinh?.startsWith('AGE-SECRET-KEY-1')) dung(`thiếu ${moiTruong === 'staging' ? 'AGE_DANH_TINH_THU' : 'AGE_DANH_TINH'}`);
if (!CLOUDFLARE_API_TOKEN) dung('thiếu CLOUDFLARE_API_TOKEN');
setDefaultAutoSelectFamilyAttemptTimeout(5000);

const ch = docCauHinh({ config: path.join(GOC, 'wrangler.jsonc'), ...(moiTruong === 'staging' ? { env: 'staging' } : {}) });
const API = `https://api.cloudflare.com/client/v4/accounts/${ch.account_id}`;
const dau = { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` };
const kho = (b) => ch.r2_buckets.find((x) => x.binding === b).bucket_name;

async function d1(sql, ...params) {
  const r = await fetch(`${API}/d1/database/${ch.d1_databases[0].database_id}/query`, {
    method: 'POST',
    headers: { ...dau, 'content-type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  if (!r.ok) dung(`D1 trả ${r.status} (token thiếu quyền đọc D1?)`);
  return (await r.json()).result[0].results;
}
async function r2(bucket, khoa) {
  const duong = khoa.split('/').map(encodeURIComponent).join('/');
  for (let lan = 1; ; lan++) {
    const r = await fetch(`${API}/r2/buckets/${bucket}/objects/${duong}`, { headers: dau }).catch(() => null);
    if (r?.ok && r.body) return r.body;
    if (lan === 4 || (r && r.status < 500 && r.status !== 429)) throw new Error(`R2 trả ${r?.status ?? 'lỗi mạng'} khi tải ${khoa}`);
    await nghi(lan * 2000);
  }
}

const [dv] = await d1('SELECT ngung_luc, xoa_luc FROM don_vi WHERE id = ?', donVi);
if (!dv) dung('không có đơn vị này');
if (dv.xoa_luc !== null) dung('đơn vị đang bị xoá hoặc đã xoá');
if (dv.ngung_luc === null && !a['chua-ngung']) dung('đơn vị chưa ngừng: dữ liệu còn đổi. Muốn xuất thử thì thêm --chua-ngung');
const [sl] = await d1("SELECT khoa_r2, bam, luc FROM sao_luu WHERE don_vi = ? AND ket_qua = 'dat' ORDER BY luc DESC LIMIT 1", donVi);
if (!sl) dung('chưa có bản sao lưu nào');
// Bản lập trước lúc ngừng có thể thiếu những thay đổi cuối.
if (dv.ngung_luc !== null && sl.luc <= dv.ngung_luc) dung('chưa có bản sao lưu nào sau lúc ngừng: chờ lượt 02:30 kế tiếp rồi chạy lại');

const ngay = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const thu = dv.ngung_luc === null;
const ten = `${thu ? 'THU-' : ''}tsutmylink-${donVi}-${ngay}`;
const ra = path.join(a.ra, `${ten}.zip`);
const dangGhi = `${ra}.dang-ghi`;
const cauHinhRieng = path.join(homedir(), '.config/tsumind');
const tepMk = path.join(cauHinhRieng, `${ten}.env`);
for (const t of [ra, dangGhi, tepMk]) if (existsSync(t)) dung(`đã có ${t}, không ghi đè`);

const tam = mkdtempSync(path.join(tmpdir(), 'xuat-'));
let loi = null;
try {
  // Mã TypeScript dùng chung với máy chủ ⇒ gộp thành một tệp tạm rồi nạp.
  const mo = path.join(tam, 'ban-xuat.mjs');
  await build({ entryPoints: [path.join(GOC, 'cong-cu/ban-xuat.ts')], bundle: true, platform: 'node', format: 'esm', outfile: mo, logLevel: 'error' });
  const { taoBanXuat, kiemBanXuat } = await import(pathToFileURL(mo).href);

  // 32 chữ trong bảng 32 ký tự dễ đọc (bỏ i, l, o, 0, 1...) = 160 bit.
  const BANG = 'abcdefghjkmnpqrstuvwxyz23456789A';
  const matKhau = Array.from({ length: 8 }, () => Array.from({ length: 4 }, () => BANG[randomInt(32)]).join('')).join('-');
  const giai = new Decrypter();
  giai.addIdentity(danhTinh);
  const banSaoLuu = await giai.decrypt(await r2(kho('SAO_LUU'), sl.khoa_r2));
  const kq = await taoBanXuat(
    { banSaoLuu, bam: sl.bam, donVi, kek: KEK_TEP ?? '', taiTep: (k) => r2(kho('TEP'), k), matKhau, luc: Date.now(), thu },
    Writable.toWeb(createWriteStream(dangGhi, { flags: 'wx', mode: 0o600 })),
  );
  const so = await kiemBanXuat(new BlobReader(await openAsBlob(dangGhi)), matKhau);
  const bamGoi = createHash('sha256');
  for await (const k of createReadStream(dangGhi)) bamGoi.update(k);
  mkdirSync(cauHinhRieng, { recursive: true, mode: 0o700 });
  writeFileSync(tepMk, `MAT_KHAU_GOI=${matKhau}\n`, { flag: 'wx', mode: 0o600 });
  renameSync(dangGhi, ra);
  console.log(`ĐẠT: ${kq.van_ban} văn bản, ${kq.tep} tệp (${(kq.co_tep / 1048576).toFixed(1)} MiB); đã mở lại gói và so khớp ${so} mục.`);
  if (thu) console.log('BẢN THỬ, KHÔNG TRAO: đơn vị còn đang dùng.');
  console.log(`Gói:      ${ra}`);
  console.log(`SHA-256:  ${bamGoi.digest('hex')} (ghi vào biên bản)`);
  console.log(`Mật khẩu: trong ${tepMk} - gửi cho đơn vị bằng đường KHÁC với gói. Đơn vị mở bằng 7-Zip.`);
} catch (e) {
  loi = e;
} finally {
  rmSync(tam, { recursive: true, force: true });
  if (loi) rmSync(dangGhi, { force: true });
}
if (loi) dung(`không tạo được gói, đã bỏ phần ghi dở: ${loi.message}`);
