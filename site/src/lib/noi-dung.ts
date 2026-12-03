// Nội dung dùng chung của website (một chỗ duy nhất cho tên, liên kết, trạng thái nền tảng).
import { SITE, TRANG_CHU } from './ten-mien.mjs';

export { SITE, TRANG_CHU };
export const SAN_PHAM = 'Tsu Tmy LINK';
export const REPO = 'TsuTmyLINK/tsutmylink';
export const REPO_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases`;
export const EMAIL_BAO_MAT = 'security@tsumind.com';

export type NgonNgu = 'vi' | 'en';

/**
 * Trạng thái nền tảng - ghi ĐÚNG sự thật (PRODUCT_POLICY 5.1 điểm 4, ADR-0009 bộ quy ước). Chưa có bản phát hành nào:
 * Windows là nền tảng đầu tiên (Phase P8), Android tiếp theo (P9); Linux/macOS/iOS tạm dừng.
 * Đổi khi phát hành: sửa ở đây + gửi phiếu WEB cho website chính.
 */
export const NEN_TANG = [
  { ma: 'windows', ten: 'Windows', trangThai: 'sap-co' },
  { ma: 'android', ten: 'Android', trangThai: 'sap-co' },
  { ma: 'linux', ten: 'Linux', trangThai: 'tam-dung' },
  { ma: 'macos', ten: 'macOS', trangThai: 'tam-dung' },
  { ma: 'ios', ten: 'iOS', trangThai: 'tam-dung' },
] as const;

export const NHAN_TRANG_THAI: Record<NgonNgu, Record<string, string>> = {
  vi: { 'co': 'Có bản tải', 'sap-co': 'Sắp có', 'tam-dung': 'Tạm dừng phát triển' },
  en: { 'co': 'Available', 'sap-co': 'Coming soon', 'tam-dung': 'Development paused' },
};

/** Đường dẫn tương ứng giữa hai thứ tiếng (hreflang). Trang không có bản dịch thì không khai. */
export const CAP_DICH: Record<string, string> = {
  '/': '/en/',
  '/tai-ve/': '/en/download/',
  '/privacy/': '/en/privacy/',
  '/terms/': '/en/terms/',
};
export function banDich(duongDan: string): { vi: string; en: string } | null {
  for (const [vi, en] of Object.entries(CAP_DICH)) {
    if (duongDan === vi || duongDan === en) return { vi, en };
  }
  return null;
}
