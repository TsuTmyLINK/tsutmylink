// Ma trận quyền (ADR-0019 mục 2.3, L4): kiểm ở máy chủ cho từng API, đọc vai trò từ CSDL, mặc định từ chối.
export type VaiTro = 'chu' | 'quan_tri' | 'bien_tap' | 'giam_sat';
export const VAI_TRO: readonly VaiTro[] = ['chu', 'quan_tri', 'bien_tap', 'giam_sat'];

const CAP: Readonly<Record<VaiTro, number>> = { chu: 4, quan_tri: 3, bien_tap: 2, giam_sat: 1 };

export type HanhDong =
  | 'tai_khoan.xem'
  | 'tai_khoan.moi'
  | 'tai_khoan.sua'
  | 'tai_khoan.doi_email'
  | 'tai_khoan.doi_vai_tro'
  | 'tai_khoan.khoa'
  | 'tai_khoan.mo_khoa'
  | 'tai_khoan.xoa'
  | 'tai_khoan.khoi_phuc'
  | 'tai_khoan.cap_lai'
  | 'tai_khoan.thu_hoi_passkey'
  | 'tai_khoan.thu_hoi_phien'
  | 'kiem_toan.xem'
  | 'de_nghi.xem'
  | 'he_thong.tat_hai_nguoi'
  | 'he_thong.bat_hai_nguoi'
  | 'danh_ba.xem'
  | 'danh_ba.sua'
  | 'danh_ba.phat_hanh'
  | 'danh_ba.dong_bang';

const QUAN_LY: readonly VaiTro[] = ['chu', 'quan_tri'];

export const MA_TRAN: Readonly<Record<HanhDong, readonly VaiTro[]>> = {
  'tai_khoan.xem': QUAN_LY,
  'tai_khoan.moi': QUAN_LY,
  'tai_khoan.sua': QUAN_LY,
  'tai_khoan.doi_email': QUAN_LY,
  'tai_khoan.doi_vai_tro': QUAN_LY,
  'tai_khoan.khoa': QUAN_LY,
  'tai_khoan.mo_khoa': QUAN_LY,
  'tai_khoan.xoa': QUAN_LY,
  'tai_khoan.khoi_phuc': QUAN_LY,
  'tai_khoan.cap_lai': QUAN_LY,
  'tai_khoan.thu_hoi_passkey': QUAN_LY,
  'tai_khoan.thu_hoi_phien': QUAN_LY,
  'kiem_toan.xem': ['chu', 'quan_tri', 'giam_sat'],
  'de_nghi.xem': QUAN_LY,
  'he_thong.tat_hai_nguoi': QUAN_LY,
  'he_thong.bat_hai_nguoi': QUAN_LY,
  // Soạn nháp Danh bạ hệ thống (QT3). Phát hành là quyền riêng, không suy từ `danh_ba.sua`.
  'danh_ba.xem': VAI_TRO,
  'danh_ba.sua': ['chu', 'quan_tri', 'bien_tap'],
  // Phát hành, khôi phục, duyệt khôi phục, đóng băng/gỡ đóng băng (QT3 PR3b): vai trò phát hành; máy chủ còn đòi ≥ 2 passkey (người phát hành).
  'danh_ba.phat_hanh': QUAN_LY,
  'danh_ba.dong_bang': QUAN_LY,
};

export function duoc(vai: string, hd: HanhDong): boolean {
  return (MA_TRAN[hd] as readonly string[]).includes(vai);
}

export function laVaiTro(v: unknown): v is VaiTro {
  return typeof v === 'string' && (VAI_TRO as readonly string[]).includes(v);
}

// Phân cấp: chỉ tác động lên tài khoản KHÁC có vai trò THẤP hơn mình.
export function tacDongDuoc(nguoi: { id: string; vai_tro: string }, dich: { id: string; vai_tro: string }): boolean {
  if (!laVaiTro(nguoi.vai_tro) || !laVaiTro(dich.vai_tro)) return false;
  return nguoi.id !== dich.id && CAP[dich.vai_tro] < CAP[nguoi.vai_tro];
}

// Chỉ cấp vai trò thấp hơn mình; `chu` không bao giờ cấp qua API.
export function capDuoc(nguoi: string, vaiMoi: unknown): vaiMoi is VaiTro {
  if (!laVaiTro(nguoi) || !laVaiTro(vaiMoi)) return false;
  return vaiMoi !== 'chu' && CAP[vaiMoi] < CAP[nguoi];
}

// Vai trò mang quyền phát hành danh bạ (QT3).
export function vaiPhatHanh(vai: string): boolean {
  return vai === 'chu' || vai === 'quan_tri';
}

// Trong số thao tác nhạy (L6), các thao tác này còn đòi thử thách WebAuthn GẮN băm của chính hành động, dùng một lần.
// Duyệt / thực hiện đề nghị cũng gắn (đối tượng = id đề nghị): cookie bị trộm trong cửa sổ 5 phút không duyệt/thực hiện được.
export const GAN_HANH_DONG: ReadonlySet<string> = new Set([
  'tai_khoan.doi_vai_tro',
  'tai_khoan.cap_lai',
  'de_nghi.duyet',
  'de_nghi.thuc_hien',
  'danh_ba.phat_hanh',
  'danh_ba.khoi_phuc',
  'danh_ba.duyet',
  'danh_ba.ban_hong',
  'danh_ba.dong_bang',
]);
