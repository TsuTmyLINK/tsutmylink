// Worker quản trị Tsu Tmy LINK (ADR-0019, ADR-0037). Chạy TRƯỚC tệp tĩnh (`run_worker_first`): mọi request, kể cả tệp tĩnh và `/api`,
// phải mang JWT Cloudflare Access hợp lệ (L2). Lỗi bất kỳ ⇒ từ chối (đóng khi lỗi).
import { kidCua, kiemJwtAccess, nhayConHan, tachDs, type DanhTinhAccess } from './access-jwt';
import { xuLyApi } from './api';
import type { Env } from './env';
import { khoaAccess } from './jwks';
import { ghiLog } from './log';
import { json, voiTieuDe } from './phan-hoi';
import { CSP_KHONG_TRANG, CSP_TRANG } from './tieu-de';

const TRANG_403 =
  '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex, nofollow"><title>403</title></head><body><main><h1>403</h1><p>Truy cập bị từ chối.</p></main></body></html>';

function tuChoi(): Response {
  return voiTieuDe(new Response(TRANG_403, { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }), {
    'content-security-policy': CSP_KHONG_TRANG,
  });
}

async function xacThuc(req: Request, env: Env): Promise<DanhTinhAccess | null> {
  // Nhận JWT của cả hai ứng dụng Access (thường + nhạy); đường `/nhay/` còn đòi riêng `aud` nhạy + `iat` mới (`nhayConHan`).
  const thuong = tachDs(env.ACCESS_AUD);
  if (!env.ACCESS_TEAM || thuong.length === 0) return null; // cấu hình thiếu ⇒ đóng
  const aud = thuong.concat(tachDs(env.ACCESS_AUD_NHAY));
  const token = req.headers.get('cf-access-jwt-assertion');
  try {
    const khoa = await khoaAccess(env.ACCESS_TEAM, token ? kidCua(token) : null, Date.now());
    return await kiemJwtAccess(token, khoa, { team: env.ACCESS_TEAM, aud, bayGioGiay: Math.floor(Date.now() / 1000) });
  } catch {
    return null;
  }
}

// Trang quay về sau khi Access đòi đăng nhập lại cho ứng dụng thứ hai (giao diện mở `/nhay/xac-nhan?ve=<trang>` ở cấp trang). Chỉ chuyển về
// một trang NỘI BỘ theo danh sách mẫu chặt (không `//`, `\`, scheme, ký tự điều khiển, không `/api`, `/nhay`) - không open redirect; trang
// quay về chỉ hiện lại, KHÔNG tự thi hành thao tác nào.
export function veAnToan(ve: string | null): string {
  if (ve === null || !/^\/(?:[a-z0-9-]{1,40}(?:\/[a-z0-9-]{1,40}){0,3})?$/.test(ve)) return '/';
  if (/^\/(?:api|nhay)(?:\/|$)/.test(ve)) return '/';
  return ve;
}

function xacNhanNhay(req: Request, env: Env, dt: DanhTinhAccess, url: URL): Response {
  if (req.method !== 'GET') return json({ loi: 'phuong-thuc' }, 405);
  if (!nhayConHan(dt, tachDs(env.ACCESS_AUD_NHAY), tachDs(env.ACCESS_AUD), Math.floor(Date.now() / 1000))) return tuChoi();
  return new Response(null, { status: 303, headers: { location: veAnToan(url.searchParams.get('ve')), 'cache-control': 'no-store' } });
}

async function suckhoe(env: Env): Promise<Response> {
  try {
    await env.DB.prepare('SELECT 1').first();
  } catch {
    return json({ ok: false }, 503);
  }
  return json({ ok: true, moi_truong: env.MOI_TRUONG });
}

async function xuLy(req: Request, env: Env): Promise<{ res: Response; ma: string }> {
  const dinhDanh = await xacThuc(req, env);
  if (!dinhDanh) return { res: tuChoi(), ma: 'access' };

  const url = new URL(req.url);
  const duong = url.pathname;

  // Service Token của giám sát (không có email): CHỈ `GET /healthz`.
  if (dinhDanh.dichVu !== null && !(req.method === 'GET' && duong === '/healthz')) return { res: tuChoi(), ma: 'dich-vu' };

  if (duong === '/healthz') {
    if (req.method !== 'GET') return { res: json({ loi: 'phuong-thuc' }, 405), ma: 'phuong-thuc' };
    return { res: await suckhoe(env), ma: 'ok' };
  }

  if (duong === '/api' || duong.startsWith('/api/') || duong.startsWith('/nhay/api/')) {
    // Danh tính + quyền kiểm ở api.ts, mặc định từ chối (L4); `/nhay/api/` là đường nhạy (ADR-0020).
    return xuLyApi(req, env, dinhDanh);
  }

  if (duong === '/nhay/xac-nhan') return { res: xacNhanNhay(req, env, dinhDanh, url), ma: 'xac-nhan' };
  if (duong.startsWith('/nhay/')) return { res: json({ loi: 'khong-co' }, 404), ma: 'api-404' };

  if (req.method !== 'GET' && req.method !== 'HEAD') return { res: json({ loi: 'phuong-thuc' }, 405), ma: 'phuong-thuc' };

  let res = await env.ASSETS.fetch(req);
  // SPA: đường dẫn không phải tệp ⇒ index.html (router phía client).
  if (res.status === 404 && !/\.[a-z0-9]{1,8}$/i.test(duong)) res = await env.ASSETS.fetch(new Request(new URL('/', url), req));
  const html = (res.headers.get('content-type') ?? '').includes('text/html');
  // Nội dung sau Access ⇒ `private`; chỉ đệm lâu khi tệp có thật (404 không đệm).
  const dem = res.ok && /^\/assets\//.test(duong) ? 'private, max-age=31536000, immutable' : 'no-store';
  return { res: voiTieuDe(res, html ? { 'cache-control': dem, 'content-security-policy': CSP_TRANG } : { 'cache-control': dem }), ma: 'ok' };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const t0 = Date.now();
    let ket: { res: Response; ma: string };
    try {
      ket = await xuLy(req, env);
    } catch {
      ket = { res: json({ loi: 'noi-bo' }, 500), ma: 'loi-noi-bo' };
    }
    // Không ghi email/IP/thân yêu cầu; đường dẫn chỉ phần pathname.
    ghiLog(ket.res.status >= 500 ? 'error' : 'info', {
      su_kien: 'yeu_cau',
      ma: ket.ma,
      duong: new URL(req.url).pathname,
      phuong_thuc: req.method,
      trang_thai: ket.res.status,
      ms: Date.now() - t0,
      moi_truong: env.MOI_TRUONG,
    });
    return ket.res;
  },
} satisfies ExportedHandler<Env>;
