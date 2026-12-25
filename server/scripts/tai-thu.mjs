// Tải thử TT8 trên MÁY NÀY (workerd thật, chỉ dữ liệu giả): 1 đơn vị 50 tài khoản, 20.000 văn bản. KHÔNG chạy trên staging: nạp 20.000 văn bản
// ghi hàng trăm nghìn dòng DO (gói Free cho 100.000 dòng/ngày) và máy chủ chỉ cho 10 lần kích hoạt/15 phút mỗi IP.
//   server/scripts/chay-cuc-bo.sh 8791        (cửa sổ khác)
//   node server/scripts/tai-thu.mjs [so_van_ban=20000] [cong=8791]
// Đo: kích hoạt, nhập, ảnh chụp 50 máy cùng lúc, độ trễ đẩy tới 50 máy, 50 máy nối lại cùng lúc, cỡ bản sao lưu.
/* global WebSocket -- WebSocket của Node (undici), nhận thêm `headers` */
// Trần lệnh ngày (ADR-0026) chặn lượt nhập 20.000 văn bản ⇒ mở máy chủ bằng `BO_TRAN_NGAY=1 server/scripts/chay-cuc-bo.sh`.
import { randomBytes, webcrypto } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as ngu } from 'node:timers/promises';

const SO_VB = Number(process.argv[2] ?? '20000');
const GOC = `http://127.0.0.1:${process.argv[3] ?? '8791'}`;
// Khoá giả của `chay-cuc-bo.sh`, chỉ mở máy chủ cục bộ.
const KHOA = 'test-khoa-thu-cuc-bo-khong-phai-bi-mat-0000';
const LO = 100;

function uuid7() {
  const b = randomBytes(16);
  b.writeUIntBE(Date.now(), 0, 6);
  b[6] = 0x70 | (b[6] & 0x0f);
  b[8] = 0x80 | (b[8] & 0x3f);
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const b64u = (b) => Buffer.from(b).toString('base64url');
const pv = (a, q) => {
  const s = a.toSorted((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? NaN;
};
const inSo = (ten, a) => console.log(`${ten}: ${a.length} mẫu, p50 ${pv(a, 0.5).toFixed(0)} ms, p95 ${pv(a, 0.95).toFixed(0)} ms, tối đa ${Math.max(...a).toFixed(0)} ms`);
let soLoi = 0;
function kiem(dk, moTa) {
  console.log(`${dk ? 'ĐẠT ' : 'TRƯỢT'} ${moTa}`);
  if (!dk) soLoi++;
}

// Mỗi máy một IP giả (máy chủ cục bộ tin tiêu đề này; biên Cloudflare thì không) ⇒ đo năng lực máy chủ, không đo giới hạn theo IP.
async function goi(duong, than, khoa = KHOA, ip = '192.0.2.1') {
  const t0 = performance.now();
  const r = await fetch(`${GOC}${duong}`, {
    method: than === undefined ? 'GET' : 'POST',
    headers: { 'cf-connecting-ip': ip, ...(khoa === null ? {} : { authorization: `Bearer ${khoa}` }), ...(than === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(than === undefined ? {} : { body: JSON.stringify(than) }),
  });
  const chu = await r.text();
  return { status: r.status, j: JSON.parse(chu), co: chu.length, ms: performance.now() - t0 };
}

// ---------- đơn vị: 10 bộ phận, 3 lãnh đạo, 3 văn thư, 10 trưởng bộ phận, 34 công chức ----------
const dv = uuid7();
const bp = Array.from({ length: 10 }, () => uuid7());
const nguoi = Array.from({ length: 50 }, (_, i) => {
  const vai = i < 3 ? 'lanh_dao' : i < 6 ? 'van_thu' : i < 16 ? 'truong_bo_phan' : 'cong_chuc';
  return { id: uuid7(), ho_ten: `Người Giả ${i}`, vai_tro: vai, ...(vai === 'lanh_dao' ? {} : { bo_phan: bp[i % 10] }) };
});
const tao = await goi('/thu/don-vi', { v: 1, don_vi: { id: dv, ten: 'THỬ Tải TT8' }, bo_phan: bp.map((id, i) => ({ id, ten: `Bộ phận ${i}` })), tai_khoan: nguoi });
kiem(tao.status === 201, 'khởi tạo đơn vị 50 tài khoản');

async function moPhien(t) {
  const tt = await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: t.id }, null, t.ip);
  const ky = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, t.khoa.privateKey, new TextEncoder().encode(`tmylink-phien-v1\n${t.id}\n${tt.j.thach_thuc}\napi-thu-tmylink.tsumind.com`));
  const p = await goi('/v1/phien', { v: 1, thiet_bi: t.id, thach_thuc: tt.j.thach_thuc, chu_ky: b64u(ky) }, null, t.ip);
  if (p.status !== 200 && p.status !== 201) throw new Error(`phiên: ${p.status} ${JSON.stringify(p.j)}`);
  t.phien = p.j.phien;
}

const treKichHoat = [];
async function kichHoat(n, i) {
  const ma = (await goi('/thu/ma-kich-hoat', { v: 1, don_vi: dv, tai_khoan: n.id })).j.ma.ma;
  const khoa = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const spki = b64u(await webcrypto.subtle.exportKey('spki', khoa.publicKey));
  const ip = `198.51.100.${i + 1}`;
  const t0 = performance.now();
  const r = await goi('/v1/thiet-bi/kich-hoat', { v: 1, ma, khoa_cong_khai: spki, ten_thiet_bi: `Máy ${i}`, nen_tang: 'windows' }, null, ip);
  if (r.status !== 201) throw new Error(`kích hoạt ${i}: ${r.status} ${JSON.stringify(r.j)}`);
  const t = { id: r.j.thiet_bi, khoa, ip, nguoi: n };
  await moPhien(t);
  treKichHoat.push(performance.now() - t0);
  return t;
}
const may = await Promise.all(nguoi.map(kichHoat));
inSo('Kích hoạt + mở phiên, 50 máy cùng lúc', treKichHoat);

// ---------- nhập văn bản: 3 lãnh đạo giao việc luôn, lô 100 ----------
const treLo = [];
const soLo = Math.ceil(SO_VB / LO);
const vbCua = [];
let loKe = 0;
const t0Nhap = performance.now();
await Promise.all(
  may.slice(0, 3).map(async (t) => {
    while (loKe < soLo) {
      const l = loKe++;
      const lenh = Array.from({ length: LO }, (_, k) => {
        const n = l * LO + k;
        const chu = nguoi[16 + (n % 34)];
        const id = uuid7();
        if (n < 60) vbCua.push(id);
        return {
          khoa: uuid7(),
          loai: 'tao_van_ban',
          id,
          du_lieu: {
            chieu: n % 4 === 0 ? 'di' : 'den',
            so_ky_hieu: `${n}/UBND-VP`,
            co_quan_ban_hanh: 'Cơ quan giả lập số liệu',
            ngay_ban_hanh: '2026-12-01',
            trich_yeu: `Về việc triển khai nhiệm vụ giả lập số ${n} phục vụ tải thử hệ thống, yêu cầu các bộ phận báo cáo kết quả thực hiện đúng hạn`,
            bo_phan_chu_tri: chu.bo_phan,
            nguoi_chu_tri: chu.id,
            han_xu_ly: '2099-01-31',
          },
        };
      });
      for (;;) {
        const r = await goi('/v1/lenh', { v: 1, lenh }, t.phien, t.ip);
        // Giới hạn tần suất thật vẫn bật: chờ hết cửa sổ rồi gửi lại cùng lô (idempotent).
        if (r.status === 429) {
          await ngu(5000);
          continue;
        }
        const hong = r.status === 200 ? r.j.ket_qua.filter((k) => k.ket_qua !== 'ap').length : LO;
        if (hong > 0) throw new Error(`lô ${l}: ${r.status} ${JSON.stringify(r.j).slice(0, 300)}`);
        treLo.push(r.ms);
        break;
      }
    }
  }),
);
console.log(`Nhập ${soLo * LO} văn bản: ${((performance.now() - t0Nhap) / 1000).toFixed(0)} giây`);
inSo('Mỗi lô 100 lệnh tạo', treLo);

// ---------- ảnh chụp đầu tiên: 50 máy cùng lúc ----------
await Promise.all(may.map(moPhien));
const treAnh = { ca_so: [], mot_phan: [] };
const treTrang = [];
let nang = 0;
let soTrang = 0;
await Promise.all(
  may.map(async (t) => {
    const t0 = performance.now();
    let trang = null;
    let so = 0;
    let co = 0;
    do {
      const r = await goi(`/v1/anh-chup${trang === null ? '' : `?trang=${encodeURIComponent(trang)}`}`, undefined, t.phien, t.ip);
      if (r.status === 429) {
        await ngu(5000);
        continue;
      }
      if (r.status !== 200) throw new Error(`ảnh chụp: ${r.status} ${JSON.stringify(r.j)}`);
      treTrang.push(r.ms);
      co += r.co;
      so++;
      t.seq = r.j.seq;
      trang = r.j.trang_tiep;
    } while (trang !== null);
    soTrang += so;
    nang = Math.max(nang, co);
    (t.nguoi.vai_tro === 'lanh_dao' || t.nguoi.vai_tro === 'van_thu' ? treAnh.ca_so : treAnh.mot_phan).push(performance.now() - t0);
  }),
);
inSo('Ảnh chụp, người thấy cả sổ', treAnh.ca_so);
inSo('Ảnh chụp, người thấy một phần', treAnh.mot_phan);
inSo('Mỗi trang ảnh chụp', treTrang);
console.log(`Tổng ${soTrang} trang; máy nặng nhất tải ${(nang / 1048576).toFixed(1)} MiB (chưa nén)`);

// ---------- đẩy: 50 máy nghe, 3 văn thư sửa ----------
const nhan = new Map();
function moWs(t) {
  return new Promise((ok, loi) => {
    const ws = new WebSocket(`${GOC.replace('http', 'ws')}/v1/ws?tu=${t.seq}`, { headers: { authorization: `Bearer ${t.phien}`, 'cf-connecting-ip': t.ip } });
    ws.addEventListener('message', (e) => {
      const luc = performance.now();
      if (e.data === 'pong') return;
      const m = JSON.parse(String(e.data));
      if (typeof m.den === 'number') t.seq = m.den;
      for (const x of m.thay_doi ?? []) nhan.get(x.id)?.push(luc);
    });
    ws.addEventListener('open', () => {
      t.ws = ws;
      ok();
    });
    ws.addEventListener('error', () => loi(new Error('ws')));
  });
}
await Promise.all(may.map(moWs));
const treDay = [];
let thieu = 0;
for (const [i, id] of vbCua.entries()) {
  const vt = may[3 + (i % 3)];
  nhan.set(id, []);
  const t0 = performance.now();
  const r = await goi('/v1/lenh', { v: 1, lenh: [{ khoa: uuid7(), loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { ghi_chu_so: `đợt đẩy ${i}` } }] }, vt.phien, vt.ip);
  if (r.j.ket_qua?.[0]?.ket_qua !== 'ap') throw new Error(`sửa: ${JSON.stringify(r.j)}`);
  await ngu(250);
  const a = nhan.get(id) ?? [];
  // Người thấy: 3 lãnh đạo + 3 văn thư + bộ phận chủ trì (trưởng bộ phận, người chủ trì). Ít nhất 8 máy.
  if (a.length < 8) thieu++;
  treDay.push(...a.map((x) => x - t0));
}
inSo('Từ lúc gửi lệnh tới từng máy nhận', treDay);
kiem(thieu === 0, 'mọi thay đổi tới đủ máy có quyền trong 250 ms');
kiem(pv(treDay, 0.95) < 1000, 'p95 đẩy < 1 giây với 50 máy đang nối');

// ---------- cả phòng nối lại cùng lúc (mất điện, đổi mạng) ----------
for (const t of may) t.ws.close(1000);
await ngu(500);
const treNoi = [];
await Promise.all(
  may.map(async (t) => {
    const t0 = performance.now();
    await moPhien(t);
    await moWs(t);
    treNoi.push(performance.now() - t0);
  }),
);
inSo('Nối lại (thách thức + phiên + WebSocket), 50 máy cùng lúc', treNoi);
for (const t of may) t.ws.close(1000);

// ---------- sao lưu ----------
const sl = await goi('/thu/sao-luu', { v: 1, don_vi: dv });
const tt = await goi(`/thu/don-vi/${dv}`);
kiem(sl.j.ket_qua?.[0]?.ket_qua === 'dat', `sao lưu cả đơn vị: ${sl.ms.toFixed(0)} ms`);
console.log(`Trạng thái: ${JSON.stringify({ ...tt.j.trang_thai, bam_du_lieu: undefined })}`);
console.log(soLoi === 0 ? '\nTẢI THỬ TT8 ĐẠT' : `\nTẢI THỬ TT8 TRƯỢT: ${soLoi} mục`);
process.exit(soLoi === 0 ? 0 : 1);
