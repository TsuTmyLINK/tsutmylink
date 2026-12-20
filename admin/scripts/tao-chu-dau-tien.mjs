#!/usr/bin/env node
// Lệnh một lần (ADR-0019 mục 2.3 "Phân cấp"): tạo tài khoản Chủ hệ thống ĐẦU TIÊN, hoặc - với `--khan-cap` - cửa khẩn cấp cấp lại cho
// một Chủ hệ thống bị khoá/xoá hoặc mất hộp thư (runbook cửa khẩn cấp, CONTROL_PLANE.md mục 3). KHÔNG phải route HTTP: ghi thẳng D1 bằng
// `wrangler d1 execute`, cùng MỘT lô với dòng kiểm toán nối vào chuỗi băm. Chỉ chủ dự án chạy.
//
//   node scripts/tao-chu-dau-tien.mjs --env staging --email <email Access> --ten "<tên>" [--khan-cap [--email-cu <email cũ>] [--tat-hai-nguoi] [--go-dong-bang]]
//
// Từ QT2b (ADR-0020): không còn liên kết kích hoạt. Email phải có trong policy Access (cả hai ứng dụng) thì mới vào được trang.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BAM_GOC = '0'.repeat(64);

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

// Sinh SQL (một lô). `hienCo` = tài khoản chủ khớp email (hoặc `emailCu` khi đổi email - chỉ khi khẩn cấp); `soChu` = số tài khoản chủ.
// Từ QT2b (ADR-0020) không còn liên kết mời/passkey: tài khoản chủ có hiệu lực ngay khi email đó vào được Cloudflare Access.
export function taoSql({ email, ten, bay, bamTruoc, khanCap, tatHaiNguoi = false, goDongBang = false, dangDongBang = false, soPhatHanh = 1, emailCu = null, hienCo, soChu }) {
  const luc = new Date(bay).toISOString();
  const cau = [];
  let dong;
  if (!khanCap) {
    if (soChu > 0) throw new Error('đã có Chủ hệ thống - lệnh tạo đầu tiên chỉ chạy một lần (mất quyền vào ⇒ --khan-cap)');
    if (emailCu) throw new Error('--email-cu chỉ đi kèm --khan-cap');
    const id = b64url(randomBytes(12));
    cau.push(
      `INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, tao_luc, tao_boi, sua_luc) VALUES (${q(id)}, ${q(email)}, ${q(ten)}, 'chu', 'hoat_dong', ${q(b64url(randomBytes(16)))}, ${q(luc)}, 'lenh-mot-lan', ${q(luc)});`,
    );
    dong = { luc, ai: 'lenh-mot-lan', hanh_dong: 'tai_khoan.tao_chu_dau_tien', doi_tuong: `tk:${id}`, ly_do: 'lenh-mot-lan', truoc: null, sau: JSON.stringify({ email, ten, vai_tro: 'chu' }) };
  } else {
    if (!hienCo || hienCo.vai_tro !== 'chu') throw new Error('--khan-cap chỉ dành cho tài khoản Chủ hệ thống đã có, đúng email (hoặc --email-cu)');
    const id = hienCo.id;
    // Mở lại tài khoản chủ (khoá/xoá bởi kẻ chiếm) và - khi mất hộp thư cũ - đổi sang email mới đã thêm vào policy Access.
    cau.push(`UPDATE tai_khoan SET trang_thai = 'hoat_dong', xoa_luc = NULL, email = ${q(email)}, sua_luc = ${q(luc)} WHERE id = ${q(id)};`);
    // Không còn ai duyệt được đề nghị tắt ⇒ chỉ cửa khẩn cấp tắt được chế độ hai người.
    if (tatHaiNguoi) cau.push(`UPDATE co_he_thong SET gia_tri = '0', sua_luc = ${q(luc)} WHERE khoa = 'hai_nguoi';`);
    // Gỡ đóng băng trong trang cần người phát hành khác duyệt; hệ một người thì chỉ gỡ được ở đây (ADR-0019 mục 2.3), sau khi đã xử lý xong sự cố.
    if (goDongBang && !dangDongBang) throw new Error('--go-dong-bang: hệ không đóng băng');
    if (goDongBang && soPhatHanh >= 2 && !tatHaiNguoi) throw new Error('--go-dong-bang: còn từ hai người phát hành, gỡ bằng đề nghị trong trang (không còn ai duyệt được ⇒ thêm --tat-hai-nguoi)');
    if (goDongBang) cau.push(`UPDATE co_he_thong SET gia_tri = '0', sua_luc = ${q(luc)} WHERE khoa = 'dong_bang';`);
    const sau = { trang_thai: 'hoat_dong', ...(emailCu ? { email } : {}), ...(tatHaiNguoi ? { hai_nguoi: '0' } : {}), ...(goDongBang ? { dong_bang: '0' } : {}) };
    dong = { luc, ai: 'cua-khan-cap', hanh_dong: 'cua_khan_cap.mo_lai', doi_tuong: `tk:${id}`, ly_do: 'runbook cua khan cap', truoc: emailCu || goDongBang ? JSON.stringify({ ...(emailCu ? { email: emailCu } : {}), ...(goDongBang ? { dong_bang: '1' } : {}) }) : null, sau: JSON.stringify(sau) };
  }
  const bam = bamDong(bamTruoc, dong);
  // Dòng kiểm toán đứng ĐẦU: nếu nó trượt (Worker vừa ghi xen ⇒ UNIQUE bam_truoc) thì lệnh dừng trước mọi thay đổi trạng thái,
  // kể cả khi `wrangler d1 execute --file` không chạy như một giao dịch. Sau khi chạy, main() đọc lại dòng đó để kiểm.
  cau.unshift(
    `INSERT INTO kiem_toan (luc, ai, hanh_dong, doi_tuong, ly_do, truoc, sau, bam_truoc, bam) VALUES (${[dong.luc, dong.ai, dong.hanh_dong, dong.doi_tuong, dong.ly_do, dong.truoc, dong.sau, bamTruoc, bam].map(q).join(', ')});`,
  );
  return { sql: cau.join('\n'), bam };
}

function thamSo(argv) {
  const o = { env: null, email: null, ten: null, 'email-cu': null, khanCap: false, tatHaiNguoi: false, goDongBang: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--khan-cap') o.khanCap = true;
    else if (a === '--tat-hai-nguoi') o.tatHaiNguoi = true;
    else if (a === '--go-dong-bang') o.goDongBang = true;
    else if (['--env', '--email', '--ten', '--email-cu'].includes(a)) o[a.slice(2)] = argv[++i] ?? null;
    else throw new Error(`tham số lạ: ${a}`);
  }
  if (o.env !== 'staging' && o.env !== 'production') throw new Error('--env staging|production (bắt buộc, không mặc định)');
  if ((o.tatHaiNguoi || o.goDongBang) && !o.khanCap) throw new Error('--tat-hai-nguoi và --go-dong-bang chỉ đi kèm --khan-cap');
  return o;
}

function wrangler(env, them) {
  const db = env === 'staging' ? 'tsutmylink-quantri-thu' : 'tsutmylink-quantri';
  const args = ['wrangler', 'd1', 'execute', db, '--remote', '--json', ...(env === 'staging' ? ['--env', 'staging'] : []), ...them];
  const ra = execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  // wrangler >= 4.1xx in dòng tiến trình (`├ Checking...`) ra stdout khi chạy `--file`, dù có `--json`: chỉ lấy phần JSON (từ dòng bắt đầu bằng `[`/`{`).
  const dau = ra.search(/^[[{]/m);
  return JSON.parse(dau < 0 ? ra : ra.slice(dau));
}

function main() {
  const o = thamSo(process.argv.slice(2));
  const { email, ten } = kiemDauVao(o);
  const doc = (sql) => wrangler(o.env, ['--command', sql])[0]?.results ?? [];
  const chu = doc("SELECT id, email, vai_tro FROM tai_khoan WHERE vai_tro = 'chu'");
  const cuoi = doc('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1')[0];
  const emailCu = o['email-cu'] ? kiemDauVao({ email: o['email-cu'], ten }).email : null;
  const { sql, bam } = taoSql({
    email,
    ten,
    bay: Date.now(),
    bamTruoc: cuoi?.bam ?? BAM_GOC,
    khanCap: o.khanCap,
    tatHaiNguoi: o.tatHaiNguoi,
    goDongBang: o.goDongBang,
    dangDongBang: doc("SELECT gia_tri FROM co_he_thong WHERE khoa = 'dong_bang'")[0]?.gia_tri === '1',
    // Không tính chính tài khoản chủ đang mở lại hai lần: chủ luôn là một người phát hành sau lệnh này.
    soPhatHanh: 1 + doc("SELECT id, email FROM tai_khoan WHERE vai_tro IN ('chu', 'quan_tri') AND trang_thai = 'hoat_dong' AND xoa_luc IS NULL").filter((t) => t.email !== (emailCu ?? email)).length,
    emailCu,
    hienCo: chu.find((c) => c.email === (emailCu ?? email)) ?? null,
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
  if (sau?.c !== 1) throw new Error('kiểm sau khi ghi KHÔNG khớp (dòng kiểm toán) - rà nhật ký rồi chạy lại');
  console.log(`Đã ghi D1 (${o.env}) + dòng kiểm toán. Thêm ${email} vào policy CẢ HAI ứng dụng Access (runbook QUAN-TRI-HA-TANG.md) rồi vào trang.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (e) {
    console.error(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
