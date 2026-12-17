// Test API tài khoản/passkey/phân quyền (QT2) trên SQLite thật + bộ xác thực WebAuthn giả. Nghiệm thu QT2: ma trận quyền 100%,
// không API nào trả dữ liệu khi chưa đăng nhập, phát lại thử thách, sai origin/rpId, hết hạn phiên, dùng lại liên kết mời, vượt trần.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SO_DUONG_API, xuLyApi } from '../worker/api';
import type { Env } from '../worker/env';
import { ghiLo } from '../worker/kiem-toan';
import { kiemChuoi, type DongDaGhi } from '../worker/kiem-toan-bam';
import { MA_TRAN, type HanhDong } from '../worker/quyen';
import { BAM_GOC, taoSql } from '../scripts/tao-chu-dau-tien.mjs';
import { taoD1 } from './d1-gia';
import { ThietBiGia } from './thiet-bi-gia';
import { R2Gia } from './r2-gia';
import kyWorker, { DUONG_BAN, duongLichSu, type EnvKy } from '../ky/index';
import { docSoDaKy, kyBanPhat, nhapKhoaKy } from '../ky/dinh-dang';
import { bamNoiDung, docNhap } from '../ky/luat';

const MIEN = 'quantri.thu.example';
const ORIGIN = `https://${MIEN}`;
const T0 = Date.parse('2026-12-17T08:00:00Z');

let env: Env;
let sqlite: DatabaseSync;
let rl: { doc: boolean; ghi: boolean };

type J = Record<string, unknown> & { loi?: string };

class Ban {
  cookie: string | null = null;
  csrf: string | null = null;
  tb: ThietBiGia[] = [];
  id = '';
  constructor(readonly email: string) {}
}

interface Tuy {
  origin?: string;
  csrf?: string;
  ip?: string;
  email?: string;
  khongCsrf?: boolean;
}

async function goi(b: Ban | null, method: 'GET' | 'POST', duong: string, than?: unknown, o: Tuy = {}): Promise<{ status: number; j: J }> {
  // Mỗi người dùng giả một IP riêng (trần passkey đếm cả theo IP).
  let tong = 0;
  for (const c of o.email ?? b?.email ?? '') tong = (tong + c.charCodeAt(0)) % 250;
  const h = new Headers({ origin: o.origin ?? ORIGIN, 'cf-connecting-ip': o.ip ?? `203.0.113.${String(tong)}`, 'user-agent': 'thu/1.0' });
  if (method === 'POST') h.set('content-type', 'application/json');
  if (b?.cookie) h.set('cookie', `__Host-tmy_phien=${b.cookie}`);
  if (method === 'POST' && !o.khongCsrf && (o.csrf ?? b?.csrf)) h.set('x-tmy-csrf', o.csrf ?? b?.csrf ?? '');
  const req = new Request(`${ORIGIN}${duong}`, { method, headers: h, ...(method === 'POST' ? { body: JSON.stringify(than ?? {}) } : {}) });
  const email = o.email ?? b?.email ?? 'khach@example.com';
  const { res } = await xuLyApi(req, env, { email, dichVu: null, sub: 's', exp: 0 });
  const sc = res.headers.get('set-cookie');
  if (b && sc) b.cookie = /__Host-tmy_phien=([^;]*)/.exec(sc)?.[1] || null;
  const j = await res.json<J>();
  if (b && typeof j['csrf'] === 'string') b.csrf = j['csrf'];
  return { status: res.status, j };
}

function can<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('thieu gia tri');
  return v;
}

const tc = (j: J) => j['tuy_chon'] as { challenge: string; rp?: { id?: string }; rpId?: string };

async function kichHoat(b: Ban, ma: string): Promise<number> {
  const bd = await goi(b, 'POST', '/api/loi-moi/bat-dau', { ma });
  if (bd.status !== 200) return bd.status;
  const tb = await ThietBiGia.tao();
  const phanHoi = await tb.dangKy(tc(bd.j), { origin: ORIGIN });
  const ht = await goi(b, 'POST', '/api/loi-moi/hoan-tat', { ma, thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi, ten_passkey: 'May 1' });
  if (ht.status === 200) b.tb = [tb];
  return ht.status;
}

async function dangNhap(b: Ban, o: { origin?: string; rpId?: string; uv?: boolean } = {}): Promise<{ status: number; phanHoi: unknown; id: unknown }> {
  const bd = await goi(b, 'POST', '/api/dang-nhap/bat-dau', {});
  const tb = b.tb[0];
  if (!tb) throw new Error('chua co thiet bi');
  const phanHoi = await tb.xacThuc(tc(bd.j), { origin: o.origin ?? ORIGIN, rpId: o.rpId ?? MIEN, ...(o.uv === undefined ? {} : { uv: o.uv }) });
  const ht = await goi(b, 'POST', '/api/dang-nhap/hoan-tat', { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi });
  return { status: ht.status, phanHoi, id: bd.j['thu_thach_id'] };
}

async function xacThucLai(b: Ban): Promise<number> {
  const bd = await goi(b, 'POST', '/api/xac-thuc-lai/bat-dau', {});
  const phanHoi = await can(b.tb[0]).xacThuc(tc(bd.j), { origin: ORIGIN, rpId: MIEN });
  return (await goi(b, 'POST', '/api/xac-thuc-lai/hoan-tat', { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi })).status;
}

async function ganHanhDong(b: Ban, loai: string, doiTuong: string, noiDung: Record<string, string>) {
  const bd = await goi(b, 'POST', '/api/xac-thuc-lai/bat-dau', { hanh_dong: { loai, doi_tuong: doiTuong, noi_dung: noiDung } });
  expect(bd.status).toBe(200);
  const phanHoi = await can(b.tb[0]).xacThuc(tc(bd.j), { origin: ORIGIN, rpId: MIEN });
  return { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi };
}

async function themPasskey(b: Ban): Promise<number> {
  const bd = await goi(b, 'POST', '/api/passkey/bat-dau', {});
  if (bd.status !== 200) return bd.status;
  const tb = await ThietBiGia.tao();
  const phanHoi = await tb.dangKy(tc(bd.j), { origin: ORIGIN });
  const ht = await goi(b, 'POST', '/api/passkey/hoan-tat', { thu_thach_id: bd.j['thu_thach_id'], phan_hoi: phanHoi, ten: 'May 2', ly_do: 'may du phong' });
  if (ht.status === 200) b.tb.push(tb);
  return ht.status;
}

function seedChu(email: string): string {
  const cuoi = sqlite.prepare('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1').get() as { bam: string } | undefined;
  const soChu = (sqlite.prepare("SELECT COUNT(*) AS c FROM tai_khoan WHERE vai_tro = 'chu'").get() as { c: number }).c;
  const { sql, ma } = taoSql({ email, ten: 'Chu He Thong', bay: Date.now(), bamTruoc: cuoi?.bam ?? BAM_GOC, khanCap: false, hienCo: null, soChu });
  sqlite.exec(`BEGIN; ${sql} COMMIT;`);
  return ma;
}

async function taoChu(soKhoa = 1): Promise<Ban> {
  const b = new Ban('chu@example.com');
  expect(await kichHoat(b, seedChu(b.email))).toBe(200);
  b.id = ((await goi(b, 'GET', '/api/toi')).j['tai_khoan'] as { id: string }).id;
  for (let i = 1; i < soKhoa; i++) expect(await themPasskey(b)).toBe(200);
  return b;
}

async function taoNguoi(boi: Ban, email: string, vai: string, soKhoa = 1): Promise<Ban> {
  if ((await goi(boi, 'GET', '/api/toi')).j['xac_thuc_lai_con_han'] !== true) expect(await xacThucLai(boi)).toBe(200);
  const r = await goi(boi, 'POST', '/api/tai-khoan', { email, ten: email.split('@')[0], vai_tro: vai, ly_do: 'tao tai khoan thu' });
  expect(r.status).toBe(201);
  const b = new Ban(email);
  b.id = r.j['id'] as string;
  expect(await kichHoat(b, (r.j['lien_ket'] as string).split('#')[1] ?? '')).toBe(200);
  for (let i = 1; i < soKhoa; i++) expect(await themPasskey(b)).toBe(200);
  return b;
}

function dongKiemToan(): DongDaGhi[] {
  return sqlite.prepare('SELECT * FROM kiem_toan ORDER BY id').all() as unknown as DongDaGhi[];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  const d = taoD1();
  sqlite = d.sqlite;
  rl = { doc: true, ghi: true };
  env = {
    ASSETS: {} as Fetcher,
    DB: d.d1,
    ACCESS_TEAM: 'thu.cloudflareaccess.com',
    ACCESS_AUD: 'aud',
    MOI_TRUONG: 'staging',
    TEN_MIEN: MIEN,
    RL_DOC: { limit: () => Promise.resolve({ success: rl.doc }) },
    RL_GHI: { limit: () => Promise.resolve({ success: rl.ghi }) },
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('kích hoạt bằng liên kết một lần', () => {
  it('chủ đầu tiên: email Access khác ⇒ từ chối; đúng ⇒ có phiên; dùng lại liên kết ⇒ từ chối', async () => {
    const ma = seedChu('chu@example.com');
    expect(await kichHoat(new Ban('khac@example.com'), ma)).toBe(400);
    const b = new Ban('chu@example.com');
    expect(await kichHoat(b, ma)).toBe(200);
    expect(b.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await goi(b, 'GET', '/api/toi')).j['tai_khoan']).toMatchObject({ email: 'chu@example.com', vai_tro: 'chu' });
    expect(await kichHoat(new Ban('chu@example.com'), ma)).toBe(400);
    // Lệnh một lần không chạy lần hai.
    expect(() => seedChu('chu2@example.com')).toThrow(/đã có Chủ hệ thống/);
  });

  it('liên kết hết hạn sau 24 giờ', async () => {
    const ma = seedChu('chu@example.com');
    vi.setSystemTime(T0 + 24 * 3600_000 + 1);
    expect(await kichHoat(new Ban('chu@example.com'), ma)).toBe(400);
  });

  it('đăng ký passkey thiếu xác minh người dùng (UV) ⇒ từ chối', async () => {
    const ma = seedChu('chu@example.com');
    const b = new Ban('chu@example.com');
    const bd = await goi(b, 'POST', '/api/loi-moi/bat-dau', { ma });
    const tb = await ThietBiGia.tao();
    const ph = await tb.dangKy(tc(bd.j), { origin: ORIGIN, uv: false });
    expect((await goi(b, 'POST', '/api/loi-moi/hoan-tat', { ma, thu_thach_id: bd.j['thu_thach_id'], phan_hoi: ph })).status).toBe(400);
  });

  it('đăng ký với origin sai ⇒ từ chối', async () => {
    const ma = seedChu('chu@example.com');
    const b = new Ban('chu@example.com');
    const bd = await goi(b, 'POST', '/api/loi-moi/bat-dau', { ma });
    const ph = await (await ThietBiGia.tao()).dangKy(tc(bd.j), { origin: 'https://gia-mao.example' });
    expect((await goi(b, 'POST', '/api/loi-moi/hoan-tat', { ma, thu_thach_id: bd.j['thu_thach_id'], phan_hoi: ph })).status).toBe(400);
  });
});

describe('đăng nhập bằng passkey', () => {
  it('đăng nhập đạt; phát lại đúng phản hồi cũ ⇒ 401', async () => {
    const b = await taoChu();
    b.cookie = null;
    const dn = await dangNhap(b);
    expect(dn.status).toBe(200);
    const lai = await goi(b, 'POST', '/api/dang-nhap/hoan-tat', { thu_thach_id: dn.id, phan_hoi: dn.phanHoi });
    expect(lai.status).toBe(401);
  });

  it('sai origin, sai rpId, thiếu UV ⇒ 401', async () => {
    const b = await taoChu();
    expect((await dangNhap(b, { origin: 'https://gia-mao.example' })).status).toBe(401);
    expect((await dangNhap(b, { rpId: 'gia-mao.example' })).status).toBe(401);
    expect((await dangNhap(b, { uv: false })).status).toBe(401);
    expect(dongKiemToan().filter((d) => d.hanh_dong === 'dang_nhap.that_bai')).toHaveLength(3);
  });

  it('email Access khác email tài khoản ⇒ không dùng được phiên (L3)', async () => {
    const b = await taoChu();
    expect((await goi(b, 'GET', '/api/toi', undefined, { email: 'nguoi-khac@example.com' })).status).toBe(401);
  });

  it('bắt đầu đăng nhập không lộ tài khoản có tồn tại hay không', async () => {
    await taoChu();
    const la = await goi(new Ban('khong-co@example.com'), 'POST', '/api/dang-nhap/bat-dau', {});
    expect(la.status).toBe(200);
    expect(Object.keys(la.j).sort()).toEqual(['thu_thach_id', 'tuy_chon']);
  });

  it('yêu cầu không có Origin đúng ⇒ 403 (chống CSRF trước khi có phiên)', async () => {
    expect((await goi(new Ban('a@example.com'), 'POST', '/api/dang-nhap/bat-dau', {}, { origin: 'https://ac.example' })).status).toBe(403);
  });
});

describe('phiên', () => {
  it('không API nào trả dữ liệu khi chưa đăng nhập', async () => {
    await taoChu();
    const duong: [('GET' | 'POST'), string][] = [
      ['GET', '/api/toi'],
      ['POST', '/api/dang-xuat'],
      ['POST', '/api/xac-thuc-lai/bat-dau'],
      ['POST', '/api/xac-thuc-lai/hoan-tat'],
      ['POST', '/api/passkey/bat-dau'],
      ['POST', '/api/passkey/hoan-tat'],
      ['POST', '/api/passkey/AAAAAAAAAAAAAAAAAAAAAA/doi-ten'],
      ['POST', '/api/passkey/AAAAAAAAAAAAAAAAAAAAAA/thu-hoi'],
      ['POST', '/api/phien/AAAAAAAAAAAAAAAA/thu-hoi'],
      ['GET', '/api/tai-khoan'],
      ['POST', '/api/tai-khoan'],
      ['GET', '/api/tai-khoan/AAAAAAAAAAAAAAAA'],
      ['POST', '/api/tai-khoan/AAAAAAAAAAAAAAAA/khoa'],
      ['GET', '/api/de-nghi'],
      ['GET', '/api/kiem-toan'],
      ['GET', '/api/kiem-toan/kiem-chuoi'],
      ['POST', '/api/he-thong/hai-nguoi/tat'],
      ['GET', '/api/khong-ton-tai'],
    ];
    for (const [m, d] of duong) {
      const r = await goi(null, m, d, m === 'POST' ? {} : undefined, { email: 'chu@example.com' });
      expect(r.status, `${m} ${d}`).toBe(401);
      expect(Object.keys(r.j), `${m} ${d}`).toEqual(['loi']);
    }
  });

  it('nhàn rỗi quá 30 phút ⇒ hết phiên', async () => {
    const b = await taoChu();
    vi.setSystemTime(T0 + 29 * 60_000);
    expect((await goi(b, 'GET', '/api/toi')).status).toBe(200);
    vi.setSystemTime(T0 + 29 * 60_000 + 30 * 60_000 + 1);
    expect((await goi(b, 'GET', '/api/toi')).status).toBe(401);
  });

  it('tuyệt đối 8 giờ kể cả khi hoạt động liên tục', async () => {
    const b = await taoChu();
    for (let p = 20; p < 8 * 60; p += 20) {
      vi.setSystemTime(T0 + p * 60_000);
      expect((await goi(b, 'GET', '/api/toi')).status).toBe(200);
    }
    vi.setSystemTime(T0 + 8 * 3600_000 + 1);
    expect((await goi(b, 'GET', '/api/toi')).status).toBe(401);
  });

  it('xem và thu hồi từng phiên; đăng xuất', async () => {
    const b = await taoChu();
    const may2 = new Ban(b.email);
    may2.tb = b.tb;
    expect((await dangNhap(may2)).status).toBe(200);
    const ds = (await goi(b, 'GET', '/api/toi')).j['phien'] as { id: string; hien_tai: boolean }[];
    expect(ds).toHaveLength(2);
    const khac = can(ds.find((p) => !p.hien_tai));
    expect((await goi(b, 'POST', `/api/phien/${khac.id}/thu-hoi`, {})).status).toBe(200);
    expect((await goi(may2, 'GET', '/api/toi')).status).toBe(401);
    expect((await goi(b, 'POST', '/api/dang-xuat', {})).status).toBe(200);
    expect(b.cookie).toBeNull();
  });

  it('CSRF: thiếu/sai mã hoặc sai Origin ⇒ 403', async () => {
    const b = await taoChu();
    expect((await goi(b, 'POST', '/api/dang-xuat', {}, { khongCsrf: true })).status).toBe(403);
    expect((await goi(b, 'POST', '/api/dang-xuat', {}, { csrf: 'a'.repeat(64) })).status).toBe(403);
    expect((await goi(b, 'POST', '/api/dang-xuat', {}, { origin: 'https://ac.example' })).status).toBe(403);
    expect((await goi(b, 'GET', '/api/toi')).status).toBe(200);
  });
});

describe('xác thực lại (L6)', () => {
  it('thao tác nhạy quá 5 phút sau lần xác thực cuối ⇒ 401; xác thực lại ⇒ làm được', async () => {
    const chu = await taoChu();
    vi.setSystemTime(T0 + 6 * 60_000);
    const moi = { email: 'qt@example.com', ten: 'QT', vai_tro: 'quan_tri', ly_do: 'can quan tri' };
    expect((await goi(chu, 'POST', '/api/tai-khoan', moi)).j.loi).toBe('can-xac-thuc-lai');
    expect(await xacThucLai(chu)).toBe(200);
    expect((await goi(chu, 'POST', '/api/tai-khoan', moi)).status).toBe(201);
  });

  it('thiếu lý do bằng chữ ⇒ 400', async () => {
    const chu = await taoChu();
    expect((await goi(chu, 'POST', '/api/tai-khoan', { email: 'x@example.com', ten: 'X', vai_tro: 'giam_sat' })).j.loi).toBe('ly-do');
  });

  it('thử thách gắn hành động: sai nội dung ⇒ 401, đúng ⇒ làm, dùng lại ⇒ 401', async () => {
    const chu = await taoChu();
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    const sai = await ganHanhDong(chu, 'tai_khoan.doi_vai_tro', bt.id, { vai_tro: 'quan_tri' });
    expect((await goi(chu, 'POST', `/api/tai-khoan/${bt.id}/vai-tro`, { vai_tro: 'giam_sat', ly_do: 'ha quyen', xac_thuc: sai })).status).toBe(401);
    const dung = await ganHanhDong(chu, 'tai_khoan.doi_vai_tro', bt.id, { vai_tro: 'giam_sat' });
    expect((await goi(chu, 'POST', `/api/tai-khoan/${bt.id}/vai-tro`, { vai_tro: 'giam_sat', ly_do: 'ha quyen', xac_thuc: dung })).status).toBe(200);
    expect((await goi(chu, 'POST', `/api/tai-khoan/${bt.id}/vai-tro`, { vai_tro: 'bien_tap', ly_do: 'nang lai', xac_thuc: dung })).status).toBe(401);
    // Thử thách gắn hành động không mở được cửa sổ 5 phút chung.
    vi.setSystemTime(T0 + 10 * 60_000);
    const g = await ganHanhDong(chu, 'tai_khoan.cap_lai', bt.id, {});
    expect((await goi(chu, 'POST', '/api/xac-thuc-lai/hoan-tat', g)).status).toBe(401);
  });

  it('cấp lại: thu hồi mọi passkey + phiên cũ, liên kết mới kích hoạt lại được', async () => {
    const chu = await taoChu();
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    const g = await ganHanhDong(chu, 'tai_khoan.cap_lai', bt.id, {});
    const r = await goi(chu, 'POST', `/api/tai-khoan/${bt.id}/cap-lai`, { ly_do: 'mat dien thoai', xac_thuc: g });
    expect(r.status).toBe(200);
    expect((await goi(bt, 'GET', '/api/toi')).status).toBe(401);
    expect((await dangNhap(bt)).status).toBe(401);
    const moi = new Ban(bt.email);
    expect(await kichHoat(moi, (r.j['lien_ket'] as string).split('#')[1] ?? '')).toBe(200);
  });
});

describe('ma trận vai trò × hành động (L4 + phân cấp)', () => {
  const CAP: Record<string, number> = { chu: 4, quan_tri: 3, bien_tap: 2, giam_sat: 1 };
  // Mỗi hành động: đường + thân KHÔNG làm đổi dữ liệu khi được phép (thiếu trường ⇒ 400 sau bước kiểm quyền).
  const CA: { hd: HanhDong; m: 'GET' | 'POST'; duong: (id: string) => string; than?: Record<string, unknown>; coDich: boolean }[] = [
    { hd: 'tai_khoan.xem', m: 'GET', duong: () => '/api/tai-khoan', coDich: false },
    { hd: 'tai_khoan.xem', m: 'GET', duong: (id) => `/api/tai-khoan/${id}`, coDich: true },
    { hd: 'tai_khoan.moi', m: 'POST', duong: () => '/api/tai-khoan', than: { vai_tro: 'giam_sat' }, coDich: false },
    { hd: 'tai_khoan.sua', m: 'POST', duong: (id) => `/api/tai-khoan/${id}`, than: {}, coDich: true },
    { hd: 'tai_khoan.doi_email', m: 'POST', duong: (id) => `/api/tai-khoan/${id}`, than: { email: 'x' }, coDich: true },
    { hd: 'tai_khoan.doi_vai_tro', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/vai-tro`, than: { vai_tro: 'giam_sat' }, coDich: true },
    { hd: 'tai_khoan.cap_lai', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/cap-lai`, than: {}, coDich: true },
    { hd: 'tai_khoan.khoa', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/khoa`, than: {}, coDich: true },
    { hd: 'tai_khoan.mo_khoa', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/mo-khoa`, than: {}, coDich: true },
    { hd: 'tai_khoan.xoa', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/xoa`, than: {}, coDich: true },
    { hd: 'tai_khoan.khoi_phuc', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/khoi-phuc`, than: {}, coDich: true },
    { hd: 'tai_khoan.thu_hoi_passkey', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/passkey/AAAAAAAAAAAAAAAAAAAAAA/thu-hoi`, than: {}, coDich: true },
    { hd: 'tai_khoan.thu_hoi_phien', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/phien/AAAAAAAAAAAAAAAA/thu-hoi`, than: {}, coDich: true },
    { hd: 'kiem_toan.xem', m: 'GET', duong: () => '/api/kiem-toan', coDich: false },
    { hd: 'kiem_toan.xem', m: 'GET', duong: () => '/api/kiem-toan/kiem-chuoi', coDich: false },
    { hd: 'de_nghi.xem', m: 'GET', duong: () => '/api/de-nghi', coDich: false },
    { hd: 'he_thong.bat_hai_nguoi', m: 'POST', duong: () => '/api/he-thong/hai-nguoi/bat', than: {}, coDich: false },
    { hd: 'he_thong.tat_hai_nguoi', m: 'POST', duong: () => '/api/he-thong/hai-nguoi/tat', than: {}, coDich: false },
  ];

  it('mọi cặp (vai trò người làm × vai trò đích × hành động): 403 đúng khi và chỉ khi không được phép', async () => {
    const chu = await taoChu();
    const ban: Record<string, Ban> = { chu };
    ban['quan_tri'] = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    ban['quan_tri_2'] = await taoNguoi(chu, 'qt2@example.com', 'quan_tri');
    ban['bien_tap'] = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    ban['bien_tap_2'] = await taoNguoi(chu, 'bt2@example.com', 'bien_tap');
    ban['giam_sat'] = await taoNguoi(chu, 'gs@example.com', 'giam_sat');
    ban['giam_sat_2'] = await taoNguoi(chu, 'gs2@example.com', 'giam_sat');
    const vaiCua = (k: string) => k.replace(/_2$/, '');
    let soCap = 0;
    for (const nguoi of ['chu', 'quan_tri', 'bien_tap', 'giam_sat']) {
      const b = can(ban[nguoi]);
      for (const ca of CA) {
        const dichs = ca.coDich ? ['chu', 'quan_tri', 'quan_tri_2', 'bien_tap', 'bien_tap_2', 'giam_sat', 'giam_sat_2'] : [''];
        for (const dich of dichs) {
          vi.setSystemTime(Date.now() + 1000);
          const coVai = (MA_TRAN[ca.hd] as readonly string[]).includes(nguoi);
          const duocDich = !ca.coDich || (can(ban[dich]).id !== b.id && can(CAP[vaiCua(dich)]) < can(CAP[nguoi]));
          const r = await goi(b, ca.m, ca.duong(ca.coDich ? can(ban[dich]).id : ''), ca.than);
          const nhan = `${nguoi} → ${ca.hd} ${ca.duong('<dich>')} → ${dich || '-'}: ${String(r.status)} ${r.j.loi ?? ''}`;
          if (coVai && duocDich) expect(r.status, nhan).not.toBe(403);
          else expect(r.status, nhan).toBe(403);
          soCap++;
        }
      }
    }
    expect(soCap).toBeGreaterThan(200);
  }, 60_000);

  it('không ai cấp được vai trò Chủ hệ thống, vai trò ngang mình, hay tự đổi vai trò', async () => {
    const chu = await taoChu();
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    for (const [b, dich, vai] of [
      [chu, qt, 'chu'],
      [chu, chu, 'quan_tri'],
      [qt, bt, 'quan_tri'],
      [qt, qt, 'giam_sat'],
    ] as const) {
      expect((await goi(b, 'POST', `/api/tai-khoan/${dich.id}/vai-tro`, { vai_tro: vai, ly_do: 'thu' })).status).toBe(403);
    }
    expect((await goi(qt, 'POST', '/api/tai-khoan', { email: 'z@example.com', ten: 'Z', vai_tro: 'quan_tri', ly_do: 'thu' })).status).toBe(403);
    expect((await goi(chu, 'POST', '/api/tai-khoan', { email: 'z@example.com', ten: 'Z', vai_tro: 'chu', ly_do: 'thu' })).status).toBe(403);
  });
});

describe('giới hạn tần suất', () => {
  it('passkey: quá 10 lần / 5 phút theo email ⇒ 429, ghi kiểm toán đúng một lần', async () => {
    const kq: number[] = [];
    for (let i = 0; i < 13; i++) kq.push((await goi(new Ban('a@example.com'), 'POST', '/api/dang-nhap/bat-dau', {}, { ip: `198.51.100.${String(i)}` })).status);
    expect(kq.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(kq.slice(10).every((s) => s === 429)).toBe(true);
    expect(dongKiemToan().filter((d) => d.hanh_dong === 'tan_suat.vuot')).toHaveLength(1);
    vi.setSystemTime(T0 + 5 * 60_000);
    expect((await goi(new Ban('a@example.com'), 'POST', '/api/dang-nhap/bat-dau', {})).status).toBe(200);
  });

  it('passkey: theo IP (email khác nhau, cùng IP) ⇒ 429', async () => {
    let cuoi = 0;
    for (let i = 0; i < 11; i++) cuoi = (await goi(new Ban(`u${String(i)}@example.com`), 'POST', '/api/dang-nhap/bat-dau', {}, { ip: '192.0.2.7' })).status;
    expect(cuoi).toBe(429);
  });

  it('liên kết mời: quá 5 lần / giờ ⇒ 429', async () => {
    const kq: number[] = [];
    for (let i = 0; i < 6; i++) kq.push((await goi(new Ban('a@example.com'), 'POST', '/api/loi-moi/bat-dau', { ma: 'x' })).status);
    expect(kq).toEqual([400, 400, 400, 400, 400, 429]);
  });

  it('API đọc/ghi theo phiên dùng binding Rate Limiting ⇒ 429', async () => {
    const b = await taoChu();
    rl.doc = false;
    expect((await goi(b, 'GET', '/api/toi')).status).toBe(429);
    rl.doc = true;
    rl.ghi = false;
    expect((await goi(b, 'POST', '/api/dang-xuat', {})).status).toBe(429);
  });
});

describe('luật hai người', () => {
  it('cờ tự bật khi có hai người phát hành; thao tác làm giảm ⇒ đề nghị, người thứ ba duyệt, chờ 24 giờ', async () => {
    const chu = await taoChu(2);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
    const qt2 = await taoNguoi(chu, 'qt2@example.com', 'quan_tri', 2);

    if ((await goi(chu, 'GET', '/api/toi')).j['xac_thuc_lai_con_han'] !== true) await xacThucLai(chu);
    const dn = await goi(chu, 'POST', `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' });
    expect(dn.status).toBe(202);
    const id = dn.j['de_nghi'] as string;
    expect((await goi(qt, 'GET', '/api/toi')).status).toBe(200); // chưa làm

    // Người đề nghị và người bị tác động không duyệt được.
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'tu duyet' })).status).toBe(403);
    expect((await goi(qt, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'tu duyet' })).status).toBe(403);
    if ((await goi(qt2, 'GET', '/api/toi')).j['xac_thuc_lai_con_han'] !== true) await xacThucLai(qt2);
    // Duyệt đòi thử thách gắn đúng đề nghị này: cửa sổ 5 phút chung là không đủ (L6).
    expect((await goi(qt2, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y' })).j.loi).toBe('can-xac-thuc-hanh-dong');
    const xd = await ganHanhDong(qt2, 'de_nghi.duyet', id, {});
    expect((await goi(qt2, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y', xac_thuc: xd })).status).toBe(200);

    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, {})).j.loi).toBe('chua-du-24-gio');
    vi.setSystemTime(T0 + 24 * 3600_000 + 60_000);
    // Phiên đã hết hạn sau 24 giờ ⇒ đăng nhập lại.
    expect((await dangNhap(chu)).status).toBe(200);
    expect((await goi(qt2, 'POST', `/api/de-nghi/${id}/thuc-hien`, {})).status).toBe(401); // qt2 hết phiên
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, {})).j.loi).toBe('can-xac-thuc-hanh-dong');
    const xt = await ganHanhDong(chu, 'de_nghi.thuc_hien', id, {});
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, { xac_thuc: xt })).status).toBe(200);
    const tk = sqlite.prepare('SELECT trang_thai FROM tai_khoan WHERE id = ?').get(qt.id) as { trang_thai: string };
    expect(tk.trang_thai).toBe('khoa');
    // Cờ bền: vẫn bật dù số người phát hành giảm.
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
  }, 30_000);

  it('khi cờ bật: tự thu hồi passkey làm còn dưới 2 ⇒ đề nghị; tự thu hồi phiên ⇒ làm ngay', async () => {
    const chu = await taoChu(2);
    await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    if ((await goi(chu, 'GET', '/api/toi')).j['xac_thuc_lai_con_han'] !== true) await xacThucLai(chu);
    const pk = can(((await goi(chu, 'GET', '/api/toi')).j['passkey'] as { id: string }[])[1]).id;
    expect((await goi(chu, 'POST', `/api/passkey/${pk}/thu-hoi`, { ly_do: 'mat may' })).status).toBe(202);
    const ph = can(((await goi(chu, 'GET', '/api/toi')).j['phien'] as { id: string }[])[0]).id;
    expect((await goi(chu, 'POST', `/api/phien/${ph}/thu-hoi`, {})).status).toBe(200);
  });

  it('khi cờ chưa bật: thu hồi passkey làm ngay; không thu hồi được passkey cuối', async () => {
    const chu = await taoChu(2);
    const ds = (await goi(chu, 'GET', '/api/toi')).j['passkey'] as { id: string }[];
    expect((await goi(chu, 'POST', `/api/passkey/${can(ds[1]).id}/thu-hoi`, { ly_do: 'mat may' })).status).toBe(200);
    expect((await goi(chu, 'POST', `/api/passkey/${can(ds[0]).id}/thu-hoi`, { ly_do: 'mat may' })).j.loi).toBe('passkey-cuoi');
  });
});

describe('hồi quy theo rà độc lập QT2', () => {
  // Dựng: chu + qt (đích) + qt2 (người duyệt), cờ hai người bật, một đề nghị khoá qt đã được qt2 duyệt, đã qua 24 giờ.
  async function deNghiDaDuyet() {
    const chu = await taoChu(2);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    const qt2 = await taoNguoi(chu, 'qt2@example.com', 'quan_tri', 2);
    const id = (await goi(chu, 'POST', `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' })).j['de_nghi'] as string;
    const xd = await ganHanhDong(qt2, 'de_nghi.duyet', id, {});
    expect((await goi(qt2, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y', xac_thuc: xd })).status).toBe(200);
    vi.setSystemTime(T0 + 24 * 3600_000 + 60_000);
    expect((await dangNhap(chu)).status).toBe(200);
    expect((await dangNhap(qt2)).status).toBe(200);
    return { chu, qt, qt2, id };
  }
  const dem = (hd: string) => dongKiemToan().filter((d) => d.hanh_dong === hd).length;
  const trangThai = (id: string) => (sqlite.prepare('SELECT trang_thai FROM tai_khoan WHERE id = ?').get(id) as { trang_thai: string }).trang_thai;

  it('thực hiện hai lần song song ⇒ chỉ một lần có hiệu lực, một dòng kiểm toán', async () => {
    const { chu, id } = await deNghiDaDuyet();
    const a = await ganHanhDong(chu, 'de_nghi.thuc_hien', id, {});
    const b = await ganHanhDong(chu, 'de_nghi.thuc_hien', id, {});
    const kq = await Promise.all([a, b].map((x) => goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, { xac_thuc: x })));
    expect(kq.map((k) => k.status).sort()).toEqual([200, 409]);
    expect(dem('tai_khoan.khoa')).toBe(1);
  });

  it('huỷ chạy song song với thực hiện ⇒ đúng một bên thắng, không bao giờ cả hai', async () => {
    const { chu, qt, qt2, id } = await deNghiDaDuyet();
    const a = await ganHanhDong(chu, 'de_nghi.thuc_hien', id, {});
    const [th, h] = await Promise.all([goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, { xac_thuc: a }), goi(qt2, 'POST', `/api/de-nghi/${id}/huy`, {})]);
    expect([th.status, h.status].sort()).toEqual([200, 409]);
    expect(trangThai(qt.id)).toBe(th.status === 200 ? 'khoa' : 'hoat_dong');
    expect(dem('tai_khoan.khoa') + dem('de_nghi.huy')).toBe(1);
  });

  it('người duyệt bị khoá trong lúc chờ, hoặc quá 7 ngày ⇒ không thực hiện được', async () => {
    const { chu, qt2, id } = await deNghiDaDuyet();
    sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'khoa' WHERE id = ?").run(qt2.id);
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, {})).j.loi).toBe('nguoi-duyet-het-hieu-luc');
    sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'hoat_dong' WHERE id = ?").run(qt2.id);
    vi.setSystemTime(T0 + 7 * 24 * 3600_000 + 60_000);
    expect((await dangNhap(chu)).status).toBe(200);
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, {})).j.loi).toBe('de-nghi-het-han');
  });

  it('hai yêu cầu song song thu hồi hai passkey của người có 3 passkey ⇒ không tụt dưới 2 mà không qua đề nghị', async () => {
    const chu = await taoChu(2);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri', 3);
    const ds = (await goi(chu, 'GET', `/api/tai-khoan/${qt.id}`)).j['passkey'] as { id: string }[];
    const kq = await Promise.all([ds[0], ds[1]].map((k) => goi(chu, 'POST', `/api/tai-khoan/${qt.id}/passkey/${can(k).id}/thu-hoi`, { ly_do: 'nghi lo khoa' })));
    expect(kq.map((k) => k.status).sort()).toEqual([200, 409]);
    const con = sqlite.prepare('SELECT COUNT(*) AS c FROM passkey WHERE tai_khoan_id = ? AND thu_hoi_luc IS NULL').get(qt.id) as { c: number };
    expect(con.c).toBe(2);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM rao_chan').get()).toEqual({ c: 0 });
  });

  it('thu hồi passkey ⇒ phiên mở bằng passkey đó bị thu hồi, phiên khác còn', async () => {
    const chu = await taoChu(2);
    const khac = new Ban(chu.email);
    khac.tb = [can(chu.tb[1])];
    expect((await dangNhap(khac)).status).toBe(200);
    expect((await goi(chu, 'POST', `/api/passkey/${can(khac.tb[0]).idCred}/thu-hoi`, { ly_do: 'mat may' })).status).toBe(200);
    expect((await goi(khac, 'GET', '/api/toi')).status).toBe(401);
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(200);
  });

  it('quản trị viên không thấy tài khoản ngang/cao hơn trong danh sách', async () => {
    const chu = await taoChu();
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    await taoNguoi(chu, 'qt2@example.com', 'quan_tri');
    await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    const thay = ((await goi(qt, 'GET', '/api/tai-khoan')).j['tai_khoan'] as { email: string }[]).map((t) => t.email).sort();
    expect(thay).toEqual(['bt@example.com', 'qt@example.com']);
  });

  it('vượt trần API theo phiên ⇒ ghi kiểm toán đúng một lần mỗi phút', async () => {
    const chu = await taoChu();
    rl.doc = false;
    for (let i = 0; i < 5; i++) expect((await goi(chu, 'GET', '/api/toi')).status).toBe(429);
    expect(dem('tan_suat.vuot')).toBe(1);
  });

  it('bật lại chế độ hai người: chưa đủ hai người ⇒ 409; đủ ⇒ làm ngay; đang bật ⇒ 409', async () => {
    const chu = await taoChu(2);
    expect((await goi(chu, 'POST', '/api/he-thong/hai-nguoi/bat', { ly_do: 'tang an toan' })).j.loi).toBe('chua-du-hai-nguoi');
    await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    sqlite.exec("UPDATE co_he_thong SET gia_tri = '0' WHERE khoa = 'hai_nguoi'"); // giả lập đã tắt qua đề nghị
    expect((await goi(chu, 'POST', '/api/he-thong/hai-nguoi/bat', { ly_do: 'tang an toan' })).status).toBe(200);
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
    expect((await goi(chu, 'POST', '/api/he-thong/hai-nguoi/bat', { ly_do: 'tang an toan' })).j.loi).toBe('da-bat');
  });
});

describe('trạng thái đổi giữa lúc xét quyền và lúc ghi (rà lượt 2)', () => {
  // Chen một thay đổi NGAY TRƯỚC lô ghi kế tiếp - thời điểm xấu nhất có thể xảy ra.
  function chenTruocLo(viec: () => void): void {
    const that = env.DB.batch.bind(env.DB);
    vi.spyOn(env.DB, 'batch').mockImplementationOnce((ds) => {
      viec();
      return that(ds);
    });
  }
  const chay = (sql: string, ...ts: string[]) => () => void sqlite.prepare(sql).run(...ts);
  const soDong = () => dongKiemToan().length;

  it('giữ thân yêu cầu rồi cấp lại ⇒ thân tới sau bị từ chối, passkey kẻ chiếm không được thêm', async () => {
    const chu = await taoChu();
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    const bd = await goi(bt, 'POST', '/api/passkey/bat-dau', {});
    const la = await ThietBiGia.tao();
    const than = JSON.stringify({ thu_thach_id: bd.j['thu_thach_id'], phan_hoi: await la.dangKy(tc(bd.j), { origin: ORIGIN }), ten: 'Ke chiem', ly_do: 'giu than' });
    // Thân gửi theo luồng, chỉ thả sau khi tài khoản đã bị cấp lại.
    const { promise: cho, resolve: tha } = Promise.withResolvers<string>();
    const luong = new ReadableStream<Uint8Array>({
      async pull(c) {
        c.enqueue(new TextEncoder().encode(await cho));
        c.close();
      },
    });
    const req = new Request(`${ORIGIN}/api/passkey/hoan-tat`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', cookie: `__Host-tmy_phien=${bt.cookie ?? ''}`, 'x-tmy-csrf': bt.csrf ?? '' },
      body: luong,
      duplex: 'half',
    } as RequestInit);
    const treo = xuLyApi(req, env, { email: bt.email, dichVu: null, sub: 's', exp: 0 });
    const g = await ganHanhDong(chu, 'tai_khoan.cap_lai', bt.id, {});
    expect((await goi(chu, 'POST', `/api/tai-khoan/${bt.id}/cap-lai`, { ly_do: 'bi chiem', xac_thuc: g })).status).toBe(200);
    tha(than);
    expect((await treo).res.status).toBe(401);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM passkey WHERE id = ?').get(la.idCred)).toEqual({ c: 0 });
  });

  it('phiên bị thu hồi, người làm bị khoá/hạ vai trò, đích được nâng vai trò ngay trước lô ghi ⇒ 409, không ghi gì', async () => {
    const chu = await taoChu();
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    const ca: [string, string, string][] = [
      ['UPDATE phien SET thu_hoi_luc = ? WHERE tai_khoan_id = ?', '2026-12-17T08:00:00Z', qt.id],
      ['UPDATE tai_khoan SET trang_thai = ? WHERE id = ?', 'khoa', qt.id],
      ['UPDATE tai_khoan SET vai_tro = ? WHERE id = ?', 'giam_sat', qt.id],
      ['UPDATE tai_khoan SET vai_tro = ? WHERE id = ?', 'quan_tri', bt.id],
    ];
    for (const [sql, gt, id] of ca) {
      for (const [duong, than] of [
        [`/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'dua nhau' }],
        [`/api/tai-khoan/${bt.id}`, { ten: 'Ten moi' }],
      ] as const) {
        const truoc = soDong();
        chenTruocLo(chay(sql, gt, id));
        expect((await goi(qt, 'POST', duong, than)).j.loi, `${sql} ${duong}`).toBe('xung-dot');
        expect(soDong()).toBe(truoc);
        sqlite.exec(`UPDATE phien SET thu_hoi_luc = NULL; UPDATE tai_khoan SET trang_thai = 'hoat_dong';
          UPDATE tai_khoan SET vai_tro = 'quan_tri' WHERE id = '${qt.id}'; UPDATE tai_khoan SET vai_tro = 'bien_tap' WHERE id = '${bt.id}'`);
      }
    }
    expect((await goi(qt, 'POST', `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'binh thuong' })).status).toBe(200);
  });

  it('passkey bị thu hồi trong lúc đăng nhập ⇒ không có phiên; lời mời bị huỷ trong lúc kích hoạt ⇒ không kích hoạt', async () => {
    const chu = await taoChu();
    chu.cookie = null;
    chenTruocLo(chay('UPDATE passkey SET thu_hoi_luc = ? WHERE tai_khoan_id = ?', '2026-12-17T08:00:00Z', chu.id));
    expect((await dangNhap(chu)).status).toBe(409);
    expect(chu.cookie).toBeNull();
    sqlite.exec('UPDATE passkey SET thu_hoi_luc = NULL');
    expect((await dangNhap(chu)).status).toBe(200);
    const r = await goi(chu, 'POST', '/api/tai-khoan', { email: 'bt@example.com', ten: 'BT', vai_tro: 'bien_tap', ly_do: 'tao moi' });
    const ma = (r.j['lien_ket'] as string).split('#')[1] ?? '';
    chenTruocLo(chay('UPDATE loi_moi SET huy_luc = ? WHERE email = ?', '2026-12-17T08:00:00Z', 'bt@example.com'));
    expect(await kichHoat(new Ban('bt@example.com'), ma)).toBe(409);
    expect(sqlite.prepare("SELECT trang_thai FROM tai_khoan WHERE email = 'bt@example.com'").get()).toEqual({ trang_thai: 'cho_kich_hoat' });
  });

  it('passkey cuối: khoá kia vừa bị thu hồi ngay trước lô ghi ⇒ 409', async () => {
    const chu = await taoChu(2);
    const [a, b] = chu.tb.map((t) => t.idCred);
    chenTruocLo(chay('UPDATE passkey SET thu_hoi_luc = ? WHERE id = ?', '2026-12-17T08:00:00Z', can(b)));
    expect((await goi(chu, 'POST', `/api/passkey/${can(a)}/thu-hoi`, { ly_do: 'mat may' })).j.loi).toBe('xung-dot');
  });

  it('thân quá 16 KiB gửi theo luồng (không content-length) ⇒ 413', async () => {
    const khoi = new TextEncoder().encode('a'.repeat(4096));
    let daGui = 0;
    const luong = new ReadableStream<Uint8Array>({
      pull(c) {
        daGui++;
        c.enqueue(khoi);
      },
    });
    const req = new Request(`${ORIGIN}/api/dang-nhap/bat-dau`, { method: 'POST', headers: { origin: ORIGIN }, body: luong, duplex: 'half' } as RequestInit);
    expect((await xuLyApi(req, env, { email: 'a@example.com', dichVu: null, sub: 's', exp: 0 })).res.status).toBe(413);
    expect(daGui).toBeLessThan(10);
  });

  it('đủ hai người mà dòng cờ chưa kịp ghi ⇒ vẫn áp luật hai người; tạo trùng ⇒ 409; quá 7 ngày ⇒ không hiện', async () => {
    const chu = await taoChu(2);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    sqlite.exec('DELETE FROM co_he_thong');
    expect((await goi(chu, 'POST', `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' })).status).toBe(202);
    expect((await goi(chu, 'POST', `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' })).j.loi).toBe('de-nghi-da-co');
    expect((await goi(chu, 'GET', '/api/de-nghi')).j['de_nghi']).toHaveLength(1);
    vi.setSystemTime(T0 + 7 * 24 * 3600_000 + 60_000);
    await dangNhap(chu);
    expect((await goi(chu, 'GET', '/api/de-nghi')).j['de_nghi']).toHaveLength(0);
  });

  it('người bị đề nghị không tự huỷ được; người duyệt thấy đủ nội dung đề nghị', async () => {
    const chu = await taoChu(2);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    const qt2 = await taoNguoi(chu, 'qt2@example.com', 'quan_tri', 2);
    const id = (await goi(chu, 'POST', `/api/tai-khoan/${qt.id}`, { email: 'qt-moi@example.com', ly_do: 'doi hop thu' })).j['de_nghi'] as string;
    expect((await goi(qt, 'POST', `/api/de-nghi/${id}/huy`, {})).status).toBe(403);
    const ds = (await goi(qt2, 'GET', '/api/de-nghi')).j['de_nghi'] as Record<string, unknown>[];
    expect(ds[0]).toMatchObject({ doi_tuong_ten: 'qt <qt@example.com>', boi_ten: 'Chu He Thong <chu@example.com>', noi_dung: { email: 'qt-moi@example.com' } });
    expect((await goi(qt2, 'POST', `/api/de-nghi/${id}/huy`, {})).status).toBe(200);
  });
});

describe('nhật ký kiểm toán chuỗi băm (L7)', () => {
  it('mọi thao tác ghi dòng kiểm toán, chuỗi đúng; sửa/xoá bị chặn; giả mạo ⇒ phát hiện', async () => {
    const chu = await taoChu(2);
    await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    const r = await goi(chu, 'GET', '/api/kiem-toan/kiem-chuoi');
    expect(r.j).toMatchObject({ ok: true, hong_tai: null });
    const ds = dongKiemToan().map((d) => d.hanh_dong);
    expect(ds).toEqual(
      expect.arrayContaining(['tai_khoan.tao_chu_dau_tien', 'tai_khoan.kich_hoat', 'passkey.them', 'tai_khoan.moi', 'he_thong.bat_hai_nguoi']),
    );
    // Không có mã bí mật nào trong nhật ký.
    const tho = JSON.stringify(dongKiemToan());
    expect(tho).not.toMatch(new RegExp(chu.cookie ?? 'x'));
    expect(() => { sqlite.exec("UPDATE kiem_toan SET ly_do = 'sua' WHERE id = 1"); }).toThrow(/chi-them/);
    expect(() => { sqlite.exec('DELETE FROM kiem_toan WHERE id = 1'); }).toThrow(/chi-them/);
    sqlite.exec("DROP TRIGGER kiem_toan_khong_sua; UPDATE kiem_toan SET ly_do = 'gia' WHERE id = 2");
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: false, hong_tai: 2 });
  });

  it('cửa khẩn cấp (lệnh một lần --khan-cap): thu hồi passkey của chủ, nối chuỗi đúng', async () => {
    const chu = await taoChu(2);
    await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    const cuoi = can(dongKiemToan().at(-1));
    const { sql, ma } = taoSql({
      email: chu.email,
      ten: 'Chu',
      bay: Date.now(),
      bamTruoc: cuoi.bam,
      khanCap: true,
      tatHaiNguoi: true,
      hienCo: { id: chu.id, email: chu.email, vai_tro: 'chu' },
      soChu: 1,
    });
    sqlite.exec(`BEGIN; ${sql} COMMIT;`);
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(401);
    expect(sqlite.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").get()).toEqual({ gia_tri: '0' });
    expect(await kichHoat(new Ban(chu.email), ma)).toBe(200);
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
    expect(dongKiemToan().some((d) => d.hanh_dong === 'cua_khan_cap.cap_lai')).toBe(true);
  });
});

describe('nháp Danh bạ hệ thống (QT3)', () => {
  const MUC = { nhom: null, ten: 'Một cửa', mo_ta: 'Thủ tục', url: 'https://motcua.moh.gov.vn/', tu_khoa: ['thu tuc'], sso: false, an: false };
  interface Ban3 {
    nhom: { id: string; ten: string; phien_ban: number; thu_tu: number; xoa_luc: string | null }[];
    muc: (Omit<typeof MUC, 'nhom'> & { nhom: string | null; id: string; khoa: string; phien_ban: number; thu_tu: number; xoa_luc: string | null })[];
    nguoi_sua: { ten: string }[];
  }
  const xem = async (b: Ban) => (await goi(b, 'GET', '/api/danh-ba')).j as unknown as Ban3;
  async function themMuc(b: Ban, o: Record<string, unknown> = {}): Promise<string> {
    const r = await goi(b, 'POST', '/api/danh-ba/muc', { ...MUC, ...o });
    expect(r).toMatchObject({ status: 201 });
    return r.j['id'] as string;
  }
  async function themNhom(b: Ban, ten: string): Promise<string> {
    const r = await goi(b, 'POST', '/api/danh-ba/nhom', { ten, bieu_tuong: 'folder' });
    expect(r).toMatchObject({ status: 201 });
    return r.j['id'] as string;
  }

  it('chưa đăng nhập không đọc, không ghi được', async () => {
    expect((await goi(null, 'GET', '/api/danh-ba')).status).toBe(401);
    expect((await goi(null, 'POST', '/api/danh-ba/muc', MUC)).status).toBe(401);
  });

  it.each(['chu', 'quan_tri', 'bien_tap', 'giam_sat'])('ma trận vai trò %s × mọi đường danh bạ', async (vai) => {
    const chu = await taoChu();
    const b = vai === 'chu' ? chu : await taoNguoi(chu, `${vai}@example.com`, vai);
    expect((await goi(b, 'GET', '/api/danh-ba')).status).toBe(200);
    const sua = (MA_TRAN['danh_ba.sua'] as readonly string[]).includes(vai);
    expect(sua).toBe(vai !== 'giam_sat');
    const id = 'AAAAAAAAAAAAAAAA';
    for (const loai of ['nhom', 'muc']) {
      for (const duoi of ['', `/${id}`, `/${id}/xoa`, `/${id}/khoi-phuc`, `/${id}/vi-tri`]) {
        const than = { ...MUC, bieu_tuong: '', phien_ban: 1, vi_tri: 0 };
        const r = await goi(b, 'POST', `/api/danh-ba/${loai}${duoi}`, than);
        if (sua) expect(r.status, `${vai} ${loai}${duoi}`).toBe(duoi === '' ? 201 : 404);
        else expect(r, `${vai} ${loai}${duoi}`).toEqual({ status: 403, j: { loi: 'khong-du-quyen' } });
      }
    }
  });

  it.each([
    ['http://motcua.moh.gov.vn/', 'url-cu-phap'],
    ['https://user@motcua.moh.gov.vn/', 'url-cu-phap'],
    ['https://xn--e1afmkfd.vn/', 'url-cu-phap'],
    ['https://192.168.1.10/', 'url-noi-bo'],
    ['https://mail.noibo.local/', 'url-noi-bo'],
    [['https://a.gov.vn/?access_', 'token=abc123def456'].join(''), 'url-bi-mat'],
  ])('từ chối %s (%s), không lưu gì kể cả kiểm toán', async (url, ma) => {
    const chu = await taoChu();
    const truoc = dongKiemToan().length;
    expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, url })).toEqual({ status: 400, j: { loi: ma } });
    expect((await xem(chu)).muc).toEqual([]);
    expect(dongKiemToan()).toHaveLength(truoc);
    const id = await themMuc(chu);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, url, phien_ban: 1 })).toEqual({ status: 400, j: { loi: ma } });
    expect((await xem(chu)).muc[0]).toMatchObject({ url: MUC.url, phien_ban: 1 });
  });

  it.each([
    [{ ten: '   ' }, 'ten'],
    [{ ten: 'a\u0007b' }, 'ten'],
    [{ ten: 'x'.repeat(201) }, 'ten'],
    [{ mo_ta: 5 }, 'mo-ta'],
    [{ tu_khoa: 'abc' }, 'tu-khoa'],
    [{ tu_khoa: [''] }, 'tu-khoa'],
    [{ sso: 1 }, 'du-lieu'],
    [{ nhom: 'khong-ton-tai' }, 'nhom-khong-co'],
  ])('dữ liệu sai %j ⇒ 400 %s', async (o, ma) => {
    const chu = await taoChu();
    expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, ...o })).toEqual({ status: 400, j: { loi: ma } });
  });

  it('chữ lưu dạng NFC, từ khoá trùng gộp lại, trường lạ (giám sát, dải IP) không vào CSDL', async () => {
    const chu = await taoChu();
    await themMuc(chu, { ten: 'Một cửa'.normalize('NFD'), tu_khoa: ['a', 'a'], monitor: true, private_targets: ['10.0.0.0/8'] });
    const m = (await xem(chu)).muc[0];
    expect(m?.ten).toBe('Một cửa'.normalize('NFC'));
    expect(m?.tu_khoa).toEqual(['a']);
    expect(Object.keys(can(m)).sort()).toEqual(['an', 'id', 'khoa', 'mo_ta', 'nhom', 'phien_ban', 'sso', 'ten', 'thu_tu', 'tu_khoa', 'url', 'xoa_luc']);
  });

  it('sửa giữ khoá ổn định, tăng phiên bản; phiên bản cũ ⇒ 409 không ghi đè', async () => {
    const chu = await taoChu();
    const id = await themMuc(chu);
    const khoa = (await xem(chu)).muc[0]?.khoa;
    expect(khoa).toMatch(/^muc-[a-z0-9-]+$/);
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, ten: 'Tên A', phien_ban: 1 })).status).toBe(200);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, ten: 'Tên B', phien_ban: 1 })).toEqual({ status: 409, j: { loi: 'xung-dot' } });
    expect((await xem(chu)).muc).toMatchObject([{ ten: 'Tên A', khoa, phien_ban: 2 }]);
  });

  it('rào chắn: dòng đổi giữa lúc đọc và lúc ghi ⇒ 409, cả lô bị huỷ', async () => {
    const chu = await taoChu();
    const id = await themMuc(chu);
    const truoc = dongKiemToan().length;
    const goc = env.DB;
    const batch = goc.batch.bind(goc);
    goc.batch = ((ds: D1PreparedStatement[]) => {
      goc.batch = batch;
      sqlite.prepare("UPDATE dm_muc SET ten = 'Người khác', phien_ban = 2 WHERE id = ?").run(id);
      return batch(ds);
    });
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, ten: 'Của tôi', phien_ban: 1 })).toEqual({ status: 409, j: { loi: 'xung-dot' } });
    expect((await xem(chu)).muc[0]?.ten).toBe('Người khác');
    expect(dongKiemToan()).toHaveLength(truoc);
  });

  it('xoá mềm rồi khôi phục; nhóm còn mục không xoá được; mục của nhóm đã xoá không khôi phục được', async () => {
    const chu = await taoChu();
    const nhom = await themNhom(chu, 'Y tế');
    const id = await themMuc(chu, { nhom });
    expect(await goi(chu, 'POST', `/api/danh-ba/nhom/${nhom}/xoa`, { phien_ban: 1 })).toEqual({ status: 409, j: { loi: 'nhom-con-muc' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}/xoa`, { phien_ban: 1 })).status).toBe(200);
    expect((await xem(chu)).muc[0]?.xoa_luc).not.toBeNull();
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, phien_ban: 2 })).toEqual({ status: 409, j: { loi: 'da-xoa' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/nhom/${nhom}/xoa`, { phien_ban: 1 })).status).toBe(200);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}/khoi-phuc`, { phien_ban: 2 })).toEqual({ status: 409, j: { loi: 'nhom-da-xoa' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/nhom/${nhom}/khoi-phuc`, { phien_ban: 2 })).status).toBe(200);
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}/khoi-phuc`, { phien_ban: 2 })).status).toBe(200);
    expect((await xem(chu)).muc[0]).toMatchObject({ xoa_luc: null, nhom, phien_ban: 3 });
  });

  it('sắp thứ tự trong nhóm, không chạm nhóm khác; vị trí ngoài danh sách ⇒ 400', async () => {
    const chu = await taoChu();
    const nhom = await themNhom(chu, 'Y tế');
    const a = await themMuc(chu, { nhom, ten: 'A' });
    await themMuc(chu, { nhom, ten: 'B' });
    const c = await themMuc(chu, { nhom, ten: 'C' });
    await themMuc(chu, { ten: 'Ngoài nhóm' });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${c}/vi-tri`, { phien_ban: 1, vi_tri: 0 })).status).toBe(200);
    const ten = (await xem(chu)).muc.filter((m) => m.nhom === nhom).map((m) => m.ten);
    expect(ten).toEqual(['C', 'A', 'B']);
    expect((await xem(chu)).muc.find((m) => m.ten === 'Ngoài nhóm')?.thu_tu).toBe(0);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${a}/vi-tri`, { phien_ban: 1, vi_tri: 3 })).toEqual({ status: 400, j: { loi: 'vi-tri' } });
    const n2 = await themNhom(chu, 'Giáo dục');
    expect((await goi(chu, 'POST', `/api/danh-ba/nhom/${n2}/vi-tri`, { phien_ban: 1, vi_tri: 0 })).status).toBe(200);
    expect((await xem(chu)).nhom.map((x) => x.ten)).toEqual(['Giáo dục', 'Y tế']);
  });

  it('đổi nhóm ⇒ xếp cuối nhóm mới', async () => {
    const chu = await taoChu();
    const nhom = await themNhom(chu, 'Y tế');
    await themMuc(chu, { nhom, ten: 'A' });
    await themMuc(chu, { nhom, ten: 'B' });
    const x = await themMuc(chu, { ten: 'X' });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${x}`, { ...MUC, nhom, ten: 'X', phien_ban: 1 })).status).toBe(200);
    expect((await xem(chu)).muc.map((m) => m.ten)).toEqual(['A', 'B', 'X']);
  });

  it('mọi lượt sửa ghi người sửa + dòng kiểm toán trong chuỗi', async () => {
    const chu = await taoChu();
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    expect((await xem(chu)).nguoi_sua).toEqual([]);
    await themMuc(bt);
    expect((await xem(chu)).nguoi_sua.map((x) => x.ten)).toEqual(['bt']);
    expect(dongKiemToan().at(-1)).toMatchObject({ ai: `tk:${bt.id}`, hanh_dong: 'danh_ba.muc.them' });
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
  });
});

describe('hợp đồng openapi.yaml ⇄ bộ định tuyến', () => {
  it('mọi đường /api khai trong hợp đồng đều tới được bộ định tuyến, số đường khớp hai phía', async () => {
    const chu = await taoChu();
    const dong = readFileSync(join(import.meta.dirname, '..', 'openapi.yaml'), 'utf8').split('\n');
    const cap: ['GET' | 'POST', string][] = [];
    let duong = '';
    for (const l of dong) {
      const d = /^ {2}(\/\S+):$/.exec(l);
      if (d) duong = d[1] ?? '';
      const m = /^ {4}(get|post):/.exec(l);
      if (m && duong.startsWith('/api/')) cap.push([m[1] === 'get' ? 'GET' : 'POST', duong]);
    }
    expect(cap).toHaveLength(SO_DUONG_API);
    // Đăng xuất chạy cuối (nếu không, mọi đường sau đó chỉ trả 401 và test qua dễ dãi).
    cap.sort((a, b) => Number(a[1] === '/api/dang-xuat') - Number(b[1] === '/api/dang-xuat'));
    for (const [pt, d] of cap) {
      const that = d.replace('{so}', '1').replace('{id}', 'AAAAAAAAAAAAAAAA').replace('{pid}', 'AAAAAAAAAAAAAAAA').replace('{pk}', 'AAAAAAAAAAAAAAAAAAAAAA');
      const h = new Headers({ origin: ORIGIN, cookie: `__Host-tmy_phien=${chu.cookie ?? ''}`, 'x-tmy-csrf': chu.csrf ?? '', 'content-type': 'application/json' });
      const req = new Request(`${ORIGIN}${that}`, { method: pt, headers: h, ...(pt === 'POST' ? { body: '{}' } : {}) });
      const { ma } = await xuLyApi(req, env, { email: chu.email, dichVu: null, sub: 's', exp: 0 });
      expect(['api-404', 'chua-dang-nhap', 'csrf'], `${pt} ${d}: ${ma}`).not.toContain(ma);
    }
  });
});

describe('phát hành Danh bạ (QT3 PR3b)', () => {
  const MUC = { nhom: null, ten: 'Một cửa', mo_ta: 'Thủ tục', url: 'https://motcua.moh.gov.vn/', tu_khoa: ['thu tuc'], sso: false, an: false };
  let r2: R2Gia;
  let envKy: EnvKy;
  let congKhai: CryptoKey;

  const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  beforeEach(async () => {
    r2 = new R2Gia();
    const cap = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']));
    congKhai = cap.publicKey;
    const khac = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']));
    envKy = {
      DB: env.DB,
      KHO: r2.la(),
      KHOA_KY: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', cap.privateKey))),
      // Khoá đang dùng + một khoá dự phòng (giả).
      KHOA_CONG_KHAI: `${b64url(new Uint8Array(await crypto.subtle.exportKey('raw', cap.publicKey)))},${b64url(new Uint8Array(await crypto.subtle.exportKey('raw', khac.publicKey)))}`,
    };
    env.KY = { fetch: (u: string | Request, init?: RequestInit) => kyWorker.fetch(new Request(u, init), envKy) } as unknown as Fetcher;
  });

  // Mỗi thao tác gắn passkey tốn 2 lượt trần passkey (10 / 5 phút): nhích đồng hồ để test không vấp trần đó.
  const nhich = () => vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1000);
  const xemTruoc = async (b: Ban) => (await goi(b, 'GET', '/api/danh-ba/xem-truoc')).j as J & { bam: string; khac_biet: { them: string[]; sua: string[]; xoa: string[]; doi_mien: unknown[] }; toi_da_sua: boolean; dong_bang: boolean; hai_nguoi: boolean };
  async function phat(b: Ban, bam?: string, hong = false) {
    nhich();
    const xt = await xemTruoc(b);
    const bm = bam ?? xt.bam;
    const so = (xt['hien_hanh_so'] ?? null) as number | null;
    return goi(b, 'POST', '/api/danh-ba/phat-hanh', { bam: bm, hien_hanh_so: so, ban_truoc_hong: hong, ly_do: 'phat hanh thu', xac_thuc: await ganHanhDong(b, 'danh_ba.phat_hanh', 'nhap', { bam: bm, ban_truoc_hong: hong ? '1' : '0', hien_hanh_so: String(so ?? '') }) });
  }
  async function khoiPhuc(b: Ban, soGoc: number) {
    nhich();
    return goi(b, 'POST', '/api/danh-ba/khoi-phuc', { so_goc: soGoc, ly_do: 'khoi phuc thu', xac_thuc: await ganHanhDong(b, 'danh_ba.khoi_phuc', `ban:${String(soGoc)}`, {}) });
  }
  async function themMuc(b: Ban, o: Record<string, unknown> = {}) {
    const r = await goi(b, 'POST', '/api/danh-ba/muc', { ...MUC, ...o });
    expect(r.status).toBe(201);
    return r.j['id'] as string;
  }
  const banDangPhuc = async () => {
    const o = r2.kho.get(DUONG_BAN);
    return o ? docSoDaKy(o.bin.slice(), [congKhai]) : null;
  };
  const dongBanPhat = () => sqlite.prepare('SELECT so, loai, trang_thai, phat_boi, duyet_boi, tu_duyet, so_goc FROM ban_phat ORDER BY so').all() as { so: number; trang_thai: string; duyet_boi: string | null; tu_duyet: number; so_goc: number | null }[];
  async function haiNguoi(): Promise<{ chu: Ban; qt: Ban }> {
    const chu = await taoChu(2);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri', 2);
    nhich();
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
    return { chu, qt };
  }

  it('một người: xem trước → phát hành → tệp trên R2 kiểm được chữ ký, số tăng dần; mục ẩn không vào bản phát', async () => {
    const chu = await taoChu(2);
    await themMuc(chu);
    await themMuc(chu, { ten: 'Mục ẩn', an: true });
    const xt = await xemTruoc(chu);
    expect(xt.khac_biet.them).toHaveLength(1);
    const r = await phat(chu, xt.bam);
    expect(r).toMatchObject({ status: 200, j: { so: 1 } });
    expect(await banDangPhuc()).toBe(1);
    expect(r2.kho.get(DUONG_BAN)?.cache).toBe('public, max-age=60, must-revalidate');
    expect(r2.kho.get(duongLichSu(1))?.cache).toContain('immutable');
    const json = JSON.parse(new TextDecoder().decode(r2.kho.get(DUONG_BAN)?.bin.subarray(64))) as { muc: { ten: string }[] };
    expect(json.muc.map((m) => m.ten)).toEqual(['Một cửa']);
    expect(dongBanPhat()).toMatchObject([{ so: 1, trang_thai: 'da_phat', tu_duyet: 1, duyet_boi: null }]);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM dm_nguoi_sua').get()).toEqual({ c: 0 });
    expect((await xemTruoc(chu)).khac_biet).toMatchObject({ them: [], sua: [], xoa: [] });
    expect((await phat(chu)).j['so']).toBe(2);
    const hanh = dongKiemToan().map((d) => d.hanh_dong);
    expect(hanh.filter((h) => h === 'danh_ba.phat_hanh')).toHaveLength(2);
    expect(hanh.filter((h) => h === 'danh_ba.ky.da_phat')).toHaveLength(2);
    expect((await kiemChuoi(dongKiemToan())).ok).toBe(true);
  });

  it('nháp đổi sau khi xem ⇒ 409; thử thách gắn băm khác ⇒ 401; chưa đủ 2 passkey ⇒ 403; chưa có Worker ký ⇒ 503', async () => {
    const chu = await taoChu(1);
    await themMuc(chu);
    expect((await phat(chu)).j['loi']).toBe('can-hai-passkey');
    expect(await xacThucLai(chu)).toBe(200);
    expect(await themPasskey(chu)).toBe(200);
    const xt = await xemTruoc(chu);
    await themMuc(chu, { ten: 'Thêm sau khi xem' });
    expect(await phat(chu, xt.bam)).toMatchObject({ status: 409, j: { loi: 'nhap-da-doi' } });
    nhich();
    const moi = (await xemTruoc(chu)).bam;
    const r = await goi(chu, 'POST', '/api/danh-ba/phat-hanh', { bam: moi, hien_hanh_so: null, ban_truoc_hong: false, ly_do: 'phat hanh thu', xac_thuc: await ganHanhDong(chu, 'danh_ba.phat_hanh', 'nhap', { bam: xt.bam, ban_truoc_hong: '0', hien_hanh_so: '' }) });
    expect(r.status).toBe(401);
    delete env.KY;
    expect((await phat(chu)).status).toBe(503);
    expect(r2.kho.size).toBe(0);
  });

  it.each(['bien_tap', 'giam_sat'])('vai trò %s: xem được, không phát hành/khôi phục/đóng băng được', async (vai) => {
    const chu = await taoChu(2);
    const b = await taoNguoi(chu, `${vai}@example.com`, vai, 2);
    expect((await goi(b, 'GET', '/api/danh-ba/xem-truoc')).status).toBe(200);
    expect((await goi(b, 'GET', '/api/danh-ba/ban-phat')).status).toBe(200);
    for (const d of ['/api/danh-ba/phat-hanh', '/api/danh-ba/khoi-phuc', '/api/danh-ba/ban-phat/1/hong', '/api/danh-ba/dong-bang', '/api/he-thong/dong-bang/go', '/api/danh-ba/yeu-cau/AAAAAAAAAAAAAAAA/duyet', '/api/danh-ba/yeu-cau/AAAAAAAAAAAAAAAA/huy']) {
      expect((await goi(b, 'POST', d, { ly_do: 'thu quyen', bam: '0'.repeat(64), so_goc: 1 })).status, d).toBe(403);
    }
  });

  it('hai người: người đã sửa nháp không tự phát được; người kia phát được, ghi người duyệt', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await xemTruoc(chu)).toi_da_sua).toBe(true);
    expect(await phat(chu)).toMatchObject({ status: 403, j: { loi: 'tu-sua-tu-phat' } });
    const r = await phat(qt);
    expect(r).toMatchObject({ status: 200, j: { so: 1 } });
    expect(dongBanPhat()).toMatchObject([{ so: 1, tu_duyet: 0, duyet_boi: qt.id }]);
    // Sau bản phát, dấu "đã sửa" được xoá: chu (không sửa gì thêm) phát được.
    expect((await phat(chu)).status).toBe(200);
  });

  it('nháp nhập bằng lệnh: khi có hai người, tài khoản chủ không tự phát bản đầu; người khác phát xong thì cờ tắt', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(qt);
    sqlite.exec('DELETE FROM dm_nguoi_sua');
    sqlite.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('nhap_chua_duyet', '1', '2026-12-17T00:00:00Z')").run();
    expect((await xemTruoc(chu))['con_nguoi_phat_duoc']).toBe(true);
    sqlite.prepare("INSERT INTO dm_nguoi_sua (tai_khoan_id, sua_luc) VALUES (?, 'x')").run(qt.id);
    expect((await xemTruoc(chu))['con_nguoi_phat_duoc']).toBe(false);
    sqlite.exec('DELETE FROM dm_nguoi_sua');
    expect(await phat(chu)).toMatchObject({ status: 403, j: { loi: 'nhap-can-nguoi-khac' } });
    expect((await phat(qt)).status).toBe(200);
    expect(sqlite.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'nhap_chua_duyet'").get()).toEqual({ gia_tri: '0' });
    expect((await phat(chu)).status).toBe(200);
  });

  it('đóng băng: thu hồi mọi phiên, chặn phát hành; vẫn khôi phục đúng bản liền trước một mình; gỡ cần người khác duyệt, không chờ 24 giờ', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).j['so']).toBe(1);
    await themMuc(chu, { ten: 'Mục thứ hai' });
    expect((await phat(qt)).j['so']).toBe(2);
    nhich();
    const db = await goi(qt, 'POST', '/api/danh-ba/dong-bang', { ly_do: 'nghi bi chiem', xac_thuc: await ganHanhDong(qt, 'danh_ba.dong_bang', 'he-thong', {}) });
    expect(db.status).toBe(200);
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(401);
    expect((await goi(qt, 'GET', '/api/toi')).status).toBe(401);
    nhich();
    expect((await dangNhap(chu)).status).toBe(200);
    expect((await dangNhap(qt)).status).toBe(200);
    expect((await xemTruoc(chu)).dong_bang).toBe(true);
    expect(await phat(chu)).toMatchObject({ status: 409, j: { loi: 'dong-bang' } });
    // Bản liền trước (#1) do qt duyệt ⇒ chu khôi phục một mình, kể cả khi đóng băng; nội dung = bản #1, số MỚI.
    const kp = await khoiPhuc(chu, 1);
    expect(kp).toMatchObject({ status: 200, j: { so: 3 } });
    const bin = (k: string) => new TextDecoder().decode(r2.kho.get(k)?.bin.subarray(64));
    const muc = (k: string) => (JSON.parse(bin(k)) as { muc: unknown }).muc;
    expect(muc(DUONG_BAN)).toEqual(muc(duongLichSu(1)));
    // Gỡ đóng băng: đề nghị, chính mình không duyệt được, người khác duyệt ⇒ thực hiện ngay.
    nhich();
    expect(await xacThucLai(chu)).toBe(200);
    const dn = await goi(chu, 'POST', '/api/he-thong/dong-bang/go', { ly_do: 'da kiem tra' });
    expect(dn.status).toBe(202);
    const id = dn.j['de_nghi'] as string;
    nhich();
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'tu duyet', xac_thuc: await ganHanhDong(chu, 'de_nghi.duyet', id, {}) })).status).toBe(403);
    nhich();
    expect((await goi(qt, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y go', xac_thuc: await ganHanhDong(qt, 'de_nghi.duyet', id, {}) })).status).toBe(200);
    nhich();
    expect((await goi(chu, 'POST', `/api/de-nghi/${id}/thuc-hien`, { xac_thuc: await ganHanhDong(chu, 'de_nghi.thuc_hien', id, {}) })).status).toBe(200);
    expect((await xemTruoc(chu)).dong_bang).toBe(false);
  });

  it('một người không gỡ được đóng băng (không ai duyệt ⇒ runbook)', async () => {
    const chu = await taoChu(2);
    nhich();
    expect((await goi(chu, 'POST', '/api/danh-ba/dong-bang', { ly_do: 'thu dong bang', xac_thuc: await ganHanhDong(chu, 'danh_ba.dong_bang', 'he-thong', {}) })).status).toBe(200);
    nhich();
    expect((await dangNhap(chu)).status).toBe(200);
    expect(await xacThucLai(chu)).toBe(200);
    expect((await goi(chu, 'POST', '/api/he-thong/dong-bang/go', { ly_do: 'tu go' })).status).toBe(202);
    expect((await xemTruoc(chu)).dong_bang).toBe(true);
  });

  it('hai người: khôi phục bản xa hơn cần người thứ hai; tự duyệt ⇒ 403; người khác duyệt ⇒ ký ngay', async () => {
    const { chu, qt } = await haiNguoi();
    for (const ten of ['A', 'B', 'C']) {
      await themMuc(chu, { ten });
      expect((await phat(qt)).status).toBe(200);
    }
    const kp = await khoiPhuc(qt, 1);
    expect(kp).toMatchObject({ status: 202, j: { cho_duyet: true } });
    const id = kp.j['yeu_cau'] as string;
    nhich();
    expect((await goi(qt, 'POST', `/api/danh-ba/yeu-cau/${id}/duyet`, { ly_do: 'tu duyet', xac_thuc: await ganHanhDong(qt, 'danh_ba.duyet', id, {}) })).j['loi']).toBe('tu-duyet');
    expect((await goi(chu, 'GET', '/api/danh-ba/ban-phat')).j['cho_duyet']).toHaveLength(1);
    nhich();
    const d = await goi(chu, 'POST', `/api/danh-ba/yeu-cau/${id}/duyet`, { ly_do: 'dong y', xac_thuc: await ganHanhDong(chu, 'danh_ba.duyet', id, {}) });
    expect(d).toMatchObject({ status: 200, j: { so: 4 } });
    expect(dongBanPhat().at(-1)).toMatchObject({ so: 4, so_goc: 1, duyet_boi: chu.id });
    // Đã dùng ⇒ duyệt lại bị từ chối.
    nhich();
    expect((await goi(chu, 'POST', `/api/danh-ba/yeu-cau/${id}/duyet`, { ly_do: 'lan hai', xac_thuc: await ganHanhDong(chu, 'danh_ba.duyet', id, {}) })).status).toBe(409);
    // Bản đang phục vụ không "khôi phục" được.
    expect((await khoiPhuc(chu, 4)).j['loi']).toBe('dang-phuc-vu');
  });

  it('trần toàn hệ: phát hành 6/giờ, 30/ngày; khôi phục bộ đếm riêng 12/giờ; vượt ghi kiểm toán một lần', async () => {
    const chu = await taoChu(2);
    await themMuc(chu);
    expect((await phat(chu)).status).toBe(200);
    let dem = 0;
    const them = (loai: string, soLuong: number, truocMs: number) => {
      for (let i = 0; i < soLuong; i++) {
        const luc = new Date(Date.now() + 10 * 60 * 1000 - truocMs).toISOString();
        sqlite
          .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, so_goc, phat_boi, tu_duyet, ly_do, tao_luc, san_luc, trang_thai) VALUES (?, ?, 'x', ?, ?, 1, 'gia', ?, ?, 'huy')")
          .run(`gia${String(++dem)}`, loai, loai === 'khoi_phuc' ? 1 : null, chu.id, luc, luc);
      }
    };
    them('phat_hanh', 5, 20 * 60 * 1000);
    expect(await phat(chu)).toMatchObject({ status: 429, j: { loi: 'qua-tran' } });
    expect(await phat(chu)).toMatchObject({ status: 429 });
    expect(dongKiemToan().filter((d) => d.hanh_dong === 'tan_suat.vuot')).toHaveLength(1);
    // Khôi phục vẫn làm được (bộ đếm riêng): bản #1 là bản đang phục vụ ⇒ cần một bản khác trước.
    sqlite.exec("UPDATE yeu_cau_phat SET san_luc = '2026-01-01T00:00:00Z' WHERE id LIKE 'gia%'");
    expect((await phat(chu)).status).toBe(200);
    them('phat_hanh', 6, 20 * 60 * 1000);
    expect((await khoiPhuc(chu, 1)).status).toBe(200);
    them('khoi_phuc', 12, 20 * 60 * 1000);
    expect(await khoiPhuc(chu, 2)).toMatchObject({ status: 429 });
    // 30 / ngày: 29 lượt rải trong 23 giờ trước + lượt thật đã có ⇒ lượt kế bị chặn dù giờ gần nhất còn trống.
    sqlite.exec("UPDATE yeu_cau_phat SET san_luc = '2026-01-01T00:00:00Z'");
    them('phat_hanh', 30, 5 * 60 * 60 * 1000);
    expect(await phat(chu)).toMatchObject({ status: 429 });
  });

  it('chuỗi chữ có ký tự định hướng/độ rộng 0 không vào được nháp', async () => {
    const chu = await taoChu(2);
    const kt = (...ma: number[]) => String.fromCharCode(...ma);
    for (const ten of [`Cổng${kt(0x202e)}tỉnh`, `Cổng${kt(0x200b)}tỉnh`, `Cổng${kt(0xfeff)}tỉnh`, `Cổng${kt(0x2066)}tỉnh`]) {
      expect((await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, ten })).status, JSON.stringify(ten)).toBe(400);
    }
  });

  // ----- Hồi quy rà độc lập PR3b (17/12/2026) -----
  async function dongBang(b: Ban) {
    nhich();
    return goi(b, 'POST', '/api/danh-ba/dong-bang', { ly_do: 'nghi bi chiem', xac_thuc: await ganHanhDong(b, 'danh_ba.dong_bang', 'he-thong', {}) });
  }
  async function vaoLai(...ds: Ban[]) {
    nhich();
    for (const b of ds) expect((await dangNhap(b)).status).toBe(200);
  }

  it('A: bản xấu vừa rút không đưa lại một mình được (đang phục vụ là bản khôi phục ⇒ luôn cần người thứ hai)', async () => {
    const { chu, qt } = await haiNguoi();
    const c = await taoNguoi(chu, 'c@example.com', 'quan_tri', 2);
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(c, { ten: 'Nội dung xấu' });
    expect((await phat(qt)).j['so']).toBe(2);
    expect((await dongBang(chu)).status).toBe(200);
    await vaoLai(chu, c);
    expect((await khoiPhuc(chu, 1)).j['so']).toBe(3);
    expect((await khoiPhuc(c, 2)).status).toBe(202);
    expect(await banDangPhuc()).toBe(3);
  });

  it('B: sau khôi phục, người đã sửa bản bị rút mang lại dấu "đã sửa", không tự phát lại được', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(qt);
    expect((await phat(chu)).status).toBe(200);
    await themMuc(chu, { ten: 'Sẽ bị rút' });
    expect((await phat(qt)).status).toBe(200);
    expect((await khoiPhuc(qt, 1)).j['so']).toBe(3);
    expect((await phat(chu)).j['loi']).toBe('tu-sua-tu-phat');
    expect((await phat(qt)).status).toBe(200);
  });

  it('C: đề nghị gỡ của lần đóng băng trước không dùng được cho lần sau', async () => {
    const { chu, qt } = await haiNguoi();
    expect((await dongBang(chu)).status).toBe(200);
    await vaoLai(chu, qt);
    const deNghiGo = async (b: Ban, nguoiDuyet: Ban) => {
      nhich();
      expect(await xacThucLai(b)).toBe(200);
      const id = (await goi(b, 'POST', '/api/he-thong/dong-bang/go', { ly_do: 'go dong bang' })).j['de_nghi'] as string;
      nhich();
      expect((await goi(nguoiDuyet, 'POST', `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y', xac_thuc: await ganHanhDong(nguoiDuyet, 'de_nghi.duyet', id, {}) })).status).toBe(200);
      return id;
    };
    const thucHien = async (b: Ban, id: string) => {
      nhich();
      return (await goi(b, 'POST', `/api/de-nghi/${id}/thuc-hien`, { xac_thuc: await ganHanhDong(b, 'de_nghi.thuc_hien', id, {}) })).status;
    };
    const cuaChu = await deNghiGo(chu, qt);
    const cuaQt = await deNghiGo(qt, chu);
    expect(await thucHien(chu, cuaChu)).toBe(200);
    expect((await dongBang(chu)).status).toBe(200);
    await vaoLai(chu, qt);
    expect(await thucHien(qt, cuaQt)).toBe(409);
    // Kể cả khi trạng thái đề nghị cũ còn sót: mốc đóng băng không khớp ⇒ rào chắn chặn.
    sqlite.prepare("UPDATE de_nghi SET trang_thai = 'da_duyet' WHERE id = ?").run(cuaQt);
    expect(await thucHien(qt, cuaQt)).toBe(409);
    expect((await xemTruoc(chu)).dong_bang).toBe(true);
  });

  it('D: R2 đã ghi nhưng đứt kết nối ⇒ ghi đúng da_phat; không đọc lại được ⇒ giữ giu_cho, lượt sau đối soát', async () => {
    const chu = await taoChu(2);
    await themMuc(chu);
    const put = r2.put.bind(r2);
    r2.put = async (k, g, t) => {
      const kq = await put(k, g, t);
      if (k === DUONG_BAN) throw new Error('dut ket noi');
      return kq;
    };
    expect((await phat(chu)).j['so']).toBe(1);
    expect(dongBanPhat()).toMatchObject([{ so: 1, trang_thai: 'da_phat' }]);
    const get = r2.get.bind(r2);
    r2.put = async (k, g, t) => {
      await put(k, g, t);
      if (k !== DUONG_BAN) return { etag: 'x' };
      r2.get = () => Promise.reject(new Error('r2 loi'));
      throw new Error('dut ket noi');
    };
    expect((await phat(chu)).j['loi']).toBe('r2-khong-ro');
    expect(dongBanPhat().at(-1)).toMatchObject({ so: 2, trang_thai: 'giu_cho' });
    r2.get = get;
    r2.put = put;
    expect((await phat(chu)).j['so']).toBe(3);
    expect(dongBanPhat().map((d) => d.trang_thai)).toEqual(['da_phat', 'da_phat', 'da_phat']);
    expect(dongKiemToan().some((d) => d.hanh_dong === 'danh_ba.ky.doi_soat')).toBe(true);
    expect((await kiemChuoi(dongKiemToan())).ok).toBe(true);
  });

  it('E: đóng băng trong lúc Worker ký đang làm ⇒ bản mới không lên', async () => {
    const chu = await taoChu(2);
    await themMuc(chu);
    r2.truocKhiGhi = (k) => {
      if (k === DUONG_BAN) return;
      sqlite.exec("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('dong_bang', '1', '2026-12-17T00:00:00Z')");
    };
    expect(await phat(chu)).toMatchObject({ status: 409, j: { loi: 'dieu-kien-da-doi' } });
    expect(r2.kho.has(DUONG_BAN)).toBe(false);
    expect(dongBanPhat()).toMatchObject([{ trang_thai: 'huy' }]);
  });

  it('G, H: xem trước liệt kê mục ẩn; xem được nội dung + khác biệt của bản cũ trước khi duyệt', async () => {
    const chu = await taoChu(2);
    await themMuc(chu);
    await themMuc(chu, { ten: 'Đang ẩn', an: true });
    expect((await xemTruoc(chu))['muc_an']).toMatchObject([{ ten: 'Đang ẩn' }]);
    expect((await phat(chu)).status).toBe(200);
    await themMuc(chu, { ten: 'Thêm' });
    expect((await phat(chu)).status).toBe(200);
    const x = await goi(chu, 'GET', '/api/danh-ba/ban-phat/1');
    expect(x).toMatchObject({ status: 200, j: { so: 1, hien_hanh_so: 2, loi: [], khac_biet: { them: [] } } });
    expect((x.j['khac_biet'] as { xoa: string[] }).xoa).toHaveLength(1);
    expect((await goi(chu, 'GET', '/api/danh-ba/ban-phat/9')).status).toBe(404);
  });

  it('K: lượt phát chết sau khi ghi R2 ⇒ khi đóng băng vẫn rút được bản đang phục vụ về bản trước', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Xấu' });
    expect((await phat(qt)).j['so']).toBe(2);
    sqlite.exec("UPDATE ban_phat SET trang_thai = 'giu_cho' WHERE so = 2; UPDATE yeu_cau_phat SET trang_thai = 'dang_ky' WHERE id = (SELECT yeu_cau_id FROM ban_phat WHERE so = 2)");
    expect((await dongBang(chu)).status).toBe(200);
    await vaoLai(chu);
    expect((await khoiPhuc(chu, 1)).j['so']).toBe(3);
    expect(await banDangPhuc()).toBe(3);
  });

  it('L: bản hỏng đã được thay bằng bản phát mới không đưa lại một mình được; đánh dấu được cả sau khi phát', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Xấu' });
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Sửa' });
    expect((await phat(qt, undefined, true)).j['so']).toBe(3);
    expect((await khoiPhuc(chu, 2)).status).toBe(202);
    await themMuc(chu, { ten: 'Sửa nữa' });
    expect((await phat(qt)).j['so']).toBe(4);
    nhich();
    const danhDau = (xt?: unknown) => goi(qt, 'POST', '/api/danh-ba/ban-phat/3/hong', { ly_do: 'con loi', xac_thuc: xt });
    expect(await xacThucLai(qt)).toBe(200);
    expect((await danhDau()).status).toBe(401);
    expect((await danhDau(await ganHanhDong(qt, 'danh_ba.ban_hong', 'ban:2', {}))).status).toBe(401);
    nhich();
    expect((await danhDau(await ganHanhDong(qt, 'danh_ba.ban_hong', 'ban:3', {}))).status).toBe(200);
    expect((await danhDau()).status).toBe(409);
    expect((await khoiPhuc(chu, 3)).status).toBe(202);
    expect((await goi(qt, 'POST', '/api/danh-ba/phat-hanh', { bam: '0'.repeat(64), ly_do: 'thieu co' })).j['loi']).toBe('ban-truoc-hong');
  });

  it('Q: sổ còn giu_cho ⇒ dấu hỏng vẫn rơi đúng bản đang phục vụ; bản hiện hành đổi sau khi xem ⇒ 409', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Xấu' });
    expect((await phat(qt)).status).toBe(200);
    sqlite.exec("UPDATE ban_phat SET trang_thai = 'giu_cho' WHERE so = 2");
    await themMuc(chu, { ten: 'Sửa' });
    expect((await phat(qt, undefined, true)).j['so']).toBe(3);
    expect(sqlite.prepare('SELECT so FROM ban_phat WHERE hong = 1').all()).toEqual([{ so: 2 }]);
    nhich();
    const bam = (await xemTruoc(qt)).bam;
    const xac_thuc = await ganHanhDong(qt, 'danh_ba.phat_hanh', 'nhap', { bam, ban_truoc_hong: '1', hien_hanh_so: '2' });
    expect((await goi(qt, 'POST', '/api/danh-ba/phat-hanh', { bam, hien_hanh_so: 2, ban_truoc_hong: true, ly_do: 'xem tu truoc', xac_thuc })).j['loi']).toBe('ban-hien-hanh-da-doi');
  });

  it('U: rút bản bằng tay trên R2 (tệp bị xoá hoặc thay bằng bản cũ) ⇒ vẫn phát hành được, số không lùi', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'B' });
    expect((await phat(qt)).j['so']).toBe(2);
    r2.datTho(DUONG_BAN, can(r2.kho.get(duongLichSu(1))).bin);
    expect((await phat(qt)).j['so']).toBe(3);
    r2.kho.delete(DUONG_BAN);
    expect((await phat(qt, undefined, true)).j['loi']).toBe('ban-truoc-hong');
    expect((await phat(qt)).j['so']).toBe(4);
    expect(await banDangPhuc()).toBe(4);
  });

  it('bản khác lên đúng lúc người bấm đang xác thực passkey ⇒ 409, không ghi yêu cầu', async () => {
    const chu = await taoChu(2);
    await themMuc(chu);
    expect((await phat(chu)).status).toBe(200);
    nhich();
    const bam = (await xemTruoc(chu)).bam;
    const xac_thuc = await ganHanhDong(chu, 'danh_ba.phat_hanh', 'nhap', { bam, ban_truoc_hong: '0', hien_hanh_so: '1' });
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = (ds) => {
      sqlite.exec("INSERT OR IGNORE INTO ban_phat (so, loai, bam, trang_thai, phat_boi, ly_do, phat_luc) SELECT 2, 'phat_hanh', 'x', 'da_phat', phat_boi, 'chen', phat_luc FROM ban_phat WHERE so = 1");
      return batch(ds);
    };
    const r = await goi(chu, 'POST', '/api/danh-ba/phat-hanh', { bam, hien_hanh_so: 1, ban_truoc_hong: false, ly_do: 'chen giua', xac_thuc });
    env.DB.batch = batch;
    expect(r.status).toBe(409);
    expect((sqlite.prepare('SELECT COUNT(*) AS c FROM yeu_cau_phat').get() as { c: number }).c).toBe(1);
  });

  it('S: nội dung từng bị đánh dấu hỏng, phát lại với số khác ⇒ vẫn không khôi phục một mình được', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Xấu' });
    expect((await phat(qt)).status).toBe(200);
    expect((await khoiPhuc(chu, 1)).j['so']).toBe(3);
    expect((await phat(qt)).j['so']).toBe(4);
    await themMuc(chu, { ten: 'Sửa' });
    expect((await phat(qt)).j['so']).toBe(5);
    expect((await khoiPhuc(chu, 4)).status).toBe(202);
  });

  it('M: lượt phát kết thúc trễ sau khi đã bị rút ⇒ không xoá dấu người sửa vừa nạp lại', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Xấu' });
    const put = r2.put.bind(r2);
    let rut: { status: number; j: J } | null = null;
    r2.put = async (k, g, t) => {
      const kq = await put(k, g, t);
      if (k === DUONG_BAN) {
        r2.put = put;
        rut = await khoiPhuc(chu, 1);
      }
      return kq;
    };
    expect((await phat(qt)).j['so']).toBe(2);
    expect(rut).toMatchObject({ status: 200, j: { so: 3 } });
    expect((await phat(chu)).j['loi']).toBe('tu-sua-tu-phat');
  });

  it('N, O: xem trước báo nháp trùng bản đã rút và báo khi không còn ai phát được', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'B' });
    expect((await phat(qt)).status).toBe(200);
    expect((await khoiPhuc(chu, 1)).status).toBe(200);
    expect(await xemTruoc(chu)).toMatchObject({ trung_ban_hong: 2, con_nguoi_phat_duoc: true });
    await themMuc(qt, { ten: 'C' });
    expect(await xemTruoc(chu)).toMatchObject({ trung_ban_hong: null, con_nguoi_phat_duoc: false });
    expect((await goi(chu, 'GET', '/api/danh-ba/ban-phat/2')).j).toMatchObject({ trang_thai: 'da_phat', hong: true });
  });

  it('I: huỷ yêu cầu khôi phục đòi xác thực lại', async () => {
    const { chu, qt } = await haiNguoi();
    for (const ten of ['A', 'B', 'C']) {
      await themMuc(chu, { ten });
      expect((await phat(qt)).status).toBe(200);
    }
    const id = (await khoiPhuc(qt, 1)).j['yeu_cau'] as string;
    nhich();
    const huy = () => goi(chu, 'POST', `/api/danh-ba/yeu-cau/${id}/huy`, { ly_do: 'khong can nua' });
    expect((await huy()).status).toBe(401);
    expect(await xacThucLai(chu)).toBe(200);
    expect((await huy()).status).toBe(200);
  });

  describe('Worker ký không tin bên gọi', () => {
    const goiKy = async (id: unknown) => {
      const res = await kyWorker.fetch(new Request('https://ky.noi-bo/phat', { method: 'POST', body: JSON.stringify({ yeu_cau_id: id }) }), envKy);
      return { status: res.status, j: await res.json<J>() };
    };
    async function yeuCau(chu: Ban, o: { bam?: string; sanMs?: number; tuDuyet?: number; khongVet?: boolean } = {}): Promise<string> {
      const id = `yc${String(Math.random()).slice(2, 16)}`.padEnd(16, '0').slice(0, 16);
      const san = new Date(Date.now() - (o.sanMs ?? 0)).toISOString();
      const bam = o.bam ?? (await bamNoiDung((await docNhap(env.DB)).nd));
      sqlite
        .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, phat_boi, tu_duyet, ly_do, tao_luc, san_luc, trang_thai) VALUES (?, 'phat_hanh', ?, ?, ?, 'thu', ?, ?, 'san_sang')")
        .run(id, bam, chu.id, o.tuDuyet ?? 1, san, san);
      if (!o.khongVet) await ghiLo(env.DB, [], { luc: san, ai: `tk:${chu.id}`, hanh_dong: 'danh_ba.phat_hanh', doi_tuong: `yeu_cau:${id}`, ly_do: 'thu', truoc: null, sau: JSON.stringify({ bam }) });
      return id;
    }
    const trangThai = (id: string) => (sqlite.prepare('SELECT trang_thai, ket_qua FROM yeu_cau_phat WHERE id = ?').get(id) as { trang_thai: string; ket_qua: string | null } | undefined);

    it('mã không có, đã dùng, quá 5 phút ⇒ từ chối, không ghi R2', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      expect((await goiKy('AAAAAAAAAAAAAAAA')).status).toBe(409);
      expect((await goiKy('../etc')).status).toBe(400);
      const cu = await yeuCau(chu, { sanMs: 6 * 60 * 1000 });
      expect((await goiKy(cu)).status).toBe(409);
      const id = await yeuCau(chu);
      const [a, b] = await Promise.all([goiKy(id), goiKy(id)]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(await banDangPhuc()).toBe(1);
      expect((await goiKy(id)).status).toBe(409);
    });

    it('F, J: thiếu vết kiểm toán, đóng băng, vượt trần, người phát đã sửa nháp ⇒ Worker ký tự từ chối', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      expect((await goiKy(await yeuCau(chu, { khongVet: true }))).j['loi']).toBe('thieu-kiem-toan');
      const co = (khoa: string, v: string) => sqlite.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES (?, ?, 'x') ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri").run(khoa, v);
      co('dong_bang', '1');
      expect((await goiKy(await yeuCau(chu))).j['loi']).toBe('dong-bang');
      co('dong_bang', '0');
      co('hai_nguoi', '1');
      expect((await goiKy(await yeuCau(chu, { tuDuyet: 0 }))).j['loi']).toBe('tu-sua-tu-phat');
      co('hai_nguoi', '0');
      const ds: string[] = [];
      for (let i = 0; i < 4; i++) ds.push(await yeuCau(chu));
      expect((await goiKy(ds[0])).j['loi']).toBe('qua-tran');
      expect(r2.kho.size).toBe(0);
    });

    it('J: khôi phục một mình bản không phải liền trước, hoặc người duyệt hết tư cách ⇒ từ chối', async () => {
      const { chu, qt } = await haiNguoi();
      for (const ten of ['A', 'B', 'C']) {
        await themMuc(chu, { ten });
        expect((await phat(qt)).status).toBe(200);
      }
      const bam = (sqlite.prepare('SELECT bam FROM ban_phat WHERE so = 1').get() as { bam: string }).bam;
      const tao = async (id: string, duyet: string | null) => {
        const luc = new Date().toISOString();
        sqlite
          .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, so_goc, phat_boi, duyet_boi, tu_duyet, ly_do, tao_luc, san_luc, trang_thai) VALUES (?, 'khoi_phuc', ?, 1, ?, ?, 0, 'thu', ?, ?, 'san_sang')")
          .run(id, bam, chu.id, duyet, luc, luc);
        const vet = (hd: string, ai: string) => ghiLo(env.DB, [], { luc, ai: `tk:${ai}`, hanh_dong: hd, doi_tuong: `yeu_cau:${id}`, ly_do: 'thu', truoc: null, sau: JSON.stringify({ so_goc: 1 }) });
        if (duyet) {
          await vet('danh_ba.khoi_phuc.de_nghi', chu.id);
          await vet('danh_ba.khoi_phuc.duyet', duyet);
        } else await vet('danh_ba.khoi_phuc', chu.id);
      };
      await tao('khoiphucmotminh', null);
      expect((await goiKy('khoiphucmotminh')).status).toBe(400);
      await tao('khoiphucmotminh1', null);
      expect((await goiKy('khoiphucmotminh1')).j['loi']).toBe('can-nguoi-thu-hai');
      await tao('khoiphuccoduyet1', qt.id);
      sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'khoa' WHERE id = ?").run(qt.id);
      expect((await goiKy('khoiphuccoduyet1')).j['loi']).toBe('nguoi-duyet-het-hieu-luc');
      expect(await banDangPhuc()).toBe(3);
    });

    it('J: hai yêu cầu KHÁC nhau chạy song song ⇒ không trùng số, R2 và sổ khớp nhau', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      const [x, y] = [await yeuCau(chu), await yeuCau(chu)];
      const kq = await Promise.all([goiKy(x), goiKy(y)]);
      expect(kq.filter((k) => k.status === 200)).toHaveLength(1);
      const daPhat = dongBanPhat().filter((d) => d.trang_thai === 'da_phat');
      expect(daPhat.map((d) => d.so)).toEqual([await banDangPhuc()]);
    });

    it('băm nháp lệch, người yêu cầu hết tư cách, tự duyệt khi đã có hai người ⇒ huỷ lượt, không phát', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      const lech = await yeuCau(chu, { bam: 'f'.repeat(64) });
      expect(await goiKy(lech)).toMatchObject({ status: 409, j: { loi: 'nhap-da-doi' } });
      expect(trangThai(lech)).toEqual({ trang_thai: 'huy', ket_qua: 'nhap-da-doi' });
      sqlite.exec('UPDATE passkey SET thu_hoi_luc = \'2026-12-17T00:00:00Z\' WHERE id IN (SELECT id FROM passkey LIMIT 1)');
      expect((await goiKy(await yeuCau(chu))).j['loi']).toBe('nguoi-phat-het-hieu-luc');
      sqlite.exec('UPDATE passkey SET thu_hoi_luc = NULL');
      sqlite.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('hai_nguoi', '1', '2026-12-17T00:00:00Z')").run();
      expect((await goiKy(await yeuCau(chu, { tuDuyet: 1 }))).j['loi']).toBe('hai-nguoi-da-bat');
      expect(r2.kho.size).toBe(0);
      expect(dongBanPhat()).toEqual([]);
    });

    it('số = max(D1, R2) + 1; tệp R2 không kiểm được chữ ký ⇒ huỷ (không coi là chưa có bản)', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      const khoa = await nhapKhoaKy(can(envKy.KHOA_KY));
      r2.datTho(DUONG_BAN, await kyBanPhat(khoa, { so: 41, phatLuc: '2026-12-01T00:00:00Z', nhom: [], muc: [] }));
      expect((await goiKy(await yeuCau(chu))).j['so']).toBe(42);
      const hong = can(r2.kho.get(DUONG_BAN)).bin.slice();
      hong[70] = (hong[70] ?? 0) ^ 1;
      r2.datTho(DUONG_BAN, hong);
      expect(await goiKy(await yeuCau(chu))).toMatchObject({ status: 500, j: { loi: 'r2-khong-kiem-duoc' } });
      expect(dongBanPhat().map((d) => d.trang_thai)).toEqual(['da_phat']);
    });

    it('bên khác ghi R2 chen giữa (onlyIf trượt) ⇒ huỷ; tệp chen vào không kiểm được chữ ký ⇒ chưa rõ, giữ giu_cho', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      const khac = await kyBanPhat(await nhapKhoaKy(can(envKy.KHOA_KY)), { so: 7, phatLuc: '2026-12-01T00:00:00Z', nhom: [], muc: [] });
      let chen: Uint8Array = khac;
      r2.truocKhiGhi = (k) => {
        if (k === DUONG_BAN) r2.datTho(DUONG_BAN, chen);
      };
      expect(await goiKy(await yeuCau(chu))).toMatchObject({ status: 409, j: { loi: 'r2-doi' } });
      expect(dongBanPhat()).toMatchObject([{ so: 1, trang_thai: 'huy' }]);
      chen = new Uint8Array(0);
      expect(await goiKy(await yeuCau(chu))).toMatchObject({ status: 500, j: { loi: 'r2-khong-ro' } });
      expect(dongBanPhat().at(-1)).toMatchObject({ so: 8, trang_thai: 'giu_cho' });
    });

    it('có người sửa nháp trong lúc đang ký ⇒ dấu "đã sửa" được giữ (người đó không tự phát bản kế được)', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      sqlite.exec('DELETE FROM dm_nguoi_sua');
      r2.truocKhiGhi = (k) => {
        if (k !== DUONG_BAN) return;
        sqlite.exec('UPDATE dm_muc SET phien_ban = phien_ban + 1');
        sqlite.prepare("INSERT INTO dm_nguoi_sua (tai_khoan_id, sua_luc) VALUES (?, '2026-12-17T08:00:00Z')").run(chu.id);
      };
      expect((await goiKy(await yeuCau(chu))).status).toBe(200);
      expect(sqlite.prepare('SELECT tai_khoan_id FROM dm_nguoi_sua').all()).toEqual([{ tai_khoan_id: chu.id }]);
    });

    it('thiếu khoá, khoá ký không khớp khoá công khai ghim ⇒ không phát', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      const giu = envKy.KHOA_CONG_KHAI;
      delete envKy.KHOA_CONG_KHAI;
      expect((await goiKy(await yeuCau(chu))).status).toBe(503);
      const la = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']));
      envKy.KHOA_CONG_KHAI = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', la.publicKey)));
      expect((await goiKy(await yeuCau(chu))).j['loi']).toBe('khoa-khong-khop');
      envKy.KHOA_CONG_KHAI = giu ?? '';
      expect(r2.kho.size).toBe(0);
    });

    it('khôi phục: bản gốc trên R2 bị thay nội dung khác băm sổ, hoặc URL nay không còn đạt ⇒ không phát', async () => {
      const chu = await taoChu(2);
      await themMuc(chu);
      expect((await phat(chu)).status).toBe(200);
      await themMuc(chu, { ten: 'B' });
      expect((await phat(chu)).status).toBe(200);
      // Kẻ có quyền ghi R2 (không có khoá) thay tệp lịch sử #1 bằng tệp #2 ⇒ chữ ký đúng nhưng số/băm sai.
      r2.datTho(duongLichSu(1), can(r2.kho.get(duongLichSu(2))).bin);
      expect((await khoiPhuc(chu, 1)).j['loi']).toBe('r2-khong-kiem-duoc');
      // Bản cũ (ký thật) chứa URL mà bộ kiểm hiện hành từ chối ⇒ 422.
      const khoa = await nhapKhoaKy(can(envKy.KHOA_KY));
      const nd = { nhom: [], muc: [{ khoa: 'm1', nhom: null, ten: 'X', mo_ta: '', url: 'http://10.0.0.1/', tu_khoa: [], sso: false, thu_tu: 0 }] };
      r2.datTho(duongLichSu(1), await kyBanPhat(khoa, { so: 1, phatLuc: '2026-12-01T00:00:00Z', ...nd }));
      sqlite.prepare('UPDATE ban_phat SET bam = ? WHERE so = 1').run(await bamNoiDung(nd));
      expect((await khoiPhuc(chu, 1)).j['loi']).toMatch(/^noi-dung:url-/);
      expect(await banDangPhuc()).toBe(2);
    });
  });
});
