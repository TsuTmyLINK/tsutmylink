// Mã kích hoạt, khoá thiết bị ES256, thách thức, phiên (dong-bo.md mục 2, ADR-0022 mục 2.3, THREAT_MODEL T53-T54).
// Mọi mã bí mật sinh bằng crypto.getRandomValues; máy chủ chỉ lưu băm SHA-256.
import { sha256Hex } from './chuan-hoa';

// Crockford Base32 (bỏ I, L, O, U). 32 ký tự ⇒ mỗi byte lấy 5 bit thấp không lệch phân bố.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const DO_DAI_MA = 12;
export const HAN_MA_MS = 24 * 3600 * 1000;
export const HAN_THACH_THUC_MS = 60 * 1000;
export const HAN_PHIEN_MS = 10 * 60 * 1000;
export const TOI_DA_THIET_BI = 3;
export const TOI_DA_SAI_MOI_MA = 5;

export function taoMaKichHoat(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(DO_DAI_MA)), (b) => CROCKFORD[b & 31]).join('');
}

// Chuẩn hoá mã người dùng gõ: bỏ gạch/khoảng trắng, viết hoa, I/L ⇒ 1, O ⇒ 0 (quy ước Crockford). Sai khuôn ⇒ null.
export function chuanHoaMa(x: unknown): string | null {
  if (typeof x !== 'string' || x.length > 32) return null;
  const s = x
    .replace(/[\s-]/g, '')
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  return s.length === DO_DAI_MA && /^[0-9A-HJKMNP-TV-Z]+$/.test(s) ? s : null;
}

export function bamMa(ma: string): string {
  return sha256Hex(`tmylink-kich-hoat-v1\n${ma}`);
}

export function bamPhien(token: string): string {
  return sha256Hex(`tmylink-phien-v1\n${token}`);
}

export function base64url(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function tuBase64url(s: unknown, toiDa = 4096): Uint8Array | null {
  if (typeof s !== 'string' || s.length === 0 || s.length > toiDa || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export function ngauNhien(n = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(n)));
}

const ES256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;

// Khoá công khai thiết bị: SPKI DER (base64url) của khoá EC P-256. Khác (RSA, P-384, hỏng) ⇒ null.
export async function nhapKhoaCongKhai(spki: unknown): Promise<CryptoKey | null> {
  const b = tuBase64url(spki, 512);
  if (b === null) return null;
  try {
    return await crypto.subtle.importKey('spki', b, ES256, false, ['verify']);
  } catch {
    return null;
  }
}

export function chuoiKyPhien(thietBi: string, thachThuc: string, mien: string): string {
  return `tmylink-phien-v1\n${thietBi}\n${thachThuc}\n${mien}`;
}

// Chữ ký ES256 dạng JWS (r || s, 64 byte, base64url). App chuyển DER của Keystore/CNG sang dạng này.
export async function kiemChuKy(khoa: CryptoKey, duLieu: string, chuKy: unknown): Promise<boolean> {
  const sig = tuBase64url(chuKy, 128);
  if (sig?.length !== 64) return false;
  try {
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, khoa, sig, new TextEncoder().encode(duLieu));
  } catch {
    return false;
  }
}

// UUIDv7 cho bản ghi máy chủ tạo (thiết bị, tài khoản quản trị tạo): 48 bit thời gian + 74 bit ngẫu nhiên.
export function uuidV7(luc = Date.now()): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) b[i] = Math.floor(luc / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = 0x70 | ((b[6] ?? 0) & 0x0f);
  b[8] = 0x80 | ((b[8] ?? 0) & 0x3f);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
