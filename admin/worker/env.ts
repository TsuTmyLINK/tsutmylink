// Binding và biến của Worker quản trị (khai ở wrangler.jsonc). Không có bí mật dạng chữ ở đây.
export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  // Tên team Access, dạng `<nhóm>.cloudflareaccess.com` (khớp `signed_feed.admin_egress` ở network-egress.json).
  ACCESS_TEAM: string;
  // Application AUD của Access, phân tách dấu phẩy (cho phép vòng xoay).
  ACCESS_AUD: string;
  // AUD của ứng dụng Access THỨ HAI (phủ `/nhay/*`, phiên ≤ 15 phút - ADR-0020). Rỗng ⇒ mọi đường nhạy bị từ chối (đóng khi lỗi).
  ACCESS_AUD_NHAY?: string;
  // Tên miền trang quản trị (origin kiểm CSRF). Cấu hình cứng, không suy từ header Host.
  TEN_MIEN: string;
  // Binding Rate Limiting của Workers: API đọc 300/phút, API ghi 60/phút theo phiên (ADR-0019 mục 2.3).
  RL_DOC: RateLimit;
  RL_GHI: RateLimit;
  // Service binding tới Worker ký Danh bạ (ky/index.ts, không route). Chưa khai ⇒ mọi lượt phát hành/khôi phục bị từ chối (503).
  KY?: Fetcher;
  // Service binding RPC tới cổng `QuanTriApi` của máy chủ đơn vị (server/src/quan-tri.ts). Chưa khai ⇒ mọi đường đơn vị trả 503 chua-noi-api.
  API?: CongQuanTri;
  // Môi trường: `production` hoặc `staging`.
  MOI_TRUONG: string;
}

// Kết quả RPC của cổng quản trị: lỗi là GIÁ TRỊ (lớp lỗi không đi qua RPC). `loi` là mã của máy chủ đơn vị (gạch dưới).
export type TraVe<T> = { ok: true; gia_tri: T } | { ok: false; loi: string; chi_tiet?: string };

// Tác nhân gửi kèm mỗi lệnh: chủ hệ thống (`id` = tài khoản trang) hoặc tài khoản `quan_tri` của chính đơn vị (UUIDv7).
export type TacNhan = { loai: 'he_thong'; id: string } | { loai: 'quan_tri'; tai_khoan: string };

export type BanGhi = Record<string, string | number | null | string[]>;

// Ngừng sử dụng: `ngung_luc` ⇒ `trao_luc` (đã trao bản xuất) ⇒ từ `xoa_tu` máy chủ xoá (`xoa_luc`) ⇒ `xoa_xong_luc`, tên rỗng.
export interface DongDonVi {
  id: string;
  ten: string;
  thu: number;
  tao_luc: number;
  ngung_luc: number | null;
  xoa_tu: number | null;
  trao_luc: number | null;
  xoa_luc: number | null;
  xoa_xong_luc: number | null;
}

export interface TongQuanDonVi {
  don_vi: { id: string; ten: string; cau_hinh_nhac: string; version: number };
  bo_phan: { id: string; ten: string; thu_tu: number; da_xoa: number }[];
  tai_khoan: { tai_khoan: BanGhi; thiet_bi: BanGhi[]; ma_cho: { het_han: number }[] }[];
  ngung_luc?: number | null;
  // Thiếu khi máy chủ đơn vị còn bản cũ (hai Worker deploy riêng).
  tep?: { so: number; co: number; tran: number };
}

// Khuôn cấu trúc của cổng (không import chéo từ server/): máy chủ đơn vị kiểm lại khuôn mọi đối số.
export interface CongQuanTri {
  danhSachDonVi(tn: TacNhan): Promise<TraVe<DongDonVi[]>>;
  ngungDonVi(tn: TacNhan, donVi: string): Promise<TraVe<{ ngung_luc: number; xoa_tu: number }>>;
  moLaiDonVi(tn: TacNhan, donVi: string): Promise<TraVe<null>>;
  xacNhanTrao(tn: TacNhan, donVi: string, ngungLuc: number): Promise<TraVe<{ trao_luc: number }>>;
  taoDonVi(tn: TacNhan, duLieu: unknown): Promise<TraVe<unknown>>;
  tongQuan(tn: TacNhan, donVi: string): Promise<TraVe<TongQuanDonVi>>;
  lenh(tn: TacNhan, donVi: string, l: unknown): Promise<TraVe<{ ban_ghi?: BanGhi; ma?: { ma: string; het_han: number; lien_ket: string } }>>;
  nhatKy(tn: TacNhan, donVi: string, tu: number, gioiHan: number): Promise<TraVe<Record<string, unknown>[]>>;
  nhatKyMoi(tn: TacNhan, donVi: string, truoc: number, nguoi: string, gioiHan: number): Promise<TraVe<Record<string, unknown>[]>>;
  khoiPhuc(tn: TacNhan, donVi: string, bam: string, luong: ReadableStream<Uint8Array>, chuyen: boolean): Promise<TraVe<{ dang_do: true; do_ten: string; da_nap: number; tiep_luc: number } | { dang_do?: undefined; do_ten: string; da_chuyen: boolean; trang_thai: unknown; tai_khoan_thieu: string[]; thu_hoi_het?: boolean; so_may_can_ma?: number; so_lieu?: Record<string, unknown> }>>;
}
