// Gọi API cùng origin: gửi mã CSRF cho mọi POST; tự xác thực lại bằng passkey khi máy chủ báo `can-xac-thuc-lai` rồi thử lại MỘT lần.
import { dungPasskey, taoPasskey, type LayJson, type TaoJson } from './webauthn';

export class LoiGoi extends Error {
  constructor(
    readonly status: number,
    readonly ma: string,
  ) {
    super(ma);
  }
}

let csrf = '';
export function datCsrf(ma: string): void {
  csrf = ma;
}

type Than = Record<string, unknown>;

async function goiTho(phuongThuc: 'GET' | 'POST', duong: string, than?: Than): Promise<{ status: number; j: Than }> {
  const h: Record<string, string> = { accept: 'application/json' };
  if (phuongThuc === 'POST') {
    h['content-type'] = 'application/json';
    if (csrf) h['x-tmy-csrf'] = csrf;
  }
  const res = await fetch(duong, { method: phuongThuc, headers: h, credentials: 'same-origin', ...(phuongThuc === 'POST' ? { body: JSON.stringify(than ?? {}) } : {}) });
  const j = (await res.json().catch(() => ({}))) as Than;
  if (typeof j['csrf'] === 'string') csrf = j['csrf'];
  return { status: res.status, j };
}

export async function goi(phuongThuc: 'GET' | 'POST', duong: string, than?: Than): Promise<{ status: number; j: Than }> {
  let r = await goiTho(phuongThuc, duong, than);
  if (r.status === 401 && r.j['loi'] === 'can-xac-thuc-lai') {
    await xacThucLai();
    r = await goiTho(phuongThuc, duong, than);
  }
  if (r.status >= 400) throw new LoiGoi(r.status, typeof r.j['loi'] === 'string' ? r.j['loi'] : 'loi');
  return r;
}

export async function xacThucLai(): Promise<void> {
  const bd = await goiTho('POST', '/api/xac-thuc-lai/bat-dau', {});
  if (bd.status !== 200) throw new LoiGoi(bd.status, String(bd.j['loi']));
  const phanHoi = await dungPasskey(bd.j['tuy_chon'] as LayJson);
  const ht = await goiTho('POST', '/api/xac-thuc-lai/hoan-tat', { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi });
  if (ht.status !== 200) throw new LoiGoi(ht.status, String(ht.j['loi']));
}

// Assertion gắn đúng một hành động (đổi vai trò, cấp lại) - L6.
export async function xacThucHanhDong(loai: string, doiTuong: string, noiDung: Record<string, string>): Promise<Than> {
  const bd = await goi('POST', '/api/xac-thuc-lai/bat-dau', { hanh_dong: { loai, doi_tuong: doiTuong, noi_dung: noiDung } });
  return { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: await dungPasskey(bd.j['tuy_chon'] as LayJson) };
}

export async function dangNhap(): Promise<void> {
  const bd = await goi('POST', '/api/dang-nhap/bat-dau', {});
  const phanHoi = await dungPasskey(bd.j['tuy_chon'] as LayJson);
  await goi('POST', '/api/dang-nhap/hoan-tat', { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi });
}

export async function kichHoat(ma: string, tenPasskey: string): Promise<void> {
  const bd = await goi('POST', '/api/loi-moi/bat-dau', { ma });
  const phanHoi = await taoPasskey(bd.j['tuy_chon'] as TaoJson);
  await goi('POST', '/api/loi-moi/hoan-tat', { ma, thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi, ten_passkey: tenPasskey });
}

export async function themPasskey(ten: string, lyDo: string): Promise<void> {
  const bd = await goi('POST', '/api/passkey/bat-dau', {});
  const phanHoi = await taoPasskey(bd.j['tuy_chon'] as TaoJson);
  await goi('POST', '/api/passkey/hoan-tat', { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi, ten, ly_do: lyDo });
}
