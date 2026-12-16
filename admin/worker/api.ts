// API tài khoản, passkey, phiên, phân quyền (Phase QT2, ADR-0019 mục 2.3). Chỉ GET (đọc) và POST (ghi).
// Thứ tự kiểm ở mỗi đường: JWT Access (index.ts) ⇒ phiên khớp email Access (L3) ⇒ CSRF (ghi) ⇒ tần suất ⇒ quyền từ CSDL (L4, mặc định
// từ chối) ⇒ phân cấp ⇒ xác thực lại / thử thách gắn hành động (L6) ⇒ luật hai người ⇒ ghi cùng dòng kiểm toán (L7).
import type { DanhTinhAccess } from './access-jwt';
import { chuanHoaEmail } from './access-jwt';
import type { Env } from './env';
import { ghiLo, tomTat } from './kiem-toan';
import { kiemChuoi, type DongDaGhi } from './kiem-toan-bam';
import {
  idPhanHoi,
  kiemDangKy,
  kiemXacThuc,
  layThuThach,
  luuThuThach,
  tuyChonDangKy,
  tuyChonXacThuc,
  rp,
  type KhoaDaLuu,
} from './passkey';
import { json } from './phan-hoi';
import { cookieXoa, docCookie, docPhien, kiemCsrf, taoPhien, xacThucLaiConHan, type PhienDoc } from './phien';
import { capDuoc, duoc, GAN_HANH_DONG, tacDongDuoc, vaiPhatHanh, type HanhDong } from './quyen';
import { donTanSuat, TRAN_LIEN_KET, TRAN_PASSKEY, vuotTran, type Tran } from './tan-suat';
import { b64url, bangNhau, isoLuc, maNgauNhien, msTuIso, sha256Hex } from './tien-ich';

export const HAN_LOI_MOI_MS = 24 * 60 * 60 * 1000;
export const CHO_DE_NGHI_MS = 24 * 60 * 60 * 1000;
// Đề nghị đã duyệt phải được thực hiện trong 7 ngày kể từ lúc tạo, quá hạn ⇒ tạo lại.
export const HAN_DE_NGHI_MS = 7 * 24 * 60 * 60 * 1000;
const THAN_TOI_DA = 16 * 1024;

type KetQua = { res: Response; ma: string };

interface Ngu {
  req: Request;
  env: Env;
  db: D1Database;
  bay: number;
  email: string;
  ip: string;
  // Thân yêu cầu đã đọc XONG trước khi lấy `bay` và đọc phiên (giữ thân lại không kéo dài được phiên hay cửa sổ 5 phút).
  than: string;
  // Rào chắn đặt đầu MỌI lô ghi của yêu cầu này (xem `ghi`): trạng thái đã dùng để xét quyền phải còn nguyên lúc ghi.
  rao: D1PreparedStatement[];
}

interface NguPhien extends Ngu {
  phien: PhienDoc;
  ai: string;
}

class LoiApi extends Error {
  constructor(
    readonly status: number,
    readonly ma: string,
  ) {
    super(ma);
  }
}

const loi = (status: number, ma: string): never => {
  throw new LoiApi(status, ma);
};

// Rào chắn: câu lệnh đặt ĐẦU lô, làm cả lô thất bại (⇒ 409 `xung-dot`) nếu điều kiện SQL sai lúc ghi.
function raoChan(db: D1Database, dieuKien: string, ...thamSo: unknown[]): D1PreparedStatement[] {
  return [db.prepare(`INSERT INTO rao_chan (ok) SELECT CASE WHEN (${dieuKien}) THEN 1 END`).bind(...thamSo), db.prepare('DELETE FROM rao_chan')];
}

// "Vân tay" một tài khoản (?1 = id): mọi thứ dùng để xét phân cấp và tư cách người phát hành.
const VAN_TAY_TK = `IFNULL((SELECT vai_tro || '|' || trang_thai || '|' || IFNULL(xoa_luc, '') || '|' || email FROM tai_khoan WHERE id = ?1), '')
  || '|' || (SELECT COUNT(*) FROM passkey WHERE tai_khoan_id = ?1 AND thu_hoi_luc IS NULL)`;

const SQL_NGUOI_PHAT_HANH = `SELECT t.id FROM tai_khoan t WHERE t.vai_tro IN ('chu', 'quan_tri') AND t.trang_thai = 'hoat_dong'
  AND t.xoa_luc IS NULL AND (SELECT COUNT(*) FROM passkey p WHERE p.tai_khoan_id = t.id AND p.thu_hoi_luc IS NULL) >= 2`;

// Thêm cờ hai người + việc hệ đã có hai người phát hành hay chưa (cờ tự bật ở lô riêng sau khi thêm khoá).
const VAN_TAY = `${VAN_TAY_TK} || '|' || IFNULL((SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'), '')
  || '|' || (SELECT COUNT(*) >= 2 FROM (${SQL_NGUOI_PHAT_HANH}))`;

// Phiên còn hiệu lực với ĐÚNG vai trò + email đã đọc, passkey mở phiên chưa bị thu hồi.
const PHIEN_CON = `EXISTS (SELECT 1 FROM phien p JOIN tai_khoan t ON t.id = p.tai_khoan_id JOIN passkey k ON k.id = p.passkey_id
  WHERE p.id = ? AND p.thu_hoi_luc IS NULL AND k.thu_hoi_luc IS NULL AND t.trang_thai = 'hoat_dong' AND t.xoa_luc IS NULL
  AND t.vai_tro = ? AND t.email = ?)`;
const LA_NGUOI_PHAT_HANH = `? IN (${SQL_NGUOI_PHAT_HANH})`;

// ---------- Đọc đầu vào ----------

// Đọc thân theo luồng, dừng ngay khi vượt trần (thân kiểu chunked không có content-length).
async function docChuThan(req: Request): Promise<string> {
  if (!req.body) return '';
  const doc = (req.body as ReadableStream<Uint8Array>).getReader();
  const giaiMa = new TextDecoder();
  let s = '';
  let tong = 0;
  for (;;) {
    const { done, value } = await doc.read();
    if (done) return s + giaiMa.decode();
    tong += value.byteLength;
    if (tong > THAN_TOI_DA) {
      await doc.cancel();
      return loi(413, 'qua-lon');
    }
    s += giaiMa.decode(value, { stream: true });
  }
}

function docThan(n: Ngu): Record<string, unknown> {
  if (!(n.req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) loi(415, 'kieu-noi-dung');
  try {
    const v: unknown = JSON.parse(n.than);
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* rơi xuống lỗi chung */
  }
  return loi(400, 'than-khong-hop-le');
}

// Chuỗi chữ một dòng, cắt khoảng trắng, không ký tự điều khiển.
function chu(v: unknown, toiThieu: number, toiDa: number, ma: string): string {
  if (typeof v !== 'string') return loi(400, ma);
  const s = v.trim();
  // eslint-disable-next-line no-control-regex
  if (s.length < toiThieu || s.length > toiDa || /[\u0000-\u001f\u007f]/.test(s)) return loi(400, ma);
  return s;
}

const lyDo = (v: unknown) => chu(v, 3, 500, 'ly-do');
const tenHienThi = (v: unknown) => chu(v, 1, 80, 'ten');

function emailMoi(v: unknown): string {
  const s = chuanHoaEmail(chu(v, 3, 254, 'email'));
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(s)) loi(400, 'email');
  return s;
}

// ---------- Truy vấn ----------

interface TaiKhoan {
  id: string;
  email: string;
  ten: string;
  vai_tro: string;
  trang_thai: string;
  webauthn_id: string;
  xoa_luc: string | null;
  tao_luc: string;
}

async function taiKhoan(db: D1Database, id: string): Promise<TaiKhoan | null> {
  return db.prepare('SELECT id, email, ten, vai_tro, trang_thai, webauthn_id, xoa_luc, tao_luc FROM tai_khoan WHERE id = ?').bind(id).first<TaiKhoan>();
}

async function khoaCua(db: D1Database, taiKhoanId: string): Promise<KhoaDaLuu[]> {
  const r = await db
    .prepare('SELECT id, khoa_cong, dem, transports FROM passkey WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL')
    .bind(taiKhoanId)
    .all<KhoaDaLuu>();
  return r.results;
}

// Người phát hành = vai trò phát hành + đang hoạt động + ≥ 2 passkey còn hiệu lực (ADR-0019 mục 2.3).
async function nguoiPhatHanh(db: D1Database): Promise<Set<string>> {
  const r = await db.prepare(SQL_NGUOI_PHAT_HANH).all<{ id: string }>();
  return new Set(r.results.map((x) => x.id));
}

async function coHaiNguoi(db: D1Database): Promise<boolean> {
  const r = await db.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").first<{ gia_tri: string }>();
  return r?.gia_tri === '1';
}

// Luật hai người có hiệu lực: cờ đang bật, HOẶC chưa từng có dòng cờ mà đã đủ hai người (lô tự bật cờ của yêu cầu khác chưa kịp ghi).
async function canHaiNguoi(db: D1Database): Promise<boolean> {
  const r = await db.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").first<{ gia_tri: string }>();
  return r ? r.gia_tri === '1' : (await nguoiPhatHanh(db)).size >= 2;
}

// Cờ bền: tự bật LẦN ĐẦU có hai người phát hành; đã tắt (qua đề nghị đã duyệt) thì không tự bật lại.
async function capNhatCoHaiNguoi(db: D1Database, bay: number): Promise<void> {
  const r = await db.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").first<{ gia_tri: string }>();
  if (r) return;
  const ds = await nguoiPhatHanh(db);
  if (ds.size < 2) return;
  try {
    await ghiLo(
      db,
      [db.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('hai_nguoi', '1', ?)").bind(isoLuc(bay))],
      { luc: isoLuc(bay), ai: 'he-thong', hanh_dong: 'he_thong.bat_hai_nguoi', doi_tuong: 'co:hai_nguoi', ly_do: 'tu-bat', truoc: null, sau: tomTat({ gia_tri: '1' }) },
    );
  } catch (e) {
    if (!/UNIQUE|PRIMARY/i.test(String(e))) throw e; // lô khác vừa bật
  }
}

// ---------- Kiểm toán + tần suất ----------

// Điểm ghi DUY NHẤT của các đường API: tự gắn rào chắn của yêu cầu vào đầu lô.
async function ghi(n: Ngu, ai: string, hanhDong: string, doiTuong: string, cau: D1PreparedStatement[], p: { lyDo?: string | null; truoc?: Record<string, unknown> | null; sau?: Record<string, unknown> | null } = {}) {
  await ghiLo(n.db, n.rao.concat(cau), {
    luc: isoLuc(n.bay),
    ai,
    hanh_dong: hanhDong,
    doi_tuong: doiTuong,
    ly_do: p.lyDo ?? null,
    truoc: tomTat(p.truoc ?? null),
    sau: tomTat(p.sau ?? null),
  });
}

async function aiAccess(email: string): Promise<string> {
  return `access:${(await sha256Hex(`ai:${email}`)).slice(0, 16)}`;
}

async function chanTanSuat(n: Ngu, t: Tran): Promise<void> {
  const kq = await vuotTran(n.db, t, [`email:${n.email}`, `ip:${n.ip}`], n.bay);
  if (!kq.vuot) return;
  if (kq.lanDau) await ghi(n, await aiAccess(n.email), 'tan_suat.vuot', `nhom:${t.nhom}`, []);
  loi(429, 'qua-nhieu-lan');
}

// ---------- Xác thực lại + thử thách gắn hành động (L6) ----------

function canXacThucLai(n: NguPhien): void {
  if (!xacThucLaiConHan(n.phien, n.bay)) loi(401, 'can-xac-thuc-lai');
}

// Băm chuẩn của một hành động: loại + đối tượng + nội dung (khoá sắp xếp, giá trị chuỗi).
export async function bamHanhDong(loai: string, doiTuong: string, noiDung: Readonly<Record<string, string>>): Promise<string> {
  const khoa = Object.keys(noiDung).sort();
  return sha256Hex(JSON.stringify([loai, doiTuong, khoa.map((k) => [k, noiDung[k]])]));
}

function noiDungChuoi(v: unknown): Record<string, string> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return loi(400, 'noi-dung');
  const o: Record<string, string> = {};
  const ds = Object.entries(v as Record<string, unknown>);
  if (ds.length > 8) loi(400, 'noi-dung');
  for (const [k, x] of ds) {
    if (typeof x !== 'string' || k.length > 40 || x.length > 500) loi(400, 'noi-dung');
    o[k] = x as string;
  }
  return o;
}

async function xacMinhKhoa(n: NguPhien, phanHoi: unknown, thuThach: string): Promise<{ id: string; dem: number }> {
  const id = idPhanHoi(phanHoi);
  const khoa = id ? (await khoaCua(n.db, n.phien.tai_khoan_id)).find((k) => k.id === id) : undefined;
  const dem = khoa ? await kiemXacThuc(n.env, phanHoi, thuThach, khoa) : null;
  if (!khoa || dem === null) {
    await ghi(n, n.ai, 'xac_thuc_lai.that_bai', `tk:${n.phien.tai_khoan_id}`, []);
    return loi(401, 'xac-thuc-that-bai');
  }
  return { id: khoa.id, dem };
}

// Kiểm assertion gắn đúng hành động (dùng một lần). Trả câu lệnh cập nhật bộ đếm để gộp vào lô của hành động.
async function kiemGanHanhDong(n: NguPhien, xacThuc: unknown, loai: string, doiTuong: string, noiDung: Record<string, string>): Promise<D1PreparedStatement> {
  if (typeof xacThuc !== 'object' || xacThuc === null) return loi(401, 'can-xac-thuc-hanh-dong');
  const x = xacThuc as { thu_thach_id?: unknown; phan_hoi?: unknown };
  await chanTanSuat(n, TRAN_PASSKEY);
  const t = await layThuThach(n.db, x.thu_thach_id, 'xac_thuc_lai', n.email, n.bay);
  if (!t || t.phien_id !== n.phien.id || t.bam_hanh_dong !== (await bamHanhDong(loai, doiTuong, noiDung))) return loi(401, 'can-xac-thuc-hanh-dong');
  const k = await xacMinhKhoa(n, x.phan_hoi, t.thu_thach);
  return n.db.prepare('UPDATE passkey SET dem = ?, dung_luc = ? WHERE id = ?').bind(k.dem, isoLuc(n.bay), k.id);
}

// ---------- Hành động trên tài khoản (dùng chung cho đường trực tiếp và đề nghị đã duyệt) ----------

type HanhDongGiam =
  | 'tai_khoan.khoa'
  | 'tai_khoan.xoa'
  | 'tai_khoan.doi_vai_tro'
  | 'tai_khoan.cap_lai'
  | 'tai_khoan.doi_email'
  | 'tai_khoan.thu_hoi_passkey'
  | 'passkey.thu_hoi'
  | 'he_thong.tat_hai_nguoi';

const LAM_GIAM: ReadonlySet<string> = new Set<HanhDongGiam>([
  'tai_khoan.khoa',
  'tai_khoan.xoa',
  'tai_khoan.doi_vai_tro',
  'tai_khoan.cap_lai',
  'tai_khoan.doi_email',
  'tai_khoan.thu_hoi_passkey',
  'passkey.thu_hoi',
  'he_thong.tat_hai_nguoi',
]);

function huyPhienVaLoiMoi(db: D1Database, id: string, luc: string): D1PreparedStatement[] {
  return [
    db.prepare('UPDATE phien SET thu_hoi_luc = ? WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL').bind(luc, id),
    db.prepare('UPDATE loi_moi SET huy_luc = ? WHERE tai_khoan_id = ? AND dung_luc IS NULL AND huy_luc IS NULL').bind(luc, id),
  ];
}

async function taoLoiMoi(db: D1Database, tk: { id: string; email: string }, loai: 'kich_hoat' | 'cap_lai', boi: string, bay: number) {
  const ma = maNgauNhien(32);
  const cau = db
    .prepare('INSERT INTO loi_moi (bam, tai_khoan_id, email, loai, het_han, tao_luc, tao_boi) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(await sha256Hex(ma), tk.id, tk.email, loai, isoLuc(bay + HAN_LOI_MOI_MS), isoLuc(bay), boi);
  return { cau, ma, het_han: isoLuc(bay + HAN_LOI_MOI_MS) };
}

const lienKet = (env: Env, ma: string) => `https://${env.TEN_MIEN}/kich-hoat#${ma}`;

// Có làm số người phát hành giảm không (so trước/sau theo cùng định nghĩa với SQL_NGUOI_PHAT_HANH).
async function lamGiam(db: D1Database, hd: string, doiTuong: string, noiDung: Record<string, string>): Promise<boolean> {
  if (hd === 'he_thong.tat_hai_nguoi') return true;
  const ds = await nguoiPhatHanh(db);
  if (!ds.has(doiTuong)) return false;
  if (hd === 'tai_khoan.doi_vai_tro') return !vaiPhatHanh(noiDung['vai_tro'] ?? '');
  if (hd === 'tai_khoan.thu_hoi_passkey' || hd === 'passkey.thu_hoi') return (await khoaCua(db, doiTuong)).length - 1 < 2;
  return true;
}

// Thực thi một hành động đã qua mọi kiểm. `them` là câu lệnh phụ gộp cùng lô (bộ đếm passkey, đánh dấu đề nghị).
async function apDung(n: NguPhien, hd: HanhDongGiam | 'tai_khoan.mo_khoa' | 'tai_khoan.khoi_phuc', doiTuong: string, nd: Record<string, string>, ly: string, them: D1PreparedStatement[]): Promise<Record<string, unknown>> {
  const luc = isoLuc(n.bay);
  const db = n.db;
  if (hd === 'he_thong.tat_hai_nguoi') {
    await ghi(n, n.ai, hd, 'co:hai_nguoi', them.concat([db.prepare("UPDATE co_he_thong SET gia_tri = '0', sua_luc = ? WHERE khoa = 'hai_nguoi'").bind(luc)]), {
      lyDo: ly,
      truoc: { gia_tri: '1' },
      sau: { gia_tri: '0' },
    });
    return { ok: true };
  }
  const tk = await taiKhoan(db, doiTuong);
  if (!tk) return loi(404, 'khong-co');
  const dt = `tk:${tk.id}`;
  switch (hd) {
    case 'tai_khoan.khoa':
      if (tk.trang_thai === 'khoa') return loi(409, 'da-khoa');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare("UPDATE tai_khoan SET trang_thai = 'khoa', sua_luc = ? WHERE id = ?").bind(luc, tk.id)], huyPhienVaLoiMoi(db, tk.id, luc)), {
        lyDo: ly,
        truoc: { trang_thai: tk.trang_thai },
        sau: { trang_thai: 'khoa' },
      });
      return { ok: true };
    case 'tai_khoan.mo_khoa': {
      if (tk.trang_thai !== 'khoa') return loi(409, 'chua-khoa');
      const moi = (await khoaCua(db, tk.id)).length > 0 ? 'hoat_dong' : 'cho_kich_hoat';
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET trang_thai = ?, sua_luc = ? WHERE id = ?').bind(moi, luc, tk.id)]), {
        lyDo: ly,
        truoc: { trang_thai: 'khoa' },
        sau: { trang_thai: moi },
      });
      return { ok: true };
    }
    case 'tai_khoan.xoa':
      if (tk.xoa_luc) return loi(409, 'da-xoa');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET xoa_luc = ?, sua_luc = ? WHERE id = ?').bind(luc, luc, tk.id)], huyPhienVaLoiMoi(db, tk.id, luc)), {
        lyDo: ly,
        truoc: { xoa_luc: null },
        sau: { xoa_luc: luc },
      });
      return { ok: true };
    case 'tai_khoan.khoi_phuc':
      if (!tk.xoa_luc) return loi(409, 'chua-xoa');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET xoa_luc = NULL, sua_luc = ? WHERE id = ?').bind(luc, tk.id)]), {
        lyDo: ly,
        truoc: { xoa_luc: tk.xoa_luc },
        sau: { xoa_luc: null },
      });
      return { ok: true };
    case 'tai_khoan.doi_vai_tro': {
      const vai = nd['vai_tro'] ?? '';
      if (tk.vai_tro === vai) return loi(409, 'khong-doi');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET vai_tro = ?, sua_luc = ? WHERE id = ?').bind(vai, luc, tk.id)]), {
        lyDo: ly,
        truoc: { vai_tro: tk.vai_tro },
        sau: { vai_tro: vai },
      });
      return { ok: true };
    }
    case 'tai_khoan.doi_email': {
      const email = nd['email'] ?? '';
      if (tk.email === email) return loi(409, 'khong-doi');
      const trung = await db.prepare('SELECT 1 AS c FROM tai_khoan WHERE email = ?').bind(email).first();
      if (trung) return loi(409, 'email-da-co');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET email = ?, sua_luc = ? WHERE id = ?').bind(email, luc, tk.id)], huyPhienVaLoiMoi(db, tk.id, luc)), {
        lyDo: ly,
        truoc: { email: tk.email },
        sau: { email },
      });
      return { ok: true };
    }
    case 'tai_khoan.cap_lai': {
      if (tk.xoa_luc) return loi(409, 'da-xoa');
      const lm = await taoLoiMoi(db, tk, 'cap_lai', n.ai, n.bay);
      const trangThai = tk.trang_thai === 'khoa' ? 'khoa' : 'cho_kich_hoat';
      await ghi(
        n,
        n.ai,
        hd,
        dt,
        them.concat(
          [db.prepare('UPDATE passkey SET thu_hoi_luc = ? WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL').bind(luc, tk.id)],
          huyPhienVaLoiMoi(db, tk.id, luc),
          [db.prepare('UPDATE tai_khoan SET trang_thai = ?, sua_luc = ? WHERE id = ?').bind(trangThai, luc, tk.id), lm.cau],
        ),
        { lyDo: ly, truoc: { trang_thai: tk.trang_thai }, sau: { trang_thai: trangThai, passkey: 'thu-hoi-het' } },
      );
      return { lien_ket: lienKet(n.env, lm.ma), het_han: lm.het_han };
    }
    case 'tai_khoan.thu_hoi_passkey':
    case 'passkey.thu_hoi': {
      const pk = nd['passkey'] ?? '';
      const r = await db.prepare('SELECT id FROM passkey WHERE id = ? AND tai_khoan_id = ? AND thu_hoi_luc IS NULL').bind(pk, tk.id).first();
      if (!r) return loi(404, 'khong-co');
      // Không tự thu hồi passkey cuối, kể cả khi hai yêu cầu chạy sát nhau.
      if (hd === 'passkey.thu_hoi') n.rao.push(...raoChan(db, '(SELECT COUNT(*) FROM passkey WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL) > 1', tk.id));
      await ghi(
        n,
        n.ai,
        hd,
        dt,
        them.concat([
          db.prepare('UPDATE passkey SET thu_hoi_luc = ? WHERE id = ?').bind(luc, pk),
          // Phiên mở bằng passkey này (có thể là của kẻ chiếm) cũng bị thu hồi.
          db.prepare('UPDATE phien SET thu_hoi_luc = ? WHERE passkey_id = ? AND thu_hoi_luc IS NULL').bind(luc, pk),
        ]),
        {
        lyDo: ly,
        truoc: { passkey: pk },
        sau: { passkey: pk, thu_hoi: true },
      });
      return { ok: true };
    }
  }
}

// Đường vào chung cho hành động có thể làm giảm người phát hành: khi chế độ hai người bật ⇒ tạo đề nghị thay vì làm ngay.
// Quyết định "làm ngay hay đề nghị" dựa trên trạng thái đọc trước; rào chắn vân tay buộc trạng thái đó còn nguyên LÚC GHI (hai yêu cầu
// song song cùng thu hồi passkey, hoặc đích vừa đổi trạng thái ⇒ một lô bị huỷ, trả 409, không lọt qua luật hai người).
async function lamHoacDeNghi(n: NguPhien, hd: HanhDongGiam, doiTuong: string, nd: Record<string, string>, ly: string, themVao: D1PreparedStatement[]): Promise<KetQua> {
  // Đóng khe giữa lô thêm khoá và lô bật cờ của một yêu cầu khác.
  await capNhatCoHaiNguoi(n.db, n.bay);
  const vt = await n.db.prepare(`SELECT (${VAN_TAY}) AS v`).bind(doiTuong).first<{ v: string }>();
  const them = raoChan(n.db, `(${VAN_TAY}) = ?2`, doiTuong, vt?.v ?? '').concat(themVao);
  if ((await canHaiNguoi(n.db)) && (await lamGiam(n.db, hd, doiTuong, nd))) {
    // Một người không tạo trùng đề nghị đang chờ (chống dồn đề nghị che mất đề nghị thật).
    const trung = await n.db
      .prepare("SELECT id FROM de_nghi WHERE boi = ? AND hanh_dong = ? AND doi_tuong = ? AND noi_dung = ? AND trang_thai IN ('cho_duyet', 'da_duyet') AND tao_luc > ?")
      .bind(n.phien.tai_khoan_id, hd, doiTuong, JSON.stringify(nd), isoLuc(n.bay - HAN_DE_NGHI_MS))
      .first();
    if (trung) return loi(409, 'de-nghi-da-co');
    const id = maNgauNhien(12);
    await ghi(
      n,
      n.ai,
      'de_nghi.tao',
      `de_nghi:${id}`,
      them.concat([
        n.db
          .prepare("INSERT INTO de_nghi (id, hanh_dong, doi_tuong, noi_dung, ly_do, boi, tao_luc, trang_thai) VALUES (?, ?, ?, ?, ?, ?, ?, 'cho_duyet')")
          .bind(id, hd, doiTuong, JSON.stringify(nd), ly, n.phien.tai_khoan_id, isoLuc(n.bay)),
      ]),
      { lyDo: ly, sau: { hanh_dong: hd, doi_tuong: doiTuong, noi_dung: nd } },
    );
    return { res: json({ de_nghi: id, cho_den: isoLuc(n.bay + CHO_DE_NGHI_MS) }, 202), ma: 'de-nghi' };
  }
  const kq = await apDung(n, hd, doiTuong, nd, ly, them);
  return { res: json(kq), ma: 'ok' };
}

// ---------- Kiểm quyền trên tài khoản đích ----------

async function dichTacDong(n: NguPhien, hd: HanhDong, id: string): Promise<TaiKhoan> {
  if (!duoc(n.phien.vai_tro, hd)) return loi(403, 'khong-du-quyen');
  const vt = await n.db.prepare(`SELECT (${VAN_TAY_TK}) AS v`).bind(id).first<{ v: string }>();
  const tk = await taiKhoan(n.db, id);
  // Không lộ tài khoản cao hơn có tồn tại hay không: cùng mã 403.
  if (!tk || !tacDongDuoc({ id: n.phien.tai_khoan_id, vai_tro: n.phien.vai_tro }, tk)) return loi(403, 'khong-du-quyen');
  // Đích phải còn nguyên (vai trò, trạng thái, số passkey) lúc ghi.
  n.rao.push(...raoChan(n.db, `(${VAN_TAY_TK}) = ?2`, id, vt?.v ?? ''));
  return tk;
}

// ---------- Các đường không cần phiên (đã qua Access) ----------

async function loiMoiBatDau(n: Ngu): Promise<KetQua> {
  await chanTanSuat(n, TRAN_LIEN_KET);
  const than = docThan(n);
  const ma = typeof than['ma'] === 'string' && /^[A-Za-z0-9_-]{43}$/.test(than['ma']) ? than['ma'] : null;
  const bam = ma ? await sha256Hex(ma) : '';
  const lm = await n.db
    .prepare(
      `SELECT l.bam, l.email, l.tai_khoan_id, t.webauthn_id, t.ten FROM loi_moi l JOIN tai_khoan t ON t.id = l.tai_khoan_id
       WHERE l.bam = ? AND l.dung_luc IS NULL AND l.huy_luc IS NULL AND l.het_han > ? AND t.xoa_luc IS NULL AND t.trang_thai = 'cho_kich_hoat'`,
    )
    .bind(bam, isoLuc(n.bay))
    .first<{ bam: string; email: string; tai_khoan_id: string; webauthn_id: string; ten: string }>();
  if (!lm || !bangNhau(lm.email, n.email)) return loi(400, 'lien-ket-khong-hop-le');
  const tuyChon = await tuyChonDangKy(n.env, { webauthn_id: lm.webauthn_id, email: lm.email, ten: lm.ten }, []);
  const id = await luuThuThach(
    n.db,
    { loai: 'dang_ky', thu_thach: tuyChon.challenge, email: n.email, tai_khoan_id: lm.tai_khoan_id, loi_moi_bam: lm.bam, phien_id: null, bam_hanh_dong: null },
    n.bay,
  );
  return { res: json({ thu_thach_id: id, tuy_chon: tuyChon, ten: lm.ten }), ma: 'ok' };
}

async function loiMoiHoanTat(n: Ngu): Promise<KetQua> {
  await chanTanSuat(n, TRAN_PASSKEY);
  const than = docThan(n);
  const tenKhoa = chu(than['ten_passkey'] ?? 'Passkey 1', 1, 60, 'ten-passkey');
  const ma = typeof than['ma'] === 'string' && /^[A-Za-z0-9_-]{43}$/.test(than['ma']) ? than['ma'] : '';
  const t = await layThuThach(n.db, than['thu_thach_id'], 'dang_ky', n.email, n.bay);
  if (!t || !t.loi_moi_bam || t.loi_moi_bam !== (await sha256Hex(ma))) return loi(400, 'lien-ket-khong-hop-le');
  const cred = await kiemDangKy(n.env, than['phan_hoi'], t.thu_thach);
  if (!cred) return loi(400, 'xac-thuc-that-bai');
  if (await n.db.prepare('SELECT 1 AS c FROM passkey WHERE id = ?').bind(cred.id).first()) return loi(409, 'passkey-da-co');
  const luc = isoLuc(n.bay);
  const lm = await n.db.prepare('SELECT tai_khoan_id, loai FROM loi_moi WHERE bam = ?').bind(t.loi_moi_bam).first<{ tai_khoan_id: string; loai: string }>();
  if (!lm || lm.tai_khoan_id !== t.tai_khoan_id) return loi(400, 'lien-ket-khong-hop-le');
  // Lời mời được dùng TRONG lô kích hoạt, sau rào chắn: hai yêu cầu song song hoặc `cap_lai` chen giữa ⇒ lô sau bị huỷ trọn.
  n.rao.push(
    ...raoChan(
      n.db,
      `EXISTS (SELECT 1 FROM loi_moi l JOIN tai_khoan t ON t.id = l.tai_khoan_id WHERE l.bam = ? AND l.email = ? AND l.dung_luc IS NULL
       AND l.huy_luc IS NULL AND l.het_han > ? AND t.email = l.email AND t.xoa_luc IS NULL AND t.trang_thai = 'cho_kich_hoat')`,
      t.loi_moi_bam,
      n.email,
      luc,
    ),
  );
  const ph = await taoPhien(n.db, lm.tai_khoan_id, cred.id, n.req.headers.get('user-agent') ?? '', n.bay);
  await ghi(
    n,
    `tk:${lm.tai_khoan_id}`,
    lm.loai === 'cap_lai' ? 'tai_khoan.kich_hoat_lai' : 'tai_khoan.kich_hoat',
    `tk:${lm.tai_khoan_id}`,
    [
      n.db.prepare('UPDATE loi_moi SET dung_luc = ? WHERE bam = ?').bind(luc, t.loi_moi_bam),
      n.db
        .prepare('INSERT INTO passkey (id, tai_khoan_id, khoa_cong, dem, ten, transports, tao_luc) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(cred.id, lm.tai_khoan_id, new Uint8Array(cred.publicKey).buffer, cred.counter, tenKhoa, JSON.stringify(cred.transports ?? []), luc),
      n.db
        .prepare("UPDATE tai_khoan SET trang_thai = 'hoat_dong', sua_luc = ? WHERE id = ? AND trang_thai = 'cho_kich_hoat' AND xoa_luc IS NULL")
        .bind(luc, lm.tai_khoan_id),
      ph.cauLenh,
    ],
    { sau: { trang_thai: 'hoat_dong', passkey: cred.id } },
  );
  await capNhatCoHaiNguoi(n.db, n.bay);
  return { res: json({ ok: true, csrf: ph.csrf }, 200, { 'set-cookie': ph.setCookie }), ma: 'ok' };
}

async function dangNhapBatDau(n: Ngu): Promise<KetQua> {
  await chanTanSuat(n, TRAN_PASSKEY);
  const tk = await n.db
    .prepare("SELECT id FROM tai_khoan WHERE email = ? AND trang_thai = 'hoat_dong' AND xoa_luc IS NULL")
    .bind(n.email)
    .first<{ id: string }>();
  // Không lộ tài khoản có tồn tại hay không: luôn trả tuỳ chọn cùng khuôn.
  const ds = tk ? await khoaCua(n.db, tk.id) : [];
  const tuyChon = await tuyChonXacThuc(n.env, ds);
  const id = await luuThuThach(
    n.db,
    { loai: 'dang_nhap', thu_thach: tuyChon.challenge, email: n.email, tai_khoan_id: tk?.id ?? null, loi_moi_bam: null, phien_id: null, bam_hanh_dong: null },
    n.bay,
  );
  return { res: json({ thu_thach_id: id, tuy_chon: tuyChon }), ma: 'ok' };
}

async function dangNhapHoanTat(n: Ngu): Promise<KetQua> {
  await chanTanSuat(n, TRAN_PASSKEY);
  const than = docThan(n);
  const t = await layThuThach(n.db, than['thu_thach_id'], 'dang_nhap', n.email, n.bay);
  const id = idPhanHoi(than['phan_hoi']);
  const khoa =
    t?.tai_khoan_id && id
      ? await n.db
          .prepare(
            `SELECT p.id, p.khoa_cong, p.dem, p.transports, p.tai_khoan_id FROM passkey p JOIN tai_khoan t ON t.id = p.tai_khoan_id
             WHERE p.id = ? AND p.tai_khoan_id = ? AND p.thu_hoi_luc IS NULL AND t.email = ? AND t.trang_thai = 'hoat_dong' AND t.xoa_luc IS NULL`,
          )
          .bind(id, t.tai_khoan_id, n.email)
          .first<KhoaDaLuu & { tai_khoan_id: string }>()
      : null;
  const dem = t && khoa ? await kiemXacThuc(n.env, than['phan_hoi'], t.thu_thach, khoa) : null;
  if (!khoa || dem === null) {
    await ghi(n, await aiAccess(n.email), 'dang_nhap.that_bai', 'phien', []);
    return loi(401, 'xac-thuc-that-bai');
  }
  const luc = isoLuc(n.bay);
  n.rao.push(
    ...raoChan(
      n.db,
      `EXISTS (SELECT 1 FROM passkey p JOIN tai_khoan t ON t.id = p.tai_khoan_id WHERE p.id = ? AND p.thu_hoi_luc IS NULL
       AND t.email = ? AND t.trang_thai = 'hoat_dong' AND t.xoa_luc IS NULL)`,
      khoa.id,
      n.email,
    ),
  );
  const ph = await taoPhien(n.db, khoa.tai_khoan_id, khoa.id, n.req.headers.get('user-agent') ?? '', n.bay);
  await ghi(n, `tk:${khoa.tai_khoan_id}`, 'dang_nhap', `phien:${ph.id}`, [
    n.db.prepare('UPDATE passkey SET dem = ?, dung_luc = ? WHERE id = ?').bind(dem, luc, khoa.id),
    ph.cauLenh,
  ]);
  await donTanSuat(n.db, n.bay);
  return { res: json({ ok: true, csrf: ph.csrf }, 200, { 'set-cookie': ph.setCookie }), ma: 'ok' };
}

// ---------- Các đường cần phiên ----------

async function toi(n: NguPhien): Promise<KetQua> {
  const [ds, phien, ph, hai] = await Promise.all([
    n.db.prepare('SELECT id, ten, tao_luc, dung_luc FROM passkey WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL ORDER BY tao_luc').bind(n.phien.tai_khoan_id).all(),
    n.db
      .prepare('SELECT id, thiet_bi, tao_luc, hoat_dong_luc FROM phien WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL AND het_han_luc > ? ORDER BY tao_luc DESC')
      .bind(n.phien.tai_khoan_id, isoLuc(n.bay))
      .all<{ id: string }>(),
    nguoiPhatHanh(n.db),
    coHaiNguoi(n.db),
  ]);
  return {
    res: json({
      tai_khoan: { id: n.phien.tai_khoan_id, email: n.phien.email, ten: n.phien.ten, vai_tro: n.phien.vai_tro },
      csrf: n.phien.csrf,
      passkey: ds.results,
      phien: phien.results.map((p) => ({ ...p, hien_tai: p.id === n.phien.id })),
      la_nguoi_phat_hanh: ph.has(n.phien.tai_khoan_id),
      che_do_hai_nguoi: hai,
      xac_thuc_lai_con_han: xacThucLaiConHan(n.phien, n.bay),
    }),
    ma: 'ok',
  };
}

async function dangXuat(n: NguPhien): Promise<KetQua> {
  await ghi(n, n.ai, 'dang_xuat', `phien:${n.phien.id}`, [n.db.prepare('UPDATE phien SET thu_hoi_luc = ? WHERE id = ?').bind(isoLuc(n.bay), n.phien.id)]);
  return { res: json({ ok: true }, 200, { 'set-cookie': cookieXoa() }), ma: 'ok' };
}

async function xacThucLaiBatDau(n: NguPhien): Promise<KetQua> {
  await chanTanSuat(n, TRAN_PASSKEY);
  const than = docThan(n);
  let bam: string | null = null;
  const h: unknown = than['hanh_dong'];
  if (h !== undefined) {
    if (typeof h !== 'object' || h === null) return loi(400, 'hanh-dong');
    const hd = h as Record<string, unknown>;
    const loai = hd['loai'];
    if (typeof loai !== 'string' || !GAN_HANH_DONG.has(loai)) return loi(400, 'hanh-dong');
    bam = await bamHanhDong(loai, chu(hd['doi_tuong'], 1, 80, 'hanh-dong'), noiDungChuoi(hd['noi_dung'] ?? {}));
  }
  const tuyChon = await tuyChonXacThuc(n.env, await khoaCua(n.db, n.phien.tai_khoan_id));
  const id = await luuThuThach(
    n.db,
    { loai: 'xac_thuc_lai', thu_thach: tuyChon.challenge, email: n.email, tai_khoan_id: n.phien.tai_khoan_id, loi_moi_bam: null, phien_id: n.phien.id, bam_hanh_dong: bam },
    n.bay,
  );
  return { res: json({ thu_thach_id: id, tuy_chon: tuyChon }), ma: 'ok' };
}

async function xacThucLaiHoanTat(n: NguPhien): Promise<KetQua> {
  await chanTanSuat(n, TRAN_PASSKEY);
  const than = docThan(n);
  const t = await layThuThach(n.db, than['thu_thach_id'], 'xac_thuc_lai', n.email, n.bay);
  // Thử thách gắn hành động KHÔNG dùng để mở cửa sổ 5 phút chung.
  if (!t || t.phien_id !== n.phien.id || t.bam_hanh_dong !== null) return loi(401, 'xac-thuc-that-bai');
  const k = await xacMinhKhoa(n, than['phan_hoi'], t.thu_thach);
  const luc = isoLuc(n.bay);
  await ghi(n, n.ai, 'xac_thuc_lai', `phien:${n.phien.id}`, [
    n.db.prepare('UPDATE passkey SET dem = ?, dung_luc = ? WHERE id = ?').bind(k.dem, luc, k.id),
    n.db.prepare('UPDATE phien SET xac_thuc_lai_luc = ? WHERE id = ?').bind(luc, n.phien.id),
  ]);
  return { res: json({ ok: true }), ma: 'ok' };
}

async function passkeyBatDau(n: NguPhien): Promise<KetQua> {
  canXacThucLai(n);
  await chanTanSuat(n, TRAN_PASSKEY);
  const tk = await taiKhoan(n.db, n.phien.tai_khoan_id);
  if (!tk) return loi(401, 'chua-dang-nhap');
  const tuyChon = await tuyChonDangKy(n.env, tk, await khoaCua(n.db, tk.id));
  const id = await luuThuThach(
    n.db,
    { loai: 'dang_ky', thu_thach: tuyChon.challenge, email: n.email, tai_khoan_id: tk.id, loi_moi_bam: null, phien_id: n.phien.id, bam_hanh_dong: null },
    n.bay,
  );
  return { res: json({ thu_thach_id: id, tuy_chon: tuyChon }), ma: 'ok' };
}

async function passkeyHoanTat(n: NguPhien): Promise<KetQua> {
  canXacThucLai(n);
  await chanTanSuat(n, TRAN_PASSKEY);
  const than = docThan(n);
  const ten = chu(than['ten'], 1, 60, 'ten-passkey');
  const ly = lyDo(than['ly_do']);
  const t = await layThuThach(n.db, than['thu_thach_id'], 'dang_ky', n.email, n.bay);
  if (!t || t.phien_id !== n.phien.id || t.loi_moi_bam !== null) return loi(400, 'xac-thuc-that-bai');
  const cred = await kiemDangKy(n.env, than['phan_hoi'], t.thu_thach);
  if (!cred) return loi(400, 'xac-thuc-that-bai');
  if (await n.db.prepare('SELECT 1 AS c FROM passkey WHERE id = ?').bind(cred.id).first()) return loi(409, 'passkey-da-co');
  await ghi(
    n,
    n.ai,
    'passkey.them',
    `tk:${n.phien.tai_khoan_id}`,
    [
      n.db
        .prepare('INSERT INTO passkey (id, tai_khoan_id, khoa_cong, dem, ten, transports, tao_luc) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(cred.id, n.phien.tai_khoan_id, new Uint8Array(cred.publicKey).buffer, cred.counter, ten, JSON.stringify(cred.transports ?? []), isoLuc(n.bay)),
    ],
    { lyDo: ly, sau: { passkey: cred.id, ten } },
  );
  await capNhatCoHaiNguoi(n.db, n.bay);
  return { res: json({ ok: true, id: cred.id }), ma: 'ok' };
}

async function passkeyDoiTen(n: NguPhien, pk: string): Promise<KetQua> {
  const ten = chu(docThan(n)['ten'], 1, 60, 'ten-passkey');
  const r = await n.db.prepare('SELECT ten FROM passkey WHERE id = ? AND tai_khoan_id = ? AND thu_hoi_luc IS NULL').bind(pk, n.phien.tai_khoan_id).first<{ ten: string }>();
  if (!r) return loi(404, 'khong-co');
  await ghi(n, n.ai, 'passkey.doi_ten', `tk:${n.phien.tai_khoan_id}`, [n.db.prepare('UPDATE passkey SET ten = ? WHERE id = ?').bind(ten, pk)], {
    truoc: { passkey: pk, ten: r.ten },
    sau: { passkey: pk, ten },
  });
  return { res: json({ ok: true }), ma: 'ok' };
}

async function passkeyThuHoi(n: NguPhien, pk: string): Promise<KetQua> {
  canXacThucLai(n);
  const ly = lyDo(docThan(n)['ly_do']);
  const ds = await khoaCua(n.db, n.phien.tai_khoan_id);
  if (!ds.some((k) => k.id === pk)) return loi(404, 'khong-co');
  if (ds.length <= 1) return loi(409, 'passkey-cuoi');
  return lamHoacDeNghi(n, 'passkey.thu_hoi', n.phien.tai_khoan_id, { passkey: pk }, ly, []);
}

async function phienThuHoi(n: NguPhien, id: string): Promise<KetQua> {
  // Tự thu hồi phiên của mình: làm ngay, không cần duyệt (ADR-0019 mục 2.3).
  const r = await n.db.prepare('SELECT id FROM phien WHERE id = ? AND tai_khoan_id = ? AND thu_hoi_luc IS NULL').bind(id, n.phien.tai_khoan_id).first();
  if (!r) return loi(404, 'khong-co');
  await ghi(n, n.ai, 'phien.thu_hoi', `phien:${id}`, [n.db.prepare('UPDATE phien SET thu_hoi_luc = ? WHERE id = ?').bind(isoLuc(n.bay), id)]);
  return { res: json({ ok: true }, 200, id === n.phien.id ? { 'set-cookie': cookieXoa() } : {}), ma: 'ok' };
}

async function dsTaiKhoan(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'tai_khoan.xem')) return loi(403, 'khong-du-quyen');
  const [r, ph] = await Promise.all([
    n.db
      .prepare(
        `SELECT t.id, t.email, t.ten, t.vai_tro, t.trang_thai, t.xoa_luc, t.tao_luc,
         (SELECT COUNT(*) FROM passkey p WHERE p.tai_khoan_id = t.id AND p.thu_hoi_luc IS NULL) AS so_passkey
         FROM tai_khoan t ORDER BY t.tao_luc`,
      )
      .all<{ id: string; vai_tro: string }>(),
    nguoiPhatHanh(n.db),
  ]);
  // Chỉ trả chính mình và tài khoản thấp hơn (không lộ tài khoản ngang/cao hơn).
  const ban = { id: n.phien.tai_khoan_id, vai_tro: n.phien.vai_tro };
  const thay = r.results.filter((t) => t.id === ban.id || tacDongDuoc(ban, t));
  return { res: json({ tai_khoan: thay.map((t) => ({ ...t, la_nguoi_phat_hanh: ph.has(t.id) })) }), ma: 'ok' };
}

async function chiTietTaiKhoan(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.xem', id);
  const [ds, phien] = await Promise.all([
    n.db.prepare('SELECT id, ten, tao_luc, dung_luc, thu_hoi_luc FROM passkey WHERE tai_khoan_id = ? ORDER BY tao_luc').bind(tk.id).all(),
    n.db
      .prepare('SELECT id, thiet_bi, tao_luc, hoat_dong_luc FROM phien WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL AND het_han_luc > ? ORDER BY tao_luc DESC')
      .bind(tk.id, isoLuc(n.bay))
      .all(),
  ]);
  // Không trả `webauthn_id` (định danh nội bộ của WebAuthn).
  const congKhai = { id: tk.id, email: tk.email, ten: tk.ten, vai_tro: tk.vai_tro, trang_thai: tk.trang_thai, xoa_luc: tk.xoa_luc, tao_luc: tk.tao_luc };
  return { res: json({ tai_khoan: congKhai, passkey: ds.results, phien: phien.results }), ma: 'ok' };
}

async function moiTaiKhoan(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'tai_khoan.moi')) return loi(403, 'khong-du-quyen');
  const than = docThan(n);
  if (!capDuoc(n.phien.vai_tro, than['vai_tro'])) return loi(403, 'khong-du-quyen');
  const vai = than['vai_tro'];
  const email = emailMoi(than['email']);
  const ten = tenHienThi(than['ten']);
  const ly = lyDo(than['ly_do']);
  canXacThucLai(n);
  if (await n.db.prepare('SELECT 1 AS c FROM tai_khoan WHERE email = ?').bind(email).first()) return loi(409, 'email-da-co');
  const id = maNgauNhien(12);
  const luc = isoLuc(n.bay);
  const lm = await taoLoiMoi(n.db, { id, email }, 'kich_hoat', n.ai, n.bay);
  await ghi(
    n,
    n.ai,
    'tai_khoan.moi',
    `tk:${id}`,
    [
      n.db
        .prepare("INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, tao_luc, tao_boi, sua_luc) VALUES (?, ?, ?, ?, 'cho_kich_hoat', ?, ?, ?, ?)")
        .bind(id, email, ten, vai, b64url(crypto.getRandomValues(new Uint8Array(16))), luc, n.ai, luc),
      lm.cau,
    ],
    { lyDo: ly, sau: { email, ten, vai_tro: vai } },
  );
  return { res: json({ id, lien_ket: lienKet(n.env, lm.ma), het_han: lm.het_han }, 201), ma: 'ok' };
}

async function suaTaiKhoan(n: NguPhien, id: string): Promise<KetQua> {
  const than = docThan(n);
  if (than['email'] !== undefined) {
    const tk = await dichTacDong(n, 'tai_khoan.doi_email', id);
    const email = emailMoi(than['email']);
    const ly = lyDo(than['ly_do']);
    canXacThucLai(n);
    return lamHoacDeNghi(n, 'tai_khoan.doi_email', tk.id, { email }, ly, []);
  }
  const tk = await dichTacDong(n, 'tai_khoan.sua', id);
  const ten = tenHienThi(than['ten']);
  await ghi(n, n.ai, 'tai_khoan.sua', `tk:${tk.id}`, [n.db.prepare('UPDATE tai_khoan SET ten = ?, sua_luc = ? WHERE id = ?').bind(ten, isoLuc(n.bay), tk.id)], {
    truoc: { ten: tk.ten },
    sau: { ten },
  });
  return { res: json({ ok: true }), ma: 'ok' };
}

async function doiVaiTro(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.doi_vai_tro', id);
  const than = docThan(n);
  if (!capDuoc(n.phien.vai_tro, than['vai_tro'])) return loi(403, 'khong-du-quyen');
  const vai: string = than['vai_tro'];
  const ly = lyDo(than['ly_do']);
  const nd = { vai_tro: vai };
  const capNhatDem = await kiemGanHanhDong(n, than['xac_thuc'], 'tai_khoan.doi_vai_tro', tk.id, nd);
  const kq = await lamHoacDeNghi(n, 'tai_khoan.doi_vai_tro', tk.id, nd, ly, [capNhatDem]);
  await capNhatCoHaiNguoi(n.db, n.bay);
  return kq;
}

async function capLai(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.cap_lai', id);
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const capNhatDem = await kiemGanHanhDong(n, than['xac_thuc'], 'tai_khoan.cap_lai', tk.id, {});
  return lamHoacDeNghi(n, 'tai_khoan.cap_lai', tk.id, {}, ly, [capNhatDem]);
}

async function hanhDongDon(n: NguPhien, id: string, hd: 'tai_khoan.khoa' | 'tai_khoan.mo_khoa' | 'tai_khoan.xoa' | 'tai_khoan.khoi_phuc'): Promise<KetQua> {
  const tk = await dichTacDong(n, hd, id);
  const ly = lyDo(docThan(n)['ly_do']);
  canXacThucLai(n);
  if (hd === 'tai_khoan.mo_khoa' || hd === 'tai_khoan.khoi_phuc') {
    const kq = await apDung(n, hd, tk.id, {}, ly, []);
    await capNhatCoHaiNguoi(n.db, n.bay);
    return { res: json(kq), ma: 'ok' };
  }
  return lamHoacDeNghi(n, hd, tk.id, {}, ly, []);
}

async function thuHoiPasskeyCuaNguoiKhac(n: NguPhien, id: string, pk: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.thu_hoi_passkey', id);
  const ly = lyDo(docThan(n)['ly_do']);
  canXacThucLai(n);
  return lamHoacDeNghi(n, 'tai_khoan.thu_hoi_passkey', tk.id, { passkey: pk }, ly, []);
}

async function thuHoiPhienCuaNguoiKhac(n: NguPhien, id: string, pid: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.thu_hoi_phien', id);
  const ly = lyDo(docThan(n)['ly_do']);
  canXacThucLai(n);
  const r = await n.db.prepare('SELECT id FROM phien WHERE id = ? AND tai_khoan_id = ? AND thu_hoi_luc IS NULL').bind(pid, tk.id).first();
  if (!r) return loi(404, 'khong-co');
  await ghi(n, n.ai, 'tai_khoan.thu_hoi_phien', `tk:${tk.id}`, [n.db.prepare('UPDATE phien SET thu_hoi_luc = ? WHERE id = ?').bind(isoLuc(n.bay), pid)], {
    lyDo: ly,
    sau: { phien: pid },
  });
  return { res: json({ ok: true }), ma: 'ok' };
}

// ---------- Đề nghị chờ duyệt (luật hai người) ----------

interface DeNghi {
  id: string;
  hanh_dong: string;
  doi_tuong: string;
  noi_dung: string;
  ly_do: string;
  boi: string;
  tao_luc: string;
  duyet_boi: string | null;
  trang_thai: string;
}

async function deNghi(db: D1Database, id: string): Promise<DeNghi> {
  const r = await db.prepare('SELECT * FROM de_nghi WHERE id = ?').bind(id).first<DeNghi>();
  return r ?? loi(404, 'khong-co');
}

async function tatHaiNguoi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'he_thong.tat_hai_nguoi')) return loi(403, 'khong-du-quyen');
  const ly = lyDo(docThan(n)['ly_do']);
  canXacThucLai(n);
  if (!(await coHaiNguoi(n.db))) return loi(409, 'chua-bat');
  return lamHoacDeNghi(n, 'he_thong.tat_hai_nguoi', 'co:hai_nguoi', {}, ly, []);
}

// Bật lại chế độ hai người: làm tăng an toàn nên không cần duyệt (vẫn xác thực lại + lý do).
async function batHaiNguoi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'he_thong.bat_hai_nguoi')) return loi(403, 'khong-du-quyen');
  const ly = lyDo(docThan(n)['ly_do']);
  canXacThucLai(n);
  if (await coHaiNguoi(n.db)) return loi(409, 'da-bat');
  // Bật khi chưa đủ hai người phát hành thì không ai duyệt được đề nghị tắt.
  const ph = await nguoiPhatHanh(n.db);
  if (ph.size < 2 || !ph.has(n.phien.tai_khoan_id)) return loi(409, 'chua-du-hai-nguoi');
  n.rao.push(...raoChan(n.db, `(SELECT COUNT(*) FROM (${SQL_NGUOI_PHAT_HANH})) >= 2`));
  const luc = isoLuc(n.bay);
  await ghi(
    n,
    n.ai,
    'he_thong.bat_hai_nguoi',
    'co:hai_nguoi',
    [n.db.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('hai_nguoi', '1', ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = '1', sua_luc = excluded.sua_luc").bind(luc)],
    { lyDo: ly, sau: { gia_tri: '1' } },
  );
  return { res: json({ ok: true }), ma: 'ok' };
}

async function dsDeNghi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'de_nghi.xem')) return loi(403, 'khong-du-quyen');
  // Người duyệt phải thấy rõ mình duyệt gì: kèm tên + email người đề nghị và đích, tên passkey (danh sách tài khoản đã lọc không tra được).
  // Một truy vấn duy nhất (Workers giới hạn số truy vấn D1 mỗi lượt gọi); đề nghị quá hạn không hiện nữa.
  const r = await n.db
    .prepare(
      `SELECT d.id, d.hanh_dong, d.doi_tuong, d.noi_dung, d.ly_do, d.boi, d.tao_luc, d.trang_thai,
       b.ten || ' <' || b.email || '>' AS boi_ten, t.ten || ' <' || t.email || '>' AS doi_tuong_ten, k.ten AS passkey_ten
       FROM de_nghi d LEFT JOIN tai_khoan b ON b.id = d.boi LEFT JOIN tai_khoan t ON t.id = d.doi_tuong
       LEFT JOIN passkey k ON k.id = json_extract(d.noi_dung, '$.passkey')
       WHERE d.trang_thai IN ('cho_duyet', 'da_duyet') AND d.tao_luc > ? ORDER BY d.tao_luc DESC LIMIT 100`,
    )
    .bind(isoLuc(n.bay - HAN_DE_NGHI_MS))
    .all<{ noi_dung: string; tao_luc: string }>();
  const ds = r.results.map((d) => ({
    ...d,
    noi_dung: JSON.parse(d.noi_dung) as unknown,
    thuc_hien_tu: isoLuc(msTuIso(d.tao_luc) + CHO_DE_NGHI_MS),
    het_han: isoLuc(msTuIso(d.tao_luc) + HAN_DE_NGHI_MS),
  }));
  return { res: json({ de_nghi: ds }), ma: 'ok' };
}

async function duyetDeNghi(n: NguPhien, id: string): Promise<KetQua> {
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const d = await deNghi(n.db, id);
  // Người duyệt: người phát hành KHÁC người đề nghị và KHÁC tài khoản bị tác động.
  const ph = await nguoiPhatHanh(n.db);
  if (!ph.has(n.phien.tai_khoan_id) || n.phien.tai_khoan_id === d.boi || n.phien.tai_khoan_id === d.doi_tuong) return loi(403, 'khong-du-quyen');
  if (d.trang_thai !== 'cho_duyet') return loi(409, 'trang-thai');
  n.rao.push(...raoChan(n.db, LA_NGUOI_PHAT_HANH, n.phien.tai_khoan_id));
  const dem = await kiemGanHanhDong(n, than['xac_thuc'], 'de_nghi.duyet', id, {});
  await ghi(
    n,
    n.ai,
    'de_nghi.duyet',
    `de_nghi:${id}`,
    raoChan(n.db, "(SELECT trang_thai FROM de_nghi WHERE id = ?) = 'cho_duyet'", id).concat([
      dem,
      n.db.prepare("UPDATE de_nghi SET trang_thai = 'da_duyet', duyet_boi = ?, duyet_luc = ? WHERE id = ?").bind(n.phien.tai_khoan_id, isoLuc(n.bay), id),
    ]),
    { lyDo: ly },
  );
  return { res: json({ ok: true }), ma: 'ok' };
}

async function thucHienDeNghi(n: NguPhien, id: string): Promise<KetQua> {
  const than = docThan(n);
  const d = await deNghi(n.db, id);
  if (d.boi !== n.phien.tai_khoan_id) return loi(403, 'khong-du-quyen');
  if (d.trang_thai !== 'da_duyet') return loi(409, 'trang-thai');
  if (n.bay < msTuIso(d.tao_luc) + CHO_DE_NGHI_MS) return loi(409, 'chua-du-24-gio');
  if (n.bay >= msTuIso(d.tao_luc) + HAN_DE_NGHI_MS) return loi(409, 'de-nghi-het-han');
  const hd = d.hanh_dong as HanhDongGiam;
  if (!LAM_GIAM.has(hd)) return loi(409, 'trang-thai');
  // Người duyệt phải VẪN là người phát hành (có thể đã bị khoá/hạ vai trò trong lúc chờ).
  const ph = await nguoiPhatHanh(n.db);
  if (!d.duyet_boi || !ph.has(d.duyet_boi) || d.duyet_boi === d.boi || d.duyet_boi === d.doi_tuong) return loi(409, 'nguoi-duyet-het-hieu-luc');
  // Kiểm lại quyền + phân cấp lúc thực hiện (vai trò có thể đã đổi trong 24 giờ chờ).
  if (hd === 'he_thong.tat_hai_nguoi') {
    if (!duoc(n.phien.vai_tro, hd)) return loi(403, 'khong-du-quyen');
  } else if (hd === 'passkey.thu_hoi') {
    if (d.doi_tuong !== n.phien.tai_khoan_id) return loi(403, 'khong-du-quyen');
  } else {
    await dichTacDong(n, hd, d.doi_tuong);
  }
  const nd = JSON.parse(d.noi_dung) as Record<string, string>;
  if (hd === 'tai_khoan.doi_vai_tro' && !capDuoc(n.phien.vai_tro, nd['vai_tro'])) return loi(403, 'khong-du-quyen');
  n.rao.push(...raoChan(n.db, LA_NGUOI_PHAT_HANH, d.duyet_boi));
  const dem = await kiemGanHanhDong(n, than['xac_thuc'], 'de_nghi.thuc_hien', id, {});
  // Rào chắn: đề nghị còn `da_duyet` lúc ghi (huỷ song song hoặc thực hiện hai lần ⇒ lô sau bị huỷ).
  const cau = raoChan(n.db, "(SELECT trang_thai FROM de_nghi WHERE id = ?) = 'da_duyet'", id).concat([
    dem,
    n.db.prepare("UPDATE de_nghi SET trang_thai = 'da_lam' WHERE id = ?").bind(id),
  ]);
  const kq = await apDung(n, hd, d.doi_tuong, nd, `de_nghi:${id}: ${d.ly_do}`, cau);
  return { res: json(kq), ma: 'ok' };
}

async function huyDeNghi(n: NguPhien, id: string): Promise<KetQua> {
  docThan(n);
  const d = await deNghi(n.db, id);
  const ph = await nguoiPhatHanh(n.db);
  // Người bị tác động không được huỷ đề nghị nhắm vào mình (nếu không, kẻ chiếm tài khoản có quyền phủ quyết).
  if (d.boi !== n.phien.tai_khoan_id && (!ph.has(n.phien.tai_khoan_id) || d.doi_tuong === n.phien.tai_khoan_id)) return loi(403, 'khong-du-quyen');
  canXacThucLai(n);
  if (d.trang_thai !== 'cho_duyet' && d.trang_thai !== 'da_duyet') return loi(409, 'trang-thai');
  await ghi(
    n,
    n.ai,
    'de_nghi.huy',
    `de_nghi:${id}`,
    raoChan(n.db, "(SELECT trang_thai FROM de_nghi WHERE id = ?) IN ('cho_duyet', 'da_duyet')", id).concat([
      n.db.prepare("UPDATE de_nghi SET trang_thai = 'huy' WHERE id = ?").bind(id),
    ]),
  );
  return { res: json({ ok: true }), ma: 'ok' };
}

// ---------- Kiểm toán ----------

async function dsKiemToan(n: NguPhien, url: URL): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'kiem_toan.xem')) return loi(403, 'khong-du-quyen');
  const truoc = Number(url.searchParams.get('truoc') ?? '0');
  const r = await n.db
    .prepare('SELECT id, luc, ai, hanh_dong, doi_tuong, ly_do, truoc, sau FROM kiem_toan WHERE (? = 0 OR id < ?) ORDER BY id DESC LIMIT 100')
    .bind(Number.isSafeInteger(truoc) && truoc > 0 ? truoc : 0, Number.isSafeInteger(truoc) && truoc > 0 ? truoc : 0)
    .all();
  return { res: json({ dong: r.results }), ma: 'ok' };
}

async function kiemChuoiKiemToan(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.phien.vai_tro, 'kiem_toan.xem')) return loi(403, 'khong-du-quyen');
  const r = await n.db.prepare('SELECT * FROM kiem_toan ORDER BY id').all<DongDaGhi>();
  return { res: json(await kiemChuoi(r.results)), ma: 'ok' };
}

// ---------- Định tuyến ----------

const ID = '([A-Za-z0-9_-]{16})';
const PK = '([A-Za-z0-9_-]{16,1366})';

type DuongPhien = [string, RegExp, (n: NguPhien, m: RegExpMatchArray, url: URL) => Promise<KetQua>];

const DUONG_PHIEN: readonly DuongPhien[] = [
  ['GET', /^\/api\/toi$/, (n) => toi(n)],
  ['POST', /^\/api\/dang-xuat$/, (n) => dangXuat(n)],
  ['POST', /^\/api\/xac-thuc-lai\/bat-dau$/, (n) => xacThucLaiBatDau(n)],
  ['POST', /^\/api\/xac-thuc-lai\/hoan-tat$/, (n) => xacThucLaiHoanTat(n)],
  ['POST', /^\/api\/passkey\/bat-dau$/, (n) => passkeyBatDau(n)],
  ['POST', /^\/api\/passkey\/hoan-tat$/, (n) => passkeyHoanTat(n)],
  ['POST', new RegExp(`^/api/passkey/${PK}/doi-ten$`), (n, m) => passkeyDoiTen(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/passkey/${PK}/thu-hoi$`), (n, m) => passkeyThuHoi(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/phien/${ID}/thu-hoi$`), (n, m) => phienThuHoi(n, m[1] ?? '')],
  ['GET', /^\/api\/tai-khoan$/, (n) => dsTaiKhoan(n)],
  ['POST', /^\/api\/tai-khoan$/, (n) => moiTaiKhoan(n)],
  ['GET', new RegExp(`^/api/tai-khoan/${ID}$`), (n, m) => chiTietTaiKhoan(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}$`), (n, m) => suaTaiKhoan(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/vai-tro$`), (n, m) => doiVaiTro(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/cap-lai$`), (n, m) => capLai(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/khoa$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.khoa')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/mo-khoa$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.mo_khoa')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/xoa$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.xoa')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/khoi-phuc$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.khoi_phuc')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/passkey/${PK}/thu-hoi$`), (n, m) => thuHoiPasskeyCuaNguoiKhac(n, m[1] ?? '', m[2] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/phien/${ID}/thu-hoi$`), (n, m) => thuHoiPhienCuaNguoiKhac(n, m[1] ?? '', m[2] ?? '')],
  ['GET', /^\/api\/de-nghi$/, (n) => dsDeNghi(n)],
  ['POST', new RegExp(`^/api/de-nghi/${ID}/duyet$`), (n, m) => duyetDeNghi(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/de-nghi/${ID}/thuc-hien$`), (n, m) => thucHienDeNghi(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/de-nghi/${ID}/huy$`), (n, m) => huyDeNghi(n, m[1] ?? '')],
  ['POST', /^\/api\/he-thong\/hai-nguoi\/tat$/, (n) => tatHaiNguoi(n)],
  ['POST', /^\/api\/he-thong\/hai-nguoi\/bat$/, (n) => batHaiNguoi(n)],
  ['GET', /^\/api\/kiem-toan$/, (n, _m, url) => dsKiemToan(n, url)],
  ['GET', /^\/api\/kiem-toan\/kiem-chuoi$/, (n) => kiemChuoiKiemToan(n)],
];

const DUONG_MO: Readonly<Record<string, (n: Ngu) => Promise<KetQua>>> = {
  '/api/loi-moi/bat-dau': loiMoiBatDau,
  '/api/loi-moi/hoan-tat': loiMoiHoanTat,
  '/api/dang-nhap/bat-dau': dangNhapBatDau,
  '/api/dang-nhap/hoan-tat': dangNhapHoanTat,
};

// Số cặp (phương thức, đường) bộ định tuyến phục vụ - test đối chiếu với openapi.yaml.
export const SO_DUONG_API = DUONG_PHIEN.length + Object.keys(DUONG_MO).length;

async function dinhTuyen(req: Request, env: Env, dt: DanhTinhAccess): Promise<KetQua> {
  if (!dt.email || !env.TEN_MIEN) return { res: json({ loi: 'khong-du-quyen' }, 403), ma: 'api-403' };
  const url = new URL(req.url);
  const ghiYeuCau = req.method === 'POST';
  if (!ghiYeuCau && req.method !== 'GET') return { res: json({ loi: 'phuong-thuc' }, 405), ma: 'phuong-thuc' };
  // Đọc xong thân TRƯỚC, rồi mới lấy giờ và đọc phiên.
  const than = ghiYeuCau ? await docChuThan(req) : '';
  const n: Ngu = { req, env, db: env.DB, bay: Date.now(), email: dt.email, ip: req.headers.get('cf-connecting-ip') ?? '', than, rao: [] };

  const mo = DUONG_MO[url.pathname];
  if (mo) {
    if (!ghiYeuCau) return { res: json({ loi: 'phuong-thuc' }, 405), ma: 'phuong-thuc' };
    // Chưa có phiên nên không có mã CSRF: chặn bằng Origin (cookie phiên mới cũng SameSite=Strict).
    if (req.headers.get('origin') !== rp(env).origin) return { res: json({ loi: 'csrf' }, 403), ma: 'csrf' };
    return mo(n);
  }

  const phien = await docPhien(req, n.db, n.email, n.bay);
  if (!phien) {
    const them: Record<string, string> = docCookie(req) ? { 'set-cookie': cookieXoa() } : {};
    return { res: json({ loi: 'chua-dang-nhap' }, 401, them), ma: 'chua-dang-nhap' };
  }
  if (ghiYeuCau && !kiemCsrf(req, phien, rp(env).origin)) return { res: json({ loi: 'csrf' }, 403), ma: 'csrf' };
  const gioi = ghiYeuCau ? env.RL_GHI : env.RL_DOC;
  const { success } = await gioi.limit({ key: phien.id });
  if (!success) {
    // Ghi kiểm toán một lần mỗi phút mỗi phiên (đếm ở D1, trần 0 ⇒ chỉ lượt đầu tiên của cửa sổ là `lanDau`).
    const kq = await vuotTran(n.db, { nhom: ghiYeuCau ? 'rl-ghi' : 'rl-doc', tran: 0, cuaSoGiay: 60 }, [phien.id], n.bay);
    if (kq.lanDau) await ghi(n, `tk:${phien.tai_khoan_id}`, 'tan_suat.vuot', `nhom:${ghiYeuCau ? 'api-ghi' : 'api-doc'}`, []);
    return { res: json({ loi: 'qua-nhieu-lan' }, 429), ma: 'tan-suat' };
  }

  const np: NguPhien = { ...n, phien, ai: `tk:${phien.tai_khoan_id}`, rao: raoChan(n.db, PHIEN_CON, phien.id, phien.vai_tro, phien.email) };
  for (const [pt, re, xl] of DUONG_PHIEN) {
    if (pt !== req.method) continue;
    const m = url.pathname.match(re);
    if (m) return xl(np, m, url);
  }
  return { res: json({ loi: 'khong-co' }, 404), ma: 'api-404' };
}

export async function xuLyApi(req: Request, env: Env, dt: DanhTinhAccess): Promise<KetQua> {
  try {
    return await dinhTuyen(req, env, dt);
  } catch (e) {
    if (e instanceof LoiApi) return { res: json({ loi: e.ma }, e.status), ma: e.ma };
    // Rào chắn trong lô bị vi phạm: trạng thái đã đổi giữa lúc đọc và lúc ghi ⇒ không ghi gì, bên gọi tải lại rồi thử lại.
    if (/rao_chan/.test(String(e))) return { res: json({ loi: 'xung-dot' }, 409), ma: 'xung-dot' };
    throw e;
  }
}
