// Gọi API cùng origin (ADR-0020). Mọi POST gửi header chống CSRF `x-tmy-yeu-cau: 1`. Thao tác nhạy đi qua `/nhay/api/...` (ứng dụng Access
// thứ hai, phiên ≤ 15 phút) kèm băm của đúng hành động đang hiện; phiên nhạy hết hạn ⇒ chuyển cả trang sang `/nhay/xac-nhan` để Access
// đòi đăng nhập lại rồi quay về trang này (không tự làm lại thao tác - người dùng bấm lại).
import { hoiLyDo } from './dom';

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

async function goiTho(phuongThuc: 'GET' | 'POST', duong: string, than?: Than, tep?: { noi_dung: Blob; tieu_de: Record<string, string> }): Promise<{ status: number; j: Than; chuyen: boolean }> {
  const h: Record<string, string> = { accept: 'application/json' };
  if (phuongThuc === 'POST') {
    h['content-type'] = 'application/json';
    h['x-tmy-yeu-cau'] = '1';
  }
  if (tep) Object.assign(h, tep.tieu_de);
  // `manual`: Access đòi đăng nhập lại ⇒ phản hồi chuyển hướng (khác origin) thành `opaqueredirect`, không đi theo bằng fetch.
  const res = await fetch(duong, { method: phuongThuc, headers: h, credentials: 'same-origin', redirect: 'manual', ...(phuongThuc === 'POST' ? { body: tep ? tep.noi_dung : JSON.stringify(than ?? {}) } : {}) });
  if (res.type === 'opaqueredirect') return { status: 0, j: {}, chuyen: true };
  const j = (await res.json().catch(() => ({}))) as Than;
  return { status: res.status, j, chuyen: false };
}

export async function goi(phuongThuc: 'GET' | 'POST', duong: string, than?: Than): Promise<{ status: number; j: Than }> {
  const r = await goiTho(phuongThuc, duong, than);
  // Phiên Access thường hết hạn ⇒ tải lại trang để Access đăng nhập lại.
  if (r.chuyen) {
    location.reload();
    throw new LoiGoi(0, 'dang-chuyen-dang-nhap');
  }
  if (r.status >= 400) throw new LoiGoi(r.status, typeof r.j['loi'] === 'string' ? r.j['loi'] : 'loi');
  return r;
}

function chuyenXacNhan(): never {
  location.assign(`/nhay/xac-nhan?ve=${encodeURIComponent(location.pathname)}`);
  throw new LoiGoi(0, 'dang-chuyen-xac-nhan');
}

// Phiên nhạy còn hạn chưa; chưa ⇒ chuyển trang đăng nhập lại (gọi TRƯỚC khi hỏi lý do để người dùng không gõ hai lần).
export async function damBaoNhay(): Promise<void> {
  const r = await goiTho('GET', '/nhay/api/con-han');
  if (r.chuyen || (r.status === 403 && r.j['loi'] === 'can-xac-thuc-lai')) chuyenXacNhan();
  if (r.status >= 400) throw new LoiGoi(r.status, typeof r.j['loi'] === 'string' ? r.j['loi'] : 'loi');
}

export async function hoiLyDoNhay(tieuDe: string): Promise<string | null> {
  await damBaoNhay();
  return hoiLyDo(tieuDe);
}

export interface HanhDong {
  loai: string;
  doi_tuong: string;
  noi_dung: Record<string, string>;
}

// Thao tác nhạy: `duong` dạng `/api/...`, gửi tới `/nhay/api/...` kèm `bam_hanh_dong`.
export async function goiNhay(duong: string, than: Than, hd: HanhDong): Promise<{ status: number; j: Than }> {
  const bam = await bamHanhDong(hd.loai, hd.doi_tuong, hd.noi_dung);
  const r = await goiTho('POST', `/nhay${duong}`, { ...than, bam_hanh_dong: bam });
  if (r.chuyen || (r.status === 403 && r.j['loi'] === 'can-xac-thuc-lai')) chuyenXacNhan();
  if (r.status >= 400) throw new LoiGoi(r.status, typeof r.j['loi'] === 'string' ? r.j['loi'] : 'loi');
  return r;
}

// Thao tác nhạy gửi một tệp nén: thân là chính tệp, tham số ở tiêu đề `x-khoi-phuc` (base64url của JSON).
export async function goiNhayTep(duong: string, tep: Blob, than: Than, hd: HanhDong): Promise<{ status: number; j: Than }> {
  const bam = await bamHanhDong(hd.loai, hd.doi_tuong, hd.noi_dung);
  const chu = new TextEncoder().encode(JSON.stringify({ ...than, bam_hanh_dong: bam }));
  const ts = btoa(Array.from(chu, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  // Kèm chuyển mà đứt mạng, hoặc biên Cloudflare trả lỗi không có mã ⇒ đơn vị có thể đã chuyển xong: phải dặn không bấm lại.
  const chuaRo = than['chuyen'] === true ? 'chuyen-chua-ro' : 'loi';
  const r = await goiTho('POST', `/nhay${duong}`, undefined, { noi_dung: tep, tieu_de: { 'content-type': 'application/gzip', 'x-khoi-phuc': ts } }).catch(() => {
    throw new LoiGoi(0, chuaRo);
  });
  if (r.status >= 200 && r.status < 300 && than['chuyen'] === true && typeof r.j['da_chuyen'] !== 'boolean') throw new LoiGoi(r.status, chuaRo);
  if (r.chuyen || (r.status === 403 && r.j['loi'] === 'can-xac-thuc-lai')) chuyenXacNhan();
  if (r.status >= 400) throw new LoiGoi(r.status, typeof r.j['loi'] === 'string' ? r.j['loi'] : r.status >= 500 ? chuaRo : 'loi');
  return r;
}
