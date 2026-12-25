// Phần THUẦN (không binding, không DOM) của các đường đơn vị, dùng chung cho Worker (worker/don-vi.ts) và giao diện (web/goi-api.ts,
// web/don-vi.ts): mẫu UUIDv7, danh sách lệnh nhạy, nội dung băm hành động. Hai phía PHẢI tính băm giống hệt nhau.

export const MAU_UUID_V7 = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const RE_UUID_V7 = new RegExp(`^${MAU_UUID_V7}$`);

export function laUuidV7(x: unknown): x is string {
  return typeof x === 'string' && RE_UUID_V7.test(x);
}

// UUIDv7 (RFC 9562): 48 bit mili giây + ngẫu nhiên. Máy chủ đơn vị đòi mọi `id` là UUIDv7 (server/src/quan-tri.ts) ⇒ Worker tự sinh.
export function uuidV7(luc = Date.now()): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) b[i] = Math.floor(luc / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = 0x70 | ((b[6] ?? 0) & 0x0f);
  b[8] = 0x80 | ((b[8] ?? 0) & 0x3f);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Lệnh quản trị đơn vị CHỈ đi đường nhạy `/nhay/api/don-vi/{dv}/lenh` (sửa cơ cấu đi đường thường `/co-cau`, không bao giờ ngược lại).
// Tên hành động kiểm toán viết đủ (không ghép chuỗi) để test nhãn nhật ký quét thấy.
export const LENH_NHAY = {
  tao_tai_khoan: 'don_vi.lenh.tao_tai_khoan',
  sua_tai_khoan: 'don_vi.lenh.sua_tai_khoan',
  khoa_tai_khoan: 'don_vi.lenh.khoa_tai_khoan',
  xoa_tai_khoan: 'don_vi.lenh.xoa_tai_khoan',
  cap_ma_kich_hoat: 'don_vi.lenh.cap_ma_kich_hoat',
  thu_hoi_thiet_bi: 'don_vi.lenh.thu_hoi_thiet_bi',
} as const;
export type LoaiLenhNhay = keyof typeof LENH_NHAY;

export function laLenhNhay(x: unknown): x is LoaiLenhNhay {
  return typeof x === 'string' && Object.hasOwn(LENH_NHAY, x);
}

// JSON chuẩn: khoá đối tượng sắp xếp ở MỌI cấp (thứ tự khoá trình duyệt gửi không làm đổi băm).
export function jsonChuan(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(jsonChuan).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonChuan(o[k])}`)
      .join(',')}}`;
  }
  // undefined/hàm: JSON.stringify trả undefined dù kiểu khai là string ⇒ chặn trước.
  if (v === undefined || typeof v === 'function') return 'null';
  return JSON.stringify(v);
}

// Băm lệnh: `bamHanhDong('don_vi.lenh', dv, noiDungLenh(lenh))` với `lenh` đúng như giao diện gửi (lệnh tạo tài khoản KHÔNG mang `id` - Worker sinh).
export function noiDungLenh(lenh: Readonly<Record<string, unknown>>): Record<string, string> {
  return { lenh: jsonChuan(lenh) };
}

export interface KhoiTaoGui {
  ten: string;
  bo_phan: string[];
  quan_tri: { ho_ten: string; chuc_vu: string };
}

// Băm tạo đơn vị: `bamHanhDong('don_vi.tao', 'moi', noiDungTao(...))`.
export function noiDungTao(k: KhoiTaoGui): Record<string, string> {
  return { ten: k.ten, bo_phan: JSON.stringify(k.bo_phan), ho_ten: k.quan_tri.ho_ten, chuc_vu: k.quan_tri.chuc_vu };
}

// Băm khôi phục: `bamHanhDong('don_vi.khoi_phuc', dv, noiDungKhoiPhuc(ban.bam, chuyen))`.
export function noiDungKhoiPhuc(bam: string, chuyen: boolean): Record<string, string> {
  return { bam, chuyen: chuyen ? '1' : '0' };
}
