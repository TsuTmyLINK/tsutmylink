// Dựng phản hồi kèm header an toàn (ADR-0019 mục 2.8).
import { CSP_KHONG_TRANG, TIEU_DE_AN_TOAN } from './tieu-de';

export function voiTieuDe(res: Response, them: Record<string, string> = {}): Response {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...TIEU_DE_AN_TOAN, ...them })) h.set(k, v);
  // Tài sản tĩnh có thể mang CORS mở; trang quản trị không phục vụ origin khác.
  h.delete('access-control-allow-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export function json(than: unknown, status = 200, them: Record<string, string> = {}): Response {
  return voiTieuDe(
    new Response(JSON.stringify(than), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...them } }),
    { 'content-security-policy': CSP_KHONG_TRANG },
  );
}
