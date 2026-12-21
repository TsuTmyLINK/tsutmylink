// Tiện ích dựng dữ liệu giả cho test.
import { env } from 'cloudflare:workers';
import type { Env } from '../src/env';
import worker from '../src/index';

export const GOC = 'https://api-thu-tmylink.tsumind.com';
export const KHOA_THU = 'test-token-not-real-0123456789abcdef';

// UUIDv7 hợp khuôn (48 bit thời gian + ngẫu nhiên), đủ dùng cho test.
export function uuid7(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const t = Date.now();
  for (let i = 0; i < 6; i++) b[i] = Math.floor(t / 2 ** (8 * (5 - i))) & 0xff;
  b[6] = 0x70 | ((b[6] ?? 0) & 0x0f);
  b[8] = 0x80 | ((b[8] ?? 0) & 0x3f);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Gọi thẳng handler của Worker với env thật của test (DO, D1, R2, giới hạn tần suất cục bộ).
export function chay(req: Request, e: Env = env): Promise<Response> {
  return worker.fetch(req as Request<unknown, IncomingRequestCfProperties>, e);
}

export function goi(duong: string, than?: unknown, tuyChon: { khoa?: string | null; phuongThuc?: string; ip?: string } = {}): Promise<Response> {
  const h: Record<string, string> = {};
  if (tuyChon.khoa !== null) h['authorization'] = `Bearer ${tuyChon.khoa ?? KHOA_THU}`;
  if (than !== undefined) h['content-type'] = 'application/json';
  h['cf-connecting-ip'] = tuyChon.ip ?? '203.0.113.7';
  return chay(
    new Request(`${GOC}${duong}`, {
      method: tuyChon.phuongThuc ?? (than === undefined ? 'GET' : 'POST'),
      headers: h,
      ...(than === undefined ? {} : { body: typeof than === 'string' ? than : JSON.stringify(than) }),
    }),
  );
}

export interface DonViGia {
  don_vi: string;
  bp: { a: string; b: string };
  tk: { van_thu: string; chu_tich: string; pho_ct_b: string; cong_chuc_a: string; truong_a: string };
  tb: { van_thu: string; chu_tich: string; pho_ct_b: string; cong_chuc_a: string; truong_a: string };
}

export async function taoDonViGia(): Promise<DonViGia> {
  const dv = uuid7();
  const bp = { a: uuid7(), b: uuid7() };
  const tk = { van_thu: uuid7(), chu_tich: uuid7(), pho_ct_b: uuid7(), cong_chuc_a: uuid7(), truong_a: uuid7() };
  const tb = { van_thu: uuid7(), chu_tich: uuid7(), pho_ct_b: uuid7(), cong_chuc_a: uuid7(), truong_a: uuid7() };
  const r = await goi('/thu/don-vi', {
    v: 1,
    don_vi: { id: dv, ten: 'THỬ Xã Giả Lập' },
    bo_phan: [
      { id: bp.a, ten: 'Văn phòng' },
      { id: bp.b, ten: 'Địa chính' },
    ],
    tai_khoan: [
      { id: tk.van_thu, ho_ten: 'Văn thư Giả', vai_tro: 'van_thu', bo_phan: bp.a },
      { id: tk.chu_tich, ho_ten: 'Chủ tịch Giả', vai_tro: 'lanh_dao' },
      { id: tk.pho_ct_b, ho_ten: 'Phó chủ tịch Giả', vai_tro: 'lanh_dao', phu_trach: [bp.b] },
      { id: tk.cong_chuc_a, ho_ten: 'Công chức Giả', vai_tro: 'cong_chuc', bo_phan: bp.a },
      { id: tk.truong_a, ho_ten: 'Trưởng Giả', vai_tro: 'truong_bo_phan', bo_phan: bp.a },
    ],
    thiet_bi: (Object.keys(tk) as (keyof typeof tk)[]).map((k) => ({ id: tb[k], tai_khoan: tk[k], ten: `Máy ${k}`, nen_tang: 'windows' })),
  });
  if (r.status !== 201) throw new Error(`khởi tạo đơn vị giả: ${String(r.status)} ${await r.text()}`);
  return { don_vi: dv, bp, tk, tb };
}

export interface KetQua {
  khoa: string;
  ket_qua: 'ap' | 'trung' | 'tu_choi';
  ma_loi?: string;
  seq?: number;
  ban_ghi?: Record<string, unknown>;
}

export async function lenh(thietBi: string, ...lo: Record<string, unknown>[]): Promise<KetQua[]> {
  const r = await goi('/thu/lenh', { v: 1, thiet_bi: thietBi, lenh: lo.map((l) => ({ khoa: uuid7(), du_lieu: {}, ...l })) });
  if (r.status !== 200) throw new Error(`lệnh: ${String(r.status)} ${await r.text()}`);
  return (await r.json<{ ket_qua: KetQua[] }>()).ket_qua;
}

export async function trangThai(donVi: string): Promise<{ luoc_do: number; seq: number; so_thay_doi: number; so_nhat_ky: number; chuoi_toan_ven: boolean; bam_du_lieu: string }> {
  const r = await goi(`/thu/don-vi/${donVi}`);
  return (await r.json<{ trang_thai: Awaited<ReturnType<typeof trangThai>> }>()).trang_thai;
}

export async function docTho(donVi: string, bang: 'thay-doi' | 'nhat-ky', tu = 0): Promise<Record<string, unknown>[]> {
  const r = await goi(`/thu/don-vi/${donVi}/${bang}?tu=${String(tu)}`);
  return (await r.json<{ dong: Record<string, unknown>[] }>()).dong;
}
