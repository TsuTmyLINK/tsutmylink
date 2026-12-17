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
  // Môi trường: `production` hoặc `staging`.
  MOI_TRUONG: string;
}
