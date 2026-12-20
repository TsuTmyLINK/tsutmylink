#!/usr/bin/env node
// Sao lưu D1 quản trị, mã hoá bằng `age`, và diễn tập khôi phục (QT5; docs/runbooks/SU-CO-QUAN-TRI.md mục 6).
//
//   node scripts/sao-luu-d1.mjs sao-luu --env production --khoa age1... --ra <thư mục>
//   ... | node scripts/sao-luu-d1.mjs dien-tap --tep <tệp .sql.age> --danh-tinh -      (danh tính age đọc từ stdin, không in, không ghi đĩa)
//
// Bản rõ lúc sao lưu nằm trong thư mục tạm 0700 trên bộ nhớ (`XDG_RUNTIME_DIR` hoặc `/dev/shm`; không có thì thư mục tạm của máy), xoá khi xong, khi lỗi
// và khi bị ngắt (SIGINT/SIGTERM/SIGHUP). SIGKILL thì không kịp xoá: lượt chạy sau dọn phần còn lại quá 1 giờ.
// Sao lưu chỉ ĐẠT khi nạp lại được vào SQLite, có dữ liệu, trigger chỉ-thêm còn chặn thật, chuỗi kiểm toán toàn vẹn và nối tiếp bản sao lưu ĐẠT trước đó
// trong cùng thư mục. Không đạt thì vẫn giữ bản mã hoá mang đuôi `-HONG` làm bằng chứng, mã thoát 1.
// Tệp `.json` đi kèm chỉ có siêu dữ liệu (thời điểm, số dòng, băm đầu chuỗi, SHA-256 của bản rõ), không có dữ liệu cá nhân.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, chmodSync, constants as fsHang, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { constants as sqliteHang, DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { kiemChuoi } from '../worker/kiem-toan-bam.ts';

const CSDL = { staging: 'tsutmylink-quantri-thu', production: 'tsutmylink-quantri' };
// Bảng phải có trong mọi bản sao lưu dùng được.
const BANG = ['tai_khoan', 'kiem_toan', 'dm_nhom', 'dm_muc', 'co_he_thong'];
const MOT_GIB = 1073741824;
const DAU_TAM = 'tmy-d1-';
const MOT_GIO_MS = 3600_000;

export const bamSql = (sql) => createHash('sha256').update(sql).digest('hex');

// Nạp bản xuất SQL vào SQLite trong bộ nhớ rồi kiểm. `moc`: băm đầu chuỗi của bản sao lưu trước, phải còn trong chuỗi.
export async function kiemBanSao(sql, moc = null) {
  const db = new DatabaseSync(':memory:');
  try {
    // Không cho SQL nạp vào chạm tệp trên máy (ATTACH).
    if (typeof db.setAuthorizer === 'function') db.setAuthorizer((ma) => (ma === sqliteHang.SQLITE_ATTACH ? sqliteHang.SQLITE_DENY : sqliteHang.SQLITE_OK));
    else if (/^\s*ATTACH\b/im.test(sql)) throw new Error('bản xuất có lệnh ATTACH');
    // Bản xuất có thể chèn bảng con trước bảng cha ⇒ tắt ép khoá ngoại lúc nạp, kiểm lại sau.
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(sql);
    const coBang = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    const thieu = BANG.filter((b) => !coBang.has(b));
    if (thieu.length > 0) throw new Error(`thiếu bảng: ${thieu.join(', ')}`);
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('integrity_check không đạt');
    if (db.prepare('PRAGMA foreign_key_check').all().length > 0) throw new Error('khoá ngoại hỏng');
    const dong = db.prepare('SELECT * FROM kiem_toan ORDER BY id').all();
    if (dong.length === 0) throw new Error('nhật ký kiểm toán rỗng');
    if (db.prepare("SELECT COUNT(*) AS c FROM tai_khoan WHERE vai_tro = 'chu'").get()?.c === 0) throw new Error('không có tài khoản Chủ hệ thống');
    const chuoi = await kiemChuoi(dong);
    if (!chuoi.ok) throw new Error(`chuỗi kiểm toán hỏng tại dòng ${chuoi.hong_tai}`);
    if (moc !== null && !dong.some((d) => d.bam === moc)) throw new Error('chuỗi kiểm toán không nối tiếp bản sao lưu trước: nhật ký đã bị dựng lại hoặc cắt bớt');
    const kq = {
      so_dong: Object.fromEntries(BANG.map((b) => [b, Number(db.prepare(`SELECT COUNT(*) AS c FROM ${b}`).get()?.c ?? 0)])),
      dau_chuoi: dong.at(-1).bam,
      sha256: bamSql(sql),
    };
    // Thử sửa, xoá thật trên bản trong bộ nhớ: trigger phải chặn, không chỉ có tên.
    for (const cau of ["UPDATE kiem_toan SET ly_do = 'thu'", 'DELETE FROM kiem_toan']) {
      let biChan = false;
      try {
        db.exec(cau);
      } catch (e) {
        biChan = /chi-them/.test(String(e));
      }
      if (!biChan) throw new Error('trigger chỉ-thêm của nhật ký kiểm toán không còn chặn');
    }
    return kq;
  } finally {
    db.close();
  }
}

// Băm đầu chuỗi của bản sao lưu ĐẠT mới nhất cùng CSDL trong thư mục (tên tệp mang thời điểm ISO nên xếp theo chữ là theo giờ).
export function mocTruoc(thuMuc, csdl) {
  const tep = readdirSync(thuMuc).filter((t) => t.startsWith(`${csdl}-2`) && t.endsWith('.json')).sort().at(-1);
  return tep === undefined ? null : JSON.parse(readFileSync(join(thuMuc, tep), 'utf8')).dau_chuoi;
}

function thamSo(argv, cho) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const ten = (argv[i] ?? '').replace(/^--/, '');
    if (!cho.includes(ten) || argv[i + 1] === undefined) throw new Error(`tham số lạ hoặc thiếu giá trị: ${argv[i]}`);
    o[ten] = argv[i + 1];
  }
  for (const t of cho) if (o[t] === undefined) throw new Error(`--${t} bắt buộc`);
  return o;
}

function gocTam() {
  for (const t of [process.env.XDG_RUNTIME_DIR, '/dev/shm']) {
    try {
      if (t) {
        accessSync(t, fsHang.W_OK);
        return t;
      }
    } catch {
      // thử nơi kế
    }
  }
  return tmpdir();
}

// Thư mục tạm của lượt trước bị giết giữa chừng (quá 1 giờ, của chính người chạy).
function donTamCu(goc) {
  for (const t of readdirSync(goc).filter((x) => x.startsWith(DAU_TAM))) {
    const s = statSync(join(goc, t), { throwIfNoEntry: false });
    if (s?.isDirectory() && s.uid === process.getuid?.() && Date.now() - s.mtimeMs > MOT_GIO_MS) rmSync(join(goc, t), { recursive: true, force: true });
  }
}

// Bất đồng bộ để bộ xử lý tín hiệu còn chạy được trong lúc chờ lệnh con. `detached`: lệnh con có nhóm tiến trình riêng để ngắt được cả cháu (npx → wrangler).
let dangChay = null;
function chay(lenh, args, env = process.env) {
  return new Promise((xong, hong) => {
    dangChay = spawn(lenh, args, { stdio: ['ignore', 'ignore', 'inherit'], env, detached: true });
    dangChay.on('error', hong);
    dangChay.on('close', (ma) => {
      dangChay = null;
      if (ma === 0) xong();
      else hong(new Error(`${lenh} thoát với mã ${ma}`));
    });
  });
}

function ngatLenhCon() {
  if (!dangChay?.pid) return;
  try {
    process.kill(-dangChay.pid, 'SIGKILL');
  } catch {
    // đã thoát
  }
}

async function saoLuu(argv) {
  const o = thamSo(argv, ['env', 'khoa', 'ra']);
  if (!Object.hasOwn(CSDL, o.env)) throw new Error('--env staging|production');
  const csdl = CSDL[o.env];
  if (!/^age1[0-9a-z]{58}$/.test(o.khoa)) throw new Error('--khoa phải là khoá CÔNG KHAI age (age1...)');
  mkdirSync(o.ra, { recursive: true, mode: 0o700 });
  process.umask(0o077);
  const goc = gocTam();
  donTamCu(goc);
  const luc = new Date().toISOString();
  const tam = mkdtempSync(join(goc, DAU_TAM));
  const don = () => rmSync(tam, { recursive: true, force: true });
  for (const [tin, ma] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(tin, () => {
      ngatLenhCon();
      don();
      process.exit(ma);
    });
  }
  try {
    const ro = join(tam, 'd1.sql');
    // WRANGLER_WRITE_LOGS=false: nhật ký wrangler ghi cả URL tải bản xuất (dùng được trong 1 giờ, không cần token).
    await chay('npx', ['wrangler', 'd1', 'export', csdl, '--remote', '-y', '--output', ro, ...(o.env === 'staging' ? ['--env', 'staging'] : [])], { ...process.env, WRANGLER_WRITE_LOGS: 'false' });
    const moc = mocTruoc(o.ra, csdl);
    let kq = null;
    let loi = null;
    try {
      kq = await kiemBanSao(readFileSync(ro, 'utf8'), moc);
    } catch (e) {
      loi = e;
    }
    const ten = join(o.ra, `${csdl}-${luc.replace(/[:.]/g, '-')}${loi === null ? '' : '-HONG'}`);
    await chay('age', ['-r', o.khoa, '-o', `${ten}.sql.age`, ro]);
    chmodSync(`${ten}.sql.age`, 0o600);
    if (loi !== null) throw new Error(`bản xuất KHÔNG ĐẠT (${loi.message}). Giữ làm bằng chứng: ${ten}.sql.age. Xem SU-CO-QUAN-TRI.md mục 5`);
    writeFileSync(`${ten}.json`, `${JSON.stringify({ csdl, luc, moc, ...kq }, null, 2)}\n`, { mode: 0o600 });
    console.log(`ĐẠT: ${ten}.sql.age\n${JSON.stringify(kq.so_dong)}, băm đầu chuỗi ${kq.dau_chuoi}\n${moc === null ? 'CHƯA có bản sao lưu trước trong thư mục này để so chuỗi' : `Nối tiếp bản trước, mốc ${moc}`}`);
  } finally {
    don();
  }
}

async function dienTap(argv) {
  const o = thamSo(argv, ['tep', 'danh-tinh']);
  const cu = JSON.parse(readFileSync(o.tep.replace(/\.sql\.age$/, '.json'), 'utf8'));
  // `--danh-tinh -`: age đọc danh tính từ stdin; bản rõ chỉ ở bộ nhớ.
  const sql = execFileSync('age', ['-d', '-i', o['danh-tinh'], o.tep], { encoding: 'utf8', maxBuffer: MOT_GIB, stdio: ['inherit', 'pipe', 'inherit'] });
  // So trước khi chạy SQL: ai có khoá công khai cũng tạo được một tệp giải mã được.
  if (cu.sha256 !== bamSql(sql)) throw new Error('bản giải mã KHÔNG khớp siêu dữ liệu lúc sao lưu');
  const kq = await kiemBanSao(sql, cu.dau_chuoi);
  console.log(`ĐẠT: giải mã và nạp lại được ${basename(o.tep)} (${cu.csdl}, ${cu.luc})\n${JSON.stringify(kq.so_dong)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [lenh, ...argv] = process.argv.slice(2);
  const viec = lenh === 'sao-luu' ? saoLuu : lenh === 'dien-tap' ? dienTap : () => Promise.reject(new Error('lệnh: sao-luu | dien-tap'));
  viec(argv).catch((e) => {
    console.error(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  });
}
