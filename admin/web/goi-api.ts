// Gọi API cùng origin (ADR-0020). Mọi POST gửi header chống CSRF `x-tmy-yeu-cau: 1`. Thao tác nhạy đi qua `/nhay/api/...` (ứng dụng Access
// thứ hai, phiên ≤ 15 phút) kèm băm của đúng hành động đang hiện; phiên hết hạn ⇒ đăng nhập lại ở thẻ mới, trang này đứng nguyên
// (dang-nhap-lai.ts). Không bao giờ tự gửi lại thao tác ghi: người dùng bấm gửi.
import { hoiDangNhapLai, TRANG_XONG } from './dang-nhap-lai';
import { baoXong, hoiLyDo, hienDangGui } from './dom';

export class LoiGoi extends Error {
  constructor(
    readonly status: number,
    readonly ma: string,
  ) {
    super(ma);
  }
}

type Than = Record<string, unknown>;

// PHẢI khớp worker/api.ts `bamHanhDong`.
export async function bamHanhDong(loai: string, doiTuong: string, noiDung: Readonly<Record<string, string>>): Promise<string> {
  const khoa = Object.keys(noiDung).sort();
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([loai, doiTuong, khoa.map((k) => [k, noiDung[k]])])));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

async function goiTho(phuongThuc: 'GET' | 'POST', duong: string, than?: Than, tep?: { noi_dung: Blob; tieu_de: Record<string, string> }): Promise<KetGoi> {
  const h: Record<string, string> = { accept: 'application/json' };
  if (phuongThuc === 'POST') {
    h['content-type'] = 'application/json';
    h['x-tmy-yeu-cau'] = '1';
  }
  if (tep) Object.assign(h, tep.tieu_de);
  // `manual`: Access đòi đăng nhập lại ⇒ phản hồi chuyển hướng (khác origin) thành `opaqueredirect`, không đi theo bằng fetch.
  // Đứt mạng khi ĐỌC thì thử lại được; khi GỬI thì không biết máy chủ đã làm hay chưa.
  const res = await fetch(duong, { method: phuongThuc, headers: h, credentials: 'same-origin', redirect: 'manual', ...(phuongThuc === 'POST' ? { body: tep ? tep.noi_dung : JSON.stringify(than ?? {}) } : {}) }).catch(() => {
    throw new LoiGoi(0, phuongThuc === 'POST' ? 'mat-mang' : 'khong-ket-noi');
  });
  if (res.type === 'opaqueredirect') return { status: 0, j: {}, chuyen: true };
  const j = (await res.json().catch(() => ({}))) as Than;
  return { status: res.status, j, chuyen: false };
}

interface KetGoi {
  status: number;
  j: Than;
  chuyen: boolean;
}

const maLoi = (r: KetGoi, macDinh = 'loi'): string => (typeof r.j['loi'] === 'string' ? r.j['loi'] : macDinh);

// Người đang hiện trên trang. Đăng nhập lại bằng tài khoản KHÁC thì dừng: người dùng đang nhìn dữ liệu và quyền của người cũ.
let nguoiDangXem: string | null = null;
export function datNguoiDangXem(id: string): void {
  nguoiDangXem = id;
}
function kiemNguoi(id: unknown): void {
  if (nguoiDangXem !== null && id !== nguoiDangXem) throw new LoiGoi(0, 'nguoi-khac');
}

async function kiemPhienThuong(): Promise<boolean> {
  const r = await goiTho('GET', '/api/toi');
  if (r.chuyen) return false;
  if (r.status >= 400) throw new LoiGoi(r.status, maLoi(r));
  kiemNguoi((r.j['tai_khoan'] as Than | undefined)?.['id']);
  return true;
}

const doiDangNhapNhay = (r: KetGoi): boolean => r.chuyen || (r.status === 403 && r.j['loi'] === 'can-xac-thuc-lai');

async function kiemPhienNhay(): Promise<boolean> {
  const r = await goiTho('GET', '/nhay/api/con-han');
  if (doiDangNhapNhay(r)) return false;
  if (r.status >= 400) throw new LoiGoi(r.status, maLoi(r));
  kiemNguoi(r.j['tai_khoan']);
  return true;
}

async function dangNhapLai(nhay: boolean, daBamGui: boolean): Promise<void> {
  const dat = await hoiDangNhapLai({
    cau: nhay ? 'Thao tác này cần một lần đăng nhập trong vòng 15 phút gần đây.' : 'Phiên đăng nhập đã hết hạn.',
    lienKet: nhay ? `/nhay/xac-nhan?ve=${encodeURIComponent(TRANG_XONG)}` : TRANG_XONG,
    kiem: nhay ? kiemPhienNhay : kiemPhienThuong,
    ...(daBamGui ? { nutGui: 'Gửi thao tác' } : {}),
  });
  if (!dat) throw new LoiGoi(0, 'chua-dang-nhap-lai');
}

// Gửi; máy chủ đòi đăng nhập (chưa làm gì) ⇒ hỏi đăng nhập lại rồi gửi khi người dùng bấm.
async function guiCoHoi(gui: () => Promise<KetGoi>, doi: (r: KetGoi) => boolean, nhay: boolean, ghi: boolean): Promise<KetGoi> {
  for (;;) {
    const xong = ghi ? hienDangGui() : () => undefined;
    const r = await gui().finally(xong);
    if (!doi(r)) return r;
    await dangNhapLai(nhay, ghi);
  }
}

export async function goi(phuongThuc: 'GET' | 'POST', duong: string, than?: Than): Promise<{ status: number; j: Than }> {
  const r = await guiCoHoi(() => goiTho(phuongThuc, duong, than), (x) => x.chuyen, false, phuongThuc === 'POST');
  if (r.status >= 400) throw new LoiGoi(r.status, maLoi(r));
  return r;
}

// Phiên nhạy còn hạn chưa; chưa ⇒ hỏi đăng nhập lại (gọi TRƯỚC khi hỏi lý do).
export async function damBaoNhay(): Promise<void> {
  if (!(await kiemPhienNhay())) await dangNhapLai(true, false);
}

// null ⇒ người dùng huỷ (đã báo "chưa thay đổi gì").
export async function hoiLyDoNhay(tieuDe: string): Promise<string | null> {
  await damBaoNhay();
  const ly = await hoiLyDo(tieuDe);
  if (ly === null) baoXong('Đã huỷ, chưa thay đổi gì.');
  return ly;
}

export interface HanhDong {
  loai: string;
  doi_tuong: string;
  noi_dung: Record<string, string>;
}

// Thao tác nhạy: `duong` dạng `/api/...`, gửi tới `/nhay/api/...` kèm `bam_hanh_dong`.
export async function goiNhay(duong: string, than: Than, hd: HanhDong): Promise<{ status: number; j: Than }> {
  const bam = await bamHanhDong(hd.loai, hd.doi_tuong, hd.noi_dung);
  const r = await guiCoHoi(() => goiTho('POST', `/nhay${duong}`, { ...than, bam_hanh_dong: bam }), doiDangNhapNhay, true, true);
  if (r.status >= 400) throw new LoiGoi(r.status, maLoi(r));
  return r;
}

// Thao tác nhạy gửi một tệp nén: thân là chính tệp, tham số ở tiêu đề `x-khoi-phuc` (base64url của JSON).
export async function goiNhayTep(duong: string, tep: Blob, than: Than, hd: HanhDong): Promise<{ status: number; j: Than }> {
  const bam = await bamHanhDong(hd.loai, hd.doi_tuong, hd.noi_dung);
  const chu = new TextEncoder().encode(JSON.stringify({ ...than, bam_hanh_dong: bam }));
  const ts = btoa(Array.from(chu, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  // Kèm chuyển mà đứt mạng, hoặc biên Cloudflare trả lỗi không có mã ⇒ đơn vị có thể đã chuyển xong: phải dặn không bấm lại.
  const chuaRo = than['chuyen'] === true ? 'chuyen-chua-ro' : 'loi';
  const gui = () =>
    goiTho('POST', `/nhay${duong}`, undefined, { noi_dung: tep, tieu_de: { 'content-type': 'application/gzip', 'x-khoi-phuc': ts } }).catch(() => {
      throw new LoiGoi(0, chuaRo);
    });
  const r = await guiCoHoi(gui, doiDangNhapNhay, true, true);
  if (r.status >= 200 && r.status < 300 && than['chuyen'] === true && typeof r.j['da_chuyen'] !== 'boolean') throw new LoiGoi(r.status, chuaRo);
  if (r.status >= 400) throw new LoiGoi(r.status, maLoi(r, r.status >= 500 ? chuaRo : 'loi'));
  return r;
}
