// Danh tính quản trị (ADR-0020, ADR-0037 L3-A): email trong JWT Access đã kiểm (index.ts) là danh tính DUY NHẤT; không cookie phiên riêng.
// Mỗi request đọc lại tài khoản từ CSDL (vai trò, trạng thái - L4): email chưa có tài khoản ⇒ 403 (không tự cấp vai trò), khoá/xoá ⇒ 403 ngay.
import { isoLuc, msTuIso } from './tien-ich';

export interface NguoiDung {
  tai_khoan_id: string;
  email: string;
  ten: string;
  vai_tro: string;
  thay_luc: string | null;
}

// Chỉ ghi lại `thay_luc` (lần cuối thấy - màn "Phiên Access") khi đã cũ hơn mức này (đỡ một lần ghi D1 mỗi request).
const GHI_THAY_MS = 60 * 1000;

export type KetQuaDanhTinh = { ok: true; nguoi: NguoiDung } | { ok: false; ma: 'chua-duoc-cap-vai-tro' | 'tai-khoan-khoa'; tai_khoan_id: string | null };

export async function docNguoiDung(db: D1Database, email: string, bayMs: number): Promise<KetQuaDanhTinh> {
  const r = await db
    .prepare('SELECT id AS tai_khoan_id, email, ten, vai_tro, trang_thai, xoa_luc, thay_luc FROM tai_khoan WHERE email = ?')
    .bind(email)
    .first<NguoiDung & { trang_thai: string; xoa_luc: string | null }>();
  if (!r || r.xoa_luc !== null) return { ok: false, ma: 'chua-duoc-cap-vai-tro', tai_khoan_id: r?.tai_khoan_id ?? null };
  if (r.trang_thai !== 'hoat_dong') return { ok: false, ma: 'tai-khoan-khoa', tai_khoan_id: r.tai_khoan_id };
  if (r.thay_luc === null || bayMs - msTuIso(r.thay_luc) > GHI_THAY_MS) {
    await db.prepare("UPDATE tai_khoan SET thay_luc = ? WHERE id = ? AND trang_thai = 'hoat_dong'").bind(isoLuc(bayMs), r.tai_khoan_id).run();
  }
  return { ok: true, nguoi: { tai_khoan_id: r.tai_khoan_id, email: r.email, ten: r.ten, vai_tro: r.vai_tro, thay_luc: r.thay_luc } };
}

// Chống CSRF (ADR-0037 mục 2.3.1 dòng CSRF): cookie `CF_Authorization` của Access tự đi theo mọi request nên KHÔNG dựa vào cookie.
// Mọi POST phải mang header tuỳ chỉnh `x-tmy-yeu-cau: 1` (trình duyệt không gửi chéo origin nếu không qua CORS, Worker không bật CORS;
// form HTML không đặt được header), `Origin` đúng tên miền quản trị, và `Sec-Fetch-Site` (nếu trình duyệt gửi) là `same-origin`.
export const TEN_HEADER_YEU_CAU = 'x-tmy-yeu-cau';

export function kiemCsrf(req: Request, origin: string): boolean {
  if (req.headers.get(TEN_HEADER_YEU_CAU) !== '1') return false;
  if (req.headers.get('origin') !== origin) return false;
  const sfs = req.headers.get('sec-fetch-site');
  return sfs === null || sfs === 'same-origin';
}
