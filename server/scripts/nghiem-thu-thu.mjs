// Nghiệm thu TT1 trên STAGING (chỉ dữ liệu giả): lệnh giả tạo/sửa văn bản, seq tăng đúng, kiểm toán ghi đủ, sao lưu age, khôi phục ra đúng dữ liệu.
// Cần: biến KHOA_THU (secret staging) và AGE_DANH_TINH_THU (khoá riêng age CỦA STAGING) nạp từ tệp env, KHÔNG in;
//       CLOUDFLARE_API_TOKEN đọc được R2 (wrangler r2 object get).
//   set -a; . ~/.config/tsumind/tsutmylink-api-thu.env; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
//   node scripts/nghiem-thu-thu.mjs
// Khoá riêng chỉ đi qua stdin của `age -d`; bản rõ chỉ ở bộ nhớ; bản mã tải về thư mục tạm 700 rồi xoá.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const GOC = 'https://api-thu-tmylink.tsumind.com';
const BUCKET = 'tsutmylink-api-saoluu-thu';
const { KHOA_THU, AGE_DANH_TINH_THU } = process.env;
if (!KHOA_THU || KHOA_THU.length < 32) throw new Error('thiếu KHOA_THU (nạp tệp env staging)');
if (!AGE_DANH_TINH_THU?.startsWith('AGE-SECRET-KEY-1')) throw new Error('thiếu AGE_DANH_TINH_THU (nạp tệp env staging)');

function uuid7() {
  const b = randomBytes(16);
  b.writeUIntBE(Date.now(), 0, 6);
  b[6] = 0x70 | (b[6] & 0x0f);
  b[8] = 0x80 | (b[8] & 0x3f);
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function goi(duong, than) {
  const r = await fetch(`${GOC}${duong}`, {
    method: than === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${KHOA_THU}`, ...(than === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(than === undefined ? {} : { body: JSON.stringify(than) }),
  });
  const j = await r.json();
  return { status: r.status, j };
}

let soLoi = 0;
function kiem(dk, moTa) {
  console.log(`${dk ? 'ĐẠT ' : 'TRƯỢT'} ${moTa}`);
  if (!dk) soLoi++;
}

const suc = await fetch(`${GOC}/v1/suc-khoe`);
kiem(suc.status === 200 && (await suc.json()).moi_truong === 'staging', 'sức khoẻ, môi trường staging');
const tieuDe = (await fetch(`${GOC}/v1/lenh`, { method: 'POST' })).headers;
kiem(tieuDe.get('content-security-policy')?.includes("default-src 'none'") && tieuDe.get('strict-transport-security') !== null, 'tiêu đề an toàn');

const dv = uuid7();
const bp = uuid7();
const tk = { vt: uuid7(), ct: uuid7(), cc: uuid7() };
const tb = { vt: uuid7(), ct: uuid7(), cc: uuid7() };
const tao = await goi('/thu/don-vi', {
  v: 1,
  don_vi: { id: dv, ten: `THỬ Nghiệm thu TT1 ${new Date().toISOString().slice(0, 16)}` },
  bo_phan: [{ id: bp, ten: 'Văn phòng' }],
  tai_khoan: [
    { id: tk.vt, ho_ten: 'Văn thư Giả', vai_tro: 'van_thu', bo_phan: bp },
    { id: tk.ct, ho_ten: 'Chủ tịch Giả', vai_tro: 'lanh_dao' },
    { id: tk.cc, ho_ten: 'Công chức Giả', vai_tro: 'cong_chuc', bo_phan: bp },
  ],
  thiet_bi: [
    { id: tb.vt, tai_khoan: tk.vt, ten: 'Máy văn thư', nen_tang: 'windows' },
    { id: tb.ct, tai_khoan: tk.ct, ten: 'Máy chủ tịch', nen_tang: 'android' },
    { id: tb.cc, tai_khoan: tk.cc, ten: 'Máy công chức', nen_tang: 'android' },
  ],
});
kiem(tao.status === 201, `khởi tạo đơn vị giả ${dv}`);
const seq0 = tao.j.trang_thai.seq;

const lenh = async (thietBi, ...lo) => (await goi('/thu/lenh', { v: 1, thiet_bi: thietBi, lenh: lo.map((l) => ({ khoa: uuid7(), du_lieu: {}, ...l })) })).j.ket_qua;
const id = uuid7();
const khoa = uuid7();
const [a] = await lenh(tb.vt, { khoa, loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', so_ky_hieu: '1/THU', trich_yeu: 'Văn bản giả nghiệm thu', do_khan: 0 } });
kiem(a?.ket_qua === 'ap' && a.seq === seq0 + 1, `văn thư tạo văn bản: seq ${seq0} ⇒ ${a?.seq}`);
const [b] = await lenh(tb.ct, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Đã sửa bởi chủ tịch' } });
kiem(b?.ket_qua === 'ap' && b.seq === seq0 + 2 && b.ban_ghi?.version === 2, `chủ tịch sửa: seq ${b?.seq}, version ${b?.ban_ghi?.version}`);
const [c] = await lenh(tb.vt, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { so_ky_hieu: '2/THU' } });
kiem(c?.ket_qua === 'ap' && c.ban_ghi?.version === 3 && c.ban_ghi?.trich_yeu === 'Đã sửa bởi chủ tịch', 'trộn theo trường (base_version cũ, khác trường)');
const [d] = await lenh(tb.vt, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Ghi đè' } });
kiem(d?.ma_loi === 'xung_dot', 'cùng trường từ base_version cũ ⇒ xung_dot');
const [e] = await lenh(tb.cc, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } });
kiem(e?.ma_loi === 'khong_du_quyen', 'công chức tạo ⇒ khong_du_quyen');
const [f] = await lenh(tb.vt, { khoa, loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: 'Văn bản giả nghiệm thu' } });
kiem(f?.ket_qua === 'trung' && f.seq === a.seq, 'gửi lại cùng khoá ⇒ trung, không áp lần hai');

const tt = (await goi(`/thu/don-vi/${dv}`)).j.trang_thai;
kiem(tt.seq === seq0 + 3, `seq cuối ${tt.seq} = ${seq0 + 3}`);
const nk = (await goi(`/thu/don-vi/${dv}/nhat-ky?tu=0`)).j.dong;
const cuaLenh = nk.filter((x) => x.nguoi !== 'he_thong');
kiem(cuaLenh.length === 5 && cuaLenh.every((x) => x.thiet_bi && x.hanh_dong && x.ket_qua && x.bam_chuoi), `kiểm toán ghi đủ 5 lệnh (kể cả bị từ chối): ${cuaLenh.map((x) => x.ket_qua).join(', ')}`);
kiem(tt.chuoi_toan_ven === true, 'chuỗi băm kiểm toán toàn vẹn');

const sl = (await goi('/thu/sao-luu', { v: 1, don_vi: dv })).j.ket_qua[0];
kiem(sl?.ket_qua === 'dat' && sl.bam === tt.bam_du_lieu, `sao lưu ${sl?.khoa_r2}`);

const tam = mkdtempSync(join(tmpdir(), 'tt1-kp-'));
try {
  const tep = join(tam, 'ban.age');
  execFileSync('npx', ['wrangler', 'r2', 'object', 'get', `${BUCKET}/${sl.khoa_r2}`, '--file', tep, '--remote'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const ro = execFileSync('age', ['-d', '-i', '-', tep], { input: AGE_DANH_TINH_THU, maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  const ban = JSON.parse(ro);
  kiem(ban.bam === tt.bam_du_lieu && ban.seq === tt.seq, 'giải mã bản sao lưu ở máy người vận hành, băm khớp');
  const kp = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv, ban_sao_luu: ban });
  kiem(kp.status === 200 && kp.j.trang_thai.bam_du_lieu === tt.bam_du_lieu && kp.j.trang_thai.chuoi_toan_ven, `khôi phục vào DO mới ${kp.j.do_ten}: cùng băm dữ liệu, chuỗi toàn vẹn`);
  ban.bang.van_ban.dong[0][6] = 'bị sửa';
  const hong = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv, ban_sao_luu: ban });
  kiem(hong.status === 400, 'bản sao lưu bị sửa ⇒ từ chối');
} finally {
  rmSync(tam, { recursive: true, force: true });
}

console.log(soLoi === 0 ? '\nNGHIỆM THU TT1 (staging): ĐẠT' : `\nNGHIỆM THU TT1 (staging): ${soLoi} mục TRƯỢT`);
process.exit(soLoi === 0 ? 0 : 1);
