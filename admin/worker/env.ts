// Binding và biến của Worker quản trị (khai ở wrangler.jsonc). Không có bí mật dạng chữ ở đây.
export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  // Tên team Access, dạng `<nhóm>.cloudflareaccess.com` (khớp `signed_feed.admin_egress` ở network-egress.json).
  ACCESS_TEAM: string;
  // Application AUD của Access, phân tách dấu phẩy (cho phép vòng xoay).
  ACCESS_AUD: string;
  // Môi trường: `production` hoặc `staging`.
  MOI_TRUONG: string;
}
