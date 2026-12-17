#!/usr/bin/env node
// Nhập MỘT LẦN danh bạ từ gói cấu hình (`packs/*.json`) vào nháp Danh bạ hệ thống trên D1 (QT3). KHÔNG phải route HTTP.
//
//   node scripts/nhap-tu-goi.mjs --env staging --goi ../packs/an-giang-nui-cam.json      (cần `npm run build:wasm` trước)
//
// Giữ `key` (app ghép mục đã cài theo khoá này); BỎ `monitor`, `monitor_hosts`, tên đơn vị, người ký, dải IP riêng.
// Chỉ chạy khi hai bảng nháp đang trống. Mọi liên kết phải đạt bộ kiểm mức công khai, một mục trượt ⇒ không ghi gì.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BAM_GOC, bamDong } from './tao-chu-dau-tien.mjs';

const q = (s) => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);
const KET = ['dat', 'cu-phap', 'noi-bo', 'bi-mat'];

function boKiemUrl() {
  const w = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('../worker/gen/kiem-url.wasm', import.meta.url))), {}).exports;
  return (url) => {
    const byte = new TextEncoder().encode(url);
    if (byte.length > 2048 || /\p{Cs}/u.test(url)) return 'cu-phap';
    new Uint8Array(w.memory.buffer, w.vung_dem(), byte.length).set(byte);
    return KET[w.kiem(byte.length)] ?? 'cu-phap';
  };
}

function chu(v, toiThieu, toiDa, truong) {
  if (typeof v !== 'string') throw new Error(`${truong}: không phải chuỗi`);
  const s = v.normalize('NFC').trim();
  const dai = Array.from(s).length;
  if (dai < toiThieu || dai > toiDa || /[\p{Cc}\p{Cs}]/u.test(s)) throw new Error(`${truong}: độ dài hoặc ký tự không hợp lệ`);
  return s;
}

function khoaHopLe(v, daCo, truong) {
  if (typeof v !== 'string' || !/^[a-z0-9-]{1,64}$/.test(v) || daCo.has(v)) throw new Error(`${truong}: khoá không hợp lệ hoặc trùng`);
  return v;
}

export function taoSqlNhap(goi, { bay, bamTruoc }) {
  const kiem = boKiemUrl();
  const luc = new Date(bay).toISOString();
  const id = () => randomBytes(12).toString('base64url');
  if (!Array.isArray(goi.groups) || !Array.isArray(goi.systems) || goi.groups.length > 200 || goi.systems.length > 2000) throw new Error('groups/systems không hợp lệ');
  const cau = [];
  const nhom = new Map();
  for (const [i, g] of goi.groups.entries()) {
    const khoa = khoaHopLe(g.key, nhom, `groups[${i}].key`);
    const bieuTuong = g.icon ?? '';
    if (typeof bieuTuong !== 'string' || !/^[a-z0-9_]{0,100}$/.test(bieuTuong)) throw new Error(`groups[${i}].icon: không hợp lệ`);
    nhom.set(khoa, id());
    cau.push(`INSERT INTO dm_nhom (id, khoa, ten, bieu_tuong, thu_tu, sua_luc) VALUES (${[nhom.get(khoa), khoa, chu(g.name, 1, 200, `groups[${i}].name`), bieuTuong].map(q).join(', ')}, ${i}, ${q(luc)});`);
  }
  const khoaMuc = new Set();
  const trongNhom = new Map();
  for (const [i, s] of goi.systems.entries()) {
    const khoa = khoaHopLe(s.key, khoaMuc, `systems[${i}].key`);
    khoaMuc.add(khoa);
    const g = s.group ?? null;
    if (g !== null && !nhom.has(g)) throw new Error(`systems[${i}].group: không có nhóm này`);
    // Không in URL trong thông báo lỗi: liên kết trượt có thể mang token.
    const ket = typeof s.url === 'string' ? kiem(s.url) : 'cu-phap';
    if (ket !== 'dat') throw new Error(`systems[${i}].url (${khoa}): trượt bộ kiểm liên kết (${ket})`);
    const thuTu = trongNhom.get(g) ?? 0;
    trongNhom.set(g, thuTu + 1);
    const cot = [id(), khoa, g === null ? null : nhom.get(g), chu(s.name, 1, 200, `systems[${i}].name`), chu(s.description ?? '', 0, 4000, `systems[${i}].description`), s.url, '[]'];
    cau.push(`INSERT INTO dm_muc (id, khoa, nhom_id, ten, mo_ta, url, tu_khoa, sso, an, thu_tu, sua_luc) VALUES (${cot.map(q).join(', ')}, ${s.sso === true ? 1 : 0}, 0, ${thuTu}, ${q(luc)});`);
  }
  const dong = { luc, ai: 'lenh-mot-lan', hanh_dong: 'danh_ba.nhap_tu_goi', doi_tuong: 'danh-ba', ly_do: 'lenh-mot-lan', truoc: null, sau: JSON.stringify({ nhom: goi.groups.length, muc: goi.systems.length }) };
  const bam = bamDong(bamTruoc, dong);
  // Hai câu đầu chặn cả lệnh: rào chắn bảng trống, rồi dòng kiểm toán (Worker vừa ghi xen ⇒ UNIQUE bam_truoc).
  // Đánh dấu nháp từ lệnh (migration 0004): khi luật hai người có hiệu lực, tài khoản `chu` không tự phát hành bản này.
  cau.push(`INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('nhap_chua_duyet', '1', ${q(luc)}) ON CONFLICT (khoa) DO UPDATE SET gia_tri = '1', sua_luc = excluded.sua_luc;`);
  cau.unshift(
    'INSERT INTO rao_chan (ok) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM dm_nhom) AND NOT EXISTS (SELECT 1 FROM dm_muc) THEN 1 END;',
    'DELETE FROM rao_chan;',
    `INSERT INTO kiem_toan (luc, ai, hanh_dong, doi_tuong, ly_do, truoc, sau, bam_truoc, bam) VALUES (${[dong.luc, dong.ai, dong.hanh_dong, dong.doi_tuong, dong.ly_do, dong.truoc, dong.sau, bamTruoc, bam].map(q).join(', ')});`,
  );
  return { sql: cau.join('\n'), bam, soNhom: goi.groups.length, soMuc: goi.systems.length };
}

function thamSo(argv) {
  const o = { env: null, goi: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--env' || a === '--goi') o[a.slice(2)] = argv[++i] ?? null;
    else throw new Error(`tham số lạ: ${a}`);
  }
  if (o.env !== 'staging' && o.env !== 'production') throw new Error('--env staging|production (bắt buộc, không mặc định)');
  if (!o.goi) throw new Error('--goi <tệp packs/*.json> bắt buộc');
  return o;
}

function wrangler(env, them) {
  const db = env === 'staging' ? 'tsutmylink-quantri-thu' : 'tsutmylink-quantri';
  const args = ['wrangler', 'd1', 'execute', db, '--remote', '--json', ...(env === 'staging' ? ['--env', 'staging'] : []), ...them];
  const ra = execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  // wrangler >= 4.1xx in dòng tiến trình ra stdout khi chạy `--file`, dù có `--json`: chỉ lấy phần JSON (từ dòng bắt đầu bằng `[`/`{`).
  const dau = ra.search(/^[[{]/m);
  return JSON.parse(dau < 0 ? ra : ra.slice(dau));
}

function main() {
  const o = thamSo(process.argv.slice(2));
  const doc = (sql) => wrangler(o.env, ['--command', sql])[0]?.results ?? [];
  const cuoi = doc('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1')[0];
  const kq = taoSqlNhap(JSON.parse(readFileSync(o.goi, 'utf8')), { bay: Date.now(), bamTruoc: cuoi?.bam ?? BAM_GOC });
  if (doc('SELECT (SELECT COUNT(*) FROM dm_nhom) + (SELECT COUNT(*) FROM dm_muc) AS c')[0]?.c !== 0) throw new Error('nháp đã có dữ liệu - lệnh nhập chỉ chạy một lần, khi bảng trống');
  const tam = mkdtempSync(join(tmpdir(), 'tmy-nhap-'));
  try {
    const tep = join(tam, 'lo.sql');
    writeFileSync(tep, kq.sql, { mode: 0o600 });
    wrangler(o.env, ['--file', tep]);
  } finally {
    rmSync(tam, { recursive: true, force: true });
  }
  const sau = doc(`SELECT (SELECT COUNT(*) FROM kiem_toan WHERE bam = '${kq.bam}') AS kt, (SELECT COUNT(*) FROM dm_muc) AS muc`)[0];
  if (sau?.kt !== 1 || sau?.muc !== kq.soMuc) throw new Error('kiểm sau khi ghi KHÔNG khớp - rà D1 và nhật ký kiểm toán trước khi làm tiếp');
  console.log(`Đã nhập ${kq.soNhom} nhóm, ${kq.soMuc} mục vào nháp (${o.env}) + dòng kiểm toán.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (e) {
    console.error(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
