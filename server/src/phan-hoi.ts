// Phản hồi JSON + tiêu đề an toàn (dong-bo.md mục 7). Thân lỗi `{v, loi, chi_tiet?}`: không bao giờ chứa ngăn xếp, câu SQL hay dữ liệu bản ghi.

export const V = 1;

export type MaLoi =
  | 'phien_ban_la'
  | 'truong_la'
  | 'lenh_la'
  | 'du_lieu_sai'
  | 'chua_dang_nhap'
  | 'phien_het_han'
  | 'thu_hoi'
  | 'ma_khong_hop_le'
  | 'chu_ky_sai'
  | 'khong_du_quyen'
  | 'khong_tim_thay'
  | 'xung_dot'
  | 'can_tai_lai'
  | 'qua_lon'
  | 'nghi_van_ban_mat'
  | 'nguoi_khong_hop_le'
  | 'han_sai'
  | 'tep_bi_tu_choi'
  | 'vuot_tran_tep'
  | 'trang_thai_sai'
  | 'phu_thuoc_loi'
  | 'qua_nhieu'
  | 'tam_ngung'
  // Chỉ ở cổng quản trị (khôi phục đơn vị).
  | 'chuyen_chua_ro'
  | 'da_chuyen_luot_khac'
  // Chỉ ở cổng quản trị: đơn vị đã ngừng sử dụng.
  | 'da_ngung'
  | 'loi_may_chu';

const HTTP: Record<MaLoi, number> = {
  phien_ban_la: 400,
  truong_la: 400,
  lenh_la: 400,
  du_lieu_sai: 400,
  chua_dang_nhap: 401,
  phien_het_han: 401,
  thu_hoi: 401,
  ma_khong_hop_le: 401,
  chu_ky_sai: 401,
  khong_du_quyen: 403,
  khong_tim_thay: 404,
  xung_dot: 409,
  can_tai_lai: 410,
  qua_lon: 413,
  nghi_van_ban_mat: 422,
  nguoi_khong_hop_le: 422,
  han_sai: 422,
  tep_bi_tu_choi: 422,
  vuot_tran_tep: 422,
  trang_thai_sai: 422,
  phu_thuoc_loi: 424,
  qua_nhieu: 429,
  tam_ngung: 503,
  chuyen_chua_ro: 503,
  da_chuyen_luot_khac: 409,
  da_ngung: 409,
  loi_may_chu: 500,
};

export function maHttp(loi: MaLoi): number {
  return HTTP[loi];
}

// API không phục vụ trang: CSP cấm mọi thứ; không đệm; không cho trình duyệt đoán kiểu.
export const TIEU_DE_AN_TOAN: Readonly<Record<string, string>> = {
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), microphone=(), payment=(), usb=()',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'cache-control': 'no-store',
};

export function json(than: unknown, trangThai = 200, them: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(than), {
    status: trangThai,
    headers: { ...TIEU_DE_AN_TOAN, 'content-type': 'application/json; charset=utf-8', ...them },
  });
}

export function loi(ma: MaLoi, chiTiet?: string, them: Record<string, string> = {}): Response {
  const than: Record<string, unknown> = { v: V, loi: ma };
  if (chiTiet !== undefined) than['chi_tiet'] = chiTiet;
  // Thiết bị/tài khoản bị thu hồi hoặc khoá ⇒ app xoá kho đệm của chế độ Đơn vị (dong-bo.md mục 2 điểm 6).
  if (ma === 'thu_hoi') than['xoa_ban_dem'] = true;
  return json(than, maHttp(ma), them);
}

// Lỗi có chủ đích trong luồng xử lý: bắt ở biên rồi đổi thành phản hồi. Mọi lỗi khác ⇒ 500 không chi tiết.
export class LoiApi extends Error {
  constructor(
    readonly ma: MaLoi,
    readonly chiTiet?: string,
    readonly choGiay?: number,
  ) {
    super(ma);
  }
}
