// Nghiệm thu TT1 + TT2 + TT4 mốc A trên STAGING (chỉ dữ liệu giả): cấp mã ⇒ kích hoạt thiết bị bằng khoá P-256 ⇒ ký thách thức lấy phiên ⇒ lệnh qua
// `POST /v1/lenh` (tạo/sửa văn bản, seq, trộn, xung đột, quyền, idempotency) ⇒ thu hồi có hiệu lực ngay ⇒ kiểm toán ⇒ sao lưu age ⇒ khôi phục.
// Cần: biến KHOA_THU (secret staging) và AGE_DANH_TINH_THU (khoá riêng age CỦA STAGING) nạp từ tệp env, KHÔNG in;
//       CLOUDFLARE_API_TOKEN đọc được R2 (wrangler r2 object get).
//   set -a; . ~/.config/tsumind/tsutmylink-api-thu.env; . ~/.config/tsumind/cloudflare-tsumind-workers.env; set +a
//   node scripts/nghiem-thu-thu.mjs
// Khoá riêng chỉ đi qua stdin của `age -d`; bản rõ chỉ ở bộ nhớ; bản mã tải về thư mục tạm 700 rồi xoá.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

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

// Mặc định Node chỉ chờ 250 ms cho mỗi địa chỉ: mạng chậm một nhịp là cả lượt nghiệm thu đứt giữa chừng.
setDefaultAutoSelectFamilyAttemptTimeout(5000);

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
const tao = await goi('/thu/don-vi', {
  v: 1,
  don_vi: { id: dv, ten: `THỬ Nghiệm thu TT1 ${new Date().toISOString().slice(0, 16)}` },
  bo_phan: [{ id: bp, ten: 'Văn phòng' }],
  tai_khoan: [
    { id: tk.vt, ho_ten: 'Văn thư Giả', vai_tro: 'van_thu', bo_phan: bp },
    { id: tk.ct, ho_ten: 'Chủ tịch Giả', vai_tro: 'lanh_dao' },
    { id: tk.cc, ho_ten: 'Công chức Giả', vai_tro: 'cong_chuc', bo_phan: bp },
  ],
});
kiem(tao.status === 201, `khởi tạo đơn vị giả ${dv}`);

// ---------- TT2: kích hoạt + phiên như app thật ----------
const b64u = (b) => Buffer.from(b).toString('base64url');
async function guiCong(duong, than, phien) {
  const r = await fetch(`${GOC}${duong}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(phien ? { authorization: `Bearer ${phien}` } : {}) },
    body: JSON.stringify(than),
  });
  return { status: r.status, j: await r.json() };
}
async function kichHoat(taiKhoan, ten) {
  const ma = (await goi('/thu/ma-kich-hoat', { v: 1, don_vi: dv, tai_khoan: taiKhoan })).j.ma;
  const khoa = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const spki = b64u(await webcrypto.subtle.exportKey('spki', khoa.publicKey));
  const r = await guiCong('/v1/thiet-bi/kich-hoat', { v: 1, ma: ma.ma, khoa_cong_khai: spki, ten_thiet_bi: ten, nen_tang: 'windows' });
  return { id: r.j.thiet_bi, status: r.status, ma: ma.ma, khoa };
}
async function dangNhap(t) {
  const tt = (await guiCong('/v1/phien/thach-thuc', { v: 1, thiet_bi: t.id })).j.thach_thuc;
  const ky = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, t.khoa.privateKey, new TextEncoder().encode(`tmylink-phien-v1\n${t.id}\n${tt}\napi-thu-tmylink.tsumind.com`));
  const r = await guiCong('/v1/phien', { v: 1, thiet_bi: t.id, thach_thuc: tt, chu_ky: b64u(ky) });
  t.phien = r.j.phien;
  return r;
}
const tb = { vt: await kichHoat(tk.vt, 'Máy văn thư'), ct: await kichHoat(tk.ct, 'Máy chủ tịch'), cc: await kichHoat(tk.cc, 'Máy công chức') };
kiem(Object.values(tb).every((t) => t.status === 201), 'kích hoạt 3 thiết bị bằng mã một lần + khoá P-256');
kiem((await guiCong('/v1/thiet-bi/kich-hoat', { v: 1, ma: tb.vt.ma, khoa_cong_khai: 'AAAA', ten_thiet_bi: 'x', nen_tang: 'windows' })).status === 401, 'mã đã dùng ⇒ 401');
const p0 = await dangNhap(tb.vt);
kiem(p0.status === 200 && p0.j.vai_tro === 'van_thu', 'ký thách thức ⇒ phiên 10 phút');
await dangNhap(tb.ct);
await dangNhap(tb.cc);
kiem((await guiCong('/v1/lenh', { v: 1, lenh: [] })).status === 401, 'lệnh không phiên ⇒ 401');
const seq0 = (await goi(`/thu/don-vi/${dv}`)).j.trang_thai.seq;

const lenh = async (t, ...lo) => (await guiCong('/v1/lenh', { v: 1, lenh: lo.map((l) => ({ khoa: uuid7(), du_lieu: {}, ...l })) }, t.phien)).j.ket_qua;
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

const ttTruoc = (await goi(`/thu/don-vi/${dv}`)).j.trang_thai;
kiem(ttTruoc.seq === seq0 + 3, `seq sau lệnh ${ttTruoc.seq} = ${seq0 + 3}`);
const nk = (await goi(`/thu/don-vi/${dv}/nhat-ky?tu=0`)).j.dong;
const cuaLenh = nk.filter((x) => ['tao_van_ban', 'sua_thong_tin_so'].includes(x.hanh_dong));
kiem(cuaLenh.length === 5 && cuaLenh.every((x) => x.thiet_bi && x.hanh_dong && x.ket_qua && x.bam_chuoi), `kiểm toán ghi đủ 5 lệnh (kể cả bị từ chối): ${cuaLenh.map((x) => x.ket_qua).join(', ')}`);
kiem(nk.some((x) => x.hanh_dong === 'kich_hoat') && nk.some((x) => x.hanh_dong === 'dang_nhap'), 'kiểm toán ghi kích hoạt + đăng nhập');
kiem(!JSON.stringify(nk).includes(tb.vt.ma), 'mã kích hoạt rõ không nằm trong kiểm toán');
// Thu hồi bằng trang quản trị nghiệm thu ở mốc B (giao diện); ở đây kiểm thiết bị lạ.
const la = await guiCong('/v1/phien/thach-thuc', { v: 1, thiet_bi: uuid7() });
kiem(la.status === 503 && la.j.xoa_ban_dem === undefined, 'thiết bị lạ ⇒ 503 tam_ngung, không ra lệnh xoá bản đệm');
const tt = (await goi(`/thu/don-vi/${dv}`)).j.trang_thai;
kiem(tt.chuoi_toan_ven === true, 'chuỗi băm kiểm toán toàn vẹn');

const sl = (await goi('/thu/sao-luu', { v: 1, don_vi: dv })).j.ket_qua[0];
kiem(sl?.ket_qua === 'dat' && sl.bam === tt.bam_du_lieu, `sao lưu ${sl?.khoa_r2}`);

const tam = mkdtempSync(join(tmpdir(), 'tt1-kp-'));
try {
  const tep = join(tam, 'ban.age');
  execFileSync('npx', ['wrangler', 'r2', 'object', 'get', `${BUCKET}/${sl.khoa_r2}`, '--file', tep, '--remote'], { stdio: ['ignore', 'ignore', 'inherit'] });
  // Giải mã age ra vẫn là gzip; gửi nguyên tệp nén.
  const gz = execFileSync('age', ['-d', '-i', '-', tep], { input: AGE_DANH_TINH_THU, maxBuffer: 128 * 1024 * 1024 });
  const dong = gunzipSync(gz).toString('utf8').trimEnd().split('\n');
  const bam = JSON.parse(dong.at(-1)).bam;
  kiem(bam === tt.bam_du_lieu && JSON.parse(dong[0]).seq === tt.seq, 'giải mã bản sao lưu ở máy người vận hành, băm khớp');
  const nap = async (than) => {
    const r = await fetch(`${GOC}/thu/khoi-phuc?don_vi=${dv}&bam=${bam}`, { method: 'POST', headers: { authorization: `Bearer ${KHOA_THU}`, 'content-type': 'application/gzip' }, body: than });
    return { status: r.status, j: await r.json() };
  };
  const kp = await nap(gz);
  kiem(kp.status === 200 && kp.j.trang_thai.bam_du_lieu === tt.bam_du_lieu && kp.j.trang_thai.chuoi_toan_ven, `khôi phục vào DO mới ${kp.j.do_ten}: cùng băm dữ liệu, chuỗi toàn vẹn`);
  const hong = await nap(gzipSync(dong.map((d) => d.replace('Đã sửa bởi chủ tịch', 'bị sửa')).join('\n') + '\n'));
  kiem(hong.status === 400, 'bản sao lưu bị sửa ⇒ từ chối');
} finally {
  rmSync(tam, { recursive: true, force: true });
}

// ---------- TT4 mốc A: tiến độ, gia hạn, hoàn thành, mở lại ----------
const vb4 = uuid7();
const [g4] = await lenh(tb.ct, { loai: 'tao_van_ban', id: vb4, du_lieu: { chieu: 'den', trich_yeu: 'Việc giả TT4', bo_phan_chu_tri: bp, nguoi_chu_tri: tk.cc, han_xu_ly: '2099-01-01' } });
kiem(g4?.ket_qua === 'ap', 'chủ tịch tạo văn bản giao công chức chủ trì');
const [h4] = await lenh(tb.cc, { loai: 'cap_nhat_tien_do', id: vb4, base_version: 1, du_lieu: { tien_do_phan_tram: 40, trang_thai: 'dang_xu_ly' } });
kiem(h4?.ket_qua === 'ap' && h4.ban_ghi?.trang_thai === 'dang_xu_ly' && h4.ban_ghi?.tien_do_phan_tram === 40, 'công chức cập nhật tiến độ 40 %, trạng thái đang xử lý');
const gh4 = uuid7();
const [i4] = await lenh(tb.cc, { loai: 'de_nghi_gia_han', id: gh4, du_lieu: { van_ban: vb4, han_de_nghi: '2099-02-01', ly_do: 'Chờ số liệu giả' } });
kiem(i4?.ket_qua === 'ap' && i4.ban_ghi?.gia_han?.[0]?.trang_thai === 'cho', 'đề nghị gia hạn nhúng trong văn bản (trạng thái chờ)');
const [j4] = await lenh(tb.vt, { loai: 'duyet_gia_han', id: gh4, base_version: 1, du_lieu: { dong_y: true } });
kiem(j4?.ma_loi === 'khong_du_quyen', 'văn thư duyệt gia hạn ⇒ khong_du_quyen');
const [k4] = await lenh(tb.ct, { loai: 'duyet_gia_han', id: gh4, base_version: 1, du_lieu: { dong_y: true } });
kiem(k4?.ket_qua === 'ap' && k4.ban_ghi?.han_xu_ly === '2099-02-01' && k4.ban_ghi?.gia_han?.[0]?.trang_thai === 'dong_y', 'chủ tịch duyệt ⇒ hạn đổi trong cùng giao dịch');
const homNay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const [l4] = await lenh(tb.cc, { loai: 'hoan_thanh', id: vb4, base_version: k4?.ban_ghi?.version, du_lieu: { trang_thai: 'hoan_thanh', ngay_hoan_thanh: homNay, ket_qua: 'Đã xong (giả)' } });
kiem(l4?.ket_qua === 'ap' && l4.ban_ghi?.trang_thai === 'hoan_thanh', 'công chức chủ trì hoàn thành');
const [m4] = await lenh(tb.cc, { loai: 'cap_nhat_tien_do', id: vb4, base_version: l4?.ban_ghi?.version, du_lieu: { tien_do_phan_tram: 50 } });
kiem(m4?.ma_loi === 'trang_thai_sai', 'việc đã xong ⇒ cập nhật tiến độ bị từ chối (trang_thai_sai)');
const [n4] = await lenh(tb.ct, { loai: 'mo_lai', id: vb4, base_version: l4?.ban_ghi?.version, du_lieu: { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null } });
kiem(n4?.ket_qua === 'ap' && n4.ban_ghi?.trang_thai === 'dang_xu_ly', 'lãnh đạo mở lại việc');

// ---------- TT5 mốc A: đôn đốc, giới hạn, biên nhận, đồng bộ đôn đốc ----------
const keoDonDoc = async (t) => {
  const r = await fetch(`${GOC}/v1/thay-doi?tu=0`, { headers: { authorization: `Bearer ${t.phien}` } });
  return (await r.json()).thay_doi.filter((p) => p.kieu === 'don_doc');
};
const [d5] = await lenh(tb.ct, { loai: 'don_doc', du_lieu: { van_ban: vb4, nguoi_nhan: [tk.cc], loi_nhan: 'Nhắc giả TT5' } });
kiem(d5?.ket_qua === 'ap', 'chủ tịch đôn đốc công chức chủ trì');
const [e5] = await lenh(tb.ct, { loai: 'don_doc', du_lieu: { van_ban: vb4, nguoi_nhan: [tk.cc] } });
kiem(e5?.ma_loi === 'qua_nhieu', 'đôn đốc lại trong 60 phút ⇒ qua_nhieu');
const [f5] = await lenh(tb.vt, { loai: 'don_doc', du_lieu: { van_ban: vb4, nguoi_nhan: [tk.cc] } });
kiem(f5?.ma_loi === 'khong_du_quyen', 'văn thư đôn đốc ⇒ khong_du_quyen');
const ddCc = await keoDonDoc(tb.cc);
kiem(ddCc.length === 1 && ddCc[0].du_lieu?.loi_nhan === 'Nhắc giả TT5', 'người nhận kéo thay đổi thấy đôn đốc');
const [g5] = await lenh(tb.cc, { loai: 'phan_hoi_don_doc', id: ddCc[0]?.id, du_lieu: { phan_hoi: 'Đã nhận (giả)' } });
kiem(g5?.ket_qua === 'ap', 'người nhận phản hồi đôn đốc');
const ddCt = await keoDonDoc(tb.ct);
kiem(ddCt[0]?.du_lieu?.phan_hoi === 'Đã nhận (giả)' && typeof ddCt[0]?.du_lieu?.xem_luc === 'number', 'người đôn đốc thấy phản hồi + đã xem');
kiem((await keoDonDoc(tb.vt)).length === 0, 'văn thư không thấy đôn đốc của người khác');

// ---------- TT6 mốc A2: tệp đính kèm ----------
const pdf = (co) => {
  const p = Buffer.alloc(co, 0x20);
  randomBytes(32).toString('hex').split('').forEach((ch, i) => p.write(ch, 200 + i));
  p.write('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n');
  p.write('\n%%EOF\n', co - 7);
  return p;
};
const bam = (x) => createHash('sha256').update(x).digest('hex');
const guiTep = async (t, idTep, than, ten = 'báo cáo giả.pdf', vanBan = vb4) => {
  const r = await fetch(`${GOC}/v1/tep/${idTep}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${t.phien}`, 'x-van-ban': vanBan, 'x-ten-tep': encodeURIComponent(ten), 'x-sha256': bam(than) },
    body: than,
  });
  return { status: r.status, j: await r.json() };
};
const taiTep = async (t, idTep) => {
  const r = await fetch(`${GOC}/v1/tep/${idTep}`, { headers: { authorization: `Bearer ${t.phien}` } });
  return { status: r.status, sha: r.headers.get('x-sha256'), than: Buffer.from(await r.arrayBuffer()) };
};
for (const t of [tb.vt, tb.ct, tb.cc]) await dangNhap(t);
const tep6 = uuid7();
const nho = pdf(100_000);
const a6 = await guiTep(tb.cc, tep6, nho);
kiem(a6.status === 201 && a6.j.ban_ghi?.tep?.[0]?.id === tep6, `công chức chủ trì tải tệp lên ⇒ ${a6.status}, văn bản kèm tệp`);
kiem((await guiTep(tb.cc, tep6, nho)).j.ket_qua === 'trung', 'gửi lại cùng tệp ⇒ trung');
const b6 = await taiTep(tb.vt, tep6);
kiem(b6.status === 200 && b6.sha === bam(nho) && bam(b6.than) === bam(nho), 'văn thư tải về đúng từng byte');
kiem((await guiTep(tb.cc, uuid7(), nho, 'a.docx')).j.loi === 'tep_bi_tu_choi', 'nội dung không khớp đuôi ⇒ tep_bi_tu_choi');
const lon6 = uuid7();
const lon = pdf(30 * 1024 * 1024);
let luc = Date.now();
const c6 = await guiTep(tb.cc, lon6, lon);
kiem(c6.status === 201, `tải lên 30 MiB: ${c6.status} trong ${Date.now() - luc} ms`);
luc = Date.now();
const d6 = await taiTep(tb.ct, lon6);
kiem(d6.status === 200 && bam(d6.than) === bam(lon), `tải xuống 30 MiB đúng băm trong ${Date.now() - luc} ms`);
// Bản xuất trao đơn vị (N4), lúc cả hai tệp còn sống. HOME tạm: mật khẩu gói thử không vào thư mục khoá thật.
if (process.env.KEK_TEP) {
  await goi('/thu/sao-luu', { v: 1, don_vi: dv });
  const x = mkdtempSync(join(tmpdir(), 'xuat-thu-'));
  try {
    mkdirSync(join(x, 'goi'));
    const ra = execFileSync('node', [join(import.meta.dirname, 'xuat-don-vi.mjs'), '--don-vi', dv, '--ra', join(x, 'goi'), '--moi-truong', 'staging', '--chua-ngung'], {
      env: { ...process.env, HOME: join(x, 'nha') },
      stdio: ['ignore', 'pipe', 'inherit'],
    }).toString();
    kiem(/^ĐẠT: \d+ văn bản, 2 tệp /.test(ra), `bản xuất trao đơn vị: ${ra.split('\n')[0]}`);
  } catch {
    kiem(false, 'bản xuất trao đơn vị');
  } finally {
    rmSync(x, { recursive: true, force: true });
  }
} else kiem(false, 'thiếu KEK_TEP của staging để thử bản xuất');
const [e6] = await lenh(tb.cc, { loai: 'xoa_tep', id: tep6 });
kiem(e6?.ket_qua === 'ap' && e6.ban_ghi?.tep?.length === 1, 'người tải lên xoá tệp trong 24 giờ');
kiem((await taiTep(tb.vt, tep6)).status === 404, 'tệp đã xoá ⇒ 404');
const [f6] = await lenh(tb.vt, { loai: 'xoa_tep', id: lon6 });
kiem(f6?.ket_qua === 'ap', 'văn thư xoá tệp 30 MiB (dọn khỏi R2 sau 30 ngày)');
kiem((await goi(`/thu/don-vi/${dv}`)).j.trang_thai.chuoi_toan_ven === true, 'chuỗi kiểm toán toàn vẹn sau thao tác tệp');

// ---------- VB1: thùng rác (ADR-0023) ----------
const docGet = async (t, duong) => {
  const x = await fetch(`${GOC}${duong}`, { headers: { authorization: `Bearer ${t.phien}` } });
  return x.json();
};
const vbRac = uuid7();
await lenh(tb.ct, { loai: 'tao_van_ban', id: vbRac, du_lieu: { chieu: 'den', trich_yeu: 'Văn bản giả vào thùng rác', bo_phan_chu_tri: bp, nguoi_chu_tri: tk.cc } });
const tepRac = uuid7();
kiem((await guiTep(tb.cc, tepRac, pdf(5000), 'rac.pdf', vbRac)).status === 201, 'văn bản sắp xoá có tệp');
const tuRac = (await goi(`/thu/don-vi/${dv}`)).j.trang_thai.seq;
const thayRac = async (tu) => (await docGet(tb.cc, `/v1/thay-doi?tu=${tu}`)).thay_doi.filter((x) => x.id === vbRac).map((x) => x.loai).join();
const mot = async (t, loai) => { const [k] = await lenh(t, { loai, id: vbRac, base_version: 1 }); return k?.ma_loi ?? k?.ket_qua; };
kiem((await mot(tb.cc, 'xoa_van_ban')) === 'khong_du_quyen', 'công chức xoá văn bản ⇒ khong_du_quyen');
kiem((await mot(tb.vt, 'xoa_van_ban')) === 'ap' && (await thayRac(tuRac)) === 'thu_hoi', 'văn thư xoá ⇒ máy công chức nhận thu_hoi');
const racVt = (await docGet(tb.vt, '/v1/thung-rac')).van_ban.find((x) => x.id === vbRac);
kiem(racVt?.xoa_han === false && (await docGet(tb.cc, '/v1/thung-rac')).van_ban.length === 0, 'thùng rác: văn thư thấy, công chức không thấy');
kiem((await mot(tb.vt, 'khoi_phuc_van_ban')) === 'ap' && (await thayRac(tuRac)) === 'ban_ghi', 'khôi phục ⇒ văn bản về lại máy công chức');
const su = (await docGet(tb.cc, `/v1/lich-su?van_ban=${vbRac}`)).muc;
kiem(su?.map((m) => m.lenh).join() === 'khoi_phuc_van_ban,xoa_van_ban,them_tep,tao_van_ban' && su[2].doi.tep[1] === 'rac.pdf', 'lịch sử sửa đủ bốn lần, mới nhất trước');
await mot(tb.vt, 'xoa_van_ban');
kiem((await mot(tb.vt, 'xoa_han_van_ban')) === 'khong_du_quyen' && (await mot(tb.ct, 'xoa_han_van_ban')) === 'ap', 'chỉ lãnh đạo xoá hẳn được');
kiem((await docGet(tb.ct, `/v1/lich-su?van_ban=${vbRac}`)).loi === 'khong_tim_thay', 'xoá hẳn ⇒ lịch sử không còn');
kiem((await mot(tb.ct, 'khoi_phuc_van_ban')) === 'khong_tim_thay' && (await taiTep(tb.ct, tepRac)).status === 404 && (await thayRac(tuRac)) === 'xoa', 'xoá hẳn ⇒ không khôi phục được, tệp 404, máy nhận xoa');
kiem((await goi(`/thu/don-vi/${dv}`)).j.trang_thai.chuoi_toan_ven === true, 'chuỗi kiểm toán toàn vẹn sau thùng rác');

console.log(soLoi === 0 ? '\nNGHIỆM THU TT1 + TT2 + TT4 mốc A + TT5 mốc A + TT6 mốc A + VB1 + VB2 mốc A (staging): ĐẠT' : `\nNGHIỆM THU TT1 + TT2 + TT4 mốc A + TT5 mốc A + TT6 mốc A + VB1 + VB2 mốc A (staging): ${soLoi} mục TRƯỢT`);
process.exit(soLoi === 0 ? 0 : 1);
