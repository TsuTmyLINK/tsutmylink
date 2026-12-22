// Nghiệm thu TT3 trên STAGING (chỉ dữ liệu giả): hai thiết bị thật (khoá P-256, phiên ký thách thức) - văn thư ghi qua `POST /v1/lenh`, công
// chức nghe `GET /v1/ws`. Đo độ trễ từ lúc lệnh trả `ap` (và từ lúc gửi) tới lúc máy kia nhận sự kiện; kiểm thu hồi qua WebSocket khi giao lại
// việc, đóng 4409 khi quyền đổi, kéo `thay-doi` khớp sự kiện đã đẩy.
// Cần: KHOA_THU (secret staging) nạp từ tệp env, KHÔNG in.
//   set -a; . ~/.config/tsumind/tsutmylink-api-thu.env; set +a
//   node scripts/do-tre-thu.mjs [so_lan=50]
// Giới hạn theo IP 60/phút ⇒ mỗi lần ghi cách nhau ~1,3 giây.
/* global WebSocket -- WebSocket của Node (undici), nhận thêm `headers` để gửi Bearer trên yêu cầu nâng cấp */
import { randomBytes, webcrypto } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as ngu } from 'node:timers/promises';

const GOC = 'https://api-thu-tmylink.tsumind.com';
const MIEN = 'api-thu-tmylink.tsumind.com';
const SO_LAN = Number(process.argv[2] ?? '50');
const { KHOA_THU } = process.env;
if (!KHOA_THU || KHOA_THU.length < 32) throw new Error('thiếu KHOA_THU (nạp tệp env staging)');

function uuid7() {
  const b = randomBytes(16);
  b.writeUIntBE(Date.now(), 0, 6);
  b[6] = 0x70 | (b[6] & 0x0f);
  b[8] = 0x80 | (b[8] & 0x3f);
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const b64u = (b) => Buffer.from(b).toString('base64url');

async function goi(duong, than, khoa = KHOA_THU) {
  const r = await fetch(`${GOC}${duong}`, {
    method: than === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${khoa}`, ...(than === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(than === undefined ? {} : { body: JSON.stringify(than) }),
  });
  return { status: r.status, j: await r.json() };
}

let soLoi = 0;
function kiem(dk, moTa) {
  console.log(`${dk ? 'ĐẠT ' : 'TRƯỢT'} ${moTa}`);
  if (!dk) soLoi++;
}

const dv = uuid7();
const bp = { a: uuid7(), b: uuid7() };
const tk = { vt: uuid7(), ct: uuid7(), cc: uuid7() };
const tao = await goi('/thu/don-vi', {
  v: 1,
  don_vi: { id: dv, ten: `THỬ Nghiệm thu TT3 ${new Date().toISOString().slice(0, 16)}` },
  bo_phan: [
    { id: bp.a, ten: 'Văn phòng' },
    { id: bp.b, ten: 'Địa chính' },
  ],
  tai_khoan: [
    { id: tk.vt, ho_ten: 'Văn thư Giả', vai_tro: 'van_thu', bo_phan: bp.a },
    { id: tk.ct, ho_ten: 'Chủ tịch Giả', vai_tro: 'lanh_dao' },
    { id: tk.cc, ho_ten: 'Công chức Giả', vai_tro: 'cong_chuc', bo_phan: bp.a },
  ],
});
kiem(tao.status === 201, `khởi tạo đơn vị giả ${dv}`);

async function kichHoat(taiKhoan) {
  const ma = (await goi('/thu/ma-kich-hoat', { v: 1, don_vi: dv, tai_khoan: taiKhoan })).j.ma.ma;
  const khoa = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const spki = b64u(await webcrypto.subtle.exportKey('spki', khoa.publicKey));
  const r = await fetch(`${GOC}/v1/thiet-bi/kich-hoat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ v: 1, ma, khoa_cong_khai: spki, ten_thiet_bi: 'Máy thử TT3', nen_tang: 'windows' }),
  });
  const t = { id: (await r.json()).thiet_bi, khoa };
  const tt = (await (await fetch(`${GOC}/v1/phien/thach-thuc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, thiet_bi: t.id }) })).json()).thach_thuc;
  const ky = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, khoa.privateKey, new TextEncoder().encode(`tmylink-phien-v1\n${t.id}\n${tt}\n${MIEN}`));
  const p = await fetch(`${GOC}/v1/phien`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, thiet_bi: t.id, thach_thuc: tt, chu_ky: b64u(ky) }) });
  const pj = await p.json();
  t.phien = pj.phien;
  t.seq = pj.seq_hien_tai;
  return t;
}

const vt = await kichHoat(tk.vt);
const ct = await kichHoat(tk.ct);
const cc = await kichHoat(tk.cc);
kiem(Boolean(vt.phien && ct.phien && cc.phien), 'kích hoạt + phiên cho văn thư, chủ tịch, công chức');

const lenh = async (t, ...lo) => (await goi('/v1/lenh', { v: 1, lenh: lo.map((l) => ({ khoa: uuid7(), du_lieu: {}, ...l })) }, t.phien)).j.ket_qua;
const vb = uuid7();
const [k0] = await lenh(ct, { loai: 'tao_van_ban', id: vb, du_lieu: { chieu: 'den', trich_yeu: 'Đo độ trễ', bo_phan_chu_tri: bp.a, nguoi_chu_tri: tk.cc } });
kiem(k0?.ket_qua === 'ap', 'chủ tịch tạo văn bản giao công chức');

// Ảnh chụp như app khởi đầu.
const anh = await goi('/v1/anh-chup', undefined, cc.phien);
kiem(anh.status === 200 && anh.j.ban_ghi.some((b) => b.id === vb), 'ảnh chụp của công chức có văn bản được giao');
let conTro = anh.j.seq;

const ws = new WebSocket(`${GOC.replace('https', 'wss')}/v1/ws?tu=${conTro}`, { headers: { authorization: `Bearer ${cc.phien}` } });
const hang = [];
const cho = [];
ws.addEventListener('message', (e) => {
  if (e.data === 'pong') return;
  const x = { luc: performance.now(), m: JSON.parse(String(e.data)) };
  const c = cho.shift();
  if (c) c(x);
  else hang.push(x);
});
const daDong = new Promise((ok) => ws.addEventListener('close', ok));
await new Promise((ok, loi) => {
  ws.addEventListener('open', ok);
  ws.addEventListener('error', loi);
});
kiem(true, 'WebSocket mở bằng Bearer trên yêu cầu nâng cấp');
const nhan = (ms = 5000) => {
  const x = hang.shift();
  if (x) return Promise.resolve(x);
  return Promise.race([new Promise((ok) => cho.push(ok)), ngu(ms).then(() => null)]);
};

ws.send('ping');
await ngu(300);

const treAp = [];
const treGui = [];
let version = 1;
for (let i = 0; i < SO_LAN; i++) {
  await ngu(1300);
  const t0 = performance.now();
  const [k] = await lenh(vt, { loai: 'sua_thong_tin_so', id: vb, base_version: version, du_lieu: { ghi_chu_so: `lần ${i}` } });
  const t1 = performance.now();
  if (k?.ket_qua !== 'ap') {
    kiem(false, `lần ${i}: lệnh ${JSON.stringify(k)}`);
    break;
  }
  version++;
  const x = await nhan();
  if (x === null) {
    kiem(false, `lần ${i}: không nhận sự kiện trong 5 giây`);
    continue;
  }
  const p = x.m.thay_doi?.find((t) => t.id === vb);
  if (p?.du_lieu?.ghi_chu_so !== `lần ${i}`) kiem(false, `lần ${i}: sự kiện sai nội dung`);
  conTro = x.m.den;
  treAp.push(Math.max(0, x.luc - t1));
  treGui.push(x.luc - t0);
}

const pv = (a, q) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? NaN;
};
const f = (n) => `${n.toFixed(0)} ms`;
console.log(`Mẫu: ${treAp.length}/${SO_LAN}`);
console.log(`Từ lúc lệnh trả ap: p50 ${f(pv(treAp, 0.5))}, p95 ${f(pv(treAp, 0.95))}, tối đa ${f(Math.max(...treAp))}`);
console.log(`Từ lúc gửi lệnh:    p50 ${f(pv(treGui, 0.5))}, p95 ${f(pv(treGui, 0.95))}, tối đa ${f(Math.max(...treGui))}`);
kiem(treAp.length === SO_LAN && pv(treAp, 0.95) < 1000, 'p95 (từ ap tới máy kia) < 1 giây');

// Kéo HTTP khớp: không còn gì mới sau con trỏ đã nhận qua WebSocket.
const keo = await goi(`/v1/thay-doi?tu=${conTro}`, undefined, cc.phien);
kiem(keo.status === 200 && keo.j.thay_doi.length === 0, 'kéo thay-doi từ con trỏ WebSocket: không thiếu sự kiện');

// Giao lại sang bộ phận b ⇒ công chức nhận thu_hoi qua WebSocket.
await ngu(1300);
const [kg] = await lenh(ct, { loai: 'giao_viec', id: vb, base_version: version, du_lieu: { bo_phan_chu_tri: bp.b, nguoi_chu_tri: null } });
const th = await nhan();
kiem(kg?.ket_qua === 'ap' && th?.m.thay_doi?.some((t) => t.id === vb && t.loai === 'thu_hoi'), 'giao lại việc ⇒ thu_hoi tới máy công chức');

// Không còn thấy: lần sửa kế KHÔNG tới máy công chức.
await ngu(1300);
await lenh(vt, { loai: 'sua_thong_tin_so', id: vb, base_version: version + 1, du_lieu: { ghi_chu_so: 'sau thu hồi' } });
kiem((await nhan(2000)) === null, 'văn bản ngoài phạm vi đổi ⇒ máy công chức không nhận gì');

ws.close(1000);
await daDong;
console.log(soLoi === 0 ? '\nNGHIỆM THU TT3 (máy chủ) ĐẠT' : `\nNGHIỆM THU TT3 TRƯỢT: ${soLoi} mục`);
process.exit(soLoi === 0 ? 0 : 1);
