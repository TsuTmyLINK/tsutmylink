// Worker quản trị Tsu Tmy LINK (ADR-0019, ADR-0037). Chạy TRƯỚC tệp tĩnh (`run_worker_first`): mọi request, kể cả tệp tĩnh và `/api`,
// phải mang JWT Cloudflare Access hợp lệ (L2). Lỗi bất kỳ ⇒ từ chối (đóng khi lỗi).
import { kidCua, kiemJwtAccess, tachDs, type DanhTinhAccess } from './access-jwt';
import type { Env } from './env';
import { khoaAccess } from './jwks';
import { ghiLog } from './log';
import { CSP_KHONG_TRANG, CSP_TRANG, TIEU_DE_AN_TOAN } from './tieu-de';

const TRANG_403 =
  '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex, nofollow"><title>403</title></head><body><main><h1>403</h1><p>Truy cập bị từ chối.</p></main></body></html>';

function voiTieuDe(res: Response, them: Record<string, string> = {}): Response {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...TIEU_DE_AN_TOAN, ...them })) h.set(k, v);
  // Tài sản tĩnh có thể mang CORS mở; trang quản trị không phục vụ origin khác.
  h.delete('access-control-allow-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function json(thanKiemTra: unknown, status = 200): Response {
  return voiTieuDe(
    new Response(JSON.stringify(thanKiemTra), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } }),
    { 'content-security-policy': CSP_KHONG_TRANG },
  );
}

function tuChoi(): Response {
  return voiTieuDe(new Response(TRANG_403, { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }), {
    'content-security-policy': CSP_KHONG_TRANG,
  });
}

async function xacThuc(req: Request, env: Env): Promise<DanhTinhAccess | null> {
  const aud = tachDs(env.ACCESS_AUD);
  if (!env.ACCESS_TEAM || aud.length === 0) return null; // cấu hình thiếu ⇒ đóng
  const token = req.headers.get('cf-access-jwt-assertion');
  try {
    const khoa = await khoaAccess(env.ACCESS_TEAM, token ? kidCua(token) : null, Date.now());
    return await kiemJwtAccess(token, khoa, { team: env.ACCESS_TEAM, aud, bayGioGiay: Math.floor(Date.now() / 1000) });
  } catch {
    return null;
  }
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

  if (duong === '/api' || duong.startsWith('/api/')) {
    // QT2 thêm các đường tài khoản/quyền; mặc định từ chối (L4).
    return { res: json({ loi: 'khong-co' }, 404), ma: 'api-404' };
  }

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
