// Lịch nhắc việc của một đơn vị (ADR-0022 mục 2.6, dong-bo.md mục 5): hàm THUẦN tính mốc theo giờ Việt Nam (UTC+7, không giờ mùa hè) và
// ngày làm việc. Durable Object `DonVi` gọi các hàm này trong Alarm; mọi phép tính ngày làm trên chuỗi `YYYY-MM-DD` (không phụ thuộc múi giờ
// của máy chạy).
import { laNgay } from './chuan-hoa';

const GIO_VN_MS = 7 * 3600 * 1000;
const NGAY_MS = 24 * 3600 * 1000;
// Lùi tối đa bấy nhiêu ngày để tìm ngày làm việc (kỳ nghỉ Tết dài nhất ~9 ngày; quá thì coi như không có).
const LUI_TOI_DA = 31;
const NGAY_LE_TOI_DA = 400;

export type MocNhac = 'truoc_3' | 'truoc_1' | 'dung_han' | 'qua_han';

export interface CauHinhNhac {
  // Nhắc trước hạn bao nhiêu ngày - tập con của [3, 1] (bảng `nhac` chỉ có mốc truoc_3/truoc_1).
  truoc_ngay: (1 | 3)[];
  // Giờ nhắc trong ngày, giờ Việt Nam, "HH:MM".
  gio: string;
  // Quá hạn: nhắc mỗi ngày làm việc, hoặc không nhắc.
  qua_han: 'moi_ngay_lam_viec' | 'khong';
  // Thứ trong tuần nghỉ: 1 = thứ hai ... 7 = chủ nhật.
  ngay_nghi: number[];
  // Ngày lễ đơn vị tự nhập, "YYYY-MM-DD".
  ngay_le: string[];
  tong_hop_lanh_dao: boolean;
}

export const CAU_HINH_NHAC_MAC_DINH: CauHinhNhac = {
  truoc_ngay: [3, 1],
  gio: '07:30',
  qua_han: 'moi_ngay_lam_viec',
  ngay_nghi: [6, 7],
  ngay_le: [],
  tong_hop_lanh_dao: true,
};

// Đọc cấu hình đã lưu (JSON trong `don_vi.cau_hinh_nhac`). Trường hỏng/thiếu ⇒ giá trị mặc định của TRƯỜNG đó - lịch nhắc không bao giờ dừng
// vì một cấu hình sai; trang quản trị kiểm chặt khi ghi.
export function docCauHinhNhac(tho: string | null | undefined): CauHinhNhac {
  let o: Record<string, unknown> = {};
  try {
    const x: unknown = JSON.parse(tho ?? '{}');
    if (typeof x === 'object' && x !== null && !Array.isArray(x)) o = x as Record<string, unknown>;
  } catch {
    // giữ mặc định
  }
  const md = CAU_HINH_NHAC_MAC_DINH;
  const truoc = Array.isArray(o['truoc_ngay']) ? o['truoc_ngay'].filter((n): n is 1 | 3 => n === 1 || n === 3) : md.truoc_ngay;
  const gio = typeof o['gio'] === 'string' && laGio(o['gio']) ? o['gio'] : md.gio;
  const quaHan = o['qua_han'] === 'khong' ? 'khong' : 'moi_ngay_lam_viec';
  const nghi = Array.isArray(o['ngay_nghi'])
    ? [...new Set(o['ngay_nghi'].filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 7))]
    : md.ngay_nghi;
  const le = Array.isArray(o['ngay_le']) ? o['ngay_le'].filter((d): d is string => laNgay(d)).slice(0, NGAY_LE_TOI_DA) : md.ngay_le;
  const tongHop = typeof o['tong_hop_lanh_dao'] === 'boolean' ? o['tong_hop_lanh_dao'] : md.tong_hop_lanh_dao;
  // Nghỉ cả 7 ngày ⇒ không có ngày làm việc nào, nhắc chết hẳn: coi là cấu hình hỏng.
  return { truoc_ngay: [...new Set(truoc)], gio, qua_han: quaHan, ngay_nghi: nghi.length >= 7 ? md.ngay_nghi : nghi, ngay_le: le, tong_hop_lanh_dao: tongHop };
}

// Kiểm chặt khi GHI (trang quản trị): đủ sáu trường, không đoán hộ giá trị nào. Sai ⇒ null.
export function kiemCauHinhNhac(o: Record<string, unknown>): CauHinhNhac | null {
  const { truoc_ngay, gio, qua_han, ngay_nghi, ngay_le, tong_hop_lanh_dao } = o;
  const khongTrung = (x: unknown): x is unknown[] => Array.isArray(x) && new Set(x).size === x.length;
  if (!khongTrung(truoc_ngay) || !truoc_ngay.every((n): n is 1 | 3 => n === 1 || n === 3)) return null;
  if (typeof gio !== 'string' || !laGio(gio)) return null;
  if (qua_han !== 'moi_ngay_lam_viec' && qua_han !== 'khong') return null;
  if (!khongTrung(ngay_nghi) || ngay_nghi.length > 6 || !ngay_nghi.every((n): n is number => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= 7)) return null;
  if (!khongTrung(ngay_le) || ngay_le.length > NGAY_LE_TOI_DA || !ngay_le.every((d): d is string => laNgay(d))) return null;
  if (typeof tong_hop_lanh_dao !== 'boolean') return null;
  return {
    truoc_ngay: Array.from(truoc_ngay).sort((a, b) => b - a),
    gio,
    qua_han,
    ngay_nghi: Array.from(ngay_nghi).sort((a, b) => a - b),
    ngay_le: Array.from(ngay_le).sort(),
    tong_hop_lanh_dao,
  };
}

function laGio(s: string): boolean {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
  return m !== null;
}

function phutTrongNgay(gio: string): number {
  const [h, p] = gio.split(':').map(Number);
  return (h ?? 7) * 60 + (p ?? 30);
}

// Mốc `gio` (giờ Việt Nam) kế tiếp, NGHIÊM NGẶT sau `ms`.
export function lanNhacKe(ms: number, gio: string): number {
  const dauNgayVn = Math.floor((ms + GIO_VN_MS) / NGAY_MS) * NGAY_MS - GIO_VN_MS;
  const moc = dauNgayVn + phutTrongNgay(laGio(gio) ? gio : CAU_HINH_NHAC_MAC_DINH.gio) * 60 * 1000;
  return moc > ms ? moc : moc + NGAY_MS;
}

// Mốc nhắc kế sau khi đơn vị đổi giờ. Lượt hôm nay chưa chạy mà giờ mới đã qua ⇒ giữ mốc cũ của hôm nay: đổi giờ không được làm mất lượt nhắc
// của ngày. Mốc đã tới hạn mà Alarm trễ chưa chạy (dưới một ngày) cũng giữ, để Alarm chạy bù đúng ngày đó. Đổi sang giờ muộn hơn trong ngày ⇒ có thể chạy thêm một lượt, khoá duy nhất của bảng `nhac` chống nhắc lặp.
export function lanNhacSauDoiGio(ms: number, cu: number | null, gio: string): number {
  const moi = lanNhacKe(ms, gio);
  const ngay = (x: number): number => Math.floor((x + GIO_VN_MS) / NGAY_MS);
  if (cu === null) return moi;
  const conNo = cu <= ms && ms - cu < NGAY_MS;
  return conNo || (ngay(cu) === ngay(ms) && ngay(moi) > ngay(ms)) ? cu : moi;
}

function soNgay(ngay: string): number {
  return Date.UTC(Number(ngay.slice(0, 4)), Number(ngay.slice(5, 7)) - 1, Number(ngay.slice(8, 10))) / NGAY_MS;
}

function tuSoNgay(n: number): string {
  return new Date(n * NGAY_MS).toISOString().slice(0, 10);
}

export function congNgay(ngay: string, n: number): string {
  return tuSoNgay(soNgay(ngay) + n);
}

// Thứ trong tuần theo ISO: 1 = thứ hai ... 7 = chủ nhật.
export function thuTrongTuan(ngay: string): number {
  const d = new Date(soNgay(ngay) * NGAY_MS).getUTCDay();
  return d === 0 ? 7 : d;
}

export function laNgayLamViec(ngay: string, ch: CauHinhNhac): boolean {
  return !ch.ngay_nghi.includes(thuTrongTuan(ngay)) && !ch.ngay_le.includes(ngay);
}

// Ngày làm việc gần nhất KHÔNG SAU `ngay` (chính nó nếu là ngày làm việc); không tìm được trong LUI_TOI_DA ngày ⇒ null.
export function ngayLamViecTruoc(ngay: string, ch: CauHinhNhac): string | null {
  for (let i = 0; i <= LUI_TOI_DA; i++) {
    const d = congNgay(ngay, -i);
    if (laNgayLamViec(d, ch)) return d;
  }
  return null;
}

// Mốc nhắc của MỘT văn bản (hạn `han`) gửi vào ngày `homNay`, hoặc null. Mọi mốc chỉ gửi vào ngày làm việc: mốc rơi vào ngày nghỉ/lễ gửi sớm
// vào ngày làm việc liền trước (người nhận thấy khi đang làm việc). Nhiều mốc dồn về cùng một ngày ⇒ chỉ gửi mốc GẤP nhất (một thông báo).
export function mocHomNay(han: string, homNay: string, ch: CauHinhNhac): MocNhac | null {
  if (!laNgay(han) || !laNgayLamViec(homNay, ch)) return null;
  if (homNay > han) return ch.qua_han === 'moi_ngay_lam_viec' ? 'qua_han' : null;
  const ung: [MocNhac, string][] = [['dung_han', han]];
  if (ch.truoc_ngay.includes(1)) ung.push(['truoc_1', congNgay(han, -1)]);
  if (ch.truoc_ngay.includes(3)) ung.push(['truoc_3', congNgay(han, -3)]);
  for (const [moc, dich] of ung) if (ngayLamViecTruoc(dich, ch) === homNay) return moc;
  return null;
}
