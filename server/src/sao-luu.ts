// Sao lưu hằng ngày (ADR-0022 mục 2.9): mỗi DO tự đặt Alarm 02:30 giờ Việt Nam, xuất dữ liệu của mình, mã hoá `age` bằng khoá CÔNG KHAI (khoá
// riêng không ở máy chủ), ghi R2 riêng `<don_vi>/<YYYY-MM-DD>/<luc>.json.age` (không ghi đè), ghi siêu dữ liệu (seq, băm) vào D1 để cảnh báo khi
// một đơn vị không sao lưu được. Dùng Alarm thay Cron Trigger: tài khoản gói Free chỉ có 5 cron cho mọi Worker, và Alarm chạy song song theo đơn vị.
import { Encrypter } from 'age-encryption';
import type { DonVi } from './don-vi';
import type { Env } from './env';

export interface KetQuaSaoLuu {
  don_vi: string;
  khoa_r2: string | null;
  seq: number | null;
  bam: string | null;
  ket_qua: 'dat' | 'loi' | 'bo_qua';
}

const GIO_VN_MS = 7 * 3600 * 1000;
// 02:30 giờ Việt Nam = 19:30 UTC hôm trước.
const MOC_TRONG_NGAY_VN_MS = (2 * 60 + 30) * 60 * 1000;
const NGAY_MS = 24 * 3600 * 1000;

export function ngayVietNam(ms: number): string {
  return new Date(ms + GIO_VN_MS).toISOString().slice(0, 10);
}

// Mốc 02:30 giờ Việt Nam kế tiếp, NGHIÊM NGẶT sau `ms`.
export function lanSaoLuuKe(ms: number): number {
  const dauNgayVn = Math.floor((ms + GIO_VN_MS) / NGAY_MS) * NGAY_MS - GIO_VN_MS;
  const moc = dauNgayVn + MOC_TRONG_NGAY_VN_MS;
  return moc > ms ? moc : moc + NGAY_MS;
}

export function khoaCongKhaiHopLe(k: string): boolean {
  return /^age1[02-9ac-hj-np-z]{58}$/.test(k);
}

export async function maHoa(nguoiNhan: string, roRang: string): Promise<Uint8Array> {
  if (!khoaCongKhaiHopLe(nguoiNhan)) throw new Error('SAO_LUU_NGUOI_NHAN không phải khoá công khai age');
  const ma = new Encrypter();
  ma.addRecipient(nguoiNhan);
  return ma.encrypt(roRang);
}

export function stubDonVi(env: Env, doTen: string): DurableObjectStub<DonVi> {
  return env.DON_VI.get(env.DON_VI.idFromName(doTen), { locationHint: 'apac' });
}
