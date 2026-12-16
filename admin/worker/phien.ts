// Phiên phía máy chủ (ADR-0019 mục 2.3): cookie `__Host-` + HttpOnly + Secure + SameSite=Strict, mã 256 bit chỉ lưu băm SHA-256,
// nhàn rỗi 30 phút, tuyệt đối 8 giờ. Mã chống CSRF = SHA-256("csrf:" + mã phiên): suy lại được từ cookie nên không phải lưu, trang
// khác origin không đọc được cookie lẫn phản hồi nên không đoán được.
import { bangNhau, isoLuc, maNgauNhien, msTuIso, sha256Hex } from './tien-ich';

export const TEN_COOKIE = '__Host-tmy_phien';
export const NHAN_ROI_MS = 30 * 60 * 1000;
export const TUYET_DOI_MS = 8 * 60 * 60 * 1000;
export const XAC_THUC_LAI_MS = 5 * 60 * 1000;
// Chỉ ghi lại `hoat_dong_luc` khi đã cũ hơn mức này (đỡ một lần ghi D1 mỗi request).
const GHI_HOAT_DONG_MS = 60 * 1000;

export interface PhienDoc {
  id: string;
  bam: string;
  tai_khoan_id: string;
  tao_luc: string;
  hoat_dong_luc: string;
  het_han_luc: string;
  xac_thuc_lai_luc: string | null;
  // Tài khoản (đọc lại từ CSDL mỗi request - L4)
  email: string;
  ten: string;
  vai_tro: string;
  csrf: string;
}

export function docCookie(req: Request): string | null {
  const c = req.headers.get('cookie');
  if (!c) return null;
  for (const phan of c.split(';')) {
    const i = phan.indexOf('=');
    if (i < 0) continue;
    if (phan.slice(0, i).trim() === TEN_COOKIE) {
      const v = phan.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(v) ? v : null;
    }
  }
  return null;
}

export function maCsrf(maPhien: string): Promise<string> {
  return sha256Hex(`csrf:${maPhien}`);
}

export function cookiePhien(ma: string): string {
  return `${TEN_COOKIE}=${ma}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${String(TUYET_DOI_MS / 1000)}`;
}

export function cookieXoa(): string {
  return `${TEN_COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}

// Câu lệnh tạo phiên (để bên gọi gộp vào cùng lô với dòng kiểm toán) + cookie + csrf.
export async function taoPhien(
  db: D1Database,
  taiKhoanId: string,
  passkeyId: string,
  thietBi: string,
  bayMs: number,
): Promise<{ cauLenh: D1PreparedStatement; id: string; setCookie: string; csrf: string }> {
  const ma = maNgauNhien(32);
  const id = maNgauNhien(12);
  const luc = isoLuc(bayMs);
  const cauLenh = db
    .prepare(
      'INSERT INTO phien (bam, id, tai_khoan_id, passkey_id, thiet_bi, tao_luc, hoat_dong_luc, het_han_luc, xac_thuc_lai_luc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(await sha256Hex(ma), id, taiKhoanId, passkeyId, thietBi.slice(0, 160), luc, luc, isoLuc(bayMs + TUYET_DOI_MS), luc);
  return { cauLenh, id, setCookie: cookiePhien(ma), csrf: await maCsrf(ma) };
}

// Đọc phiên hợp lệ kèm tài khoản đang hoạt động khớp email Access (L3). Không khớp bất kỳ điều kiện nào ⇒ null.
export async function docPhien(req: Request, db: D1Database, emailAccess: string, bayMs: number): Promise<PhienDoc | null> {
  const ma = docCookie(req);
  if (!ma) return null;
  const bam = await sha256Hex(ma);
  const r = await db
    .prepare(
      `SELECT p.id, p.bam, p.tai_khoan_id, p.tao_luc, p.hoat_dong_luc, p.het_han_luc, p.xac_thuc_lai_luc, t.email, t.ten, t.vai_tro
       FROM phien p JOIN tai_khoan t ON t.id = p.tai_khoan_id JOIN passkey k ON k.id = p.passkey_id
       WHERE p.bam = ? AND p.thu_hoi_luc IS NULL AND k.thu_hoi_luc IS NULL AND t.trang_thai = 'hoat_dong' AND t.xoa_luc IS NULL`,
    )
    .bind(bam)
    .first<Omit<PhienDoc, 'csrf'>>();
  if (!r) return null;
  if (!bangNhau(r.email, emailAccess)) return null;
  if (!(msTuIso(r.het_han_luc) > bayMs) || !(msTuIso(r.hoat_dong_luc) + NHAN_ROI_MS > bayMs)) return null;
  if (bayMs - msTuIso(r.hoat_dong_luc) > GHI_HOAT_DONG_MS) {
    await db.prepare('UPDATE phien SET hoat_dong_luc = ? WHERE bam = ? AND thu_hoi_luc IS NULL').bind(isoLuc(bayMs), bam).run();
  }
  return { ...r, csrf: await maCsrf(ma) };
}

// Yêu cầu ghi (không phải GET/HEAD) phải: Origin đúng tên miền quản trị + header `x-tmy-csrf` khớp mã của phiên.
export function kiemCsrf(req: Request, phien: PhienDoc, origin: string): boolean {
  if (req.headers.get('origin') !== origin) return false;
  const h = req.headers.get('x-tmy-csrf') ?? '';
  return bangNhau(h, phien.csrf);
}

export function xacThucLaiConHan(phien: PhienDoc, bayMs: number): boolean {
  const t = msTuIso(phien.xac_thuc_lai_luc);
  return t <= bayMs && bayMs - t < XAC_THUC_LAI_MS;
}
