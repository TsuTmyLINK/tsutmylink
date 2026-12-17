// Kiểm nhanh một bản phát Danh bạ cho vận hành (runbook KHOA-KY-DANH-BA.md): tải tệp như app (GET trần), kiểm chữ ký Ed25519 bằng khoá công
// khai trong ky/wrangler.jsonc (hoặc --khoa) + đầu tệp (`docSoDaKy`, dùng chung Worker ký) + `phat_luc`/`nhom`/`muc` có hình dạng cơ bản.
// KHÔNG thay kiểm lược đồ đầy đủ của app: cái đó là `tmylink-core::directory::verify` (Rust), hai bên khớp nhau qua vector chung
// crates/tmylink-core/tests/danh-ba-ky-vectors.json. Node >= 22.18 tự bỏ kiểu TS khi import ../ky/dinh-dang.ts.
// Dùng:
//   node scripts/kiem-ban-phat.mjs --env staging                      (tải https://danhba-tmylink-thu.tsumind.com/v1/danhba.bin)
//   node scripts/kiem-ban-phat.mjs --env staging --tep <đường.bin>    (kiểm tệp có sẵn)
//   node scripts/kiem-ban-phat.mjs --khoa <base64url,...> --url <URL>
// Mã thoát: 0 đạt; 1 chữ ký/định dạng sai; 2 sai tham số hoặc tải lỗi.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { docSoDaKy, CHU_KY_BYTE } from '../ky/dinh-dang.ts';

const MIEN = { staging: 'danhba-tmylink-thu.tsumind.com', production: 'danhba-tmylink.tsumind.com' };
const thamSo = (ten) => {
  const i = process.argv.indexOf(ten);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const thoat = (ma, thongBao) => {
  console.error(thongBao);
  process.exit(ma);
};

const env = thamSo('--env');
if (env && !(env in MIEN)) thoat(2, '--env phải là staging hoặc production');
let khoa = thamSo('--khoa');
if (!khoa && env) {
  const goc = fileURLToPath(new URL('..', import.meta.url));
  const cfg = JSON.parse(
    readFileSync(`${goc}ky/wrangler.jsonc`, 'utf8')
      .split('\n')
      .filter((d) => !d.trim().startsWith('//'))
      .join('\n'),
  );
  khoa = (env === 'staging' ? cfg.env?.staging : cfg)?.vars?.KHOA_CONG_KHAI;
}
if (!khoa) thoat(2, 'Thiếu khoá công khai (--khoa, hoặc --env có KHOA_CONG_KHAI trong ky/wrangler.jsonc)');

const congKhai = await Promise.all(
  khoa
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => {
      const raw = Buffer.from(k, 'base64url');
      if (raw.length !== 32) thoat(2, `Khoá công khai không đủ 32 byte: ${k}`);
      return crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    }),
);

let bin;
const tep = thamSo('--tep');
if (tep) {
  try {
    bin = new Uint8Array(readFileSync(tep));
  } catch (e) {
    thoat(2, `Không đọc được tệp: ${String(e)}`);
  }
} else {
  const url = thamSo('--url') ?? (env ? `https://${MIEN[env]}/v1/danhba.bin` : undefined);
  if (!url) thoat(2, 'Thiếu --url, --tep hoặc --env');
  if (!url.startsWith('https://')) thoat(2, 'Chỉ tải qua https:// (như app)');
  // Như app: GET trần, không cookie/token/tham số, không theo chuyển hướng.
  const r = await fetch(url, { redirect: 'error', cache: 'no-store' }).catch((e) => thoat(2, `Tải lỗi: ${String(e)}`));
  if (r.status !== 200) thoat(2, `Tải ${url}: HTTP ${String(r.status)}`);
  console.log(`Tải ${url}: 200, cache-control=${r.headers.get('cache-control') ?? '-'}, content-type=${r.headers.get('content-type') ?? '-'}`);
  bin = new Uint8Array(await r.arrayBuffer());
}

const so = await docSoDaKy(bin, congKhai);
if (so === null) thoat(1, 'KHÔNG ĐẠT: chữ ký hoặc định dạng sai (đừng phục vụ bản này)');
const jsonByte = bin.subarray(CHU_KY_BYTE);
const nd = JSON.parse(new TextDecoder().decode(jsonByte));
// Worker ký LUÔN ghi JSON chuẩn hoá (khoá sắp tăng, gọn): dựng lại phải ra đúng byte nhận. Bắt trùng khoá (JSON.parse lấy giá trị cuối).
// Chặt hơn app (app kiểm theo byte nhận, không đòi chuẩn hoá) - có chủ ý: tệp không chuẩn hoá không phải do Worker ký sinh ra.
const sap = (v) => (Array.isArray(v) ? v.map(sap) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sap(v[k])])) : v);
if (Buffer.compare(Buffer.from(JSON.stringify(sap(nd))), Buffer.from(jsonByte)) !== 0) thoat(1, 'KHÔNG ĐẠT: JSON không chuẩn hoá (trùng khoá/sai thứ tự/khoảng trắng) - không phải bản do Worker ký dựng');
if (typeof nd.phat_luc !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(nd.phat_luc)) thoat(1, 'KHÔNG ĐẠT: phat_luc không phải giờ UTC ISO');
if (!Array.isArray(nd.nhom) || !Array.isArray(nd.muc)) thoat(1, 'KHÔNG ĐẠT: thiếu mảng nhom/muc');
console.log(`ĐẠT (kiểm nhanh: chữ ký, đầu tệp, JSON chuẩn hoá; CHƯA kiểm lược đồ đầy đủ như app): bản số ${String(so)}, phát lúc ${String(nd.phat_luc)}, ${String(nd.nhom?.length)} nhóm, ${String(nd.muc?.length)} mục, ${String(bin.length)} byte`);
