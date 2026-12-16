// WebAuthn (ADR-0019 L3): chỉ passkey, `userVerification: required`, không attestation. Thử thách lưu ở D1, dùng một lần, hạn 5 phút.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Env } from './env';
import { isoLuc, maNgauNhien, msTuIso } from './tien-ich';

export const HAN_THU_THACH_MS = 5 * 60 * 1000;
const TEN_RP = 'Tsu Tmy LINK - Quản trị';
// ES256, EdDSA, RS256 - như mặc định của thư viện, ghim rõ để không đổi theo bản nâng cấp.
const THUAT_TOAN = [-7, -8, -257];

export function rp(env: Env): { rpID: string; origin: string } {
  return { rpID: env.TEN_MIEN, origin: `https://${env.TEN_MIEN}` };
}

export type LoaiThuThach = 'dang_ky' | 'dang_nhap' | 'xac_thuc_lai';

export interface ThuThach {
  id: string;
  loai: LoaiThuThach;
  thu_thach: string;
  email: string;
  tai_khoan_id: string | null;
  loi_moi_bam: string | null;
  phien_id: string | null;
  bam_hanh_dong: string | null;
  het_han: string;
}

export async function luuThuThach(db: D1Database, t: Omit<ThuThach, 'id' | 'het_han'>, bayMs: number): Promise<string> {
  const id = maNgauNhien(16);
  await db
    .prepare(
      'INSERT INTO thu_thach (id, loai, thu_thach, email, tai_khoan_id, loi_moi_bam, phien_id, bam_hanh_dong, het_han) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(id, t.loai, t.thu_thach, t.email, t.tai_khoan_id, t.loi_moi_bam, t.phien_id, t.bam_hanh_dong, isoLuc(bayMs + HAN_THU_THACH_MS))
    .run();
  // Dọn thử thách hết hạn (bảng nhỏ, không cần lịch).
  await db.prepare('DELETE FROM thu_thach WHERE het_han < ?').bind(isoLuc(bayMs)).run();
  return id;
}

// Lấy VÀ xoá thử thách trong một câu lệnh (dùng một lần kể cả khi xác minh sau đó trượt - chống phát lại).
export async function layThuThach(db: D1Database, id: unknown, loai: LoaiThuThach, email: string, bayMs: number): Promise<ThuThach | null> {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(id)) return null;
  const t = await db.prepare('DELETE FROM thu_thach WHERE id = ? RETURNING *').bind(id).first<ThuThach>();
  if (!t || t.loai !== loai || t.email !== email || !(msTuIso(t.het_han) > bayMs)) return null;
  return t;
}

export interface KhoaDaLuu {
  id: string;
  khoa_cong: ArrayBuffer | Uint8Array | number[];
  dem: number;
  transports: string;
}

function dsTransport(s: string): string[] {
  try {
    const v: unknown = JSON.parse(s);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function tuyChonDangKy(env: Env, tk: { webauthn_id: string; email: string; ten: string }, daCo: readonly KhoaDaLuu[]) {
  const userID = Uint8Array.from(atob(tk.webauthn_id.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return generateRegistrationOptions({
    rpName: TEN_RP,
    rpID: rp(env).rpID,
    userName: tk.email,
    userDisplayName: tk.ten,
    userID,
    attestationType: 'none',
    excludeCredentials: daCo.map((k) => ({ id: k.id, transports: dsTransport(k.transports) })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    supportedAlgorithmIDs: THUAT_TOAN,
    timeout: HAN_THU_THACH_MS,
  });
}

export async function kiemDangKy(env: Env, phanHoi: unknown, thuThach: string) {
  const { rpID, origin } = rp(env);
  try {
    const kq = await verifyRegistrationResponse({
      response: phanHoi as RegistrationResponseJSON,
      expectedChallenge: thuThach,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      supportedAlgorithmIDs: THUAT_TOAN,
    });
    if (!kq.verified || !kq.registrationInfo.userVerified) return null;
    return kq.registrationInfo.credential;
  } catch {
    return null;
  }
}

export async function tuyChonXacThuc(env: Env, choPhep: readonly KhoaDaLuu[]) {
  return generateAuthenticationOptions({
    rpID: rp(env).rpID,
    allowCredentials: choPhep.map((k) => ({ id: k.id, transports: dsTransport(k.transports) as never })),
    userVerification: 'required',
    timeout: HAN_THU_THACH_MS,
  });
}

// Trả bộ đếm mới nếu chữ ký hợp lệ (UV bắt buộc); null nếu trượt.
export async function kiemXacThuc(env: Env, phanHoi: unknown, thuThach: string, khoa: KhoaDaLuu): Promise<number | null> {
  const { rpID, origin } = rp(env);
  try {
    const kq = await verifyAuthenticationResponse({
      response: phanHoi as AuthenticationResponseJSON,
      expectedChallenge: thuThach,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: khoa.id, publicKey: new Uint8Array(khoa.khoa_cong), counter: khoa.dem, transports: dsTransport(khoa.transports) },
    });
    return kq.verified ? kq.authenticationInfo.newCounter : null;
  } catch {
    return null;
  }
}

// Id credential trong phản hồi (chưa kiểm) để tìm khoá đã lưu.
export function idPhanHoi(phanHoi: unknown): string | null {
  if (typeof phanHoi !== 'object' || phanHoi === null) return null;
  const id = (phanHoi as { id?: unknown }).id;
  return typeof id === 'string' && /^[A-Za-z0-9_-]{16,1366}$/.test(id) ? id : null;
}
