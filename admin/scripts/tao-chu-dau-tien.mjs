#!/usr/bin/env node
// Lệnh một lần (ADR-0019 mục 2.3 "Phân cấp"): tạo tài khoản Chủ hệ thống ĐẦU TIÊN, hoặc - với `--khan-cap` - cửa khẩn cấp cấp lại cho
// một Chủ hệ thống đã mất hết passkey (runbook cửa khẩn cấp, CONTROL_PLANE.md mục 3). KHÔNG phải route HTTP: ghi thẳng D1 bằng
// `wrangler d1 execute`, cùng MỘT lô với dòng kiểm toán nối vào chuỗi băm. Chỉ chủ dự án chạy.
//
//   node scripts/tao-chu-dau-tien.mjs --env staging --email <email Access> --ten "<tên>" --ra ~/.config/tsumind/quantri-moi.txt [--khan-cap [--tat-hai-nguoi]]
//
// Liên kết kích hoạt (một lần, hạn 24 giờ) KHÔNG in ra màn hình: ghi vào tệp `--ra` quyền 600. Mở liên kết bằng đúng email Access đã khai.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BAM_GOC = '0'.repeat(64);
const HAN_MS = 24 * 60 * 60 * 1000;

const b64url = (b) => Buffer.from(b).toString('base64url');
const sha256Hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const q = (s) => (s === null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);

// PHẢI khớp worker/kiem-toan-bam.ts (test/api.test.ts kiểm chéo bằng kiemChuoi).
export function bamDong(bamTruoc, d) {
  return sha256Hex(JSON.stringify([bamTruoc, d.luc, d.ai, d.hanh_dong, d.doi_tuong, d.ly_do, d.truoc, d.sau]));
}

export function kiemDauVao({ email, ten }) {
  const e = String(email ?? '').trim().toLowerCase();
  if (!/^[^\s@']{1,64}@[^\s@']{1,190}$/.test(e)) throw new Error('email không hợp lệ');
  const t = String(ten ?? '').trim();
  // eslint-disable-next-line no-control-regex
  if (t.length < 1 || t.length > 80 || /[\u0000-\u001f\u007f]/.test(t)) throw new Error('tên không hợp lệ (1-80 ký tự, một dòng)');
  return { email: e, ten: t };
}

// Sinh SQL (một lô) + mã liên kết. `hienCo` = tài khoản chủ trùng email (chỉ khi khẩn cấp); `soChu` = số tài khoản chủ hiện có.
export function taoSql({ email, ten, bay, bamTruoc, khanCap, tatHaiNguoi = false, hienCo, soChu, ma = b64url(randomBytes(32)) }) {
  const luc = new Date(bay).toISOString();
  const het = new Date(bay + HAN_MS).toISOString();
  const bamMa = sha256Hex(ma);
  const cau = [];
  let dong;
  if (!khanCap) {
    if (soChu > 0) throw new Error('đã có Chủ hệ thống - lệnh tạo đầu tiên chỉ chạy một lần (mất passkey ⇒ --khan-cap)');
    const id = b64url(randomBytes(12));
    cau.push(
      `INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, tao_luc, tao_boi, sua_luc) VALUES (${q(id)}, ${q(email)}, ${q(ten)}, 'chu', 'cho_kich_hoat', ${q(b64url(randomBytes(16)))}, ${q(luc)}, 'lenh-mot-lan', ${q(luc)});`,
      `INSERT INTO loi_moi (bam, tai_khoan_id, email, loai, het_han, tao_luc, tao_boi) VALUES (${q(bamMa)}, ${q(id)}, ${q(email)}, 'kich_hoat', ${q(het)}, ${q(luc)}, 'lenh-mot-lan');`,
    );
    dong = { luc, ai: 'lenh-mot-lan', hanh_dong: 'tai_khoan.tao_chu_dau_tien', doi_tuong: `tk:${id}`, ly_do: 'lenh-mot-lan', truoc: null, sau: JSON.stringify({ email, ten, vai_tro: 'chu' }) };
  } else {
    if (!hienCo || hienCo.vai_tro !== 'chu') throw new Error('--khan-cap chỉ dành cho tài khoản Chủ hệ thống đã có, đúng email');
    const id = hienCo.id;
    cau.push(
      `UPDATE passkey SET thu_hoi_luc = ${q(luc)} WHERE tai_khoan_id = ${q(id)} AND thu_hoi_luc IS NULL;`,
      `UPDATE phien SET thu_hoi_luc = ${q(luc)} WHERE tai_khoan_id = ${q(id)} AND thu_hoi_luc IS NULL;`,
      `UPDATE loi_moi SET huy_luc = ${q(luc)} WHERE tai_khoan_id = ${q(id)} AND dung_luc IS NULL AND huy_luc IS NULL;`,
      `UPDATE tai_khoan SET trang_thai = 'cho_kich_hoat', xoa_luc = NULL, sua_luc = ${q(luc)} WHERE id = ${q(id)};`,
      `INSERT INTO loi_moi (bam, tai_khoan_id, email, loai, het_han, tao_luc, tao_boi) VALUES (${q(bamMa)}, ${q(id)}, ${q(email)}, 'cap_lai', ${q(het)}, ${q(luc)}, 'cua-khan-cap');`,
    );
    // Không còn ai duyệt được đề nghị tắt ⇒ chỉ cửa khẩn cấp tắt được chế độ hai người.
    if (tatHaiNguoi) cau.push(`UPDATE co_he_thong SET gia_tri = '0', sua_luc = ${q(luc)} WHERE khoa = 'hai_nguoi';`);
    dong = { luc, ai: 'cua-khan-cap', hanh_dong: 'cua_khan_cap.cap_lai', doi_tuong: `tk:${id}`, ly_do: 'runbook cua khan cap', truoc: null, sau: JSON.stringify({ passkey: 'thu-hoi-het', ...(tatHaiNguoi ? { hai_nguoi: '0' } : {}) }) };
  }
  const bam = bamDong(bamTruoc, dong);
  // Dòng kiểm toán đứng ĐẦU: nếu nó trượt (Worker vừa ghi xen ⇒ UNIQUE bam_truoc) thì lệnh dừng trước mọi thay đổi trạng thái,
  // kể cả khi `wrangler d1 execute --file` không chạy như một giao dịch. Sau khi chạy, main() đọc lại dòng đó để kiểm.
  cau.unshift(
    `INSERT INTO kiem_toan (luc, ai, hanh_dong, doi_tuong, ly_do, truoc, sau, bam_truoc, bam) VALUES (${[dong.luc, dong.ai, dong.hanh_dong, dong.doi_tuong, dong.ly_do, dong.truoc, dong.sau, bamTruoc, bam].map(q).join(', ')});`,
  );
  return { sql: cau.join('\n'), ma, bam };
}

function thamSo(argv) {
  const o = { env: null, email: null, ten: null, ra: null, khanCap: false, tatHaiNguoi: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--khan-cap') o.khanCap = true;
    else if (a === '--tat-hai-nguoi') o.tatHaiNguoi = true;
    else if (['--env', '--email', '--ten', '--ra'].includes(a)) o[a.slice(2)] = argv[++i] ?? null;
    else throw new Error(`tham số lạ: ${a}`);
  }
  if (o.env !== 'staging' && o.env !== 'production') throw new Error('--env staging|production (bắt buộc, không mặc định)');
  if (o.tatHaiNguoi && !o.khanCap) throw new Error('--tat-hai-nguoi chỉ đi kèm --khan-cap');
  if (!o.ra) throw new Error('--ra <tệp> bắt buộc: liên kết ghi vào tệp quyền 600, không in ra màn hình');
  return o;
}

function wrangler(env, them) {
  const db = env === 'staging' ? 'tsutmylink-quantri-thu' : 'tsutmylink-quantri';
  const args = ['wrangler', 'd1', 'execute', db, '--remote', '--json', ...(env === 'staging' ? ['--env', 'staging'] : []), ...them];
  return JSON.parse(execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
}

function main() {
  const o = thamSo(process.argv.slice(2));
  const { email, ten } = kiemDauVao(o);
  const doc = (sql) => wrangler(o.env, ['--command', sql])[0]?.results ?? [];
  const chu = doc("SELECT id, email, vai_tro FROM tai_khoan WHERE vai_tro = 'chu'");
  const cuoi = doc('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1')[0];
  const { sql, ma, bam } = taoSql({
    email,
    ten,
    bay: Date.now(),
    bamTruoc: cuoi?.bam ?? BAM_GOC,
    khanCap: o.khanCap,
    tatHaiNguoi: o.tatHaiNguoi,
    hienCo: chu.find((c) => c.email === email) ?? null,
    soChu: chu.length,
  });
  const tam = mkdtempSync(join(tmpdir(), 'tmy-chu-'));
  try {
    const tep = join(tam, 'lo.sql');
    writeFileSync(tep, sql, { mode: 0o600 });
    wrangler(o.env, ['--file', tep]);
  } finally {
    rmSync(tam, { recursive: true, force: true });
  }
  // Tìm đúng dòng của mình, không so đuôi chuỗi (Worker có thể vừa ghi thêm dòng khác).
  const sau = doc(`SELECT COUNT(*) AS c FROM kiem_toan WHERE bam = '${bam}'`)[0];
  const lm = doc(`SELECT COUNT(*) AS c FROM loi_moi WHERE bam = '${createHash('sha256').update(ma, 'utf8').digest('hex')}'`)[0];
  if (sau?.c !== 1 || lm?.c !== 1) throw new Error('kiểm sau khi ghi KHÔNG khớp (dòng kiểm toán hoặc lời mời) - không dùng liên kết, rà nhật ký rồi chạy lại');
  const mien = o.env === 'staging' ? 'quantri-tmylink-thu.tsumind.com' : 'quantri-tmylink.tsumind.com';
  writeFileSync(o.ra, `https://${mien}/kich-hoat#${ma}\n`, { mode: 0o600 });
  chmodSync(o.ra, 0o600);
  console.log(`Đã ghi D1 (${o.env}) + dòng kiểm toán. Liên kết kích hoạt một lần, hạn 24 giờ: trong tệp ${o.ra} (600). Dùng xong hãy xoá tệp.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (e) {
    console.error(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
