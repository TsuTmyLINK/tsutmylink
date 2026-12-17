// Kiểm JWT Cloudflare Access (`Cf-Access-Jwt-Assertion`) ở MỌI request (ADR-0019 mục 2.3 L2): chữ ký RS256 theo JWKS của team, iss, aud,
// hạn. Hàm thuần (WebCrypto, không I/O); mọi lỗi ném LoiJwtAccess - bên gọi từ chối (đóng khi lỗi).
import { byteTuB64url } from './ma-hoa';

export interface DanhTinhAccess {
  // Người đăng nhập qua IdP (email chuẩn hoá). Service token không có email.
  email: string | null;
  // `common_name` của Service Token (chỉ giám sát, chỉ được `GET /healthz`).
  dichVu: string | null;
  sub: string;
  exp: number;
  // `aud` của JWT (đã lọc chỉ chuỗi) và `iat` (giây; null nếu thiếu): dùng cho đường nhạy `/nhay/` (ADR-0020 mục 2.3, L6-A).
  aud: string[];
  iat: number | null;
}

export type LoiAccess = 'thieu' | 'dinh-dang' | 'kid' | 'chu-ky' | 'iss' | 'aud' | 'het-han' | 'danh-tinh';

export class LoiJwtAccess extends Error {
  readonly ma: LoiAccess;
  constructor(ma: LoiAccess) {
    super(ma);
    this.ma = ma;
  }
}

// Lệch đồng hồ chấp nhận được giữa Access và Worker.
const LECH_GIAY = 60;

function json(phan: string): Record<string, unknown> {
  const b = byteTuB64url(phan);
  if (!b) throw new LoiJwtAccess('dinh-dang');
  try {
    const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b));
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('khong-phai-doi-tuong');
    return v as Record<string, unknown>;
  } catch {
    throw new LoiJwtAccess('dinh-dang');
  }
}

// Đọc `kid` từ header mà không kiểm (chỉ để chọn khoá trong JWKS).
export function kidCua(token: string): string | null {
  const dau = token.split('.')[0];
  if (!dau) return null;
  try {
    const h = json(dau);
    return typeof h['kid'] === 'string' ? h['kid'] : null;
  } catch {
    return null;
  }
}

export async function kiemJwtAccess(
  token: string | null | undefined,
  dsKhoa: readonly JsonWebKey[],
  p: { team: string; aud: readonly string[]; bayGioGiay: number },
): Promise<DanhTinhAccess> {
  if (!token) throw new LoiJwtAccess('thieu');
  if (token.length > 8192) throw new LoiJwtAccess('dinh-dang');
  const phan = token.split('.');
  if (phan.length !== 3) throw new LoiJwtAccess('dinh-dang');
  const [dau, than, ky] = phan as [string, string, string];
  const h = json(dau);
  if (h['alg'] !== 'RS256') throw new LoiJwtAccess('dinh-dang');
  if (typeof h['kid'] !== 'string') throw new LoiJwtAccess('kid');
  const khoa = dsKhoa.find((k) => (k as { kid?: string }).kid === h['kid'] && k.kty === 'RSA');
  if (!khoa?.n || !khoa.e) throw new LoiJwtAccess('kid');
  const chuKy = byteTuB64url(ky);
  if (!chuKy) throw new LoiJwtAccess('dinh-dang');
  const k = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: khoa.n, e: khoa.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const hopLe = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', k, chuKy, new TextEncoder().encode(`${dau}.${than}`));
  if (!hopLe) throw new LoiJwtAccess('chu-ky');

  const c = json(than);
  if (c['iss'] !== `https://${p.team}`) throw new LoiJwtAccess('iss');
  const aud: unknown[] = Array.isArray(c['aud']) ? (c['aud'] as unknown[]) : [c['aud']];
  if (!aud.some((a) => typeof a === 'string' && p.aud.includes(a))) throw new LoiJwtAccess('aud');
  const exp = typeof c['exp'] === 'number' ? c['exp'] : 0;
  if (exp + LECH_GIAY < p.bayGioGiay) throw new LoiJwtAccess('het-han');
  if (typeof c['nbf'] === 'number' && c['nbf'] - LECH_GIAY > p.bayGioGiay) throw new LoiJwtAccess('het-han');
  if (typeof c['iat'] === 'number' && c['iat'] - LECH_GIAY > p.bayGioGiay) throw new LoiJwtAccess('het-han');

  const email = typeof c['email'] === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(c['email']) ? chuanHoaEmail(c['email']) : null;
  const dichVu = !email && typeof c['common_name'] === 'string' && c['common_name'].length <= 128 ? c['common_name'] : null;
  if (!email && !dichVu) throw new LoiJwtAccess('danh-tinh');
  const iat = typeof c['iat'] === 'number' && Number.isFinite(c['iat']) ? c['iat'] : null;
  return { email, dichVu, sub: typeof c['sub'] === 'string' ? c['sub'] : '', exp, aud: aud.filter((a): a is string => typeof a === 'string'), iat };
}

// Email chuẩn để đối chiếu tài khoản (ADR-0019 L3): chữ thường, bỏ khoảng trắng hai đầu. Không gộp biến thể Gmail:
// tài khoản khớp NGUYÊN VĂN email Access.
export function chuanHoaEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Đường nhạy (ADR-0020 mục 2.3 điểm 2, ADR-0037 L6-A): JWT của ứng dụng Access THỨ HAI (`aud` ∈ `audNhay`) và `iat` trong 15 phút.
// Đóng khi lỗi: danh sách nhạy rỗng hoặc giao với danh sách thường (cấu hình lẫn) ⇒ không bao giờ đạt.
export const HAN_NHAY_GIAY = 15 * 60;

export function nhayConHan(dt: Pick<DanhTinhAccess, 'aud' | 'iat'>, audNhay: readonly string[], audThuong: readonly string[], bayGioGiay: number): boolean {
  if (audNhay.length === 0 || audNhay.some((a) => audThuong.includes(a))) return false;
  if (!dt.aud.some((a) => audNhay.includes(a))) return false;
  if (dt.iat === null) return false;
  return bayGioGiay - dt.iat <= HAN_NHAY_GIAY && dt.iat - LECH_GIAY <= bayGioGiay;
}

// Danh sách cấu hình phân tách dấu phẩy -> mảng đã cắt khoảng trắng, bỏ rỗng.
export function tachDs(s: string | null | undefined): string[] {
  return (s ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}
