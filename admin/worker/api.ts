// API quản trị: tài khoản, phân quyền, đề nghị, kiểm toán (QT2 + QT2b, ADR-0019 mục 2.3, ADR-0020). Chỉ GET (đọc) và POST (ghi).
// Thứ tự kiểm ở mỗi đường: JWT Access (index.ts) ⇒ CSRF (ghi: header riêng + Origin + Sec-Fetch-Site) ⇒ đường nhạy `/nhay/` đòi JWT ứng dụng
// Access thứ hai ≤ 15 phút (L6-A) ⇒ tài khoản theo email JWT (L3-A) ⇒ tần suất ⇒ quyền từ CSDL (L4, mặc định từ chối) ⇒ phân cấp ⇒ lý do +
// băm hành động (nhạy) ⇒ luật hai người ⇒ ghi cùng dòng kiểm toán (L7).
import type { DanhTinhAccess } from './access-jwt';
import { chuanHoaEmail, nhayConHan, tachDs } from './access-jwt';
import type { Env } from './env';
import { ghiLo, tomTat } from './kiem-toan';
import { kiemChuoi, type DongDaGhi } from './kiem-toan-bam';
import { chu, docThan, ghi, loi, LoiApi, raoChan, type DuongPhien, type KetQua, type Ngu, type NguPhien } from './chung';
import { DUONG_DANH_BA } from './danh-ba/duong';
import { DUONG_PHAT_HANH } from './danh-ba/phat-hanh';
import { DUONG_DON_VI, KIEU_BAN, RE_KHOI_PHUC } from './don-vi';
import { docNguoiDung, kiemCsrf } from './danh-tinh';
import { canHaiNguoi, SQL_HAI_NGUOI, SQL_NGUOI_PHAT_HANH } from '../ky/luat';
import { json } from './phan-hoi';
import { capDuoc, duoc, tacDongDuoc, vaiPhatHanh, type HanhDong } from './quyen';
import { donTanSuat, vuotTran } from './tan-suat';
import { b64url, isoLuc, maNgauNhien, msTuIso, sha256Hex } from './tien-ich';

export const CHO_DE_NGHI_MS = 24 * 60 * 60 * 1000;
// Đề nghị đã duyệt phải được thực hiện trong 7 ngày kể từ lúc tạo, quá hạn ⇒ tạo lại.
export const HAN_DE_NGHI_MS = 7 * 24 * 60 * 60 * 1000;
const THAN_TOI_DA = 16 * 1024;

// "Vân tay" một tài khoản (?1 = id): mọi thứ dùng để xét phân cấp và tư cách người phát hành.
const VAN_TAY_TK = `IFNULL((SELECT vai_tro || '|' || trang_thai || '|' || IFNULL(xoa_luc, '') || '|' || email FROM tai_khoan WHERE id = ?1), '')`;

// Thêm cờ hai người + việc hệ đã có hai người phát hành hay chưa.
const VAN_TAY = `${VAN_TAY_TK} || '|' || IFNULL((SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'), '')
  || '|' || (SELECT COUNT(*) >= 2 FROM (${SQL_NGUOI_PHAT_HANH}))`;

// Người gọi còn ĐÚNG như lúc xét quyền: tài khoản hoạt động, chưa xoá, cùng vai trò + email (rào chắn đầu mọi lô ghi).
const TK_CON = `EXISTS (SELECT 1 FROM tai_khoan t WHERE t.id = ? AND t.trang_thai = 'hoat_dong' AND t.xoa_luc IS NULL AND t.vai_tro = ? AND t.email = ?)`;
export const LA_NGUOI_PHAT_HANH = `? IN (${SQL_NGUOI_PHAT_HANH})`;

const goGanCua = (db: D1Database, id: string) => db.prepare('DELETE FROM gan_don_vi WHERE tai_khoan = ?').bind(id);

// ---------- Đọc đầu vào ----------

// Đọc thân theo luồng, dừng ngay khi vượt trần (thân kiểu chunked không có content-length).
async function docChuThan(req: Request, tran: number): Promise<string> {
  if (!req.body) return '';
  const doc = (req.body as ReadableStream<Uint8Array>).getReader();
  const giaiMa = new TextDecoder();
  let s = '';
  let tong = 0;
  for (;;) {
    const { done, value } = await doc.read();
    if (done) return s + giaiMa.decode();
    tong += value.byteLength;
    if (tong > tran) {
      await doc.cancel();
      return loi(413, 'qua-lon');
    }
    s += giaiMa.decode(value, { stream: true });
  }
}

export const lyDo = (v: unknown) => chu(v, 3, 500, 'ly-do');
const tenHienThi = (v: unknown) => chu(v, 1, 80, 'ten');

function emailMoi(v: unknown): string {
  const s = chuanHoaEmail(chu(v, 3, 254, 'email'));
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(s)) loi(400, 'email');
  return s;
}

// Khoá so trùng email: Gmail bỏ dấu `.` và phần `+nhãn` (một hộp thư, nhiều cách viết) - một người không chiếm được hai suất
// (luật hai người) bằng hai cách viết cùng một hộp thư.
export function khoaTrungEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const ten = email.slice(0, at);
  const mien = email.slice(at + 1);
  if (mien !== 'gmail.com' && mien !== 'googlemail.com') return email;
  return `${ten.split('+')[0]?.replace(/\./g, '') ?? ''}@gmail.com`;
}

async function emailDaCo(db: D1Database, email: string): Promise<boolean> {
  const r = await db.prepare('SELECT email FROM tai_khoan').all<{ email: string }>();
  const k = khoaTrungEmail(email);
  return r.results.some((t) => khoaTrungEmail(t.email) === k);
}

// ---------- Truy vấn ----------

interface TaiKhoan {
  id: string;
  email: string;
  ten: string;
  vai_tro: string;
  trang_thai: string;
  xoa_luc: string | null;
  tao_luc: string;
  thay_luc: string | null;
}

async function taiKhoan(db: D1Database, id: string): Promise<TaiKhoan | null> {
  return db.prepare('SELECT id, email, ten, vai_tro, trang_thai, xoa_luc, tao_luc, thay_luc FROM tai_khoan WHERE id = ?').bind(id).first<TaiKhoan>();
}

// Người phát hành = vai trò phát hành + đang hoạt động + chưa xoá (ADR-0020 mục 2.5; trước QT2b còn đòi ≥ 2 passkey).
export async function nguoiPhatHanh(db: D1Database): Promise<Set<string>> {
  const r = await db.prepare(SQL_NGUOI_PHAT_HANH).all<{ id: string }>();
  return new Set(r.results.map((x) => x.id));
}

async function coHaiNguoi(db: D1Database): Promise<boolean> {
  const r = await db.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").first<{ gia_tri: string }>();
  return r?.gia_tri === '1';
}

// `canHaiNguoi` (luật hai người có hiệu lực) dùng chung với Worker ký: ky/luat.ts.

// Cờ bền: tự bật LẦN ĐẦU có hai người phát hành; đã tắt (qua đề nghị đã duyệt) thì không tự bật lại.
export async function capNhatCoHaiNguoi(db: D1Database, bay: number): Promise<void> {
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

// ---------- Đường nhạy: phiên Access ngắn + băm hành động (L6-A) ----------

// Lớp thứ hai sau bộ định tuyến: hàm xử lý nhạy tự đòi request đi qua `/nhay/` với JWT ứng dụng thứ hai còn hạn (bảng định tuyến có đặt
// nhầm một đường nhạy ra ngoài `/nhay/` thì vẫn bị từ chối ở đây).
export function canXacThucLai(n: NguPhien): void {
  if (!n.nhay) loi(403, 'can-xac-thuc-lai');
}

// Băm chuẩn của một hành động: loại + đối tượng + nội dung (khoá sắp xếp, giá trị chuỗi). Giao diện tính đúng hàm này (web/goi-api.ts).
export async function bamHanhDong(loai: string, doiTuong: string, noiDung: Readonly<Record<string, string>>): Promise<string> {
  const khoa = Object.keys(noiDung).sort();
  return sha256Hex(JSON.stringify([loai, doiTuong, khoa.map((k) => [k, noiDung[k]])]));
}

// Mọi thao tác nhạy: đường nhạy còn hạn + băm của ĐÚNG hành động người bấm đã thấy (giao diện gửi `bam_hanh_dong`), máy chủ tính lại từ dữ
// liệu thật lúc thi hành; khác ⇒ 409 (nội dung đổi sau khi xem, hoặc giao diện bị thao túng hiện nội dung khác).
export async function kiemHanhDong(n: NguPhien, bamGui: unknown, loai: string, doiTuong: string, noiDung: Readonly<Record<string, string>>): Promise<void> {
  canXacThucLai(n);
  if (typeof bamGui !== 'string' || !/^[0-9a-f]{64}$/.test(bamGui)) return loi(400, 'bam-hanh-dong');
  if (bamGui !== (await bamHanhDong(loai, doiTuong, noiDung))) return loi(409, 'hanh-dong-da-doi');
}

// ---------- Hành động trên tài khoản (dùng chung cho đường trực tiếp và đề nghị đã duyệt) ----------

type HanhDongDuyet =
  | 'tai_khoan.khoa'
  | 'tai_khoan.mo_khoa'
  | 'tai_khoan.xoa'
  | 'tai_khoan.khoi_phuc'
  | 'tai_khoan.doi_vai_tro'
  | 'tai_khoan.doi_email'
  | 'he_thong.tat_hai_nguoi'
  | 'he_thong.go_dong_bang';

const HANH_DONG_DUYET: ReadonlySet<string> = new Set<HanhDongDuyet>([
  'tai_khoan.khoa',
  'tai_khoan.mo_khoa',
  'tai_khoan.xoa',
  'tai_khoan.khoi_phuc',
  'tai_khoan.doi_vai_tro',
  'tai_khoan.doi_email',
  'he_thong.tat_hai_nguoi',
  'he_thong.go_dong_bang',
]);

// Gỡ đóng băng chỉ cần người phát hành KHÁC duyệt, không chờ 24 giờ (ADR-0019 mục 2.3); mọi thao tác cần duyệt khác chờ 24 giờ.
export const choDeNghi = (hd: string): number => (hd === 'he_thong.go_dong_bang' ? 0 : CHO_DE_NGHI_MS);

// Có cần người phát hành KHÁC duyệt không (khi luật hai người có hiệu lực): mọi thao tác làm ĐỔI tập người phát hành - giảm (khoá, xoá, hạ
// vai trò, đổi email của người phát hành) và TĂNG (mở khoá/khôi phục/nâng vai trò thành người phát hành). Bỏ passkey thì người mới có vai
// trò phát hành tính ngay, nên kẻ chiếm MỘT tài khoản chủ không được tự tạo người phát hành thứ hai để tự duyệt (rà opus QT2b).
async function canDuyet(db: D1Database, hd: string, doiTuong: string, noiDung: Record<string, string>): Promise<boolean> {
  if (hd === 'he_thong.tat_hai_nguoi' || hd === 'he_thong.go_dong_bang') return true;
  const tk = await taiKhoan(db, doiTuong);
  if (!tk) return false;
  if ((await nguoiPhatHanh(db)).has(doiTuong)) {
    if (hd === 'tai_khoan.doi_vai_tro') return !vaiPhatHanh(noiDung['vai_tro'] ?? '');
    return hd === 'tai_khoan.khoa' || hd === 'tai_khoan.xoa' || hd === 'tai_khoan.doi_email';
  }
  if (hd === 'tai_khoan.mo_khoa') return vaiPhatHanh(tk.vai_tro) && tk.xoa_luc === null;
  if (hd === 'tai_khoan.khoi_phuc') return vaiPhatHanh(tk.vai_tro) && tk.trang_thai === 'hoat_dong';
  if (hd === 'tai_khoan.doi_vai_tro') return vaiPhatHanh(noiDung['vai_tro'] ?? '') && tk.trang_thai === 'hoat_dong' && tk.xoa_luc === null;
  return false;
}

// Thực thi một hành động đã qua mọi kiểm. `them` là câu lệnh phụ gộp cùng lô (rào chắn, đánh dấu đề nghị).
async function apDung(n: NguPhien, hd: HanhDongDuyet, doiTuong: string, nd: Record<string, string>, ly: string, them: D1PreparedStatement[]): Promise<Record<string, unknown>> {
  const luc = isoLuc(n.bay);
  const db = n.db;
  if (hd === 'he_thong.go_dong_bang') {
    await ghi(n, n.ai, hd, 'co:dong_bang', them.concat(
      // Đề nghị chỉ gỡ đúng LẦN đóng băng nó được lập cho (mốc `sua_luc` của cờ); đề nghị gỡ còn lại hết tác dụng.
      raoChan(db, "EXISTS (SELECT 1 FROM co_he_thong WHERE khoa = 'dong_bang' AND gia_tri = '1' AND sua_luc = ?)", nd['dong_bang_luc'] ?? ''),
      [
        db.prepare("UPDATE co_he_thong SET gia_tri = '0', sua_luc = ? WHERE khoa = 'dong_bang'").bind(luc),
        db.prepare("UPDATE de_nghi SET trang_thai = 'huy' WHERE hanh_dong = 'he_thong.go_dong_bang' AND trang_thai IN ('cho_duyet', 'da_duyet')"),
      ],
    ), {
      lyDo: ly,
      truoc: { gia_tri: '1' },
      sau: { gia_tri: '0' },
    });
    return { ok: true };
  }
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
      // Có hiệu lực ở request kế (danh-tinh.ts đọc trạng thái mỗi request). Phiên Access của người đó thu hồi ở bảng điều khiển (runbook).
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare("UPDATE tai_khoan SET trang_thai = 'khoa', sua_luc = ? WHERE id = ?").bind(luc, tk.id)]), {
        lyDo: ly,
        truoc: { trang_thai: tk.trang_thai },
        sau: { trang_thai: 'khoa' },
      });
      return { ok: true };
    case 'tai_khoan.mo_khoa':
      // `cho_kich_hoat` (tài khoản mời từ trước QT2b, chưa kích hoạt) cũng mở bằng thao tác này - không tự kích hoạt khi chuyển đổi.
      if (tk.trang_thai === 'hoat_dong') return loi(409, 'chua-khoa');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare("UPDATE tai_khoan SET trang_thai = 'hoat_dong', sua_luc = ? WHERE id = ?").bind(luc, tk.id)]), {
        lyDo: ly,
        truoc: { trang_thai: tk.trang_thai },
        sau: { trang_thai: 'hoat_dong' },
      });
      return { ok: true };
    case 'tai_khoan.xoa':
      if (tk.xoa_luc) return loi(409, 'da-xoa');
      // Xoá ⇒ gỡ luôn mọi dòng gắn đơn vị: khôi phục tài khoản sau này KHÔNG tự có lại quyền đơn vị (chu phải gắn lại, có kiểm toán).
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET xoa_luc = ?, sua_luc = ? WHERE id = ?').bind(luc, luc, tk.id), goGanCua(db, tk.id)]), {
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
      // Rời vai trò quan_tri ⇒ gỡ dòng gắn đơn vị (nâng lại sau này không tự có lại quyền đơn vị).
      const go = tk.vai_tro === 'quan_tri' ? [goGanCua(db, tk.id)] : [];
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET vai_tro = ?, sua_luc = ? WHERE id = ?').bind(vai, luc, tk.id), ...go]), {
        lyDo: ly,
        truoc: { vai_tro: tk.vai_tro },
        sau: { vai_tro: vai },
      });
      return { ok: true };
    }
    case 'tai_khoan.doi_email': {
      const email = nd['email'] ?? '';
      if (tk.email === email) return loi(409, 'khong-doi');
      if (await emailDaCo(db, email)) return loi(409, 'email-da-co');
      await ghi(n, n.ai, hd, dt, them.concat([db.prepare('UPDATE tai_khoan SET email = ?, sua_luc = ? WHERE id = ?').bind(email, luc, tk.id)]), {
        lyDo: ly,
        truoc: { email: tk.email },
        sau: { email },
      });
      return { ok: true };
    }
  }
}

// Đường vào chung cho hành động có thể đổi tập người phát hành: khi luật hai người có hiệu lực ⇒ tạo đề nghị thay vì làm ngay.
// Quyết định "làm ngay hay đề nghị" dựa trên trạng thái đọc trước; rào chắn vân tay buộc trạng thái đó còn nguyên LÚC GHI (đích vừa đổi
// trạng thái ⇒ một lô bị huỷ, trả 409, không lọt qua luật hai người).
async function lamHoacDeNghi(n: NguPhien, hd: HanhDongDuyet, doiTuong: string, nd: Record<string, string>, ly: string, themVao: D1PreparedStatement[]): Promise<KetQua> {
  await capNhatCoHaiNguoi(n.db, n.bay);
  const vt = await n.db.prepare(`SELECT (${VAN_TAY}) AS v, (${VAN_TAY_TK}) AS d`).bind(doiTuong).first<{ v: string; d: string }>();
  const them = raoChan(n.db, `(${VAN_TAY}) = ?2`, doiTuong, vt?.v ?? '').concat(themVao);
  // Gỡ đóng băng LUÔN cần người phát hành khác, kể cả khi luật hai người chưa có hiệu lực (một người ⇒ runbook cửa khẩn cấp).
  if ((hd === 'he_thong.go_dong_bang' || (await canHaiNguoi(n.db))) && (await canDuyet(n.db, hd, doiTuong, nd))) {
    // Một người không tạo trùng đề nghị đang chờ (chống dồn đề nghị che mất đề nghị thật).
    const trung = await n.db
      .prepare("SELECT id FROM de_nghi WHERE boi = ? AND hanh_dong = ? AND doi_tuong = ? AND noi_dung = ? AND trang_thai IN ('cho_duyet', 'da_duyet') AND tao_luc > ?")
      .bind(n.tk.tai_khoan_id, hd, doiTuong, JSON.stringify(nd), isoLuc(n.bay - HAN_DE_NGHI_MS))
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
          // `van_tay_dich`: đích đúng như lúc đề nghị (vai trò, trạng thái, xoá, EMAIL) - người duyệt ký lên nó, lúc duyệt và lúc thực hiện
          // đích phải còn y nguyên (rà opus QT2b C1: email là danh tính, đổi email đích sau khi duyệt không được "chuyển" suất phát hành).
          .prepare("INSERT INTO de_nghi (id, hanh_dong, doi_tuong, noi_dung, ly_do, boi, tao_luc, trang_thai, van_tay_dich) VALUES (?, ?, ?, ?, ?, ?, ?, 'cho_duyet', ?)")
          .bind(id, hd, doiTuong, JSON.stringify(nd), ly, n.tk.tai_khoan_id, isoLuc(n.bay), vt?.d ?? ''),
      ]),
      { lyDo: ly, sau: { hanh_dong: hd, doi_tuong: doiTuong, noi_dung: nd } },
    );
    return { res: json({ de_nghi: id, cho_den: isoLuc(n.bay + choDeNghi(hd)) }, 202), ma: 'de-nghi' };
  }
  const kq = await apDung(n, hd, doiTuong, nd, ly, them);
  await capNhatCoHaiNguoi(n.db, n.bay);
  return { res: json(kq), ma: 'ok' };
}

// ---------- Kiểm quyền trên tài khoản đích ----------

async function dichTacDong(n: NguPhien, hd: HanhDong, id: string): Promise<TaiKhoan> {
  if (!duoc(n.tk.vai_tro, hd)) return loi(403, 'khong-du-quyen');
  const vt = await n.db.prepare(`SELECT (${VAN_TAY_TK}) AS v`).bind(id).first<{ v: string }>();
  const tk = await taiKhoan(n.db, id);
  // Không lộ tài khoản cao hơn có tồn tại hay không: cùng mã 403.
  if (!tk || !tacDongDuoc({ id: n.tk.tai_khoan_id, vai_tro: n.tk.vai_tro }, tk)) return loi(403, 'khong-du-quyen');
  // Đích phải còn nguyên (vai trò, trạng thái, email) lúc ghi.
  n.rao.push(...raoChan(n.db, `(${VAN_TAY_TK}) = ?2`, id, vt?.v ?? ''));
  return tk;
}

// ---------- Tài khoản ----------

async function toi(n: NguPhien): Promise<KetQua> {
  const [ph, hai] = await Promise.all([nguoiPhatHanh(n.db), coHaiNguoi(n.db)]);
  return {
    res: json({
      tai_khoan: { id: n.tk.tai_khoan_id, email: n.tk.email, ten: n.tk.ten, vai_tro: n.tk.vai_tro },
      la_nguoi_phat_hanh: ph.has(n.tk.tai_khoan_id),
      che_do_hai_nguoi: hai,
      moi_truong: n.env.MOI_TRUONG,
    }),
    ma: 'ok',
  };
}

// Kiểm phiên nhạy còn hạn (giao diện gọi trước khi mở hộp thoại thao tác nhạy; hết hạn ⇒ Access chuyển đăng nhập lại hoặc 403).
function nhayConLai(n: NguPhien): Promise<KetQua> {
  canXacThucLai(n);
  // Kèm mã tài khoản của phiên nhạy: hai ứng dụng Access có thể đang đăng nhập hai người khác nhau, giao diện phải so với người đang hiện.
  return Promise.resolve({ res: json({ ok: true, tai_khoan: n.tk.tai_khoan_id }), ma: 'ok' });
}

async function dsTaiKhoan(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'tai_khoan.xem')) return loi(403, 'khong-du-quyen');
  const [r, ph] = await Promise.all([
    n.db.prepare('SELECT id, email, ten, vai_tro, trang_thai, xoa_luc, tao_luc, thay_luc FROM tai_khoan ORDER BY tao_luc').all<{ id: string; vai_tro: string }>(),
    nguoiPhatHanh(n.db),
  ]);
  // Chỉ trả chính mình và tài khoản thấp hơn (không lộ tài khoản ngang/cao hơn). `thay_luc` = lần cuối vào trang (màn Phiên Access).
  const ban = { id: n.tk.tai_khoan_id, vai_tro: n.tk.vai_tro };
  const thay = r.results.filter((t) => t.id === ban.id || tacDongDuoc(ban, t));
  return { res: json({ tai_khoan: thay.map((t) => ({ ...t, la_nguoi_phat_hanh: ph.has(t.id) })) }), ma: 'ok' };
}

async function chiTietTaiKhoan(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.xem', id);
  return { res: json({ tai_khoan: tk }), ma: 'ok' };
}

// Thêm người = email + vai trò, có hiệu lực NGAY (không liên kết mời, ADR-0020 mục 2.1); email đó còn phải được thêm vào policy Access.
// Luật hai người đang có hiệu lực mà người mới mang vai trò phát hành ⇒ tạo ở trạng thái `khoa` + đề nghị mở khoá do người phát hành khác duyệt.
async function themTaiKhoan(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'tai_khoan.moi')) return loi(403, 'khong-du-quyen');
  const than = docThan(n);
  if (!capDuoc(n.tk.vai_tro, than['vai_tro'])) return loi(403, 'khong-du-quyen');
  const vai = than['vai_tro'];
  const email = emailMoi(than['email']);
  const ten = tenHienThi(than['ten']);
  const ly = lyDo(than['ly_do']);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'tai_khoan.moi', 'moi', { email, vai_tro: vai });
  if (await emailDaCo(n.db, email)) return loi(409, 'email-da-co');
  await capNhatCoHaiNguoi(n.db, n.bay);
  const hai = await canHaiNguoi(n.db);
  const choDuyet = vaiPhatHanh(vai) && hai;
  // Lô tạo tài khoản: luật hai người phải còn đúng như đã đọc (quyết định tạo `khoa` hay `hoat_dong` dựa trên nó).
  n.rao.push(...raoChan(n.db, `(${SQL_HAI_NGUOI}) = ?`, hai ? 1 : 0));
  const id = maNgauNhien(12);
  const luc = isoLuc(n.bay);
  const trangThai = choDuyet ? 'khoa' : 'hoat_dong';
  // `webauthn_id` (cột cũ NOT NULL UNIQUE từ 0002, SQLite không gỡ được cột UNIQUE) nhận giá trị ngẫu nhiên vô nghĩa.
  await ghi(
    n,
    n.ai,
    'tai_khoan.moi',
    `tk:${id}`,
    [
      n.db
        .prepare('INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, tao_luc, tao_boi, sua_luc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, email, ten, vai, trangThai, b64url(crypto.getRandomValues(new Uint8Array(16))), luc, n.ai, luc),
    ],
    { lyDo: ly, sau: { email, ten, vai_tro: vai, trang_thai: trangThai } },
  );
  if (choDuyet) {
    const kq = await lamHoacDeNghi(n, 'tai_khoan.mo_khoa', id, {}, ly, []);
    const j = await kq.res.clone().json<Record<string, unknown>>();
    return { res: json({ id, ...j }, 202), ma: 'de-nghi' };
  }
  await capNhatCoHaiNguoi(n.db, n.bay);
  return { res: json({ id }, 201), ma: 'ok' };
}

// Đổi tên hiển thị: đường thường (không đổi quyền ai).
async function suaTaiKhoan(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.sua', id);
  const ten = tenHienThi(docThan(n)['ten']);
  await ghi(n, n.ai, 'tai_khoan.sua', `tk:${tk.id}`, [n.db.prepare('UPDATE tai_khoan SET ten = ?, sua_luc = ? WHERE id = ?').bind(ten, isoLuc(n.bay), tk.id)], {
    truoc: { ten: tk.ten },
    sau: { ten },
  });
  return { res: json({ ok: true }), ma: 'ok' };
}

async function doiEmail(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.doi_email', id);
  const than = docThan(n);
  const email = emailMoi(than['email']);
  const ly = lyDo(than['ly_do']);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'tai_khoan.doi_email', tk.id, { email });
  return lamHoacDeNghi(n, 'tai_khoan.doi_email', tk.id, { email }, ly, []);
}

async function doiVaiTro(n: NguPhien, id: string): Promise<KetQua> {
  const tk = await dichTacDong(n, 'tai_khoan.doi_vai_tro', id);
  const than = docThan(n);
  if (!capDuoc(n.tk.vai_tro, than['vai_tro'])) return loi(403, 'khong-du-quyen');
  const vai: string = than['vai_tro'];
  const ly = lyDo(than['ly_do']);
  const nd = { vai_tro: vai };
  await kiemHanhDong(n, than['bam_hanh_dong'], 'tai_khoan.doi_vai_tro', tk.id, nd);
  return lamHoacDeNghi(n, 'tai_khoan.doi_vai_tro', tk.id, nd, ly, []);
}

async function hanhDongDon(n: NguPhien, id: string, hd: 'tai_khoan.khoa' | 'tai_khoan.mo_khoa' | 'tai_khoan.xoa' | 'tai_khoan.khoi_phuc'): Promise<KetQua> {
  const tk = await dichTacDong(n, hd, id);
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  await kiemHanhDong(n, than['bam_hanh_dong'], hd, tk.id, {});
  return lamHoacDeNghi(n, hd, tk.id, {}, ly, []);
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
  van_tay_dich: string | null;
}

// Đích của đề nghị phải còn đúng như lúc đề nghị (`van_tay_dich`); đề nghị tạo trước QT2b (chưa có vân tay) không dùng được - tạo lại.
// Đích đã đổi từ trước ⇒ mã riêng `dich-da-doi` (thử lại vô ích: phải huỷ rồi tạo lại); đổi đúng lúc ghi ⇒ rào chắn ⇒ 409 `xung-dot`.
async function raoDich(n: NguPhien, d: DeNghi): Promise<void> {
  if (d.van_tay_dich === null) return loi(409, 'de-nghi-cu');
  const vt = await n.db.prepare(`SELECT (${VAN_TAY_TK}) AS v`).bind(d.doi_tuong).first<{ v: string }>();
  if ((vt?.v ?? '') !== d.van_tay_dich) return loi(409, 'dich-da-doi');
  n.rao.push(...raoChan(n.db, `(${VAN_TAY_TK}) = ?2`, d.doi_tuong, d.van_tay_dich));
}

// Nội dung băm hành động của duyệt/thực hiện/huỷ một đề nghị: đúng thứ người bấm đang xem (loại, đích, nội dung lưu nguyên văn).
const ndDeNghi = (d: DeNghi): Record<string, string> => ({ hanh_dong: d.hanh_dong, doi_tuong: d.doi_tuong, noi_dung: d.noi_dung, van_tay_dich: d.van_tay_dich ?? '' });

async function deNghi(db: D1Database, id: string): Promise<DeNghi> {
  const r = await db.prepare('SELECT * FROM de_nghi WHERE id = ?').bind(id).first<DeNghi>();
  return r ?? loi(404, 'khong-co');
}

async function tatHaiNguoi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'he_thong.tat_hai_nguoi')) return loi(403, 'khong-du-quyen');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'he_thong.tat_hai_nguoi', 'co:hai_nguoi', {});
  if (!(await coHaiNguoi(n.db))) return loi(409, 'chua-bat');
  return lamHoacDeNghi(n, 'he_thong.tat_hai_nguoi', 'co:hai_nguoi', {}, ly, []);
}

// Bật lại chế độ hai người: làm tăng an toàn nên không cần duyệt (vẫn đường nhạy + lý do).
async function batHaiNguoi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'he_thong.bat_hai_nguoi')) return loi(403, 'khong-du-quyen');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'he_thong.bat_hai_nguoi', 'co:hai_nguoi', {});
  if (await coHaiNguoi(n.db)) return loi(409, 'da-bat');
  // Bật khi chưa đủ hai người phát hành thì không ai duyệt được đề nghị tắt.
  const ph = await nguoiPhatHanh(n.db);
  if (ph.size < 2 || !ph.has(n.tk.tai_khoan_id)) return loi(409, 'chua-du-hai-nguoi');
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

// Gỡ đóng băng khẩn cấp: luôn qua đề nghị, người phát hành KHÁC duyệt (ADR-0019 mục 2.3). Đóng băng ở danh-ba/phat-hanh.ts.
async function goDongBang(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.dong_bang')) return loi(403, 'khong-du-quyen');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'he_thong.go_dong_bang', 'co:dong_bang', {});
  const co = await n.db.prepare("SELECT sua_luc FROM co_he_thong WHERE khoa = 'dong_bang' AND gia_tri = '1'").first<{ sua_luc: string }>();
  if (!co) return loi(409, 'chua-dong-bang');
  return lamHoacDeNghi(n, 'he_thong.go_dong_bang', 'co:dong_bang', { dong_bang_luc: co.sua_luc }, ly, []);
}

async function dsDeNghi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'de_nghi.xem')) return loi(403, 'khong-du-quyen');
  // Người duyệt phải thấy rõ mình duyệt gì: kèm tên + email người đề nghị và đích (danh sách tài khoản đã lọc không tra được).
  // `noi_dung_goc` (chuỗi đúng như lưu) để giao diện tính băm hành động (`ndDeNghi`).
  // Một truy vấn duy nhất (Workers giới hạn số truy vấn D1 mỗi lượt gọi); đề nghị quá hạn không hiện nữa.
  const r = await n.db
    .prepare(
      `SELECT d.id, d.hanh_dong, d.doi_tuong, d.noi_dung, d.ly_do, d.boi, d.tao_luc, d.trang_thai, d.van_tay_dich,
       b.ten || ' <' || b.email || '>' AS boi_ten, t.ten || ' <' || t.email || '>' AS doi_tuong_ten
       FROM de_nghi d LEFT JOIN tai_khoan b ON b.id = d.boi LEFT JOIN tai_khoan t ON t.id = d.doi_tuong
       WHERE d.trang_thai IN ('cho_duyet', 'da_duyet') AND d.tao_luc > ? ORDER BY d.tao_luc DESC LIMIT 100`,
    )
    .bind(isoLuc(n.bay - HAN_DE_NGHI_MS))
    .all<{ noi_dung: string; tao_luc: string; hanh_dong: string }>();
  const ds = r.results.map((d) => ({
    ...d,
    noi_dung: JSON.parse(d.noi_dung) as unknown,
    noi_dung_goc: d.noi_dung,
    thuc_hien_tu: isoLuc(msTuIso(d.tao_luc) + choDeNghi(d.hanh_dong)),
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
  if (!ph.has(n.tk.tai_khoan_id) || n.tk.tai_khoan_id === d.boi || n.tk.tai_khoan_id === d.doi_tuong) return loi(403, 'khong-du-quyen');
  if (d.trang_thai !== 'cho_duyet') return loi(409, 'trang-thai');
  n.rao.push(...raoChan(n.db, LA_NGUOI_PHAT_HANH, n.tk.tai_khoan_id));
  await raoDich(n, d);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'de_nghi.duyet', id, ndDeNghi(d));
  await ghi(
    n,
    n.ai,
    'de_nghi.duyet',
    `de_nghi:${id}`,
    raoChan(n.db, "(SELECT trang_thai FROM de_nghi WHERE id = ?) = 'cho_duyet'", id).concat([
      n.db.prepare("UPDATE de_nghi SET trang_thai = 'da_duyet', duyet_boi = ?, duyet_luc = ? WHERE id = ?").bind(n.tk.tai_khoan_id, isoLuc(n.bay), id),
    ]),
    { lyDo: ly },
  );
  return { res: json({ ok: true }), ma: 'ok' };
}

async function thucHienDeNghi(n: NguPhien, id: string): Promise<KetQua> {
  const than = docThan(n);
  const d = await deNghi(n.db, id);
  if (d.boi !== n.tk.tai_khoan_id) return loi(403, 'khong-du-quyen');
  if (d.trang_thai !== 'da_duyet') return loi(409, 'trang-thai');
  if (n.bay < msTuIso(d.tao_luc) + choDeNghi(d.hanh_dong)) return loi(409, 'chua-du-24-gio');
  if (n.bay >= msTuIso(d.tao_luc) + HAN_DE_NGHI_MS) return loi(409, 'de-nghi-het-han');
  const hd = d.hanh_dong as HanhDongDuyet;
  if (!HANH_DONG_DUYET.has(hd)) return loi(409, 'trang-thai');
  // Người duyệt phải VẪN là người phát hành (có thể đã bị khoá/hạ vai trò trong lúc chờ).
  const ph = await nguoiPhatHanh(n.db);
  if (!d.duyet_boi || !ph.has(d.duyet_boi) || d.duyet_boi === d.boi || d.duyet_boi === d.doi_tuong) return loi(409, 'nguoi-duyet-het-hieu-luc');
  // Kiểm lại quyền + phân cấp lúc thực hiện (vai trò có thể đã đổi trong 24 giờ chờ).
  if (hd === 'he_thong.tat_hai_nguoi') {
    if (!duoc(n.tk.vai_tro, hd)) return loi(403, 'khong-du-quyen');
  } else if (hd === 'he_thong.go_dong_bang') {
    if (!duoc(n.tk.vai_tro, 'danh_ba.dong_bang')) return loi(403, 'khong-du-quyen');
  } else {
    await dichTacDong(n, hd, d.doi_tuong);
  }
  const nd = JSON.parse(d.noi_dung) as Record<string, string>;
  if (hd === 'tai_khoan.doi_vai_tro' && !capDuoc(n.tk.vai_tro, nd['vai_tro'])) return loi(403, 'khong-du-quyen');
  n.rao.push(...raoChan(n.db, LA_NGUOI_PHAT_HANH, d.duyet_boi));
  await raoDich(n, d);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'de_nghi.thuc_hien', id, ndDeNghi(d));
  // Rào chắn: đề nghị còn `da_duyet` lúc ghi (huỷ song song hoặc thực hiện hai lần ⇒ lô sau bị huỷ).
  const cau = raoChan(n.db, "(SELECT trang_thai FROM de_nghi WHERE id = ?) = 'da_duyet'", id).concat([
    n.db.prepare("UPDATE de_nghi SET trang_thai = 'da_lam' WHERE id = ?").bind(id),
  ]);
  const kq = await apDung(n, hd, d.doi_tuong, nd, `de_nghi:${id}: ${d.ly_do}`, cau);
  return { res: json(kq), ma: 'ok' };
}

async function huyDeNghi(n: NguPhien, id: string): Promise<KetQua> {
  const than = docThan(n);
  const d = await deNghi(n.db, id);
  const ph = await nguoiPhatHanh(n.db);
  // Người bị tác động không được huỷ đề nghị nhắm vào mình (nếu không, kẻ chiếm tài khoản có quyền phủ quyết).
  if (d.boi !== n.tk.tai_khoan_id && (!ph.has(n.tk.tai_khoan_id) || d.doi_tuong === n.tk.tai_khoan_id)) return loi(403, 'khong-du-quyen');
  await kiemHanhDong(n, than['bam_hanh_dong'], 'de_nghi.huy', id, ndDeNghi(d));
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

// Giá trị tham số lọc: vắng hoặc rỗng ⇒ không lọc; sai khuôn ⇒ 400 (không âm thầm trả danh sách không lọc).
function thamSoLoc(url: URL, ten: string, khuon: RegExp): string | null {
  const v = url.searchParams.get(ten);
  if (v === null || v === '') return null;
  return khuon.test(v) ? v : loi(400, 'tham-so');
}

function mocLoc(url: URL, ten: string): string | null {
  const v = thamSoLoc(url, ten, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/);
  if (v === null) return null;
  const ms = msTuIso(v);
  return Number.isNaN(ms) ? loi(400, 'tham-so') : isoLuc(ms); // cột `luc` luôn dạng này nên so theo chữ là so theo giờ
}

const SO_DONG_TRANG = 100;

// `quan_tri` là quản trị của MỘT đơn vị nên không được đọc dòng về đơn vị khác (T65): dòng `don_vi.*` chỉ hiện khi đơn vị đang được gắn cho mình,
// khi chính mình làm, hoặc khi mình là người được gắn/gỡ. `chu` và `giam_sat` (người của hệ thống) thấy hết.
const LOC_DON_VI = `(?6 IS NULL OR (substr(hanh_dong, 1, 7) <> 'don_vi.' AND substr(doi_tuong, 1, 7) <> 'don_vi:') OR ai = 'tk:' || ?6 OR doi_tuong = 'tk:' || ?6
       OR doi_tuong IN (SELECT 'don_vi:' || don_vi FROM gan_don_vi WHERE tai_khoan = ?6))`;

async function dsKiemToan(n: NguPhien, url: URL): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'kiem_toan.xem')) return loi(403, 'khong-du-quyen');
  const truoc = Number(thamSoLoc(url, 'truoc', /^[1-9]\d{0,14}$/) ?? '0');
  // `hanh_dong`: mã đầy đủ hoặc cả nhóm (`danh_ba.ky` gồm `danh_ba.ky.huy`...).
  const hanhDong = thamSoLoc(url, 'hanh_dong', /^[a-z_]{1,30}(?:\.[a-z_]{1,30}){0,3}$/);
  const ai = thamSoLoc(url, 'ai', /^[A-Za-z0-9:_-]{1,80}$/);
  const [tu, den] = [mocLoc(url, 'tu'), mocLoc(url, 'den')];
  const r = await n.db
    .prepare(
      `SELECT id, luc, ai, hanh_dong, doi_tuong, ly_do, truoc, sau, bam_truoc, bam FROM kiem_toan WHERE (?1 = 0 OR id < ?1) AND (?2 IS NULL OR hanh_dong = ?2 OR substr(hanh_dong, 1, length(?2) + 1) = ?2 || '.')
       AND (?3 IS NULL OR ai = ?3) AND (?4 IS NULL OR luc >= ?4) AND (?5 IS NULL OR luc < ?5) AND ${LOC_DON_VI} ORDER BY id DESC LIMIT ${String(SO_DONG_TRANG + 1)}`,
    )
    .bind(truoc, hanhDong, ai, tu, den, n.tk.vai_tro === 'chu' || n.tk.vai_tro === 'giam_sat' ? null : n.tk.tai_khoan_id)
    .all<DongDaGhi>();
  const dong = r.results.slice(0, SO_DONG_TRANG);
  return { res: json({ dong, con: r.results.length > SO_DONG_TRANG, ten: await tenDoiTuong(n.db, dong) }), ma: 'ok' };
}

// Số liệu vận hành 7 ngày (QT5), CHỈ từ nhật ký phía máy chủ quản trị. Đăng nhập hỏng ở Cloudflare Access (sai tài khoản Google, email ngoài danh
// sách) không tới Worker nên không có ở đây: xem nhật ký Access của Cloudflare (sổ tay sự cố).
export const VAN_HANH_MS = 7 * 24 * 60 * 60 * 1000;

async function vanHanh(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'kiem_toan.xem')) return loi(403, 'khong-du-quyen');
  const r = await n.db
    .prepare(
      `SELECT hanh_dong, COUNT(*) AS so, MAX(luc) AS gan_nhat FROM kiem_toan
       WHERE luc >= ? AND hanh_dong IN ('truy_cap.tu_choi', 'tan_suat.vuot', 'danh_ba.ky.huy', 'danh_ba.ky.khong_ro', 'danh_ba.ky.doi_soat', 'danh_ba.ky.ban_huy_tren_r2') GROUP BY hanh_dong`,
    )
    .bind(isoLuc(n.bay - VAN_HANH_MS))
    .all<{ hanh_dong: string; so: number; gan_nhat: string }>();
  return { res: json({ so_ngay: 7, su_kien: r.results }), ma: 'ok' };
}

// Tên hiển thị cho mã trong nhật ký (`tk:`, `nhom:`, `muc:`), chỉ những mã có trong trang đang xem. Chỉ TÊN, không email: vai `giam_sat` xem được
// nhật ký nhưng không xem được danh sách tài khoản (email chỉ còn ở cột `sau` của dòng tạo tài khoản và đổi email, cần để kiểm chuỗi băm). Tên là giá trị HIỆN TẠI, chuỗi băm vẫn giữ mã gốc.
async function tenDoiTuong(db: D1Database, dong: readonly { ai: string; doi_tuong: string | null }[]): Promise<Record<string, string>> {
  const can = new Set(dong.flatMap((d) => [d.ai, d.doi_tuong ?? '']));
  const r = await db
    .prepare("SELECT 'tk:' || id AS ma, ten FROM tai_khoan UNION ALL SELECT 'nhom:' || id, ten FROM dm_nhom UNION ALL SELECT 'muc:' || id, ten FROM dm_muc")
    .all<{ ma: string; ten: string }>();
  return Object.fromEntries(r.results.filter((x) => can.has(x.ma)).map((x) => [x.ma, x.ten]));
}

async function kiemChuoiKiemToan(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'kiem_toan.xem')) return loi(403, 'khong-du-quyen');
  const r = await n.db.prepare('SELECT * FROM kiem_toan ORDER BY id').all<DongDaGhi>();
  return { res: json(await kiemChuoi(r.results)), ma: 'ok' };
}

// ---------- Định tuyến ----------

// Người qua được Access nhưng không có quyền vào (chưa cấp vai trò, bị khoá, đã xoá): ghi MỘT dòng mỗi người, mỗi lý do, mỗi ngày (UTC), kẻ dò không làm phình chuỗi kiểm
// toán. Email che bớt (nhật ký chỉ-thêm, vai `giam_sat` xem được). Ghi hỏng không đổi kết quả 403.
async function ghiTuChoi(n: Ngu, ma: string, taiKhoanId: string | null): Promise<void> {
  const khoa = await sha256Hex(`tu-choi\n${ma}\n${n.email}`);
  if (!(await n.env.RL_DOC.limit({ key: `tc:${khoa}` })).success) return;
  // Đọc trước, chỉ ghi ở lượt đầu: người bị khoá gọi lặp không đốt được hạn mức ghi D1 (T47). Dấu "đã ghi" nằm cùng lô với dòng kiểm toán, ghi hỏng thì
  // lượt sau ghi lại; hai lượt song song thì khoá chính loại một lô.
  const ngay = Math.floor(n.bay / 1000 / 86400) * 86400;
  if (await n.db.prepare('SELECT 1 AS co FROM dem_tan_suat WHERE khoa = ? AND cua_so = ?').bind(khoa, ngay).first()) return;
  const dau = n.db.prepare('INSERT INTO dem_tan_suat (khoa, cua_so, dem) VALUES (?, ?, 1)').bind(khoa, ngay);
  await ghi(n, 'he-thong', 'truy_cap.tu_choi', taiKhoanId === null ? `email:${cheEmail(n.email)}` : `tk:${taiKhoanId}`, [dau], { lyDo: ma });
  await donTanSuat(n.db, n.bay);
}

export function cheEmail(email: string): string {
  const i = email.lastIndexOf('@');
  return i < 1 ? '***' : `${Array.from(email)[0] ?? ''}***${email.slice(i)}`;
}

const ID = '([A-Za-z0-9_-]{16})';

// Cờ `'nhay'`: đường chỉ phục vụ dưới `/nhay/api/...` (ứng dụng Access thứ hai, phiên ≤ 15 phút - ADR-0020 mục 2.3 điểm 2). Tập đường nhạy:
// mọi ghi `tai_khoan.*` trừ đổi tên, `he_thong.*`, `de_nghi.*`, phát hành/khôi phục/duyệt/huỷ/bản hỏng/đóng băng danh bạ.
export const DUONG_PHIEN: readonly DuongPhien[] = [
  ['GET', /^\/api\/toi$/, (n) => toi(n)],
  ['GET', /^\/api\/con-han$/, (n) => nhayConLai(n), 'nhay'],
  ['GET', /^\/api\/tai-khoan$/, (n) => dsTaiKhoan(n)],
  ['POST', /^\/api\/tai-khoan$/, (n) => themTaiKhoan(n), 'nhay'],
  ['GET', new RegExp(`^/api/tai-khoan/${ID}$`), (n, m) => chiTietTaiKhoan(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}$`), (n, m) => suaTaiKhoan(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/email$`), (n, m) => doiEmail(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/vai-tro$`), (n, m) => doiVaiTro(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/khoa$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.khoa'), 'nhay'],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/mo-khoa$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.mo_khoa'), 'nhay'],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/xoa$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.xoa'), 'nhay'],
  ['POST', new RegExp(`^/api/tai-khoan/${ID}/khoi-phuc$`), (n, m) => hanhDongDon(n, m[1] ?? '', 'tai_khoan.khoi_phuc'), 'nhay'],
  ['GET', /^\/api\/de-nghi$/, (n) => dsDeNghi(n)],
  ['POST', new RegExp(`^/api/de-nghi/${ID}/duyet$`), (n, m) => duyetDeNghi(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/de-nghi/${ID}/thuc-hien$`), (n, m) => thucHienDeNghi(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/de-nghi/${ID}/huy$`), (n, m) => huyDeNghi(n, m[1] ?? ''), 'nhay'],
  ['POST', /^\/api\/he-thong\/hai-nguoi\/tat$/, (n) => tatHaiNguoi(n), 'nhay'],
  ['POST', /^\/api\/he-thong\/hai-nguoi\/bat$/, (n) => batHaiNguoi(n), 'nhay'],
  ['GET', /^\/api\/kiem-toan$/, (n, _m, url) => dsKiemToan(n, url)],
  ['GET', /^\/api\/kiem-toan\/kiem-chuoi$/, (n) => kiemChuoiKiemToan(n)],
  ['GET', /^\/api\/van-hanh$/, (n) => vanHanh(n)],
  ['POST', /^\/api\/he-thong\/dong-bang\/go$/, (n) => goDongBang(n), 'nhay'],
  ...DUONG_DANH_BA,
  ...DUONG_PHAT_HANH,
  ...DUONG_DON_VI,
];

// Số cặp (phương thức, đường) bộ định tuyến phục vụ - test đối chiếu với openapi.yaml.
export const SO_DUONG_API = DUONG_PHIEN.length;

export const TIEN_TO_NHAY = '/nhay';

async function coTheKhoiPhuc(env: Env, dt: DanhTinhAccess): Promise<boolean> {
  if (!dt.email || !nhayConHan(dt, tachDs(env.ACCESS_AUD_NHAY), tachDs(env.ACCESS_AUD), Math.floor(Date.now() / 1000))) return false;
  const r = await env.DB.prepare("SELECT 1 AS co FROM tai_khoan WHERE email = ? AND vai_tro = 'chu' AND trang_thai = 'hoat_dong' AND xoa_luc IS NULL").bind(dt.email).first();
  return r !== null;
}

async function dinhTuyen(req: Request, env: Env, dt: DanhTinhAccess): Promise<KetQua> {
  if (!dt.email || !env.TEN_MIEN) return { res: json({ loi: 'khong-du-quyen' }, 403), ma: 'api-403' };
  const url = new URL(req.url);
  const laNhay = url.pathname.startsWith(`${TIEN_TO_NHAY}/api/`);
  const duong = laNhay ? url.pathname.slice(TIEN_TO_NHAY.length) : url.pathname;
  const ghiYeuCau = req.method === 'POST';
  if (!ghiYeuCau && req.method !== 'GET') return { res: json({ loi: 'phuong-thuc' }, 405), ma: 'phuong-thuc' };
  if (ghiYeuCau && !kiemCsrf(req, `https://${env.TEN_MIEN}`)) return { res: json({ loi: 'csrf' }, 403), ma: 'csrf' };
  // Đọc xong thân TRƯỚC, rồi mới lấy giờ (giữ thân lại không kéo dài được cửa sổ 15 phút). Ngoại lệ: tệp khôi phục, xem dưới và T63.
  // Khôi phục đơn vị (đường nhạy, chỉ `chu` còn phiên nhạy) gửi bản sao lưu nén: thân KHÔNG đọc ở đây mà chuyển nguyên luồng cho máy chủ đơn vị,
  // sau khi mọi bước kiểm danh tính, tần suất, băm hành động đã qua (`khoiPhuc`). Mọi trường hợp khác giữ trần 16 KiB.
  const laTep = ghiYeuCau && laNhay && RE_KHOI_PHUC.test(duong) && req.headers.get('content-type') === KIEU_BAN && (await coTheKhoiPhuc(env, dt));
  const than = ghiYeuCau && !laTep ? await docChuThan(req, THAN_TOI_DA) : '';
  const bay = Date.now();
  // Đường nhạy: JWT của ứng dụng Access thứ hai, `iat` ≤ 15 phút; cấu hình thiếu/lẫn ⇒ đóng (access-jwt.ts `nhayConHan`).
  const nhay = laNhay && nhayConHan(dt, tachDs(env.ACCESS_AUD_NHAY), tachDs(env.ACCESS_AUD), Math.floor(bay / 1000));
  if (laNhay && !nhay) return { res: json({ loi: 'can-xac-thuc-lai' }, 403), ma: 'can-xac-thuc-lai' };
  const n: Ngu = { req, env, db: env.DB, bay, email: dt.email, ip: req.headers.get('cf-connecting-ip') ?? '', than, rao: [] };

  const nd = await docNguoiDung(n.db, n.email, bay);
  if (!nd.ok) {
    await ghiTuChoi(n, nd.ma, nd.tai_khoan_id).catch(() => undefined);
    return { res: json({ loi: nd.ma }, 403), ma: nd.ma };
  }
  const tk = nd.nguoi;
  const gioi = ghiYeuCau ? env.RL_GHI : env.RL_DOC;
  const { success } = await gioi.limit({ key: `tk:${tk.tai_khoan_id}` });
  if (!success) {
    // Ghi kiểm toán một lần mỗi phút mỗi tài khoản (đếm ở D1, trần 0 ⇒ chỉ lượt đầu tiên của cửa sổ là `lanDau`).
    const kq = await vuotTran(n.db, { nhom: ghiYeuCau ? 'rl-ghi' : 'rl-doc', tran: 0, cuaSoGiay: 60 }, [tk.tai_khoan_id], n.bay);
    if (kq.lanDau) {
      await ghi(n, `tk:${tk.tai_khoan_id}`, 'tan_suat.vuot', `nhom:${ghiYeuCau ? 'api-ghi' : 'api-doc'}`, []);
      await donTanSuat(n.db, n.bay);
    }
    return { res: json({ loi: 'qua-nhieu-lan' }, 429), ma: 'tan-suat' };
  }

  const np: NguPhien = { ...n, tk, nhay, ai: `tk:${tk.tai_khoan_id}`, rao: raoChan(n.db, TK_CON, tk.tai_khoan_id, tk.vai_tro, tk.email) };
  for (const [pt, re, xl, co] of DUONG_PHIEN) {
    // Đường nhạy chỉ khớp dưới `/nhay/api/`, đường thường chỉ khớp dưới `/api/` (không đi vòng được theo cả hai chiều).
    if (pt !== req.method || (co === 'nhay') !== laNhay) continue;
    const m = duong.match(re);
    if (m) return xl(np, m, url);
  }
  return { res: json({ loi: 'khong-co' }, 404), ma: 'api-404' };
}

export async function xuLyApi(req: Request, env: Env, dt: DanhTinhAccess): Promise<KetQua> {
  try {
    return await dinhTuyen(req, env, dt);
  } catch (e) {
    if (e instanceof LoiApi) return { res: json(e.chiTiet === undefined ? { loi: e.ma } : { loi: e.ma, chi_tiet: e.chiTiet }, e.status), ma: e.ma };
    // Rào chắn trong lô bị vi phạm: trạng thái đã đổi giữa lúc đọc và lúc ghi ⇒ không ghi gì, bên gọi tải lại rồi thử lại.
    if (/rao_chan/.test(String(e))) return { res: json({ loi: 'xung-dot' }, 409), ma: 'xung-dot' };
    // Hai lượt thêm/đổi email song song cùng một email: lượt thua vi phạm UNIQUE(tai_khoan.email) ⇒ 409 như khi kiểm trước thấy trùng.
    if (/UNIQUE.*tai_khoan\.email/i.test(String(e))) return { res: json({ loi: 'email-da-co' }, 409), ma: 'email-da-co' };
    // Hai lượt gắn song song cùng tài khoản/đơn vị: lượt thua vi phạm khoá của gan_don_vi.
    if (/UNIQUE.*gan_don_vi/i.test(String(e))) return { res: json({ loi: 'da-gan' }, 409), ma: 'da-gan' };
    throw e;
  }
}
