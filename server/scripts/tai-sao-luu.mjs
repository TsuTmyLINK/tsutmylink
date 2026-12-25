// CHỦ DỰ ÁN chạy trên máy của mình: tải bản sao lưu đạt mới nhất của một đơn vị (hoặc của ngày chỉ định), giải mã, kiểm băm với sổ ở D1, ghi ra tệp .ndjson.gz để chọn ở
// trang quản trị, mục "Khôi phục từ bản sao lưu" (runbook API-HA-TANG mục 5). Chỉ ĐỌC máy chủ.
//   set -a; . <tệp khoá production>; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
//   node scripts/tai-sao-luu.mjs --don-vi <mã> --ra <thư mục> [--ngay YYYY-MM-DD] [--moi-truong staging]
// Tệp ra là BẢN RÕ (họ tên, trích yếu): xoá ngay sau khi khôi phục xong.
import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { Decrypter } from 'age-encryption';
import { unstable_readConfig as docCauHinh } from 'wrangler';

const dung = (m) => {
  console.error(`LỖI: ${m}`);
  process.exit(2);
};
const { values: a } = parseArgs({ options: { 'don-vi': { type: 'string' }, ra: { type: 'string' }, ngay: { type: 'string' }, 'moi-truong': { type: 'string', default: 'production' } } });
const donVi = a['don-vi'] ?? '';
const staging = a['moi-truong'] === 'staging';
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(donVi)) dung('thiếu hoặc sai --don-vi');
if (!a.ra || !existsSync(a.ra)) dung('--ra phải là thư mục có sẵn');
if (!staging && a['moi-truong'] !== 'production') dung('--moi-truong chỉ là production hoặc staging');
if (a.ngay !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(a.ngay)) dung('--ngay phải có dạng YYYY-MM-DD');
const danhTinh = staging ? process.env.AGE_DANH_TINH_THU : process.env.AGE_DANH_TINH;
const { CLOUDFLARE_API_TOKEN } = process.env;
if (!danhTinh?.startsWith('AGE-SECRET-KEY-1')) dung(`thiếu ${staging ? 'AGE_DANH_TINH_THU' : 'AGE_DANH_TINH'}`);
if (!CLOUDFLARE_API_TOKEN) dung('thiếu CLOUDFLARE_API_TOKEN');
// Không để khoá lại trong môi trường, như xuat-don-vi.mjs.
for (const k of ['AGE_DANH_TINH', 'AGE_DANH_TINH_THU', 'KEK_TEP', 'CLOUDFLARE_API_TOKEN', 'KHOA_THU']) Reflect.deleteProperty(process.env, k);
setDefaultAutoSelectFamilyAttemptTimeout(5000);

const ch = docCauHinh({ config: path.resolve(import.meta.dirname, '../wrangler.jsonc'), ...(staging ? { env: 'staging' } : {}) });
const API = `https://api.cloudflare.com/client/v4/accounts/${ch.account_id}`;
const dau = { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` };
const q = await fetch(`${API}/d1/database/${ch.d1_databases[0].database_id}/query`, {
  method: 'POST',
  headers: { ...dau, 'content-type': 'application/json' },
  body: JSON.stringify({ sql: "SELECT khoa_r2, bam, luc FROM sao_luu WHERE don_vi = ?1 AND ket_qua = 'dat' AND (?2 = '' OR ngay = ?2) ORDER BY luc DESC LIMIT 1", params: [donVi, a.ngay ?? ''] }),
});
if (!q.ok) dung(`D1 trả ${String(q.status)}`);
const sl = (await q.json()).result[0].results[0];
if (!sl) dung(a.ngay ? `không có bản sao lưu đạt ngày ${a.ngay}` : 'đơn vị chưa có bản sao lưu đạt nào (lượt đầu chạy lúc 02:30)');
const kho = ch.r2_buckets.find((x) => x.binding === 'SAO_LUU').bucket_name;
const r = await fetch(`${API}/r2/buckets/${kho}/objects/${sl.khoa_r2.split('/').map(encodeURIComponent).join('/')}`, { headers: dau });
if (!r.ok) dung(`R2 trả ${String(r.status)}`);
const giai = new Decrypter();
giai.addIdentity(danhTinh);
const gz = await giai.decrypt(new Uint8Array(await r.arrayBuffer())).catch(() => dung('không giải mã được: khoá không khớp với khoá công khai của máy chủ'));
const dong = gunzipSync(gz).toString('utf8').trimEnd().split('\n');
if (JSON.parse(dong[0]).don_vi !== donVi || JSON.parse(dong.at(-1)).bam !== sl.bam) dung('bản tải về không khớp sổ sao lưu ở D1');
const tep = path.join(a.ra, `sao-luu-${donVi}-${String(sl.luc)}.ndjson.gz`);
writeFileSync(tep, gz, { flag: 'wx', mode: 0o600 });
console.log(`ĐẠT: bản lúc ${new Date(sl.luc).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}, băm nội dung ${sl.bam.slice(0, 12)}…, SHA-256 tệp ${createHash('sha256').update(gz).digest('hex').slice(0, 12)}…`);
console.log(`Tệp: ${tep}`);
console.log('Đây là bản rõ. Khôi phục xong thì xoá tệp này.');
