// Nội dung dùng chung của website (một chỗ duy nhất cho tên, liên kết, trạng thái nền tảng).
import { SITE, TRANG_CHU } from './ten-mien.mjs';
import kenhCai from '../data/kenh-cai.generated.json';

/** Bản chụp kênh cài (scripts/kenh-cai.mjs) - chỉ kênh có thật mới có lệnh. */
export interface KenhCai {
  schema: 1;
  release: null | { phienBan: string; the: string; ngay: string; url: string; sums: string | null;
    tep: { ten: string; ma: string; loai: string; co: number; url: string; sha256: string | null }[];
    /** SHA-256 chứng thư ký APK đã ghim (`data/android/apk-signing-cert.sha256`) - chỉ có khi Release có APK. */
    vanTayApk?: string | null };
  winget: null | { id: string; cai: string };
  scoop: null | { ten: string; phienBan: string; cai: string; caiDu: string };
}

export { SITE, TRANG_CHU };
export const SAN_PHAM = 'Tsu Tmy LINK';
export const REPO = 'TsuTmyLINK/tsutmylink';
export const REPO_URL = `https://github.com/${REPO}`;
export const RELEASES_URL = `${REPO_URL}/releases`;
export const EMAIL_BAO_MAT = 'security@tsumind.com';

/**
 * Trạng thái nền tảng - ghi ĐÚNG sự thật (PRODUCT_POLICY 5.1 điểm 4, ADR-0009 bộ quy ước): Windows (P8) có từ v26.12.0401,
 * Android (P9) tiếp theo; Linux/macOS/iOS tạm dừng. Android thành 'co' khi Release mới nhất có APK.
 * Windows tự thành 'co' khi bản chụp `data/kenh-cai.generated.json` (`npm run kenh:cai`, PACKAGING 8.1) có Release ổn định;
 * đổi trạng thái thì gửi phiếu WEB cho website chính.
 */
export const KENH_CAI = kenhCai as KenhCai;
export const NEN_TANG = [
  { ma: 'windows', ten: 'Windows', trangThai: KENH_CAI.release ? 'co' : 'sap-co' },
  { ma: 'android', ten: 'Android', trangThai: KENH_CAI.release?.tep.some((t) => t.loai === 'apk') ? 'co' : 'sap-co' },
  { ma: 'linux', ten: 'Linux', trangThai: 'tam-dung' },
  { ma: 'macos', ten: 'macOS', trangThai: 'tam-dung' },
  { ma: 'ios', ten: 'iOS', trangThai: 'tam-dung' },
] as const;

export const NHAN_TRANG_THAI: Record<string, string> = { 'co': 'Có bản tải', 'sap-co': 'Sắp có', 'tam-dung': 'Tạm dừng phát triển' };

