// Kiểu + tiện ích của giao thức đồng bộ (TT3, dong-bo.md mục 4): phần tử thay đổi, con trỏ ảnh chụp, tham số truy vấn, nhãn WebSocket.
// Logic chiếu quyền nằm trong Durable Object (`DonVi`) - MỘT hàm cho kéo thay đổi, ảnh chụp và WebSocket.
import { laUuidV7 } from './chuan-hoa';
import { LoiApi } from './phan-hoi';
import type { BanGhi } from './quyen';

// Loại bản ghi app nhận qua đồng bộ, theo thứ tự ảnh chụp (chỉ THÊM ở cuối: con trỏ ảnh chụp mang chỉ số loại). Loại khác (thiết bị, mã kích
// hoạt, nhật ký...) KHÔNG đi qua đồng bộ; gia hạn nhúng trong văn bản (TT4); nhắc + đôn đốc từ TT5; tệp nhúng trong văn bản (TT6).
export const KIEU_DONG_BO = ['don_vi', 'bo_phan', 'tai_khoan', 'van_ban', 'nhac', 'don_doc'] as const;
export type KieuDongBo = (typeof KIEU_DONG_BO)[number];

export function laKieuDongBo(x: string): x is KieuDongBo {
  return (KIEU_DONG_BO as readonly string[]).includes(x);
}

export type PhanTu =
  | { loai: 'ban_ghi'; kieu: KieuDongBo; id: string; version: number; seq: number; du_lieu: BanGhi }
  | { loai: 'thu_hoi' | 'xoa'; kieu: KieuDongBo; id: string; seq: number };

export type KetQuaKeo =
  | { ok: true; thay_doi: PhanTu[]; den: number; con_nua: boolean }
  | { ok: false; loi: 'thu_hoi' | 'tam_ngung' | 'can_tai_lai' | 'du_lieu_sai' };

export interface ConTroAnh {
  // seq của ảnh chụp (cố định từ trang đầu), loại đang đọc (chỉ số trong KIEU_DONG_BO), id cuối đã đọc.
  s: number;
  k: number;
  i: string;
}

// Một dòng thùng rác (ADR-0023 mục 2.3): đủ để nhận ra văn bản, không kèm nội dung giao việc. `xoa_han`: người hỏi xoá hẳn được dòng này.
export interface DongThungRac {
  id: string;
  version: number;
  chieu: string;
  so_ky_hieu: string;
  ngay_ban_hanh: string | null;
  co_quan_ban_hanh: string;
  trich_yeu: string;
  xoa_luc: number;
  nguoi_xoa: string | null;
  xoa_han: boolean;
}
export const TRANG_THUNG_RAC = 500;
export type KetQuaThungRac = { ok: true; van_ban: DongThungRac[]; con_nua: boolean } | { ok: false; loi: 'thu_hoi' | 'tam_ngung' };

// Một lần sửa văn bản (ADR-0024). `doi`: trường ⇒ [giá trị cũ, giá trị mới].
export interface DongLichSu {
  version: number;
  luc: number;
  nguoi: string;
  lenh: string;
  doi: Record<string, [GiaTriSu, GiaTriSu]>;
}
export type GiaTriSu = string | number | null | string[];
export const TRANG_LICH_SU = 50;
// Giữ ít nhất chừng này lần sửa gần nhất của mỗi văn bản; phần cũ hơn cắt mỗi khi phiên bản chia hết cho `DOT_CAT_LICH_SU`.
export const GIU_LICH_SU = 500;
export const DOT_CAT_LICH_SU = 50;
export type KetQuaLichSu = { ok: true; muc: DongLichSu[]; con_nua: boolean } | { ok: false; loi: 'thu_hoi' | 'tam_ngung' | 'khong_tim_thay' | 'khong_du_quyen' };

export type KetQuaAnh =
  | { ok: true; ban_ghi: Extract<PhanTu, { loai: 'ban_ghi' }>[]; seq: number; tiep: ConTroAnh | null }
  | { ok: false; loi: 'thu_hoi' | 'tam_ngung' | 'can_tai_lai' | 'du_lieu_sai' };

// Gắn vào từng WebSocket (serializeAttachment - còn sau khi DO ngủ đông).
export interface GanWs {
  tb: string;
  het: number;
  seq: number;
  mo: number;
  // Đếm thông điệp app gửi (TT5 `da_toi`) trong cửa sổ bắt đầu lúc `cs` - giới hạn tần suất theo kết nối.
  n?: number;
  cs?: number;
}

export function docGan(x: unknown): GanWs | null {
  if (typeof x !== 'object' || x === null) return null;
  const o = x as Record<string, unknown>;
  const so = (k: string): number | null => (typeof o[k] === 'number' && Number.isSafeInteger(o[k]) ? o[k] : null);
  const het = so('het');
  const seq = so('seq');
  const mo = so('mo');
  if (typeof o['tb'] !== 'string' || het === null || seq === null || mo === null) return null;
  const g: GanWs = { tb: o['tb'], het, seq, mo };
  const n = so('n');
  const cs = so('cs');
  if (n !== null && cs !== null) Object.assign(g, { n, cs });
  return g;
}

export const TRANG_KEO = 500;
// Trang ảnh chụp lớn hơn trang kéo để lần tải đầu tốn ít yêu cầu; app nhận tối đa 2.000 phần tử và 16 MiB mỗi trang (`thong_diep.rs`). Trần ký tự thấp hơn
// hẳn để nhiều máy cùng tải không dồn bộ nhớ và đường truyền chậm vẫn xong một trang trong 5 phút (chữ tiếng Việt tới 3 byte một ký tự).
export const TRANG_ANH = 2000;
export const TRANG_ANH_KY_TU = 1_500_000;
// Mã đóng WebSocket (dong-bo.md mục 4).
export const DONG = {
  thayThe: 4000,
  thongDiepLa: 4400,
  thuHoi: 4401,
  keoHttp: 4408,
  taiLai: 4409,
} as const;

// Số nguyên không âm dạng thập phân, không dấu, không số 0 thừa ở đầu; vượt trần ⇒ lỗi.
export function soTruyVan(s: string | null, tran: number): number | null {
  if (s === null) return null;
  if (!/^(0|[1-9][0-9]{0,14})$/.test(s)) throw new LoiApi('du_lieu_sai');
  const n = Number(s);
  if (n > tran) throw new LoiApi('du_lieu_sai');
  return n;
}

// Tham số truy vấn chặt: chỉ khoá cho phép, mỗi khoá một lần.
export function thamSo(url: URL, choPhep: readonly string[]): Record<string, string> {
  const ra: Record<string, string> = {};
  for (const [k, v] of url.searchParams) {
    if (!choPhep.includes(k)) throw new LoiApi('truong_la');
    if (Object.hasOwn(ra, k)) throw new LoiApi('du_lieu_sai');
    ra[k] = v;
  }
  return ra;
}

function b64uMa(s: string): string {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Con trỏ ảnh chụp: base64url của JSON `[s, k, i]`. Không ký - chỉ chứa vị trí đọc; app sửa con trỏ chỉ làm thiếu/lặp bản ghi của CHÍNH nó
// (mọi bản ghi vẫn qua bộ chiếu quyền).
export function maConTro(c: ConTroAnh): string {
  return b64uMa(JSON.stringify([c.s, c.k, c.i]));
}

export function giaiConTro(s: string): ConTroAnh {
  if (s.length > 200 || !/^[A-Za-z0-9_-]+$/.test(s)) throw new LoiApi('du_lieu_sai');
  let x: unknown;
  try {
    x = JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    throw new LoiApi('du_lieu_sai');
  }
  if (!Array.isArray(x) || x.length !== 3) throw new LoiApi('du_lieu_sai');
  const [seq, k, i] = x as unknown[];
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) throw new LoiApi('du_lieu_sai');
  if (typeof k !== 'number' || !Number.isInteger(k) || k < 0 || k >= KIEU_DONG_BO.length) throw new LoiApi('du_lieu_sai');
  if (typeof i !== 'string' || (i !== '' && !laUuidV7(i))) throw new LoiApi('du_lieu_sai');
  return { s: seq, k, i };
}
