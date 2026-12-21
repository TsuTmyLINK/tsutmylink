// Chuẩn hoá + kiểm giá trị đầu vào (dong-bo.md mục 1 "Ràng buộc máy chủ") và băm đồng bộ dùng trong giao dịch Durable Object.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const MA_HOA = new TextEncoder();

export function sha256Hex(s: string): string {
  return bytesToHex(sha256(MA_HOA.encode(s)));
}

export const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function laUuidV7(x: unknown): x is string {
  return typeof x === 'string' && UUID_V7.test(x);
}

// Chuỗi: NFC, cắt khoảng trắng hai đầu, bỏ ký tự điều khiển (trừ xuống dòng, tab), trong trần độ dài (đếm theo điểm mã).
// Trả `null` nếu không phải chuỗi hoặc vượt trần.
export function chuoi(x: unknown, tran: number): string | null {
  if (typeof x !== 'string') return null;
  // eslint-disable-next-line no-control-regex -- cố ý lọc ký tự điều khiển
  const s = x.normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  // Đếm theo điểm mã (đúng cách đếm của lõi Rust `chars().count()`), không theo cụm hiển thị.
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  return [...s].length <= tran ? s : null;
}

// Ngày `YYYY-MM-DD` có thật trên lịch.
export function laNgay(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const [n, t, g] = x.split('-').map(Number) as [number, number, number];
  if (n < 1900 || n > 2200) return false;
  const d = new Date(Date.UTC(n, t - 1, g));
  return d.getUTCFullYear() === n && d.getUTCMonth() === t - 1 && d.getUTCDate() === g;
}

// Dấu hiệu văn bản mật - CÙNG luật với lõi app (`tmylink-core` tabular::looks_confidential, THREAT_MODEL T12, ADR-0022 mục 2.7):
// cụm "tối mật/tuyệt mật/độ mật/văn bản mật/tài liệu mật/bí mật nhà nước" (không phân biệt hoa thường, khoảng trắng gộp), hoặc chữ "mật"
// đứng riêng có viết hoa ("Mật", "MẬT"). So khớp CÓ dấu. Báo nhầm ⇒ người dùng viết lại; an toàn hơn để lọt văn bản mật.
const CUM_MAT = ['tối mật', 'tuyệt mật', 'độ mật', 'văn bản mật', 'tài liệu mật', 'bí mật nhà nước'] as const;

export function coDauHieuMat(s: string): boolean {
  const tach = s.normalize('NFC').replace(/[^\p{Alphabetic}\p{N}]+/gu, ' ').trim();
  if (tach === '') return false;
  const thuong = tach.toLowerCase();
  if (CUM_MAT.some((c) => thuong.includes(c))) return true;
  return tach.split(' ').some((w) => w.toLowerCase() === 'mật' && w !== w.toLowerCase());
}
