// Tiện ích dựng dữ liệu giả cho test.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import type { DonVi } from '../src/don-vi';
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

export function goi(duong: string, than?: unknown, tuyChon: { khoa?: string | null; phuongThuc?: string; ip?: string; kieu?: string } = {}): Promise<Response> {
  const h: Record<string, string> = {};
  if (tuyChon.khoa !== null) h['authorization'] = `Bearer ${tuyChon.khoa ?? KHOA_THU}`;
  if (than !== undefined) h['content-type'] = tuyChon.kieu ?? 'application/json';
  // Mỗi lời gọi một "IP" riêng (trừ khi test chỉ định) để giới hạn theo IP không làm đỏ test khác.
  h['cf-connecting-ip'] = tuyChon.ip ?? uuid7();
  return chay(
    new Request(`${GOC}${duong}`, {
      method: tuyChon.phuongThuc ?? (than === undefined ? 'GET' : 'POST'),
      headers: h,
      ...(than === undefined ? {} : { body: typeof than === 'string' || than instanceof Uint8Array ? (than as BodyInit) : JSON.stringify(than) }),
    }),
  );
}

export interface DonViGia {
  don_vi: string;
  bp: { a: string; b: string };
  tk: { van_thu: string; chu_tich: string; pho_ct_b: string; cong_chuc_a: string; truong_a: string };
  tb: { van_thu: string; chu_tich: string; pho_ct_b: string; cong_chuc_a: string; truong_a: string };
}

// Thiết bị giả như app thật: cặp khoá ECDSA P-256 (WebCrypto ký ra dạng r||s - đúng dạng JWS máy chủ nhận), phiên Bearer lấy bằng ký thách thức.
export interface ThietBiGia {
  id: string;
  khoa: CryptoKeyPair;
  phien?: string;
}

const THIET_BI = new Map<string, ThietBiGia>();

export function b64u(b: ArrayBuffer | Uint8Array): string {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of u) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function taoCapKhoa(): Promise<CryptoKeyPair> {
  return (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])) as CryptoKeyPair;
}

export async function spki(k: CryptoKeyPair): Promise<string> {
  return b64u((await crypto.subtle.exportKey('spki', k.publicKey)) as ArrayBuffer);
}

export async function capMa(donVi: string, taiKhoan: string): Promise<string> {
  const r = await goi('/thu/ma-kich-hoat', { v: 1, don_vi: donVi, tai_khoan: taiKhoan });
  if (r.status !== 201) throw new Error(`cấp mã: ${String(r.status)} ${await r.text()}`);
  return (await r.json<{ ma: { ma: string } }>()).ma.ma;
}

export function kichHoatTho(ma: string, khoaCongKhai: string, tuyChon: { ip?: string; ten?: string } = {}): Promise<Response> {
  return goi('/v1/thiet-bi/kich-hoat', { v: 1, ma, khoa_cong_khai: khoaCongKhai, ten_thiet_bi: tuyChon.ten ?? 'Máy thử', nen_tang: 'windows' }, { khoa: null, ip: tuyChon.ip ?? uuid7() });
}

export async function kichHoat(donVi: string, taiKhoan: string): Promise<ThietBiGia> {
  const khoa = await taoCapKhoa();
  const r = await kichHoatTho(await capMa(donVi, taiKhoan), await spki(khoa));
  if (r.status !== 201) throw new Error(`kích hoạt: ${String(r.status)} ${await r.text()}`);
  const tb: ThietBiGia = { id: (await r.json<{ thiet_bi: string }>()).thiet_bi, khoa };
  THIET_BI.set(tb.id, tb);
  return tb;
}

export async function kySo(k: CryptoKey, duLieu: string): Promise<string> {
  return b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, new TextEncoder().encode(duLieu)));
}

// Thách thức ⇒ ký ⇒ phiên. Trả Response của bước phiên (để test lỗi); thành công thì lưu phiên vào thiết bị.
export async function dangNhap(tb: ThietBiGia, mien = 'api-thu-tmylink.tsumind.com'): Promise<Response> {
  const t = await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: tb.id }, { khoa: null });
  if (t.status !== 200) return t;
  const { thach_thuc: tt } = await t.json<{ thach_thuc: string }>();
  const chuKy = await kySo(tb.khoa.privateKey, `tmylink-phien-v1\n${tb.id}\n${tt}\n${mien}`);
  const r = await goi('/v1/phien', { v: 1, thiet_bi: tb.id, thach_thuc: tt, chu_ky: chuKy }, { khoa: null });
  if (r.status === 200) tb.phien = (await r.clone().json<{ phien: string }>()).phien;
  return r;
}

export async function phienCua(thietBi: string): Promise<string> {
  const tb = THIET_BI.get(thietBi);
  if (tb === undefined) throw new Error('thiết bị giả chưa kích hoạt');
  if (tb.phien === undefined) {
    const r = await dangNhap(tb);
    if (r.status !== 200) throw new Error(`đăng nhập: ${String(r.status)} ${await r.text()}`);
  }
  return tb.phien ?? '';
}

export function thietBiGia(id: string): ThietBiGia {
  const tb = THIET_BI.get(id);
  if (tb === undefined) throw new Error('thiết bị giả chưa kích hoạt');
  return tb;
}

// Gửi lô lệnh thô bằng phiên của thiết bị.
export async function guiLo(thietBi: string, than: unknown): Promise<Response> {
  return goi('/v1/lenh', than, { khoa: await phienCua(thietBi) });
}

export async function taoDonViTho(): Promise<{ don_vi: string; bp: DonViGia['bp']; tk: DonViGia['tk'] }> {
  const dv = uuid7();
  const bp = { a: uuid7(), b: uuid7() };
  const tk = { van_thu: uuid7(), chu_tich: uuid7(), pho_ct_b: uuid7(), cong_chuc_a: uuid7(), truong_a: uuid7() };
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
  });
  if (r.status !== 201) throw new Error(`khởi tạo đơn vị giả: ${String(r.status)} ${await r.text()}`);
  return { don_vi: dv, bp, tk };
}

export async function taoDonViGia(): Promise<DonViGia> {
  const { don_vi: dv, bp, tk } = await taoDonViTho();
  const tb = {} as DonViGia['tb'];
  for (const k of Object.keys(tk) as (keyof typeof tk)[]) tb[k] = (await kichHoat(dv, tk[k])).id;
  // Đăng nhập sẵn: dòng kiểm toán `dang_nhap` không xen vào giữa các lệnh test đếm nhật ký.
  for (const id of Object.values(tb)) await phienCua(id);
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
  const r = await guiLo(thietBi, { v: 1, lenh: lo.map((l) => ({ khoa: uuid7(), du_lieu: {}, ...l })) });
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

// Dời mốc sao lưu của DO về quá khứ để Alarm kế tiếp (runDurableObjectAlarm) coi là tới hạn sao lưu (TT5: một Alarm cho hai lịch).
export async function denMocSaoLuu(stub: DurableObjectStub<DonVi>): Promise<void> {
  await runInDurableObject(stub, (_o, st) => {
    st.storage.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('sao_luu_ke', '0') ON CONFLICT (khoa) DO UPDATE SET gia_tri = '0'");
  });
}
