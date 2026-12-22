// Phần dùng chung của các đường API quản trị: ngữ cảnh yêu cầu, lỗi, rào chắn, đọc đầu vào và điểm ghi duy nhất.
import type { Env } from './env';
import { ghiLo, tomTat } from './kiem-toan';
import type { NguoiDung } from './danh-tinh';
import { isoLuc } from './tien-ich';

export type KetQua = { res: Response; ma: string };

export interface Ngu {
  req: Request;
  env: Env;
  db: D1Database;
  bay: number;
  email: string;
  ip: string;
  // Thân yêu cầu đã đọc XONG trước khi lấy `bay` (giữ thân lại không kéo dài được cửa sổ 15 phút của đường nhạy).
  than: string;
  // Rào chắn đặt đầu MỌI lô ghi của yêu cầu này (xem `ghi`): trạng thái đã dùng để xét quyền phải còn nguyên lúc ghi.
  rao: D1PreparedStatement[];
}

export interface NguPhien extends Ngu {
  // Tài khoản đọc từ CSDL theo email JWT Access của CHÍNH request này (danh-tinh.ts).
  tk: NguoiDung;
  ai: string;
  // Request đi qua `/nhay/` với JWT ứng dụng Access thứ hai còn ≤ 15 phút (ADR-0020 mục 2.3 điểm 2). Hàm nhạy tự kiểm lại (`canXacThucLai`).
  nhay: boolean;
}

export class LoiApi extends Error {
  constructor(
    readonly status: number,
    readonly ma: string,
    // Chi tiết ngắn (≤ 200 ký tự) chuyển tiếp từ máy chủ đơn vị (tên trường sai, lý do bản sao lưu bị từ chối) - không bao giờ dữ liệu bản ghi.
    readonly chiTiet?: string,
  ) {
    super(ma);
  }
}

export const loi = (status: number, ma: string, chiTiet?: string): never => {
  throw chiTiet === undefined ? new LoiApi(status, ma) : new LoiApi(status, ma, chiTiet);
};

// Rào chắn: câu lệnh đặt ĐẦU lô, làm cả lô thất bại (⇒ 409 `xung-dot`) nếu điều kiện SQL sai lúc ghi.
export function raoChan(db: D1Database, dieuKien: string, ...thamSo: unknown[]): D1PreparedStatement[] {
  return [db.prepare(`INSERT INTO rao_chan (ok) SELECT CASE WHEN (${dieuKien}) THEN 1 END`).bind(...thamSo), db.prepare('DELETE FROM rao_chan')];
}

export function docThan(n: Ngu): Record<string, unknown> {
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
export function chu(v: unknown, toiThieu: number, toiDa: number, ma: string): string {
  if (typeof v !== 'string') return loi(400, ma);
  const s = v.trim();
  // eslint-disable-next-line no-control-regex
  if (s.length < toiThieu || s.length > toiDa || /[\u0000-\u001f\u007f]/.test(s)) return loi(400, ma);
  return s;
}

// Điểm ghi DUY NHẤT của các đường API: tự gắn rào chắn của yêu cầu vào đầu lô.
export async function ghi(n: Ngu, ai: string, hanhDong: string, doiTuong: string, cau: D1PreparedStatement[], p: { lyDo?: string | null; truoc?: Record<string, unknown> | null; sau?: Record<string, unknown> | null } = {}) {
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


// Đường API: phương thức, mẫu đường (dạng `/api/...`), hàm xử lý, và cờ `nhay` = chỉ phục vụ dưới `/nhay/api/...` (ứng dụng Access thứ hai).
export type DuongPhien = [string, RegExp, (n: NguPhien, m: RegExpMatchArray, url: URL) => Promise<KetQua>, ('nhay' | undefined)?];
