import { nhayConHan } from '../worker/access-jwt';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { veAnToan } from '../worker/index';
import { khoaAccess, xoaDemJwks, GIAN_CACH_TAI_MS, HAN_DEM_MS } from '../worker/jwks';
import { ghiLog } from '../worker/log';
import type { Env } from '../worker/env';
import { taoD1 } from './d1-gia';

const TEAM = 'thu.cloudflareaccess.com';
const AUD = 'aud-thu-1';
const AUD_NHAY = 'aud-thu-nhay';

function b64url(b: ArrayBuffer | Uint8Array | string): string {
  const u = typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = '';
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function taoKhoa(kid: string) {
  const cap = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const pub = { ...(await crypto.subtle.exportKey('jwk', cap.publicKey)), kid, alg: 'RS256', use: 'sig' } as JsonWebKey;
  return { rieng: cap.privateKey, pub };
}

async function ky(rieng: CryptoKey, kid: string, c: Record<string, unknown>, header: Record<string, unknown> = {}): Promise<string> {
  const dau = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT', ...header }));
  const than = b64url(JSON.stringify(c));
  const chuKy = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', rieng, new TextEncoder().encode(`${dau}.${than}`));
  return `${dau}.${than}.${b64url(chuKy)}`;
}

const bay = () => Math.floor(Date.now() / 1000);
const hopLe = (them: Record<string, unknown> = {}) => ({ iss: `https://${TEAM}`, aud: [AUD], exp: bay() + 600, iat: bay(), sub: 'u1', email: 'Chu@Example.com', ...them });

function moiTruong(duLieuD1: 'ok' | 'loi' = 'ok'): Env {
  const taiSan = vi.fn((req: Request) => {
    const p = new URL(req.url).pathname;
    if (p === '/' || p === '/index.html') return Promise.resolve(new Response('<!doctype html><title>x</title>', { headers: { 'content-type': 'text/html' } }));
    if (p === '/assets/a.js') return Promise.resolve(new Response('1', { headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' } }));
    return Promise.resolve(new Response('no', { status: 404 }));
  });
  return {
    ASSETS: { fetch: taiSan } as unknown as Fetcher,
    DB:
      duLieuD1 === 'ok'
        ? taoD1().d1
        : ({ prepare: () => ({ first: () => Promise.reject(new Error('d1')) }) } as unknown as D1Database),
    ACCESS_TEAM: TEAM,
    ACCESS_AUD: AUD,
    ACCESS_AUD_NHAY: AUD_NHAY,
    MOI_TRUONG: 'staging',
    TEN_MIEN: 'quantri.thu.example',
    RL_DOC: { limit: () => Promise.resolve({ success: true }) },
    RL_GHI: { limit: () => Promise.resolve({ success: true }) },
  };
}

let khoaTot: Awaited<ReturnType<typeof taoKhoa>>;
let khoaLa: Awaited<ReturnType<typeof taoKhoa>>;
let taiJwks: ReturnType<typeof vi.fn>;

beforeAll(async () => {
  khoaTot = await taoKhoa('k1');
  khoaLa = await taoKhoa('k1');
});

beforeEach(() => {
  xoaDemJwks();
  taiJwks = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ keys: [khoaTot.pub] }), { status: 200 })));
  vi.stubGlobal('fetch', taiJwks);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

const goi = (duong: string, jwt: string | null, init: RequestInit = {}, env = moiTruong()) =>
  worker.fetch(new Request(`https://quantri-tmylink.tsumind.com${duong}`, { ...init, headers: { ...(jwt ? { 'cf-access-jwt-assertion': jwt } : {}), ...(init.headers as Record<string, string> | undefined) } }), env);

describe('L2 - JWT Access ở mọi request (đóng khi lỗi)', () => {
  it('thiếu JWT ⇒ 403, kể cả tệp tĩnh, /api và /healthz', async () => {
    for (const d of ['/', '/assets/a.js', '/api/x', '/healthz', '/robots.txt']) expect((await goi(d, null)).status).toBe(403);
  });
  it('JWT hợp lệ ⇒ qua', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    expect((await goi('/healthz', jwt)).status).toBe(200);
  });
  it('chữ ký sai (khoá khác, cùng kid) ⇒ 403', async () => {
    const jwt = await ky(khoaLa.rieng, 'k1', hopLe());
    expect((await goi('/healthz', jwt)).status).toBe(403);
  });
  it.each([
    ['iss sai', { iss: 'https://khac.cloudflareaccess.com' }],
    ['aud sai', { aud: ['aud-khac'] }],
    ['hết hạn', { exp: bay() - 3600 }],
    ['chưa tới nbf', { nbf: bay() + 3600 }],
    ['thiếu danh tính', { email: undefined }],
  ])('%s ⇒ 403', async (_t, them) => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe(them));
    expect((await goi('/healthz', jwt)).status).toBe(403);
  });
  it('alg khác RS256 ⇒ 403', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe(), { alg: 'none' });
    expect((await goi('/healthz', jwt)).status).toBe(403);
  });
  it('OPTIONS/HEAD không JWT ⇒ 403; có JWT ⇒ 405 ở /healthz và /', async () => {
    for (const m of ['OPTIONS', 'HEAD']) expect((await goi('/healthz', null, { method: m })).status).toBe(403);
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    expect((await goi('/healthz', jwt, { method: 'OPTIONS' })).status).toBe(405);
    expect((await goi('/healthz', jwt, { method: 'HEAD' })).status).toBe(405);
    expect((await goi('/', jwt, { method: 'OPTIONS' })).status).toBe(405);
  });
  it('JWT thiếu exp hoặc thiếu kid ⇒ 403', async () => {
    expect((await goi('/healthz', await ky(khoaTot.rieng, 'k1', hopLe({ exp: undefined })))).status).toBe(403);
    expect((await goi('/healthz', await ky(khoaTot.rieng, 'k1', hopLe(), { kid: undefined }))).status).toBe(403);
  });
  it('JWT rác / sai khuôn ⇒ 403', async () => {
    for (const j of ['abc', 'a.b.c', '....', 'x'.repeat(9000)]) expect((await goi('/healthz', j)).status).toBe(403);
  });
  it('không tải được khoá Access (lỗi mạng, HTTP lỗi, rỗng) ⇒ 403 chứ không mở', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    for (const t of [
      () => Promise.reject(new Error('mang')),
      () => Promise.resolve(new Response('x', { status: 500 })),
      () => Promise.resolve(new Response(JSON.stringify({ keys: [] }), { status: 200 })),
    ]) {
      xoaDemJwks();
      vi.stubGlobal('fetch', vi.fn(t));
      expect((await goi('/healthz', jwt)).status).toBe(403);
    }
  });
  it('cấu hình thiếu ACCESS_AUD hoặc ACCESS_TEAM ⇒ 403', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    expect((await goi('/healthz', jwt, {}, { ...moiTruong(), ACCESS_AUD: '' })).status).toBe(403);
    expect((await goi('/healthz', jwt, {}, { ...moiTruong(), ACCESS_TEAM: '' })).status).toBe(403);
  });
});

describe('Service Token giám sát', () => {
  it('chỉ GET /healthz', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe({ email: undefined, common_name: 'giam-sat.access' }));
    expect((await goi('/healthz', jwt)).status).toBe(200);
    for (const [d, m] of [['/', 'GET'], ['/api/x', 'GET'], ['/nhay/api/con-han', 'GET'], ['/nhay/xac-nhan', 'GET'], ['/assets/a.js', 'GET'], ['/healthz', 'POST'], ['/healthz', 'HEAD']] as const) {
      expect((await goi(d, jwt, { method: m })).status).toBe(403);
    }
  });
});

describe('Định tuyến và header', () => {
  it('/healthz báo 503 khi D1 hỏng, không lộ chi tiết', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    const res = await goi('/healthz', jwt, {}, moiTruong('loi'));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });
  it('/healthz 200 đúng hợp đồng openapi', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    expect(await (await goi('/healthz', jwt)).json()).toEqual({ ok: true, moi_truong: 'staging' });
  });
  it('/api: email trong JWT chưa có tài khoản ⇒ 403 JSON chua-duoc-cap-vai-tro (mặc định từ chối); POST /healthz ⇒ 405', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    for (const d of ['/api/bat-ky', '/api', '/api/toi']) {
      const res = await goi(d, jwt);
      expect(res.status, d).toBe(403);
      expect(await res.json()).toEqual({ loi: 'chua-duoc-cap-vai-tro' });
    }
    expect((await goi('/healthz', jwt, { method: 'POST' })).status).toBe(405);
  });
  it('phương thức ghi vào tệp tĩnh ⇒ 405', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    expect((await goi('/', jwt, { method: 'POST' })).status).toBe(405);
  });
  it('trang HTML có CSP chặt + HSTS + noindex; SPA fallback; bỏ CORS mở của tài sản', async () => {
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    const trang = await goi('/duong/khong-ton-tai', jwt);
    expect(trang.status).toBe(200);
    const csp = trang.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
    expect(trang.headers.get('strict-transport-security')).toContain('max-age=63072000');
    expect(trang.headers.get('x-robots-tag')).toContain('noindex');
    expect(trang.headers.get('cache-control')).toBe('no-store');
    const js = await goi('/assets/a.js', jwt);
    expect(js.headers.get('access-control-allow-origin')).toBeNull();
    expect(js.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect((await goi('/assets/khong-co.js', jwt)).headers.get('cache-control')).toBe('no-store');
  });
  it('lỗi 403 cũng có header an toàn và không lộ lý do', async () => {
    const res = await goi('/', 'rac');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).not.toMatch(/jwt|aud|iss|kid/i);
  });
  it('log không chứa email, token hay IP', async () => {
    const dong: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((s: string) => void dong.push(s));
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    await goi('/healthz', jwt, { headers: { 'cf-connecting-ip': '203.0.113.9' } });
    const tat = dong.join('\n');
    expect(tat).toContain('"su_kien":"yeu_cau"');
    expect(tat).not.toMatch(/example\.com|203\.0\.113|eyJ|cf-access/i);
  });
  it('ghiLog bỏ trường ngoài danh sách trắng', () => {
    const ra: string[] = [];
    ghiLog('info', { su_kien: 'x', email: 'a@b.c', token: 'bi-mat' }, (s) => ra.push(s));
    expect(ra[0]).toBe('{"muc":"info","su_kien":"x"}');
  });
});

describe('JWKS: đệm ≤ 1 giờ, tải lại kid lạ có giãn cách', () => {
  it('gọi fetch chỉ với giá trị redirect mà runtime Workers nhận; chuyển hướng ⇒ đóng', async () => {
    const tai = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 302, headers: { location: 'https://khac.example/' } })));
    await expect(khoaAccess(TEAM, 'k1', 1_000, tai)).rejects.toThrow('jwks-http');
    expect(tai.mock.calls[0]?.[1]?.redirect).toBe('manual');
  });

  it('dùng đệm trong hạn; hết hạn thì tải lại', async () => {
    const tai = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify({ keys: [khoaTot.pub] }))));
    await khoaAccess(TEAM, 'k1', 1_000, tai);
    await khoaAccess(TEAM, 'k1', 2_000, tai);
    expect(tai).toHaveBeenCalledTimes(1);
    await khoaAccess(TEAM, 'k1', 1_000 + HAN_DEM_MS + 1, tai);
    expect(tai).toHaveBeenCalledTimes(2);
  });
  it('kid lạ: không tải lại trong giãn cách, có tải lại sau đó', async () => {
    const tai = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify({ keys: [khoaTot.pub] }))));
    await khoaAccess(TEAM, 'k1', 1_000, tai);
    await khoaAccess(TEAM, 'la', 1_000 + GIAN_CACH_TAI_MS - 1, tai);
    expect(tai).toHaveBeenCalledTimes(1);
    await khoaAccess(TEAM, 'la', 1_000 + GIAN_CACH_TAI_MS, tai);
    expect(tai).toHaveBeenCalledTimes(2);
  });
});

// ---------- QT2b: danh tính theo email JWT, đường nhạy, /nhay/xac-nhan (ADR-0020) ----------

function moiTruongCoChu(): Env {
  const d = taoD1();
  d.sqlite.exec(
    "INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, tao_luc, tao_boi, sua_luc) VALUES ('AAAAAAAAAAAAAAAA', 'chu@example.com', 'Chu', 'chu', 'hoat_dong', 'w', '2026-01-01T00:00:00Z', 't', '2026-01-01T00:00:00Z')",
  );
  return { ...moiTruong(), DB: d.d1 };
}

const jwtNhay = (them: Record<string, unknown> = {}) => ky(khoaTot.rieng, 'k1', hopLe({ aud: [AUD_NHAY], ...them }));

describe('danh tính theo email JWT (L3-A) qua Worker', () => {
  it('email JWT (chữ hoa) khớp tài khoản sau chuẩn hoá chữ thường ⇒ /api/toi 200; không có header cookie/phiên nào', async () => {
    const env = moiTruongCoChu();
    const res = await goi('/api/toi', await ky(khoaTot.rieng, 'k1', hopLe()), {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.json()).toMatchObject({ tai_khoan: { id: 'AAAAAAAAAAAAAAAA', email: 'chu@example.com', vai_tro: 'chu' }, la_nguoi_phat_hanh: true });
    expect((await goi('/api/khong-co-duong-nay', await ky(khoaTot.rieng, 'k1', hopLe()), {}, env)).status).toBe(404);
  });

  it('CSRF qua Worker: POST thiếu x-tmy-yeu-cau hoặc Origin lạ ⇒ 403 csrf; đủ ⇒ qua', async () => {
    const env = moiTruongCoChu();
    const jwt = await ky(khoaTot.rieng, 'k1', hopLe());
    const goiPost = (h: Record<string, string>) => goi('/api/danh-ba/nhom', jwt, { method: 'POST', body: JSON.stringify({ ten: 'N', bieu_tuong: '' }), headers: { 'content-type': 'application/json', ...h } }, env);
    const dung = { origin: 'https://quantri.thu.example', 'x-tmy-yeu-cau': '1' };
    expect(await (await goiPost({ origin: dung.origin })).json()).toEqual({ loi: 'csrf' });
    expect(await (await goiPost({ ...dung, origin: 'https://ac.example' })).json()).toEqual({ loi: 'csrf' });
    expect((await goiPost(dung)).status).toBe(201);
  });

  it('JWT aud của ứng dụng nhạy được chấp nhận ở tầng JWT (cả /healthz); aud lạ ⇒ 403; ACCESS_AUD_NHAY rỗng ⇒ aud nhạy không còn được chấp nhận', async () => {
    const nhay = await jwtNhay();
    expect((await goi('/healthz', nhay)).status).toBe(200);
    expect((await goi('/healthz', await ky(khoaTot.rieng, 'k1', hopLe({ aud: ['aud-la'] })))).status).toBe(403);
    expect((await goi('/healthz', nhay, {}, { ...moiTruong(), ACCESS_AUD_NHAY: '' })).status).toBe(403);
  });
});

describe('đường nhạy /nhay/api/ qua Worker', () => {
  it('JWT aud nhạy + iat mới ⇒ /nhay/api/con-han 200; aud thường ⇒ 403 can-xac-thuc-lai; iat cũ 901 giây ⇒ 403', async () => {
    const env = moiTruongCoChu();
    expect(await (await goi('/nhay/api/con-han', await jwtNhay(), {}, env)).json()).toEqual({ ok: true, tai_khoan: expect.any(String) as string });
    const thuong = await goi('/nhay/api/con-han', await ky(khoaTot.rieng, 'k1', hopLe()), {}, env);
    expect(thuong.status).toBe(403);
    expect(await thuong.json()).toEqual({ loi: 'can-xac-thuc-lai' });
    expect((await goi('/nhay/api/con-han', await jwtNhay({ iat: bay() - 901 }), {}, env)).status).toBe(403);
    expect((await goi('/nhay/api/con-han', await jwtNhay({ iat: bay() - 890 }), {}, env)).status).toBe(200);
    expect((await goi('/nhay/api/con-han', await jwtNhay({ iat: undefined }), {}, env)).status).toBe(403);
    expect((await goi('/nhay/api/con-han', await jwtNhay({ iat: bay() + 61 }), {}, env)).status).toBe(403);
  });

  it('đường nhạy qua /api ⇒ 404; /nhay/ ngoài /nhay/api và /nhay/xac-nhan ⇒ 404 (không rơi xuống tệp tĩnh)', async () => {
    const env = moiTruongCoChu();
    const nhay = await jwtNhay();
    expect((await goi('/api/con-han', nhay, {}, env)).status).toBe(404);
    for (const d of ['/nhay/khac', '/nhay/', '/nhay/index.html']) {
      const res = await goi(d, nhay, {}, env);
      expect(res.status, d).toBe(404);
      expect(await res.json()).toEqual({ loi: 'khong-co' });
    }
    expect((await goi('/nhay/api/toi', nhay, {}, env)).status).toBe(404);
  });
});

describe('veAnToan: chỉ chuyển về trang nội bộ theo mẫu chặt', () => {
  it.each(['/tai-khoan', '/danh-ba', '/a/b', '/a/b/c/d', '/apix', '/'])('%s ⇒ giữ nguyên', (ve) => {
    expect(veAnToan(ve)).toBe(ve);
  });
  it.each([
    '//evil.com',
    '/\\evil',
    '\\evil',
    'https://x',
    'http://x/',
    'javascript:alert(1)',
    '/api/toi',
    '/api',
    '/nhay/xac-nhan',
    '/nhay',
    '/nhay/api/con-han',
    '/a%0ab',
    '/a\nb',
    '/Tai-Khoan',
    '/a/',
    '/a/b/c/d/e',
    '/a b',
    '/a?x=1',
    '/a#x',
    '',
    ' /a',
  ])('%j ⇒ /', (ve) => {
    expect(veAnToan(ve)).toBe('/');
  });
  it('null ⇒ /', () => {
    expect(veAnToan(null)).toBe('/');
  });
});

describe('nhayConHan (giờ cố định)', () => {
  it('đúng 900 giây còn hạn, 901 giây hết hạn', () => {
    const dt = (iat: number) => ({ aud: ['nhay'], iat });
    expect(nhayConHan(dt(1000), ['nhay'], ['thuong'], 1900)).toBe(true);
    expect(nhayConHan(dt(1000), ['nhay'], ['thuong'], 1901)).toBe(false);
  });
});

describe('GET /nhay/xac-nhan', () => {
  it('JWT aud nhạy, iat mới ⇒ 303 về trang an toàn; không có ve ⇒ /; ve độc hại ⇒ /', async () => {
    const jwt = await jwtNhay();
    const dich = async (q: string) => {
      const res = await goi(`/nhay/xac-nhan${q}`, jwt);
      expect(res.status, q).toBe(303);
      expect(res.headers.get('cache-control')).toBe('no-store');
      return res.headers.get('location');
    };
    expect(await dich('')).toBe('/');
    expect(await dich('?ve=/tai-khoan')).toBe('/tai-khoan');
    expect(await dich('?ve=/danh-ba/phat-hanh')).toBe('/danh-ba/phat-hanh');
    for (const q of ['?ve=//evil.com', '?ve=https://evil.com', '?ve=/%5Cevil', '?ve=/api/toi', '?ve=/nhay/xac-nhan', '?ve=/a%0ab', '?ve=']) expect(await dich(q), q).toBe('/');
  });

  it('JWT aud thường ⇒ 403 (không chuyển hướng); iat quá 15 phút ⇒ 403; cấu hình nhạy lẫn/rỗng ⇒ 403; POST ⇒ 405', async () => {
    const thuong = await goi('/nhay/xac-nhan?ve=/tai-khoan', await ky(khoaTot.rieng, 'k1', hopLe()));
    expect(thuong.status).toBe(403);
    expect(thuong.headers.get('location')).toBeNull();
    expect((await goi('/nhay/xac-nhan', await jwtNhay({ iat: bay() - 901 }))).status).toBe(403);
    expect((await goi('/nhay/xac-nhan', await jwtNhay({ iat: bay() - 890 }))).status).toBe(303);
    expect((await goi('/nhay/xac-nhan', await jwtNhay(), {}, { ...moiTruong(), ACCESS_AUD: `${AUD},${AUD_NHAY}` })).status).toBe(403);
    expect((await goi('/nhay/xac-nhan', await jwtNhay(), { method: 'POST' })).status).toBe(405);
    expect((await goi('/nhay/xac-nhan', null)).status).toBe(403);
  });
});
