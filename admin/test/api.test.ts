// Test API quản trị sau QT2b (ADR-0020): danh tính chỉ bằng email JWT Cloudflare Access, đường nhạy `/nhay/api/` (aud ứng dụng thứ hai +
// iat ≤ 15 phút), CSRF bằng header riêng, băm hành động, luật hai người - trên SQLite thật (test/d1-gia.ts) và Worker ký thật (ky/index.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DanhTinhAccess } from '../worker/access-jwt';
import { bamHanhDong, capNhatCoHaiNguoi, DUONG_PHIEN, khoaTrungEmail, SO_DUONG_API, xuLyApi } from '../worker/api';
import { DUONG_DANH_BA } from '../worker/danh-ba/duong';
import { DUONG_PHAT_HANH } from '../worker/danh-ba/phat-hanh';
import type { Env } from '../worker/env';
import { ghiLo } from '../worker/kiem-toan';
import { kiemChuoi, type DongDaGhi } from '../worker/kiem-toan-bam';
import { MA_TRAN, type HanhDong } from '../worker/quyen';
import { BAM_GOC, kiemDauVao, taoSql } from '../scripts/tao-chu-dau-tien.mjs';
import { taoD1 } from './d1-gia';
import { apiGia, DV_THU } from './api-gia';
import { R2Gia } from './r2-gia';
import kyWorker, { DUONG_BAN, duongLichSu, type EnvKy } from '../ky/index';
import { docSoDaKy, kyBanPhat, nhapKhoaKy } from '../ky/dinh-dang';
import { bamNoiDung, docNhap } from '../ky/luat';

const MIEN = 'quantri.thu.example';
const ORIGIN = `https://${MIEN}`;
const T0 = Date.parse('2026-12-17T08:00:00Z');
const AUD = 'aud-thuong';
const AUD_NHAY = 'aud-nhay';
const GIO24 = 24 * 3600_000;

let env: Env;
let sqlite: DatabaseSync;
let rl: { doc: boolean; ghi: boolean; khoa: string[] };

type J = Record<string, unknown> & { loi?: string };
type HD = [loai: string, doiTuong: string, noiDung: Record<string, string>];

class Ban {
  id = '';
  constructor(readonly email: string) {}
}

interface Tuy {
  // null = bỏ hẳn header.
  origin?: string | null;
  yeuCau?: string | null;
  sfs?: string;
  // Mặc định: `[AUD_NHAY]` cho đường `/nhay/`, `[AUD]` cho đường thường.
  aud?: string[];
  // Tuổi của JWT (giây, `iat = now - tuoi`); null = JWT không có `iat`. Mặc định 0.
  tuoi?: number | null;
  email?: string | null;
  ip?: string;
}

function danhTinh(email: string | null, laNhay: boolean, o: Tuy): DanhTinhAccess {
  const bayGiay = Math.floor(Date.now() / 1000);
  return { email, dichVu: null, sub: 's', exp: bayGiay + 600, aud: o.aud ?? [laNhay ? AUD_NHAY : AUD], iat: o.tuoi === null ? null : bayGiay - (o.tuoi ?? 0) };
}

async function chay(req: Request, b: Ban | null, laNhay: boolean, o: Tuy): Promise<{ status: number; j: J; ma: string }> {
  const email = o.email === undefined ? (b?.email ?? 'khach@example.com') : o.email;
  const { res, ma } = await xuLyApi(req, env, danhTinh(email, laNhay, o));
  return { status: res.status, j: await res.json<J>(), ma };
}

async function goi(b: Ban | null, method: 'GET' | 'POST', duong: string, than?: unknown, o: Tuy = {}): Promise<{ status: number; j: J; ma: string }> {
  const h = new Headers({ 'cf-connecting-ip': o.ip ?? '203.0.113.9' });
  if (o.origin !== null) h.set('origin', o.origin ?? ORIGIN);
  if (method === 'POST') {
    h.set('content-type', 'application/json');
    if (o.yeuCau !== null) h.set('x-tmy-yeu-cau', o.yeuCau ?? '1');
  }
  if (o.sfs) h.set('sec-fetch-site', o.sfs);
  const req = new Request(`${ORIGIN}${duong}`, { method, headers: h, ...(method === 'POST' ? { body: JSON.stringify(than ?? {}) } : {}) });
  return chay(req, b, duong.startsWith('/nhay/'), o);
}

// POST tới đường nhạy: `duong` viết dạng `/api/...`, gửi tới `/nhay/api/...` kèm `bam_hanh_dong` tính từ `hd` (nếu có).
async function nhayPost(b: Ban | null, duong: string, than: Record<string, unknown>, hd?: HD, o: Tuy = {}) {
  const bam = hd ? { bam_hanh_dong: await bamHanhDong(...hd) } : {};
  return goi(b, 'POST', `/nhay${duong}`, { ...than, ...bam }, o);
}

function can<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('thieu gia tri');
  return v;
}

function seedChu(email = 'chu@example.com'): Ban {
  const cuoi = sqlite.prepare('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1').get() as { bam: string } | undefined;
  const soChu = (sqlite.prepare("SELECT COUNT(*) AS c FROM tai_khoan WHERE vai_tro = 'chu'").get() as { c: number }).c;
  const { sql } = taoSql({ email, ten: 'Chu He Thong', bay: Date.now(), bamTruoc: cuoi?.bam ?? BAM_GOC, khanCap: false, hienCo: null, soChu });
  sqlite.exec(`BEGIN; ${sql} COMMIT;`);
  const b = new Ban(email);
  b.id = (sqlite.prepare('SELECT id FROM tai_khoan WHERE email = ?').get(email) as { id: string }).id;
  return b;
}

// Chèn thẳng tài khoản (không qua API): dựng nhanh nhiều người phát hành mà không kích hoạt luật hai người giữa chừng.
function seedTk(email: string, vai: string, trangThai = 'hoat_dong', xoaLuc: string | null = null): Ban {
  const b = new Ban(email);
  b.id = randomBytes(12).toString('base64url');
  const luc = new Date(Date.now()).toISOString();
  sqlite
    .prepare('INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, xoa_luc, tao_luc, tao_boi, sua_luc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(b.id, email, email.split('@')[0] ?? email, vai, trangThai, randomBytes(16).toString('base64url'), xoaLuc, luc, 'thu', luc);
  return b;
}

// Thêm người qua API (đường nhạy), có hiệu lực ngay khi luật hai người chưa áp cho vai trò đó.
async function taoNguoi(boi: Ban, email: string, vai: string): Promise<Ban> {
  const r = await nhayPost(boi, '/api/tai-khoan', { email, ten: email.split('@')[0], vai_tro: vai, ly_do: 'tao tai khoan thu' }, ['tai_khoan.moi', 'moi', { email, vai_tro: vai }]);
  expect(r.status, JSON.stringify(r.j)).toBe(201);
  const b = new Ban(email);
  b.id = r.j['id'] as string;
  return b;
}

// Chủ + một quản trị (chèn thẳng) và cờ hai người đã bật.
async function haiNguoi(): Promise<{ chu: Ban; qt: Ban }> {
  const chu = seedChu();
  const qt = seedTk('qt@example.com', 'quan_tri');
  await capNhatCoHaiNguoi(env.DB, Date.now());
  expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
  return { chu, qt };
}

function dongKiemToan(): DongDaGhi[] {
  return sqlite.prepare('SELECT * FROM kiem_toan ORDER BY id').all() as unknown as DongDaGhi[];
}

// Băm hành động của duyệt/thực hiện/huỷ một đề nghị: tính từ `noi_dung_goc` (chuỗi đúng như lưu) người bấm đang xem.
async function bamDeNghi(b: Ban, id: string, loai: 'de_nghi.duyet' | 'de_nghi.thuc_hien' | 'de_nghi.huy'): Promise<HD> {
  const ds = (await goi(b, 'GET', '/api/de-nghi')).j['de_nghi'] as { id: string; hanh_dong: string; doi_tuong: string; noi_dung_goc: string; van_tay_dich: string | null }[];
  const d = can(ds.find((x) => x.id === id));
  return [loai, id, { hanh_dong: d.hanh_dong, doi_tuong: d.doi_tuong, noi_dung: d.noi_dung_goc, van_tay_dich: d.van_tay_dich ?? '' }];
}
const duyet = async (b: Ban, id: string) => nhayPost(b, `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y' }, await bamDeNghi(b, id, 'de_nghi.duyet'));
const thucHien = async (b: Ban, id: string) => nhayPost(b, `/api/de-nghi/${id}/thuc-hien`, {}, await bamDeNghi(b, id, 'de_nghi.thuc_hien'));
const huyDn = async (b: Ban, id: string) => nhayPost(b, `/api/de-nghi/${id}/huy`, {}, await bamDeNghi(b, id, 'de_nghi.huy'));

const trangThai = (id: string) => (sqlite.prepare('SELECT trang_thai FROM tai_khoan WHERE id = ?').get(id) as { trang_thai: string }).trang_thai;
const vaiTro = (id: string) => (sqlite.prepare('SELECT vai_tro FROM tai_khoan WHERE id = ?').get(id) as { vai_tro: string }).vai_tro;
const demKt = (hd: string) => dongKiemToan().filter((d) => d.hanh_dong === hd).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  const d = taoD1();
  sqlite = d.sqlite;
  rl = { doc: true, ghi: true, khoa: [] };
  env = {
    ASSETS: {} as Fetcher,
    DB: d.d1,
    ACCESS_TEAM: 'thu.cloudflareaccess.com',
    ACCESS_AUD: AUD,
    ACCESS_AUD_NHAY: AUD_NHAY,
    MOI_TRUONG: 'staging',
    TEN_MIEN: MIEN,
    RL_DOC: { limit: (o: { key: string }) => { rl.khoa.push(o.key); return Promise.resolve({ success: rl.doc }); } },
    RL_GHI: { limit: (o: { key: string }) => { rl.khoa.push(o.key); return Promise.resolve({ success: rl.ghi }); } },
    API: apiGia().cong,
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe('danh tính theo email JWT Access (L3-A)', () => {
  it('email chưa có tài khoản ⇒ 403 chua-duoc-cap-vai-tro (không tự cấp vai trò), mọi đường và mọi phương thức', async () => {
    seedChu();
    for (const [m, d] of [['GET', '/api/toi'], ['GET', '/api/tai-khoan'], ['GET', '/api/danh-ba'], ['POST', '/api/danh-ba/muc'], ['POST', '/api/tai-khoan/AAAAAAAAAAAAAAAA'], ['GET', '/api/khong-ton-tai']] as const) {
      const r = await goi(null, m, d, {}, { email: 'la@example.com' });
      expect(r, `${m} ${d}`).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
    }
    expect(await nhayPost(null, '/api/tai-khoan', {}, undefined, { email: 'la@example.com' })).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM tai_khoan').get()).toEqual({ c: 1 });
  });

  it('JWT không có email (service token) hoặc thiếu TEN_MIEN ⇒ 403 khong-du-quyen', async () => {
    const chu = seedChu();
    expect(await goi(chu, 'GET', '/api/toi', undefined, { email: null })).toMatchObject({ status: 403, j: { loi: 'khong-du-quyen' } });
    env.TEN_MIEN = '';
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(403);
  });

  it('phương thức khác GET/POST ⇒ 405', async () => {
    const chu = seedChu();
    const req = new Request(`${ORIGIN}/api/toi`, { method: 'DELETE', headers: { origin: ORIGIN } });
    expect((await chay(req, chu, false, {})).status).toBe(405);
  });

  it('/api/toi trả tài khoản, tư cách người phát hành, cờ hai người; không lộ phiên/passkey/CSRF', async () => {
    const chu = seedChu();
    const r = await goi(chu, 'GET', '/api/toi');
    expect(r).toMatchObject({ status: 200, j: { tai_khoan: { id: chu.id, email: chu.email, ten: 'Chu He Thong', vai_tro: 'chu' }, la_nguoi_phat_hanh: true, che_do_hai_nguoi: false } });
    expect(Object.keys(r.j).sort()).toEqual(['che_do_hai_nguoi', 'la_nguoi_phat_hanh', 'moi_truong', 'tai_khoan']);
    const bt = seedTk('bt@example.com', 'bien_tap');
    expect((await goi(bt, 'GET', '/api/toi')).j['la_nguoi_phat_hanh']).toBe(false);
  });

  it('tài khoản bị khoá ⇒ 403 tai-khoan-khoa ngay request kế; mở khoá ⇒ vào lại được', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    expect((await goi(bt, 'GET', '/api/toi')).status).toBe(200);
    expect((await nhayPost(chu, `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'nghi bi chiem' }, ['tai_khoan.khoa', bt.id, {}])).status).toBe(200);
    expect(await goi(bt, 'GET', '/api/toi')).toMatchObject({ status: 403, j: { loi: 'tai-khoan-khoa' } });
    expect(await goi(bt, 'POST', '/api/danh-ba/muc', {})).toMatchObject({ status: 403, j: { loi: 'tai-khoan-khoa' } });
    expect((await nhayPost(chu, `/api/tai-khoan/${bt.id}/mo-khoa`, { ly_do: 'da xac minh' }, ['tai_khoan.mo_khoa', bt.id, {}])).status).toBe(200);
    expect((await goi(bt, 'GET', '/api/toi')).status).toBe(200);
  });

  it('tài khoản cho_kich_hoat (mời từ trước QT2b) ⇒ 403 và mở khoá được; xoá mềm ⇒ như chưa có tài khoản', async () => {
    const chu = seedChu();
    const cho = seedTk('cho@example.com', 'bien_tap', 'cho_kich_hoat');
    expect(await goi(cho, 'GET', '/api/toi')).toMatchObject({ status: 403, j: { loi: 'tai-khoan-khoa' } });
    expect((await nhayPost(chu, `/api/tai-khoan/${cho.id}/mo-khoa`, { ly_do: 'kich hoat thu cong' }, ['tai_khoan.mo_khoa', cho.id, {}])).status).toBe(200);
    expect(trangThai(cho.id)).toBe('hoat_dong');
    expect((await goi(cho, 'GET', '/api/toi')).status).toBe(200);
    expect((await nhayPost(chu, `/api/tai-khoan/${cho.id}/xoa`, { ly_do: 'nghi viec' }, ['tai_khoan.xoa', cho.id, {}])).status).toBe(200);
    expect(await goi(cho, 'GET', '/api/toi')).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
  });

  it('`thay_luc` (lần cuối thấy) chỉ ghi lại khi đã cũ hơn một phút', async () => {
    const chu = seedChu();
    const thay = () => (sqlite.prepare('SELECT thay_luc FROM tai_khoan WHERE id = ?').get(chu.id) as { thay_luc: string | null }).thay_luc;
    expect(thay()).toBeNull();
    await goi(chu, 'GET', '/api/toi');
    const t1 = thay();
    expect(t1).toBe(new Date(T0).toISOString());
    vi.setSystemTime(T0 + 30_000);
    await goi(chu, 'GET', '/api/toi');
    expect(thay()).toBe(t1);
    vi.setSystemTime(T0 + 61_000);
    await goi(chu, 'GET', '/api/toi');
    expect(thay()).toBe(new Date(T0 + 61_000).toISOString());
    expect(dongKiemToan().filter((d) => d.hanh_dong.startsWith('tan_suat'))).toHaveLength(0);
  });

  it('tần suất theo tài khoản (khoá tk:<id>), đọc/ghi hai binding riêng; vượt ⇒ 429, kiểm toán đúng một lần mỗi phút; email lạ không tốn lượt', async () => {
    const chu = seedChu();
    await goi(chu, 'GET', '/api/toi');
    await goi(chu, 'POST', '/api/danh-ba/nhom', { ten: 'A', bieu_tuong: 'folder' });
    expect(rl.khoa).toEqual([`tk:${chu.id}`, `tk:${chu.id}`]);
    rl.khoa = [];
    await goi(null, 'GET', '/api/toi', undefined, { email: 'la@example.com' });
    // Chỉ chạm khoá riêng của lượt ghi từ chối, không chạm lượt của tài khoản nào; khoá không chứa email.
    expect(rl.khoa).toEqual([expect.stringMatching(/^tc:[0-9a-f]{64}$/)]);
    rl.doc = false;
    for (let i = 0; i < 5; i++) expect((await goi(chu, 'GET', '/api/toi')).status).toBe(429);
    expect(demKt('tan_suat.vuot')).toBe(1);
    expect(dongKiemToan().at(-1)).toMatchObject({ ai: `tk:${chu.id}`, doi_tuong: 'nhom:api-doc' });
    vi.setSystemTime(T0 + 61_000);
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(429);
    expect(demKt('tan_suat.vuot')).toBe(2);
    rl.doc = true;
    rl.ghi = false;
    expect(await goi(chu, 'POST', '/api/danh-ba/nhom', { ten: 'B' })).toMatchObject({ status: 429, j: { loi: 'qua-nhieu-lan' } });
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(200);
  });
});

describe('đường nhạy /nhay/api/ (ADR-0020 mục 2.3, L6-A)', () => {
  const conHan = (o: Tuy = {}) => goi(seedOnce(), 'GET', '/nhay/api/con-han', undefined, o);
  let chu: Ban | null = null;
  const seedOnce = () => (chu ??= seedChu());
  beforeEach(() => {
    chu = null;
  });

  it('JWT đúng aud nhạy, iat mới ⇒ đạt', async () => {
    expect(await conHan()).toMatchObject({ status: 200, j: { ok: true } });
  });

  it('JWT aud thường gọi /nhay/ ⇒ 403 can-xac-thuc-lai', async () => {
    expect(await conHan({ aud: [AUD] })).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' }, ma: 'can-xac-thuc-lai' });
    expect((await conHan({ aud: ['aud-la'] })).status).toBe(403);
    expect((await conHan({ aud: [] })).status).toBe(403);
  });

  it('JWT mang cả hai aud (thường + nhạy) ⇒ đạt', async () => {
    expect((await conHan({ aud: [AUD, AUD_NHAY] })).status).toBe(200);
  });

  it('iat: 900 giây ⇒ đạt; 901 giây ⇒ 403; tương lai ≤ 60 giây ⇒ đạt, > 60 giây ⇒ 403; thiếu iat ⇒ 403', async () => {
    expect((await conHan({ tuoi: 900 })).status).toBe(200);
    expect(await conHan({ tuoi: 901 })).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    expect((await conHan({ tuoi: -60 })).status).toBe(200);
    expect((await conHan({ tuoi: -61 })).status).toBe(403);
    expect(await conHan({ tuoi: null })).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
  });

  it('cửa sổ 15 phút tính theo giờ máy chủ: cùng JWT, đợi quá 900 giây ⇒ hết hạn', async () => {
    const b = seedOnce();
    const dt = danhTinh(b.email, true, {});
    const goiVoi = async () => (await xuLyApi(new Request(`${ORIGIN}/nhay/api/con-han`, { headers: { origin: ORIGIN } }), env, dt)).res.status;
    expect(await goiVoi()).toBe(200);
    vi.setSystemTime(T0 + 900_000);
    expect(await goiVoi()).toBe(200);
    vi.setSystemTime(T0 + 901_000);
    expect(await goiVoi()).toBe(403);
  });

  it('ACCESS_AUD_NHAY rỗng/thiếu ⇒ luôn 403 (đóng khi lỗi), kể cả JWT có đủ aud', async () => {
    seedOnce();
    for (const v of ['', ' , ', undefined]) {
      if (v === undefined) delete env.ACCESS_AUD_NHAY;
      else env.ACCESS_AUD_NHAY = v;
      for (const aud of [[AUD_NHAY], [AUD], [AUD, AUD_NHAY], ['']]) expect((await conHan({ aud })).status, `${String(v)} ${aud.join('+')}`).toBe(403);
    }
  });

  it('ACCESS_AUD_NHAY giao ACCESS_AUD (cấu hình lẫn) ⇒ luôn 403', async () => {
    seedOnce();
    for (const [thuong, nhay] of [[AUD, AUD], [`${AUD},aud-khac`, `${AUD_NHAY},${AUD}`], [AUD_NHAY, AUD_NHAY]]) {
      env.ACCESS_AUD = thuong ?? '';
      env.ACCESS_AUD_NHAY = nhay ?? '';
      for (const aud of [[AUD_NHAY], [AUD], [AUD, AUD_NHAY]]) expect((await conHan({ aud })).status, `${thuong ?? ''}|${nhay ?? ''}|${aud.join('+')}`).toBe(403);
    }
  });

  it('nhiều aud nhạy phân tách dấu phẩy (vòng xoay) ⇒ đạt với aud nào trong danh sách', async () => {
    seedOnce();
    env.ACCESS_AUD_NHAY = `${AUD_NHAY}, aud-nhay-2`;
    expect((await conHan({ aud: ['aud-nhay-2'] })).status).toBe(200);
    expect((await conHan({ aud: ['aud-nhay-3'] })).status).toBe(403);
  });

  it('kiểm đường nhạy trước tài khoản: email lạ + aud thường ⇒ can-xac-thuc-lai (không lộ tài khoản có hay không)', async () => {
    seedOnce();
    expect(await goi(null, 'GET', '/nhay/api/con-han', undefined, { email: 'la@example.com', aud: [AUD] })).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    expect(await goi(null, 'GET', '/nhay/api/con-han', undefined, { email: 'la@example.com' })).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
  });

  it('đường nhạy gọi qua /api/ (không /nhay) ⇒ 404; đường thường gọi qua /nhay/api/ ⇒ 404', async () => {
    const b = seedOnce();
    expect(await goi(b, 'GET', '/api/con-han')).toMatchObject({ status: 404, ma: 'api-404' });
    expect(await goi(b, 'GET', '/nhay/api/toi')).toMatchObject({ status: 404, ma: 'api-404' });
    expect((await goi(b, 'GET', '/nhay/api/danh-ba')).status).toBe(404);
    expect((await goi(b, 'POST', '/api/danh-ba/dong-bang', { ly_do: 'thu dong bang' })).status).toBe(404);
    expect((await goi(b, 'POST', '/nhay/api/danh-ba/muc', {})).status).toBe(404);
    expect((await goi(b, 'POST', `/api/tai-khoan/${b.id}/khoa`, {})).status).toBe(404);
    expect((await goi(b, 'GET', '/nhay/api/tai-khoan')).status).toBe(404);
  });

  it('mọi thao tác nhạy với JWT aud thường ở /nhay/ ⇒ 403 can-xac-thuc-lai, không ghi gì', async () => {
    const b = seedOnce();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const truoc = dongKiemToan().length;
    for (const d of [`/api/tai-khoan/${bt.id}/khoa`, '/api/tai-khoan', '/api/danh-ba/dong-bang', '/api/he-thong/hai-nguoi/tat']) {
      expect(await nhayPost(b, d, { ly_do: 'thu', vai_tro: 'giam_sat', email: 'x@example.com', ten: 'X' }, undefined, { aud: [AUD] }), d).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    }
    expect(trangThai(bt.id)).toBe('hoat_dong');
    expect(dongKiemToan()).toHaveLength(truoc);
  });

  it('giữ thân yêu cầu quá 15 phút rồi mới gửi ⇒ 403 (thân đọc xong trước khi lấy giờ, cửa sổ không bị kéo dài)', async () => {
    const b = seedOnce();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const bam = await bamHanhDong('tai_khoan.khoa', bt.id, {});
    const { promise: cho, resolve: tha } = Promise.withResolvers<string>();
    const luong = new ReadableStream<Uint8Array>({
      async pull(c) {
        c.enqueue(new TextEncoder().encode(await cho));
        c.close();
      },
    });
    const req = new Request(`${ORIGIN}/nhay/api/tai-khoan/${bt.id}/khoa`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-tmy-yeu-cau': '1' },
      body: luong,
      duplex: 'half',
    } as RequestInit);
    const treo = chay(req, b, true, {});
    vi.setSystemTime(T0 + 901_000);
    tha(JSON.stringify({ ly_do: 'giu than', bam_hanh_dong: bam }));
    expect(await treo).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    expect(trangThai(bt.id)).toBe('hoat_dong');
  });
});

describe('CSRF cho mọi POST (ADR-0037 mục 2.3.1)', () => {
  // POST thường (soạn nháp) và POST nhạy đều chịu cùng luật.
  const dich = (b: Ban, o: Tuy) => goi(b, 'POST', '/api/danh-ba/nhom', { ten: 'Nhóm thử', bieu_tuong: 'folder' }, o);

  it('đủ header, Origin đúng, không có Sec-Fetch-Site hoặc same-origin ⇒ qua', async () => {
    const chu = seedChu();
    expect((await dich(chu, {})).status).toBe(201);
    expect((await dich(chu, { sfs: 'same-origin' })).status).toBe(201);
  });

  it.each([
    ['thiếu x-tmy-yeu-cau', { yeuCau: null }],
    ['x-tmy-yeu-cau khác "1"', { yeuCau: '0' }],
    ['x-tmy-yeu-cau = "true"', { yeuCau: 'true' }],
    ['x-tmy-yeu-cau rỗng', { yeuCau: '' }],
    ['x-tmy-yeu-cau = "11"', { yeuCau: '11' }],
    ['Origin lạ', { origin: 'https://ac.example' }],
    ['Origin khác scheme', { origin: `http://${MIEN}` }],
    ['Origin có đuôi', { origin: `${ORIGIN}.ac.example` }],
    ['Origin có cổng', { origin: `${ORIGIN}:8443` }],
    ['Origin "null"', { origin: 'null' }],
    ['thiếu Origin', { origin: null }],
    ['Sec-Fetch-Site: same-site', { sfs: 'same-site' }],
    ['Sec-Fetch-Site: cross-site', { sfs: 'cross-site' }],
    ['Sec-Fetch-Site: none', { sfs: 'none' }],
  ] as [string, Tuy][])('%s ⇒ 403 csrf, không ghi gì', async (_ten, o) => {
    const chu = seedChu();
    const truoc = dongKiemToan().length;
    expect(await dich(chu, o)).toMatchObject({ status: 403, j: { loi: 'csrf' }, ma: 'csrf' });
    expect(dongKiemToan()).toHaveLength(truoc);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM dm_nhom').get()).toEqual({ c: 0 });
  });

  it('CSRF áp cả đường nhạy (kiểm trước đường nhạy và trước tài khoản); GET không cần header', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const hd: HD = ['tai_khoan.khoa', bt.id, {}];
    for (const o of [{ yeuCau: null }, { origin: 'https://ac.example' }, { sfs: 'cross-site' }] as Tuy[]) {
      expect(await nhayPost(chu, `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'thu csrf' }, hd, o)).toMatchObject({ status: 403, j: { loi: 'csrf' } });
    }
    expect(await nhayPost(null, '/api/tai-khoan', {}, undefined, { email: 'la@example.com', yeuCau: null, aud: [AUD] })).toMatchObject({ status: 403, j: { loi: 'csrf' } });
    expect(trangThai(bt.id)).toBe('hoat_dong');
    expect((await goi(chu, 'GET', '/api/toi', undefined, { origin: null })).status).toBe(200);
    expect((await goi(chu, 'GET', '/nhay/api/con-han', undefined, { origin: 'https://ac.example', sfs: 'cross-site' })).status).toBe(200);
  });
});

describe('bảng định tuyến: cờ nhạy', () => {
  const ID16 = 'AAAAAAAAAAAAAAAA';
  const coNhay = (d: (typeof DUONG_PHIEN)[number]) => d[3] === 'nhay';

  it('mọi đường POST đều có cờ nhạy, trừ đổi tên tài khoản, soạn nháp Danh bạ (DUONG_DANH_BA) và sửa cơ cấu, lịch nhắc của đơn vị', () => {
    const khongNhay = DUONG_PHIEN.filter((d) => d[0] === 'POST' && !coNhay(d));
    const coCau = khongNhay.filter((d) => ['co-cau', 'nhac'].some((x) => d[1].test(`/api/don-vi/0193f000-0000-7000-8000-000000000d01/${x}`)));
    expect(coCau).toHaveLength(2);
    const ngoaiDanhBa = khongNhay.filter((d) => !DUONG_DANH_BA.includes(d) && !coCau.includes(d));
    expect(ngoaiDanhBa).toHaveLength(1);
    const suaTen = can(ngoaiDanhBa[0])[1];
    expect(suaTen.test(`/api/tai-khoan/${ID16}`)).toBe(true);
    expect(suaTen.test(`/api/tai-khoan/${ID16}/khoa`)).toBe(false);
    expect(khongNhay.filter((d) => DUONG_DANH_BA.includes(d))).toHaveLength(DUONG_DANH_BA.filter((d) => d[0] === 'POST').length);
    // Soạn nháp không mang cờ nhạy; mọi đường phát hành/khôi phục/duyệt/huỷ/đóng băng/đánh dấu hỏng thì có.
    expect(DUONG_DANH_BA.some(coNhay)).toBe(false);
    for (const d of DUONG_PHAT_HANH) expect(coNhay(d), `${d[0]} ${d[1].source}`).toBe(d[0] === 'POST');
  });

  it('đường GET nhạy duy nhất là /con-han; mọi mẫu đường bắt đầu bằng /api/ (tiền tố /nhay do bộ định tuyến gắn)', () => {
    expect(DUONG_PHIEN.filter((d) => d[0] === 'GET' && coNhay(d)).map((d) => d[1].source)).toEqual(['^\\/api\\/con-han$']);
    for (const d of DUONG_PHIEN) expect(d[1].source.startsWith('^\\/api\\/'), d[1].source).toBe(true);
    expect(DUONG_PHIEN.map((d) => d[0]).every((m) => m === 'GET' || m === 'POST')).toBe(true);
  });

  it('các đường ghi tài khoản, đề nghị, hệ thống đều nhạy (theo từng đường cụ thể)', () => {
    const nhayMau = [
      `/api/tai-khoan`,
      `/api/tai-khoan/${ID16}/email`,
      `/api/tai-khoan/${ID16}/vai-tro`,
      `/api/tai-khoan/${ID16}/khoa`,
      `/api/tai-khoan/${ID16}/mo-khoa`,
      `/api/tai-khoan/${ID16}/xoa`,
      `/api/tai-khoan/${ID16}/khoi-phuc`,
      `/api/de-nghi/${ID16}/duyet`,
      `/api/de-nghi/${ID16}/thuc-hien`,
      `/api/de-nghi/${ID16}/huy`,
      '/api/he-thong/hai-nguoi/tat',
      '/api/he-thong/hai-nguoi/bat',
      '/api/he-thong/dong-bang/go',
      '/api/danh-ba/phat-hanh',
      '/api/danh-ba/khoi-phuc',
      '/api/danh-ba/dong-bang',
      '/api/danh-ba/ban-phat/3/hong',
      `/api/danh-ba/yeu-cau/${ID16}/duyet`,
      `/api/danh-ba/yeu-cau/${ID16}/huy`,
    ];
    for (const d of nhayMau) {
      const khop = DUONG_PHIEN.filter((x) => x[0] === 'POST' && x[1].test(d));
      expect(khop, d).toHaveLength(1);
      expect(can(khop[0])[3], d).toBe('nhay');
    }
  });
});

describe('ma trận vai trò × hành động (L4 + phân cấp)', () => {
  const CAP: Record<string, number> = { chu: 4, quan_tri: 3, bien_tap: 2, giam_sat: 1 };
  // Mỗi hành động: đường + thân KHÔNG làm đổi dữ liệu khi được phép (thiếu trường ⇒ 400 sau bước kiểm quyền). `nhay` = đường dưới /nhay/api.
  const CA: { hd: HanhDong; m: 'GET' | 'POST'; duong: (id: string) => string; than?: Record<string, unknown>; coDich: boolean; nhay: boolean }[] = [
    { hd: 'tai_khoan.xem', m: 'GET', duong: () => '/api/tai-khoan', coDich: false, nhay: false },
    { hd: 'tai_khoan.xem', m: 'GET', duong: (id) => `/api/tai-khoan/${id}`, coDich: true, nhay: false },
    { hd: 'tai_khoan.moi', m: 'POST', duong: () => '/api/tai-khoan', than: { vai_tro: 'giam_sat' }, coDich: false, nhay: true },
    { hd: 'tai_khoan.sua', m: 'POST', duong: (id) => `/api/tai-khoan/${id}`, than: {}, coDich: true, nhay: false },
    { hd: 'tai_khoan.doi_email', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/email`, than: { email: 'x' }, coDich: true, nhay: true },
    { hd: 'tai_khoan.doi_vai_tro', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/vai-tro`, than: { vai_tro: 'giam_sat' }, coDich: true, nhay: true },
    { hd: 'tai_khoan.khoa', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/khoa`, than: {}, coDich: true, nhay: true },
    { hd: 'tai_khoan.mo_khoa', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/mo-khoa`, than: {}, coDich: true, nhay: true },
    { hd: 'tai_khoan.xoa', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/xoa`, than: {}, coDich: true, nhay: true },
    { hd: 'tai_khoan.khoi_phuc', m: 'POST', duong: (id) => `/api/tai-khoan/${id}/khoi-phuc`, than: {}, coDich: true, nhay: true },
    { hd: 'kiem_toan.xem', m: 'GET', duong: () => '/api/kiem-toan', coDich: false, nhay: false },
    { hd: 'kiem_toan.xem', m: 'GET', duong: () => '/api/kiem-toan/kiem-chuoi', coDich: false, nhay: false },
    { hd: 'kiem_toan.xem', m: 'GET', duong: () => '/api/van-hanh', coDich: false, nhay: false },
    { hd: 'de_nghi.xem', m: 'GET', duong: () => '/api/de-nghi', coDich: false, nhay: false },
    { hd: 'he_thong.bat_hai_nguoi', m: 'POST', duong: () => '/api/he-thong/hai-nguoi/bat', than: {}, coDich: false, nhay: true },
    { hd: 'he_thong.tat_hai_nguoi', m: 'POST', duong: () => '/api/he-thong/hai-nguoi/tat', than: {}, coDich: false, nhay: true },
    // Phát hành, đóng băng: không có đích tài khoản; thân rỗng ⇒ 403 (thiếu quyền) hoặc lỗi khác (503/400) sau bước quyền.
    { hd: 'danh_ba.phat_hanh', m: 'POST', duong: () => '/api/danh-ba/phat-hanh', than: {}, coDich: false, nhay: true },
    { hd: 'danh_ba.dong_bang', m: 'POST', duong: () => '/api/danh-ba/dong-bang', than: {}, coDich: false, nhay: true },
    { hd: 'danh_ba.xem', m: 'GET', duong: () => '/api/danh-ba', coDich: false, nhay: false },
    { hd: 'danh_ba.sua', m: 'POST', duong: () => '/api/danh-ba/nhom', than: { ten: 'N', bieu_tuong: '' }, coDich: false, nhay: false },
    // Đơn vị (TT2 mốc B): quan_tri được ⇔ có dòng gắn (dungBan gắn cả hai quan_tri với DV_THU).
    { hd: 'don_vi.xem', m: 'GET', duong: () => '/api/don-vi', coDich: false, nhay: false },
    { hd: 'don_vi.xem', m: 'GET', duong: () => `/api/don-vi/${DV_THU}`, coDich: false, nhay: false },
    { hd: 'don_vi.sua', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/co-cau`, than: {}, coDich: false, nhay: false },
    { hd: 'don_vi.sua', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/nhac`, than: {}, coDich: false, nhay: false },
    { hd: 'don_vi.sua', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/lenh`, than: {}, coDich: false, nhay: true },
    { hd: 'don_vi.tao', m: 'POST', duong: () => '/api/don-vi', than: {}, coDich: false, nhay: true },
    { hd: 'don_vi.gan', m: 'GET', duong: () => '/api/gan-don-vi', coDich: false, nhay: false },
    { hd: 'don_vi.gan', m: 'POST', duong: () => '/api/gan-don-vi', than: {}, coDich: false, nhay: true },
    { hd: 'don_vi.khoi_phuc', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/khoi-phuc`, than: {}, coDich: false, nhay: true },
    { hd: 'don_vi.ngung', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/ngung`, than: {}, coDich: false, nhay: true },
    { hd: 'don_vi.ngung', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/mo-lai`, than: {}, coDich: false, nhay: true },
    { hd: 'don_vi.ngung', m: 'POST', duong: () => `/api/don-vi/${DV_THU}/trao`, than: {}, coDich: false, nhay: true },
  ];

  function dungBan(): Record<string, Ban> {
    const ban: Record<string, Ban> = { chu: seedChu() };
    for (const [k, vai] of [['quan_tri', 'quan_tri'], ['quan_tri_2', 'quan_tri'], ['bien_tap', 'bien_tap'], ['bien_tap_2', 'bien_tap'], ['giam_sat', 'giam_sat'], ['giam_sat_2', 'giam_sat']] as const) {
      ban[k] = seedTk(`${k.replace('_', '-')}@example.com`, vai);
    }
    for (const [k, tkdv] of [['quan_tri', '0193f000-0000-7000-8000-00000000a001'], ['quan_tri_2', '0193f000-0000-7000-8000-00000000a002']] as const) {
      sqlite.prepare('INSERT INTO gan_don_vi (tai_khoan, don_vi, tai_khoan_don_vi, tao_luc, tao_boi) VALUES (?, ?, ?, ?, ?)').run(can(ban[k]).id, DV_THU, tkdv, 'x', 'thu');
    }
    return ban;
  }

  it('mọi cặp (vai trò người làm × vai trò đích × hành động): 403 đúng khi và chỉ khi không được phép; phủ 100% MA_TRAN', async () => {
    const ban = dungBan();
    const vaiCua = (k: string) => k.replace(/_2$/, '');
    expect(new Set(CA.map((c) => c.hd))).toEqual(new Set(Object.keys(MA_TRAN)));
    let soCap = 0;
    for (const nguoi of ['chu', 'quan_tri', 'bien_tap', 'giam_sat']) {
      const b = can(ban[nguoi]);
      for (const ca of CA) {
        const dichs = ca.coDich ? ['chu', 'quan_tri', 'quan_tri_2', 'bien_tap', 'bien_tap_2', 'giam_sat', 'giam_sat_2'] : [''];
        for (const dich of dichs) {
          const coVai = (MA_TRAN[ca.hd] as readonly string[]).includes(nguoi);
          const duocDich = !ca.coDich || (can(ban[dich]).id !== b.id && can(CAP[vaiCua(dich)]) < can(CAP[nguoi]));
          const duong = ca.duong(ca.coDich ? can(ban[dich]).id : '');
          const r = await goi(b, ca.m, ca.nhay ? `/nhay${duong}` : duong, ca.m === 'POST' ? ca.than : undefined);
          const nhan = `${nguoi} → ${ca.hd} ${ca.duong('<dich>')} → ${dich || '-'}: ${String(r.status)} ${r.j.loi ?? ''}`;
          if (coVai && duocDich) expect(r.status, nhan).not.toBe(403);
          else expect(r.status, nhan).toBe(403);
          if (coVai && duocDich && ca.nhay) expect(r.j.loi, nhan).not.toBe('can-xac-thuc-lai');
          soCap++;
        }
      }
    }
    expect(soCap).toBeGreaterThan(250);
  }, 60_000);

  it('thao tác nhạy được phép về quyền nhưng thiếu phiên nhạy ⇒ can-xac-thuc-lai; người không có quyền, dù có phiên nhạy ⇒ khong-du-quyen', async () => {
    const ban = dungBan();
    const chu = can(ban['chu']);
    for (const ca of CA.filter((c) => c.nhay)) {
      const r = await goi(chu, ca.m, `/nhay${ca.duong(can(ban['quan_tri']).id)}`, ca.than, { aud: [AUD] });
      expect(r, ca.hd).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    }
    expect(await goi(can(ban['bien_tap']), 'POST', `/nhay/api/tai-khoan/${can(ban['giam_sat']).id}/khoa`, {})).toMatchObject({ status: 403, j: { loi: 'khong-du-quyen' } });
  });

  it('không ai cấp được vai trò Chủ hệ thống, vai trò ngang mình, hay tự đổi vai trò', async () => {
    const chu = seedChu();
    const qt = seedTk('qt@example.com', 'quan_tri');
    const bt = seedTk('bt@example.com', 'bien_tap');
    for (const [b, dich, vai] of [
      [chu, qt, 'chu'],
      [chu, chu, 'quan_tri'],
      [qt, bt, 'quan_tri'],
      [qt, qt, 'giam_sat'],
    ] as const) {
      expect((await nhayPost(b, `/api/tai-khoan/${dich.id}/vai-tro`, { vai_tro: vai, ly_do: 'thu' }, ['tai_khoan.doi_vai_tro', dich.id, { vai_tro: vai }])).status).toBe(403);
    }
    for (const [b, vai] of [[qt, 'quan_tri'], [chu, 'chu']] as const) {
      expect((await nhayPost(b, '/api/tai-khoan', { email: 'z@example.com', ten: 'Z', vai_tro: vai, ly_do: 'thu' }, ['tai_khoan.moi', 'moi', { email: 'z@example.com', vai_tro: vai }])).status).toBe(403);
    }
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM tai_khoan').get()).toEqual({ c: 3 });
  });

  it('quản trị viên không thấy tài khoản ngang/cao hơn trong danh sách; đích cao hơn không lộ tồn tại (403 như nhau)', async () => {
    const chu = seedChu();
    const qt = seedTk('qt@example.com', 'quan_tri');
    seedTk('qt2@example.com', 'quan_tri');
    seedTk('bt@example.com', 'bien_tap');
    const thay = ((await goi(qt, 'GET', '/api/tai-khoan')).j['tai_khoan'] as { email: string }[]).map((t) => t.email).sort();
    expect(thay).toEqual(['bt@example.com', 'qt@example.com']);
    expect((await goi(qt, 'GET', `/api/tai-khoan/${chu.id}`)).j.loi).toBe('khong-du-quyen');
    expect((await goi(qt, 'GET', '/api/tai-khoan/BBBBBBBBBBBBBBBB')).j.loi).toBe('khong-du-quyen');
  });
});

describe('thêm tài khoản bằng email + vai trò (không liên kết mời)', () => {
  it('chủ thêm biên tập viên: 201 {id}, hiệu lực ngay (vào được), kiểm toán, không trả liên kết/mã', async () => {
    const chu = seedChu();
    const r = await nhayPost(chu, '/api/tai-khoan', { email: 'Bt@Example.com ', ten: 'Bien Tap', vai_tro: 'bien_tap', ly_do: 'nhan su moi' }, ['tai_khoan.moi', 'moi', { email: 'bt@example.com', vai_tro: 'bien_tap' }]);
    expect(r.status).toBe(201);
    expect(Object.keys(r.j)).toEqual(['id']);
    expect(sqlite.prepare('SELECT email, ten, vai_tro, trang_thai, tao_boi FROM tai_khoan WHERE id = ?').get(r.j['id'] as string)).toEqual({ email: 'bt@example.com', ten: 'Bien Tap', vai_tro: 'bien_tap', trang_thai: 'hoat_dong', tao_boi: `tk:${chu.id}` });
    expect((await goi(new Ban('bt@example.com'), 'GET', '/api/toi')).status).toBe(200);
    expect(dongKiemToan().at(-1)).toMatchObject({ ai: `tk:${chu.id}`, hanh_dong: 'tai_khoan.moi', doi_tuong: `tk:${r.j['id'] as string}`, ly_do: 'nhan su moi' });
    expect(JSON.stringify(dongKiemToan())).not.toMatch(/lien_ket|passkey|webauthn/);
  });

  it('một người phát hành: thêm quản trị ⇒ làm ngay (201), cờ hai người tự bật; người kế thêm quản trị ⇒ 202, tài khoản khoá + đề nghị mở khoá; duyệt + 24 giờ ⇒ mở', async () => {
    const chu = seedChu();
    await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM co_he_thong').get()).toEqual({ c: 0 });
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    expect(sqlite.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").get()).toEqual({ gia_tri: '1' });
    expect(demKt('he_thong.bat_hai_nguoi')).toBe(1);

    const email = 'qt2@example.com';
    const r = await nhayPost(chu, '/api/tai-khoan', { email, ten: 'QT2', vai_tro: 'quan_tri', ly_do: 'them quan tri' }, ['tai_khoan.moi', 'moi', { email, vai_tro: 'quan_tri' }]);
    expect(r.status).toBe(202);
    const id = r.j['id'] as string;
    const dn = r.j['de_nghi'] as string;
    expect(trangThai(id)).toBe('khoa');
    expect(sqlite.prepare('SELECT hanh_dong, doi_tuong, trang_thai, boi FROM de_nghi WHERE id = ?').get(dn)).toEqual({ hanh_dong: 'tai_khoan.mo_khoa', doi_tuong: id, trang_thai: 'cho_duyet', boi: chu.id });
    expect(await goi(new Ban(email), 'GET', '/api/toi')).toMatchObject({ status: 403, j: { loi: 'tai-khoan-khoa' } });

    expect((await duyet(chu, dn)).status).toBe(403);
    expect((await duyet(qt, dn)).status).toBe(200);
    expect((await thucHien(chu, dn)).j.loi).toBe('chua-du-24-gio');
    vi.setSystemTime(T0 + GIO24 + 60_000);
    expect((await thucHien(chu, dn)).status).toBe(200);
    expect(trangThai(id)).toBe('hoat_dong');
    expect((await goi(new Ban(email), 'GET', '/api/toi')).status).toBe(200);
    expect((await kiemChuoi(dongKiemToan())).ok).toBe(true);
  });

  it('nhật ký kiểm toán: vai giam_sat xem được tên (không email), kể cả tài khoản đã xoá mềm', async () => {
    const chu = seedChu();
    const gs = seedTk('gs-kt@example.com', 'giam_sat');
    const bt = seedTk('bt-kt@example.com', 'bien_tap');
    expect((await goi(chu, 'POST', `/nhay/api/tai-khoan/${bt.id}/khoa`, {})).status).toBeLessThan(500);
    const r = await goi(gs, 'GET', '/api/kiem-toan');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.j['ten'])).not.toContain('@');
    expect(Object.keys(r.j['ten'] as object)).toContain(`tk:${chu.id}`);
  });

  it('thêm người KHÔNG phát hành (biên tập, giám sát) khi hai người đang bật ⇒ làm ngay', async () => {
    const { chu } = await haiNguoi();
    await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    await taoNguoi(chu, 'gs@example.com', 'giam_sat');
  });

  it('một người phát hành: nâng biên tập viên lên quản trị ⇒ làm ngay, cờ tự bật; hai người bật ⇒ 202, vai trò chưa đổi, người khác duyệt + 24 giờ mới đổi', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const bt2 = seedTk('bt2@example.com', 'bien_tap');
    const nang = (b: Ban) => nhayPost(chu, `/api/tai-khoan/${b.id}/vai-tro`, { vai_tro: 'quan_tri', ly_do: 'nang quyen' }, ['tai_khoan.doi_vai_tro', b.id, { vai_tro: 'quan_tri' }]);
    expect((await nang(bt)).status).toBe(200);
    expect(vaiTro(bt.id)).toBe('quan_tri');
    expect(sqlite.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").get()).toEqual({ gia_tri: '1' });

    const r = await nang(bt2);
    expect(r.status).toBe(202);
    expect(vaiTro(bt2.id)).toBe('bien_tap');
    expect((await duyet(bt, r.j['de_nghi'] as string)).status).toBe(200);
    vi.setSystemTime(T0 + GIO24 + 60_000);
    expect((await thucHien(chu, r.j['de_nghi'] as string)).status).toBe(200);
    expect(vaiTro(bt2.id)).toBe('quan_tri');
  });

  // Rà opus QT2b C1: email là danh tính - đề nghị nâng vai trò được duyệt cho người P rồi đổi email đích sang hộp thư kẻ tấn công (đổi email
  // người KHÔNG phát hành làm ngay) thì đề nghị phải hết dùng được, cả trước lẫn sau khi duyệt.
  it('đổi email đích sau khi tạo/duyệt đề nghị nâng vai trò ⇒ duyệt và thực hiện bị từ chối (409), vai trò không đổi', async () => {
    const { chu, qt } = await haiNguoi();
    const bt = seedTk('p@example.com', 'bien_tap');
    const bt2 = seedTk('p2@example.com', 'bien_tap');
    const nang = (b: Ban) => nhayPost(chu, `/api/tai-khoan/${b.id}/vai-tro`, { vai_tro: 'quan_tri', ly_do: 'nang quyen' }, ['tai_khoan.doi_vai_tro', b.id, { vai_tro: 'quan_tri' }]);
    const doiEmail = (b: Ban, email: string) => nhayPost(chu, `/api/tai-khoan/${b.id}/email`, { email, ly_do: 'doi' }, ['tai_khoan.doi_email', b.id, { email }]);
    // Sau khi duyệt.
    const id = (await nang(bt)).j['de_nghi'] as string;
    expect((await duyet(qt, id)).status).toBe(200);
    expect((await doiEmail(bt, 'ke-tan-cong@example.com')).status).toBe(200);
    vi.setSystemTime(T0 + GIO24 + 60_000);
    expect((await thucHien(chu, id)).j.loi).toBe('dich-da-doi');
    expect(vaiTro(bt.id)).toBe('bien_tap');
    // Trước khi duyệt: người duyệt ký lên vân tay cũ (email P) cũng không được.
    const id2 = (await nang(bt2)).j['de_nghi'] as string;
    const bamCu = await bamDeNghi(qt, id2, 'de_nghi.duyet');
    expect((await doiEmail(bt2, 'ke-tan-cong-2@example.com')).status).toBe(200);
    expect((await nhayPost(qt, `/api/de-nghi/${id2}/duyet`, { ly_do: 'dong y' }, bamCu)).j.loi).toBe('dich-da-doi');
    expect(sqlite.prepare('SELECT trang_thai FROM de_nghi WHERE id = ?').get(id2)).toEqual({ trang_thai: 'cho_duyet' });
  });

  it('đề nghị tạo trước QT2b (chưa có van_tay_dich) ⇒ không duyệt được (409 de-nghi-cu)', async () => {
    const { chu, qt } = await haiNguoi();
    const bt = seedTk('p@example.com', 'bien_tap');
    const id = (await nhayPost(chu, `/api/tai-khoan/${bt.id}/vai-tro`, { vai_tro: 'quan_tri', ly_do: 'nang' }, ['tai_khoan.doi_vai_tro', bt.id, { vai_tro: 'quan_tri' }])).j['de_nghi'] as string;
    sqlite.prepare('UPDATE de_nghi SET van_tay_dich = NULL WHERE id = ?').run(id);
    expect((await duyet(qt, id)).j.loi).toBe('de-nghi-cu');
  });

  it('hạ vai trò, khoá, xoá, đổi email người phát hành ⇒ 202 khi hai người bật; thao tác trên người không phát hành ⇒ làm ngay', async () => {
    const { chu, qt } = await haiNguoi();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const cho = (duong: string, than: Record<string, unknown>, hd: HD) => nhayPost(chu, duong, { ly_do: 'thu', ...than }, hd);
    expect((await cho(`/api/tai-khoan/${qt.id}/vai-tro`, { vai_tro: 'bien_tap' }, ['tai_khoan.doi_vai_tro', qt.id, { vai_tro: 'bien_tap' }])).status).toBe(202);
    expect((await cho(`/api/tai-khoan/${qt.id}/khoa`, {}, ['tai_khoan.khoa', qt.id, {}])).status).toBe(202);
    expect((await cho(`/api/tai-khoan/${qt.id}/xoa`, {}, ['tai_khoan.xoa', qt.id, {}])).status).toBe(202);
    expect((await cho(`/api/tai-khoan/${qt.id}/email`, { email: 'qt-moi@example.com' }, ['tai_khoan.doi_email', qt.id, { email: 'qt-moi@example.com' }])).status).toBe(202);
    expect(trangThai(qt.id)).toBe('hoat_dong');
    expect(vaiTro(qt.id)).toBe('quan_tri');
    expect(sqlite.prepare('SELECT email FROM tai_khoan WHERE id = ?').get(qt.id)).toEqual({ email: 'qt@example.com' });
    expect((await cho(`/api/tai-khoan/${bt.id}/khoa`, {}, ['tai_khoan.khoa', bt.id, {}])).status).toBe(200);
    expect((await cho(`/api/tai-khoan/${bt.id}/email`, { email: 'bt-moi@example.com' }, ['tai_khoan.doi_email', bt.id, { email: 'bt-moi@example.com' }])).status).toBe(200);
  });

  it('đổi email người phát hành: qua đề nghị; sau khi thực hiện email mới vào được, email cũ ⇒ chua-duoc-cap-vai-tro; người duyệt thấy đủ nội dung', async () => {
    const { chu, qt } = await haiNguoi();
    const qt3 = seedTk('qt3@example.com', 'quan_tri');
    const r = await nhayPost(chu, `/api/tai-khoan/${qt.id}/email`, { email: 'qt-moi@example.com', ly_do: 'doi hop thu' }, ['tai_khoan.doi_email', qt.id, { email: 'qt-moi@example.com' }]);
    expect(r.status).toBe(202);
    const id = r.j['de_nghi'] as string;
    // Người bị tác động không tự huỷ/duyệt đề nghị nhắm vào mình.
    expect((await huyDn(qt, id)).status).toBe(403);
    expect((await duyet(qt, id)).status).toBe(403);
    const ds = (await goi(qt3, 'GET', '/api/de-nghi')).j['de_nghi'] as Record<string, unknown>[];
    expect(ds[0]).toMatchObject({ doi_tuong_ten: 'qt <qt@example.com>', boi_ten: 'Chu He Thong <chu@example.com>', noi_dung: { email: 'qt-moi@example.com' }, noi_dung_goc: '{"email":"qt-moi@example.com"}' });
    expect((await duyet(qt3, id)).status).toBe(200);
    vi.setSystemTime(T0 + GIO24 + 60_000);
    expect((await thucHien(chu, id)).status).toBe(200);
    expect((await goi(new Ban('qt-moi@example.com'), 'GET', '/api/toi')).status).toBe(200);
    expect((await goi(qt, 'GET', '/api/toi')).j.loi).toBe('chua-duoc-cap-vai-tro');
    // Người thứ ba (không liên quan) huỷ được đề nghị còn chờ.
    const r2 = await nhayPost(chu, `/api/tai-khoan/${qt3.id}/email`, { email: 'qt3-moi@example.com', ly_do: 'doi hop thu' }, ['tai_khoan.doi_email', qt3.id, { email: 'qt3-moi@example.com' }]);
    expect(r2.status).toBe(202);
    expect((await huyDn(chu, r2.j['de_nghi'] as string)).status).toBe(200);
  });

  it('mở khoá / khôi phục người phát hành đang khoá hoặc đã xoá ⇒ 202 khi hai người bật; người không phát hành ⇒ làm ngay', async () => {
    const { chu } = await haiNguoi();
    const khoa = seedTk('khoa@example.com', 'quan_tri', 'khoa');
    const xoa = seedTk('xoa@example.com', 'quan_tri', 'hoat_dong', '2026-12-01T00:00:00Z');
    const btKhoa = seedTk('btk@example.com', 'bien_tap', 'khoa');
    const btXoa = seedTk('btx@example.com', 'bien_tap', 'hoat_dong', '2026-12-01T00:00:00Z');
    expect((await nhayPost(chu, `/api/tai-khoan/${khoa.id}/mo-khoa`, { ly_do: 'mo khoa' }, ['tai_khoan.mo_khoa', khoa.id, {}])).status).toBe(202);
    expect((await nhayPost(chu, `/api/tai-khoan/${xoa.id}/khoi-phuc`, { ly_do: 'khoi phuc' }, ['tai_khoan.khoi_phuc', xoa.id, {}])).status).toBe(202);
    expect(trangThai(khoa.id)).toBe('khoa');
    expect((await nhayPost(chu, `/api/tai-khoan/${btKhoa.id}/mo-khoa`, { ly_do: 'mo khoa' }, ['tai_khoan.mo_khoa', btKhoa.id, {}])).status).toBe(200);
    expect((await nhayPost(chu, `/api/tai-khoan/${btXoa.id}/khoi-phuc`, { ly_do: 'khoi phuc' }, ['tai_khoan.khoi_phuc', btXoa.id, {}])).status).toBe(200);
  });

  it('email trùng theo chuẩn hoá Gmail (bỏ dấu chấm, bỏ +nhãn) ⇒ 409 email-da-co; miền khác không gộp; đổi email sang địa chỉ trùng ⇒ 409', async () => {
    const chu = seedChu();
    seedTk('ab@gmail.com', 'giam_sat');
    const them = (email: string) => nhayPost(chu, '/api/tai-khoan', { email, ten: 'X', vai_tro: 'giam_sat', ly_do: 'thu' }, ['tai_khoan.moi', 'moi', { email, vai_tro: 'giam_sat' }]);
    for (const e of ['a.b+x@gmail.com', 'a.b@gmail.com', 'ab+nhan@googlemail.com', 'ab@gmail.com', 'chu@example.com']) expect(await them(e), e).toMatchObject({ status: 409, j: { loi: 'email-da-co' } });
    expect((await them('a.b@example.com')).status).toBe(201);
    expect((await them('ab@example.com')).status).toBe(201);
    expect(khoaTrungEmail('a.b+x@gmail.com')).toBe('ab@gmail.com');
    const bt = seedTk('bt@example.com', 'bien_tap');
    expect(await nhayPost(chu, `/api/tai-khoan/${bt.id}/email`, { email: 'a.b+y@gmail.com', ly_do: 'doi' }, ['tai_khoan.doi_email', bt.id, { email: 'a.b+y@gmail.com' }])).toMatchObject({ status: 409, j: { loi: 'email-da-co' } });
  });

  it('dữ liệu sai ⇒ 400 đúng mã: email, tên, lý do; vai trò không hợp lệ ⇒ 403', async () => {
    const chu = seedChu();
    const them = (than: Record<string, unknown>) => nhayPost(chu, '/api/tai-khoan', { email: 'x@example.com', ten: 'X', vai_tro: 'giam_sat', ly_do: 'thu', ...than }, ['tai_khoan.moi', 'moi', { email: 'x@example.com', vai_tro: 'giam_sat' }]);
    expect((await them({ email: 'khong-phai-email' })).j.loi).toBe('email');
    expect((await them({ email: 5 })).j.loi).toBe('email');
    expect((await them({ ten: '   ' })).j.loi).toBe('ten');
    expect((await them({ ly_do: 'ab' })).j.loi).toBe('ly-do');
    expect((await them({ vai_tro: 'root' })).status).toBe(403);
    expect((await them({ vai_tro: undefined })).status).toBe(403);
  });

  it('sai kiểu nội dung ⇒ 415; thân không phải đối tượng JSON ⇒ 400; thân quá 16 KiB gửi theo luồng ⇒ 413', async () => {
    const chu = seedChu();
    const h = { origin: ORIGIN, 'x-tmy-yeu-cau': '1' };
    expect((await chay(new Request(`${ORIGIN}/api/danh-ba/nhom`, { method: 'POST', headers: { ...h, 'content-type': 'text/plain' }, body: '{}' }), chu, false, {})).status).toBe(415);
    expect((await chay(new Request(`${ORIGIN}/api/danh-ba/nhom`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: '[1]' }), chu, false, {})).status).toBe(400);
    const khoi = new TextEncoder().encode('a'.repeat(4096));
    let daGui = 0;
    const luong = new ReadableStream<Uint8Array>({
      pull(c) {
        daGui++;
        c.enqueue(khoi);
      },
    });
    const req = new Request(`${ORIGIN}/api/danh-ba/nhom`, { method: 'POST', headers: h, body: luong, duplex: 'half' } as RequestInit);
    expect((await chay(req, chu, false, {})).status).toBe(413);
    expect(daGui).toBeLessThan(10);
  });
});

describe('băm hành động (L6-A)', () => {
  it('bamHanhDong: khoá sắp xếp, không phụ thuộc thứ tự; khớp công thức sha256(JSON [loai, doi_tuong, [[khoá, giá trị]...]])', async () => {
    const mau = createHash('sha256').update(JSON.stringify(['tai_khoan.doi_vai_tro', 'abc', [['a', '1'], ['vai_tro', 'quan_tri']]])).digest('hex');
    expect(await bamHanhDong('tai_khoan.doi_vai_tro', 'abc', { vai_tro: 'quan_tri', a: '1' })).toBe(mau);
    expect(await bamHanhDong('tai_khoan.doi_vai_tro', 'abc', { a: '1', vai_tro: 'quan_tri' })).toBe(mau);
    expect(await bamHanhDong('x', 'y', {})).not.toBe(await bamHanhDong('x', 'z', {}));
  });

  it('thiếu / sai định dạng ⇒ 400 bam-hanh-dong; không khớp (loại, đối tượng hoặc nội dung khác) ⇒ 409 hanh-dong-da-doi; không ghi gì', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const truoc = dongKiemToan().length;
    const khoa = (bam: unknown) => nhayPost(chu, `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'thu bam', ...(bam === undefined ? {} : { bam_hanh_dong: bam }) });
    for (const sai of [undefined, 5, null, '', 'abc', 'A'.repeat(64), 'g'.repeat(64), '0'.repeat(63), '0'.repeat(65), (await bamHanhDong('tai_khoan.khoa', bt.id, {})).toUpperCase()]) {
      expect(await khoa(sai), String(sai)).toMatchObject({ status: 400, j: { loi: 'bam-hanh-dong' } });
    }
    for (const lech of [
      await bamHanhDong('tai_khoan.xoa', bt.id, {}),
      await bamHanhDong('tai_khoan.khoa', 'BBBBBBBBBBBBBBBB', {}),
      await bamHanhDong('tai_khoan.khoa', bt.id, { them: 'x' }),
      '0'.repeat(64),
    ]) {
      expect(await khoa(lech)).toMatchObject({ status: 409, j: { loi: 'hanh-dong-da-doi' } });
    }
    expect(trangThai(bt.id)).toBe('hoat_dong');
    expect(dongKiemToan()).toHaveLength(truoc);
    expect((await khoa(await bamHanhDong('tai_khoan.khoa', bt.id, {}))).status).toBe(200);
  });

  it('băm gắn nội dung: đổi vai trò/email khác với nội dung đã băm ⇒ 409', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    const bam = await bamHanhDong('tai_khoan.doi_vai_tro', bt.id, { vai_tro: 'giam_sat' });
    expect((await nhayPost(chu, `/api/tai-khoan/${bt.id}/vai-tro`, { vai_tro: 'quan_tri', ly_do: 'thu', bam_hanh_dong: bam })).j.loi).toBe('hanh-dong-da-doi');
    expect(vaiTro(bt.id)).toBe('bien_tap');
    expect((await nhayPost(chu, `/api/tai-khoan/${bt.id}/vai-tro`, { vai_tro: 'giam_sat', ly_do: 'thu', bam_hanh_dong: bam })).status).toBe(200);
    const bamEmail = await bamHanhDong('tai_khoan.doi_email', bt.id, { email: 'a@example.com' });
    expect((await nhayPost(chu, `/api/tai-khoan/${bt.id}/email`, { email: 'b@example.com', ly_do: 'thu', bam_hanh_dong: bamEmail })).j.loi).toBe('hanh-dong-da-doi');
  });

  it('băm của duyệt/thực hiện/huỷ đề nghị tính từ noi_dung_goc (chuỗi đúng như lưu); chuỗi JSON dàn lại khác ⇒ 409', async () => {
    const { chu, qt } = await haiNguoi();
    const r = await nhayPost(chu, `/api/tai-khoan/${qt.id}/email`, { email: 'qt-moi@example.com', ly_do: 'doi' }, ['tai_khoan.doi_email', qt.id, { email: 'qt-moi@example.com' }]);
    const id = r.j['de_nghi'] as string;
    const qt3 = seedTk('qt3@example.com', 'quan_tri');
    const [, , nd] = await bamDeNghi(qt3, id, 'de_nghi.duyet');
    expect(nd['noi_dung']).toBe('{"email":"qt-moi@example.com"}');
    const dan = await bamHanhDong('de_nghi.duyet', id, { ...nd, noi_dung: '{ "email": "qt-moi@example.com" }' });
    expect((await nhayPost(qt3, `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y', bam_hanh_dong: dan })).j.loi).toBe('hanh-dong-da-doi');
    const khac = await bamHanhDong('de_nghi.thuc_hien', id, nd);
    expect((await nhayPost(qt3, `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y', bam_hanh_dong: khac })).j.loi).toBe('hanh-dong-da-doi');
    expect((await nhayPost(qt3, `/api/de-nghi/${id}/duyet`, { ly_do: 'dong y' })).j.loi).toBe('bam-hanh-dong');
    expect((await duyet(qt3, id)).status).toBe(200);
    expect(sqlite.prepare('SELECT trang_thai, duyet_boi FROM de_nghi WHERE id = ?').get(id)).toEqual({ trang_thai: 'da_duyet', duyet_boi: qt3.id });
  });
});

describe('luật hai người (đề nghị, duyệt, chờ 24 giờ)', () => {
  it('cờ tự bật khi có hai người phát hành; khoá người phát hành ⇒ đề nghị, người thứ ba duyệt, chờ 24 giờ, rồi mới khoá', async () => {
    const { chu, qt } = await haiNguoi();
    const qt2 = seedTk('qt2@example.com', 'quan_tri');
    const dn = await nhayPost(chu, `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' }, ['tai_khoan.khoa', qt.id, {}]);
    expect(dn.status).toBe(202);
    const id = dn.j['de_nghi'] as string;
    expect(dn.j['cho_den']).toBe(new Date(T0 + GIO24).toISOString());
    expect((await goi(qt, 'GET', '/api/toi')).status).toBe(200); // chưa làm

    // Người đề nghị và người bị tác động không duyệt được.
    expect((await duyet(chu, id)).status).toBe(403);
    expect((await duyet(qt, id)).status).toBe(403);
    expect((await duyet(qt2, id)).status).toBe(200);
    expect((await duyet(qt2, id)).j.loi).toBe('trang-thai');
    expect((await thucHien(chu, id)).j.loi).toBe('chua-du-24-gio');
    vi.setSystemTime(T0 + GIO24 + 60_000);
    // Chỉ người đề nghị thực hiện.
    expect((await thucHien(qt2, id)).status).toBe(403);
    expect((await thucHien(chu, id)).status).toBe(200);
    expect(trangThai(qt.id)).toBe('khoa');
    // Khoá có hiệu lực ngay ở request kế, không cần thu hồi phiên.
    expect(await goi(qt, 'GET', '/api/toi')).toMatchObject({ status: 403, j: { loi: 'tai-khoan-khoa' } });
    // Cờ bền: vẫn bật dù số người phát hành giảm.
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
    expect((await kiemChuoi(dongKiemToan())).ok).toBe(true);
  }, 30_000);

  it('bật lại chế độ hai người: chưa đủ hai người ⇒ 409; đủ ⇒ làm ngay; đang bật ⇒ 409; tắt luôn qua đề nghị, chưa bật ⇒ 409', async () => {
    const chu = seedChu();
    const bat = () => nhayPost(chu, '/api/he-thong/hai-nguoi/bat', { ly_do: 'tang an toan' }, ['he_thong.bat_hai_nguoi', 'co:hai_nguoi', {}]);
    const tat = () => nhayPost(chu, '/api/he-thong/hai-nguoi/tat', { ly_do: 'giam' }, ['he_thong.tat_hai_nguoi', 'co:hai_nguoi', {}]);
    expect((await bat()).j.loi).toBe('chua-du-hai-nguoi');
    expect((await tat()).j.loi).toBe('chua-bat');
    seedTk('qt@example.com', 'quan_tri');
    await capNhatCoHaiNguoi(env.DB, Date.now());
    sqlite.exec("UPDATE co_he_thong SET gia_tri = '0' WHERE khoa = 'hai_nguoi'"); // giả lập đã tắt qua đề nghị
    expect((await bat()).status).toBe(200);
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
    expect((await bat()).j.loi).toBe('da-bat');
    expect((await tat()).status).toBe(202);
    expect((await goi(chu, 'GET', '/api/toi')).j['che_do_hai_nguoi']).toBe(true);
  });

  it('đủ hai người mà dòng cờ chưa kịp ghi ⇒ vẫn áp luật hai người; tạo trùng ⇒ 409; quá 7 ngày ⇒ không hiện', async () => {
    const { chu, qt } = await haiNguoi();
    sqlite.exec('DELETE FROM co_he_thong');
    const khoa = () => nhayPost(chu, `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' }, ['tai_khoan.khoa', qt.id, {}]);
    expect((await khoa()).status).toBe(202);
    expect((await khoa()).j.loi).toBe('de-nghi-da-co');
    expect((await goi(chu, 'GET', '/api/de-nghi')).j['de_nghi']).toHaveLength(1);
    vi.setSystemTime(T0 + 7 * 24 * 3600_000 + 60_000);
    expect((await goi(chu, 'GET', '/api/de-nghi')).j['de_nghi']).toHaveLength(0);
  });

  describe('hồi quy theo rà độc lập QT2', () => {
    // Dựng: chu + qt (đích) + qt2 (người duyệt), cờ hai người bật, một đề nghị khoá qt đã được qt2 duyệt, đã qua 24 giờ.
    async function deNghiDaDuyet() {
      const { chu, qt } = await haiNguoi();
      const qt2 = seedTk('qt2@example.com', 'quan_tri');
      const id = (await nhayPost(chu, `/api/tai-khoan/${qt.id}/khoa`, { ly_do: 'nghi bi chiem' }, ['tai_khoan.khoa', qt.id, {}])).j['de_nghi'] as string;
      expect((await duyet(qt2, id)).status).toBe(200);
      vi.setSystemTime(T0 + GIO24 + 60_000);
      // Băm của "thực hiện" tính trước (đề nghị quá 7 ngày hoặc người xem hết quyền thì không còn hiện trong danh sách).
      const hdTh = await bamDeNghi(chu, id, 'de_nghi.thuc_hien');
      return { chu, qt, qt2, id, hdTh };
    }

    it('thực hiện hai lần song song ⇒ chỉ một lần có hiệu lực, một dòng kiểm toán', async () => {
      const { chu, id } = await deNghiDaDuyet();
      const hd = await bamDeNghi(chu, id, 'de_nghi.thuc_hien');
      const kq = await Promise.all([1, 2].map(() => nhayPost(chu, `/api/de-nghi/${id}/thuc-hien`, {}, hd)));
      expect(kq.map((k) => k.status).sort()).toEqual([200, 409]);
      expect(demKt('tai_khoan.khoa')).toBe(1);
    });

    it('huỷ chạy song song với thực hiện ⇒ đúng một bên thắng, không bao giờ cả hai', async () => {
      const { chu, qt, qt2, id } = await deNghiDaDuyet();
      const hdTh = await bamDeNghi(chu, id, 'de_nghi.thuc_hien');
      const hdHuy = await bamDeNghi(qt2, id, 'de_nghi.huy');
      const [th, h] = await Promise.all([nhayPost(chu, `/api/de-nghi/${id}/thuc-hien`, {}, hdTh), nhayPost(qt2, `/api/de-nghi/${id}/huy`, {}, hdHuy)]);
      expect([th.status, h.status].sort()).toEqual([200, 409]);
      expect(trangThai(qt.id)).toBe(th.status === 200 ? 'khoa' : 'hoat_dong');
      expect(demKt('tai_khoan.khoa') + demKt('de_nghi.huy')).toBe(1);
    });

    it('người duyệt bị khoá trong lúc chờ, hoặc quá 7 ngày ⇒ không thực hiện được', async () => {
      const { chu, qt2, id, hdTh } = await deNghiDaDuyet();
      const thuc = () => nhayPost(chu, `/api/de-nghi/${id}/thuc-hien`, {}, hdTh);
      sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'khoa' WHERE id = ?").run(qt2.id);
      expect((await thuc()).j.loi).toBe('nguoi-duyet-het-hieu-luc');
      sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'hoat_dong' WHERE id = ?").run(qt2.id);
      vi.setSystemTime(T0 + 7 * 24 * 3600_000 + 60_000);
      expect((await thuc()).j.loi).toBe('de-nghi-het-han');
    });

    it('người duyệt bị hạ vai trò trong lúc chờ ⇒ hết hiệu lực; người thực hiện bị hạ quyền ⇒ 403', async () => {
      const { chu, qt2, id, hdTh } = await deNghiDaDuyet();
      const thuc = () => nhayPost(chu, `/api/de-nghi/${id}/thuc-hien`, {}, hdTh);
      sqlite.prepare("UPDATE tai_khoan SET vai_tro = 'bien_tap' WHERE id = ?").run(qt2.id);
      expect((await thuc()).j.loi).toBe('nguoi-duyet-het-hieu-luc');
      sqlite.prepare("UPDATE tai_khoan SET vai_tro = 'quan_tri' WHERE id = ?").run(qt2.id);
      sqlite.prepare("UPDATE tai_khoan SET vai_tro = 'giam_sat' WHERE id = ?").run(chu.id);
      expect((await thuc()).status).toBe(403);
    });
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
  const chaySql = (sql: string, ...ts: string[]) => () => void sqlite.prepare(sql).run(...ts);

  it('người làm bị khoá/hạ vai trò/đổi email/xoá, đích được nâng vai trò hoặc đổi email ngay trước lô ghi ⇒ 409 xung-dot, không ghi gì', async () => {
    seedChu();
    const qt = seedTk('qt@example.com', 'quan_tri');
    const bt = seedTk('bt@example.com', 'bien_tap');
    await capNhatCoHaiNguoi(env.DB, Date.now()); // cờ hai người ghi trước (nếu không, dòng kiểm toán tự bật cờ lẫn vào phép đếm)
    const ca: [string, string, string][] = [
      ['UPDATE tai_khoan SET trang_thai = ? WHERE id = ?', 'khoa', qt.id],
      ['UPDATE tai_khoan SET vai_tro = ? WHERE id = ?', 'giam_sat', qt.id],
      ['UPDATE tai_khoan SET email = ? WHERE id = ?', 'qt-khac@example.com', qt.id],
      ['UPDATE tai_khoan SET xoa_luc = ? WHERE id = ?', '2026-12-17T08:00:00Z', qt.id],
      ['UPDATE tai_khoan SET vai_tro = ? WHERE id = ?', 'quan_tri', bt.id],
      ['UPDATE tai_khoan SET email = ? WHERE id = ?', 'bt-khac@example.com', bt.id],
    ];
    for (const [sql, gt, id] of ca) {
      for (const [duong, than, hd] of [
        [`/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'dua nhau' }, ['tai_khoan.khoa', bt.id, {}]],
        [`/api/tai-khoan/${bt.id}`, { ten: 'Ten moi' }, undefined],
      ] as [string, Record<string, unknown>, HD | undefined][]) {
        const truoc = dongKiemToan().length;
        chenTruocLo(chaySql(sql, gt, id));
        const r = hd ? await nhayPost(qt, duong, than, hd) : await goi(qt, 'POST', duong, than);
        expect(r.j.loi, `${sql} ${duong}`).toBe('xung-dot');
        expect(dongKiemToan()).toHaveLength(truoc);
        sqlite.prepare("UPDATE tai_khoan SET email = 'qt@example.com', trang_thai = 'hoat_dong', vai_tro = 'quan_tri', xoa_luc = NULL WHERE id = ?").run(qt.id);
        sqlite.prepare("UPDATE tai_khoan SET email = 'bt@example.com', trang_thai = 'hoat_dong', vai_tro = 'bien_tap' WHERE id = ?").run(bt.id);
      }
    }
    expect((await nhayPost(qt, `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'binh thuong' }, ['tai_khoan.khoa', bt.id, {}])).status).toBe(200);
  });

  it('luật hai người đổi trạng thái giữa lúc đọc và lúc ghi (xuất hiện người phát hành thứ hai) ⇒ 409, không lọt qua luật hai người', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    chenTruocLo(() => {
      sqlite.prepare("UPDATE tai_khoan SET vai_tro = 'quan_tri' WHERE id = ?").run(bt.id);
    });
    const r = await nhayPost(chu, `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'dua nhau' }, ['tai_khoan.khoa', bt.id, {}]);
    expect(r.j.loi).toBe('xung-dot');
    expect(trangThai(bt.id)).toBe('hoat_dong');
  });

  it('thêm người: hai yêu cầu cùng email chạy song song ⇒ không tạo trùng (UNIQUE giữ dữ liệu đúng)', async () => {
    const chu = seedChu();
    const them = () => nhayPost(chu, '/api/tai-khoan', { email: 'bt@example.com', ten: 'BT', vai_tro: 'bien_tap', ly_do: 'thu' }, ['tai_khoan.moi', 'moi', { email: 'bt@example.com', vai_tro: 'bien_tap' }]);
    const kq = await Promise.allSettled([them(), them()]);
    expect(kq.filter((k) => k.status === 'fulfilled' && k.value.status === 201)).toHaveLength(1);
    expect(sqlite.prepare("SELECT COUNT(*) AS c FROM tai_khoan WHERE email = 'bt@example.com'").get()).toEqual({ c: 1 });
  });

  // Hồi quy (rà test QT2b): hai yêu cầu song song cùng email đều qua `emailDaCo`, lô thua vi phạm UNIQUE(tai_khoan.email) - trước đây ra 500.
  it('thêm người song song cùng email: yêu cầu thua phải nhận 409 email-da-co (không ném lỗi, không 500)', async () => {
    const chu = seedChu();
    const them = () => nhayPost(chu, '/api/tai-khoan', { email: 'bt@example.com', ten: 'BT', vai_tro: 'bien_tap', ly_do: 'thu' }, ['tai_khoan.moi', 'moi', { email: 'bt@example.com', vai_tro: 'bien_tap' }]);
    const kq = await Promise.all([them(), them()]);
    expect(kq.map((k) => k.status).sort()).toEqual([201, 409]);
  });
});

describe('nhật ký kiểm toán chuỗi băm (L7)', () => {
  it('mọi thao tác ghi dòng kiểm toán, chuỗi đúng; sửa/xoá bị chặn; giả mạo ⇒ phát hiện', async () => {
    const chu = seedChu();
    await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    const r = await goi(chu, 'GET', '/api/kiem-toan/kiem-chuoi');
    expect(r.j).toMatchObject({ ok: true, hong_tai: null });
    const ds = dongKiemToan().map((d) => d.hanh_dong);
    expect(ds).toEqual(expect.arrayContaining(['tai_khoan.tao_chu_dau_tien', 'tai_khoan.moi', 'he_thong.bat_hai_nguoi']));
    expect(ds.some((h) => /kich_hoat|passkey|dang_nhap|loi_moi|phien/.test(h))).toBe(false);
    const nk = (await goi(chu, 'GET', '/api/kiem-toan')).j;
    expect(nk['dong']).toHaveLength(ds.length);
    // Tên kèm theo chỉ là tên hiển thị của mã có trong trang, không lộ email (vai giam_sat cũng xem được nhật ký).
    expect(Object.keys(nk['ten'] as object)).toContain(`tk:${chu.id}`);
    expect(JSON.stringify(nk['ten'])).not.toContain('@');
    expect(() => { sqlite.exec("UPDATE kiem_toan SET ly_do = 'sua' WHERE id = 1"); }).toThrow(/chi-them/);
    expect(() => { sqlite.exec('DELETE FROM kiem_toan WHERE id = 1'); }).toThrow(/chi-them/);
    sqlite.exec("DROP TRIGGER kiem_toan_khong_sua; UPDATE kiem_toan SET ly_do = 'gia' WHERE id = 2");
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: false, hong_tai: 2 });
    expect((await goi(chu, 'GET', '/api/kiem-toan/kiem-chuoi')).j).toMatchObject({ ok: false, hong_tai: 2 });
  });

  it('bộ lọc và phân trang: mã đầy đủ hoặc cả nhóm, người, khoảng giờ; sai khuôn ⇒ 400 chứ không trả danh sách chưa lọc', async () => {
    const chu = seedChu();
    vi.setSystemTime(T0 + 3600_000);
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    const loc = async (q: string) => (await goi(chu, 'GET', `/api/kiem-toan?${q}`)).j['dong'] as DongDaGhi[];
    expect((await loc('hanh_dong=tai_khoan.moi')).map((d) => d.hanh_dong)).toEqual(['tai_khoan.moi']);
    expect(new Set((await loc('hanh_dong=tai_khoan')).map((d) => d.hanh_dong))).toEqual(new Set(['tai_khoan.moi', 'tai_khoan.tao_chu_dau_tien']));
    expect(await loc('hanh_dong=tai_kho')).toEqual([]);
    const cuaChu = await loc(`ai=tk:${chu.id}`);
    expect(cuaChu.length).toBeGreaterThan(0);
    expect(cuaChu.every((d) => d.ai === `tk:${chu.id}`)).toBe(true);
    expect(await loc(`ai=tk:${qt.id}`)).toEqual([]);
    expect((await loc('den=2026-12-17T08:30:00Z')).map((d) => d.hanh_dong)).toEqual(['tai_khoan.tao_chu_dau_tien']);
    expect((await loc('tu=2026-12-17T08:30:00Z')).map((d) => d.hanh_dong)).not.toContain('tai_khoan.tao_chu_dau_tien');
    expect(await loc('hanh_dong=&ai=')).toHaveLength(dongKiemToan().length);
    for (const q of ['truoc=0', 'truoc=-1', 'truoc=abc', 'hanh_dong=%25', "ai=a'%20OR%201=1", 'tu=2026-12-17', 'den=2026-99-99T00:00:00Z']) {
      expect(await goi(chu, 'GET', `/api/kiem-toan?${q}`), q).toMatchObject({ status: 400, j: { loi: 'tham-so' } });
    }
    for (let i = 0; i < 120; i++) await ghiLo(env.DB, [], { luc: new Date(Date.now()).toISOString(), ai: 'he-thong', hanh_dong: 'thu.trang', doi_tuong: `so:${String(i)}`, ly_do: null, truoc: null, sau: null });
    const t1 = (await goi(chu, 'GET', '/api/kiem-toan?hanh_dong=thu')).j as unknown as { dong: DongDaGhi[]; con: boolean };
    expect([t1.dong.length, t1.con]).toEqual([100, true]);
    const t2 = (await goi(chu, 'GET', `/api/kiem-toan?hanh_dong=thu&truoc=${String(t1.dong.at(-1)?.id)}`)).j as unknown as { dong: DongDaGhi[]; con: boolean };
    expect([t2.dong.length, t2.con]).toEqual([20, false]);
    expect(new Set(t1.dong.concat(t2.dong).map((d) => d.id)).size).toBe(120);
    // Đủ cột băm để kiểm lại chuỗi ngoài máy chủ.
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
    expect(Object.keys(can(t1.dong[0])).sort()).toEqual(Object.keys(can(dongKiemToan()[0])).sort());
  });

  it('truy cập bị từ chối: một dòng mỗi người mỗi ngày, email che bớt, tài khoản khoá ghi theo mã; hiện ở số liệu vận hành', async () => {
    const chu = seedChu();
    const khoa = seedTk('khoa@example.com', 'bien_tap', 'khoa');
    for (let i = 0; i < 5; i++) {
      expect((await goi(null, 'GET', '/api/toi', undefined, { email: 'nguoi.la@example.com' })).status).toBe(403);
      expect((await goi(khoa, 'GET', '/api/toi')).j.loi).toBe('tai-khoan-khoa');
    }
    const tc = dongKiemToan().filter((d) => d.hanh_dong === 'truy_cap.tu_choi');
    expect(tc.map((d) => [d.ai, d.doi_tuong, d.ly_do])).toEqual([
      ['he-thong', 'email:n***@example.com', 'chua-duoc-cap-vai-tro'],
      ['he-thong', `tk:${khoa.id}`, 'tai-khoan-khoa'],
    ]);
    expect(JSON.stringify(dongKiemToan())).not.toContain('nguoi.la@');
    // Lượt lặp không ghi D1 thêm lần nào (không đốt hạn mức ghi): mỗi người đúng một dấu, đếm không tăng.
    expect(sqlite.prepare('SELECT dem FROM dem_tan_suat').all()).toEqual([{ dem: 1 }, { dem: 1 }]);
    vi.setSystemTime(T0 + 25 * 3600_000);
    await goi(khoa, 'GET', '/api/toi');
    expect(demKt('truy_cap.tu_choi')).toBe(3);
    const vh = (await goi(chu, 'GET', '/api/van-hanh')).j as unknown as { so_ngay: number; su_kien: { hanh_dong: string; so: number }[] };
    expect(vh.so_ngay).toBe(7);
    expect(vh.su_kien).toMatchObject([{ hanh_dong: 'truy_cap.tu_choi', so: 3 }]);
    // Ra ngoài cửa sổ 7 ngày thì không đếm nữa.
    vi.setSystemTime(T0 + 9 * GIO24);
    expect((await goi(chu, 'GET', '/api/van-hanh')).j['su_kien']).toEqual([]);
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
  });

  it('ghi nhật ký từ chối hỏng hoặc hết lượt thì vẫn 403, không ghi', async () => {
    seedChu();
    rl.doc = false;
    expect((await goi(null, 'GET', '/api/toi', undefined, { email: 'la@example.com' })).status).toBe(403);
    expect(demKt('truy_cap.tu_choi')).toBe(0);
    rl.doc = true;
    sqlite.exec('DROP TABLE dem_tan_suat');
    expect(await goi(null, 'GET', '/api/toi', undefined, { email: 'la@example.com' })).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
  });
});

describe('lệnh một lần tao-chu-dau-tien (taoSql, ADR-0020)', () => {
  const bamCuoi = () => (sqlite.prepare('SELECT bam FROM kiem_toan ORDER BY id DESC LIMIT 1').get() as { bam: string } | undefined)?.bam ?? BAM_GOC;

  it('chủ đầu tiên: hoat_dong ngay, vào được bằng email Access, không còn mã/liên kết; chạy lần hai ⇒ lỗi; dòng kiểm toán nằm trong chuỗi hợp lệ', async () => {
    const kq = taoSql({ email: 'chu@example.com', ten: 'Chu', bay: Date.now(), bamTruoc: BAM_GOC, khanCap: false, hienCo: null, soChu: 0 });
    expect(Object.keys(kq).sort()).toEqual(['bam', 'sql']);
    expect(kq.sql).not.toMatch(/loi_moi|passkey|cho_kich_hoat/);
    sqlite.exec(`BEGIN; ${kq.sql} COMMIT;`);
    expect(sqlite.prepare('SELECT vai_tro, trang_thai, tao_boi FROM tai_khoan').all()).toEqual([{ vai_tro: 'chu', trang_thai: 'hoat_dong', tao_boi: 'lenh-mot-lan' }]);
    expect(dongKiemToan()).toMatchObject([{ ai: 'lenh-mot-lan', hanh_dong: 'tai_khoan.tao_chu_dau_tien', bam: kq.bam }]);
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
    expect((await goi(new Ban('chu@example.com'), 'GET', '/api/toi')).status).toBe(200);
    expect(() => taoSql({ email: 'chu2@example.com', ten: 'Chu 2', bay: Date.now(), bamTruoc: bamCuoi(), khanCap: false, hienCo: null, soChu: 1 })).toThrow(/đã có Chủ hệ thống/);
    expect(() => taoSql({ email: 'chu@example.com', ten: 'Chu', bay: Date.now(), bamTruoc: BAM_GOC, khanCap: false, emailCu: 'cu@example.com', hienCo: null, soChu: 0 })).toThrow(/--email-cu/);
  });

  it('kiểm đầu vào: email/tên không hợp lệ ⇒ lỗi; chuẩn hoá chữ thường', () => {
    expect(kiemDauVao({ email: ' Chu@Example.COM ', ten: ' Chu ' })).toEqual({ email: 'chu@example.com', ten: 'Chu' });
    for (const [email, ten] of [['khong-email', 'A'], ["a'b@example.com", 'A'], ['a@example.com', ''], ['a@example.com', 'x'.repeat(81)], ['a@example.com', 'a\nb']] as const) {
      expect(() => kiemDauVao({ email, ten }), `${email}|${ten}`).toThrow();
    }
  });

  it('cửa khẩn cấp: mở lại chủ bị khoá + xoá, đổi email qua emailCu, tắt hai người; nối chuỗi đúng; chỉ dành cho chủ', async () => {
    const chu = seedChu();
    seedTk('qt@example.com', 'quan_tri');
    await capNhatCoHaiNguoi(env.DB, Date.now());
    sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'khoa', xoa_luc = '2026-12-17T00:00:00Z' WHERE id = ?").run(chu.id);
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(403);
    expect(() => taoSql({ email: 'x@example.com', ten: 'X', bay: Date.now(), bamTruoc: bamCuoi(), khanCap: true, hienCo: { id: 'z', email: 'x@example.com', vai_tro: 'quan_tri' }, soChu: 1 })).toThrow(/Chủ hệ thống/);
    expect(() => taoSql({ email: 'x@example.com', ten: 'X', bay: Date.now(), bamTruoc: bamCuoi(), khanCap: true, hienCo: null, soChu: 1 })).toThrow(/Chủ hệ thống/);
    const { sql } = taoSql({
      email: 'chu-moi@example.com',
      ten: 'Chu',
      bay: Date.now(),
      bamTruoc: bamCuoi(),
      khanCap: true,
      tatHaiNguoi: true,
      emailCu: chu.email,
      hienCo: { id: chu.id, email: chu.email, vai_tro: 'chu' },
      soChu: 1,
    });
    sqlite.exec(`BEGIN; ${sql} COMMIT;`);
    expect(sqlite.prepare('SELECT email, trang_thai, xoa_luc FROM tai_khoan WHERE id = ?').get(chu.id)).toEqual({ email: 'chu-moi@example.com', trang_thai: 'hoat_dong', xoa_luc: null });
    expect(sqlite.prepare("SELECT gia_tri FROM co_he_thong WHERE khoa = 'hai_nguoi'").get()).toEqual({ gia_tri: '0' });
    expect((await goi(chu, 'GET', '/api/toi')).j.loi).toBe('chua-duoc-cap-vai-tro');
    expect(await goi(new Ban('chu-moi@example.com'), 'GET', '/api/toi')).toMatchObject({ status: 200, j: { tai_khoan: { id: chu.id, vai_tro: 'chu' } } });
    const cuoi = can(dongKiemToan().at(-1));
    expect(cuoi).toMatchObject({ ai: 'cua-khan-cap', hanh_dong: 'cua_khan_cap.mo_lai', doi_tuong: `tk:${chu.id}` });
    expect(JSON.parse(can(cuoi.truoc)) as unknown).toEqual({ email: 'chu@example.com' });
    expect(JSON.parse(can(cuoi.sau)) as unknown).toEqual({ trang_thai: 'hoat_dong', email: 'chu-moi@example.com', hai_nguoi: '0' });
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
  });

  it('khẩn cấp không đổi email (không emailCu): chỉ mở lại, dòng kiểm toán không có email', async () => {
    const chu = seedChu();
    sqlite.prepare("UPDATE tai_khoan SET trang_thai = 'khoa' WHERE id = ?").run(chu.id);
    const { sql } = taoSql({ email: chu.email, ten: 'Chu', bay: Date.now(), bamTruoc: bamCuoi(), khanCap: true, hienCo: { id: chu.id, email: chu.email, vai_tro: 'chu' }, soChu: 1 });
    sqlite.exec(`BEGIN; ${sql} COMMIT;`);
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(200);
    expect(JSON.parse(can(can(dongKiemToan().at(-1)).sau)) as unknown).toEqual({ trang_thai: 'hoat_dong' });
    // Gỡ đóng băng: từ chối khi không đóng băng, và khi còn người thứ hai duyệt được trong trang.
    const go = { email: chu.email, ten: 'Chu', bay: Date.now(), bamTruoc: bamCuoi(), khanCap: true, goDongBang: true, hienCo: { id: chu.id, email: chu.email, vai_tro: 'chu' }, soChu: 1 };
    expect(() => taoSql(go)).toThrow(/không đóng băng/);
    expect(() => taoSql({ ...go, dangDongBang: true, soPhatHanh: 2 })).toThrow(/hai người phát hành/);
    expect(taoSql({ ...go, dangDongBang: true, soPhatHanh: 2, tatHaiNguoi: true }).sql).toContain("khoa = 'dong_bang'");
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
  });
});

describe('migration 0001-0005 (QT2b: bước không phá huỷ)', () => {
  const goc = join(import.meta.dirname, '..');
  const tepMa = (thuMuc: string) =>
    readdirSync(join(goc, thuMuc), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.ts'))
      .map((e) => join(goc, thuMuc, e.name));

  it('áp đủ 0001-0005 trên SQLite: có cột tai_khoan.thay_luc, mọi bảng của luồng chính có mặt', () => {
    expect(readdirSync(join(goc, 'migrations')).filter((f) => f.endsWith('.sql')).slice(0, 5).map((f) => f.slice(0, 4))).toEqual(['0001', '0002', '0003', '0004', '0005']);
    const cot = (sqlite.prepare('PRAGMA table_info(tai_khoan)').all() as { name: string }[]).map((c) => c.name);
    expect(cot).toContain('thay_luc');
    expect(cot).toEqual(expect.arrayContaining(['id', 'email', 'ten', 'vai_tro', 'trang_thai', 'xoa_luc']));
    const bang = (sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((b) => b.name);
    expect(bang).toEqual(expect.arrayContaining(['tai_khoan', 'de_nghi', 'kiem_toan', 'co_he_thong', 'rao_chan', 'dm_muc', 'ban_phat', 'yeu_cau_phat']));
  });

  it('mã Worker và Worker ký không tham chiếu bảng passkey / phien / loi_moi / thu_thach (để migration 0006 gỡ an toàn)', () => {
    const tep = tepMa('worker').concat(tepMa('worker/danh-ba'), tepMa('ky'));
    expect(tep.length).toBeGreaterThan(10);
    const cam = /\b(?:FROM|JOIN|INTO|UPDATE|TABLE|EXISTS|REFERENCES)\s+(?:passkey|phien|loi_moi|thu_thach)\b|\b(?:passkey|loi_moi|thu_thach)\b\s*(?:\(|WHERE|SET)/i;
    for (const t of tep) expect(readFileSync(t, 'utf8').split('\n').filter((l) => !l.trimStart().startsWith('//') && cam.test(l)), t).toEqual([]);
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

  it('email chưa có tài khoản không đọc, không ghi được', async () => {
    seedChu();
    expect(await goi(null, 'GET', '/api/danh-ba', undefined, { email: 'la@example.com' })).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
    expect(await goi(null, 'POST', '/api/danh-ba/muc', MUC, { email: 'la@example.com' })).toMatchObject({ status: 403, j: { loi: 'chua-duoc-cap-vai-tro' } });
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM dm_muc').get()).toEqual({ c: 0 });
  });

  it.each(['chu', 'quan_tri', 'bien_tap', 'giam_sat'])('ma trận vai trò %s × mọi đường danh bạ', async (vai) => {
    const chu = seedChu();
    const b = vai === 'chu' ? chu : seedTk(`${vai}@example.com`, vai);
    expect((await goi(b, 'GET', '/api/danh-ba')).status).toBe(200);
    const sua = (MA_TRAN['danh_ba.sua'] as readonly string[]).includes(vai);
    expect(sua).toBe(vai !== 'giam_sat');
    const id = 'AAAAAAAAAAAAAAAA';
    for (const loai of ['nhom', 'muc']) {
      for (const duoi of ['', `/${id}`, `/${id}/xoa`, `/${id}/khoi-phuc`, `/${id}/vi-tri`]) {
        const than = { ...MUC, bieu_tuong: '', phien_ban: 1, vi_tri: 0 };
        const r = await goi(b, 'POST', `/api/danh-ba/${loai}${duoi}`, than);
        if (sua) expect(r.status, `${vai} ${loai}${duoi}`).toBe(duoi === '' ? 201 : 404);
        else expect({ status: r.status, j: r.j }, `${vai} ${loai}${duoi}`).toEqual({ status: 403, j: { loi: 'khong-du-quyen' } });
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
    const chu = seedChu();
    const truoc = dongKiemToan().length;
    expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, url })).toMatchObject({ status: 400, j: { loi: ma } });
    expect((await xem(chu)).muc).toEqual([]);
    expect(dongKiemToan()).toHaveLength(truoc);
    const id = await themMuc(chu);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, url, phien_ban: 1 })).toMatchObject({ status: 400, j: { loi: ma } });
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
    const chu = seedChu();
    expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, ...o })).toMatchObject({ status: 400, j: { loi: ma } });
  });

  it('chữ lưu dạng NFC, từ khoá trùng gộp lại, trường lạ (giám sát, dải IP) không vào CSDL', async () => {
    const chu = seedChu();
    await themMuc(chu, { ten: 'Một cửa'.normalize('NFD'), tu_khoa: ['a', 'a'], monitor: true, private_targets: ['10.0.0.0/8'] });
    const m = (await xem(chu)).muc[0];
    expect(m?.ten).toBe('Một cửa'.normalize('NFC'));
    expect(m?.tu_khoa).toEqual(['a']);
    expect(Object.keys(can(m)).sort()).toEqual(['an', 'id', 'khoa', 'mo_ta', 'nhom', 'phien_ban', 'sso', 'ten', 'thu_tu', 'tu_khoa', 'url', 'xoa_luc']);
  });

  it('sửa giữ khoá ổn định, tăng phiên bản; phiên bản cũ ⇒ 409 không ghi đè', async () => {
    const chu = seedChu();
    const id = await themMuc(chu);
    const khoa = (await xem(chu)).muc[0]?.khoa;
    expect(khoa).toMatch(/^muc-[a-z0-9-]+$/);
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, ten: 'Tên A', phien_ban: 1 })).status).toBe(200);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, ten: 'Tên B', phien_ban: 1 })).toMatchObject({ status: 409, j: { loi: 'xung-dot' } });
    expect((await xem(chu)).muc).toMatchObject([{ ten: 'Tên A', khoa, phien_ban: 2 }]);
  });

  it('rào chắn: dòng đổi giữa lúc đọc và lúc ghi ⇒ 409, cả lô bị huỷ', async () => {
    const chu = seedChu();
    const id = await themMuc(chu);
    const truoc = dongKiemToan().length;
    const goc = env.DB;
    const batch = goc.batch.bind(goc);
    goc.batch = ((ds: D1PreparedStatement[]) => {
      goc.batch = batch;
      sqlite.prepare("UPDATE dm_muc SET ten = 'Người khác', phien_ban = 2 WHERE id = ?").run(id);
      return batch(ds);
    });
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, ten: 'Của tôi', phien_ban: 1 })).toMatchObject({ status: 409, j: { loi: 'xung-dot' } });
    expect((await xem(chu)).muc[0]?.ten).toBe('Người khác');
    expect(dongKiemToan()).toHaveLength(truoc);
  });

  it('xoá mềm rồi khôi phục; nhóm còn mục không xoá được; mục của nhóm đã xoá không khôi phục được', async () => {
    const chu = seedChu();
    const nhom = await themNhom(chu, 'Y tế');
    const id = await themMuc(chu, { nhom });
    expect(await goi(chu, 'POST', `/api/danh-ba/nhom/${nhom}/xoa`, { phien_ban: 1 })).toMatchObject({ status: 409, j: { loi: 'nhom-con-muc' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}/xoa`, { phien_ban: 1 })).status).toBe(200);
    expect((await xem(chu)).muc[0]?.xoa_luc).not.toBeNull();
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}`, { ...MUC, phien_ban: 2 })).toMatchObject({ status: 409, j: { loi: 'da-xoa' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/nhom/${nhom}/xoa`, { phien_ban: 1 })).status).toBe(200);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${id}/khoi-phuc`, { phien_ban: 2 })).toMatchObject({ status: 409, j: { loi: 'nhom-da-xoa' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/nhom/${nhom}/khoi-phuc`, { phien_ban: 2 })).status).toBe(200);
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}/khoi-phuc`, { phien_ban: 2 })).status).toBe(200);
    expect((await xem(chu)).muc[0]).toMatchObject({ xoa_luc: null, nhom, phien_ban: 3 });
  });

  it('bảng đầy dòng xoá mềm: khôi phục vẫn được, thêm mới thì không', async () => {
    const chu = seedChu();
    const id = await themMuc(chu);
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}/xoa`, { phien_ban: 1 })).status).toBe(200);
    sqlite.exec(`WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t WHERE i < 5999)
      INSERT INTO dm_muc (id, khoa, ten, mo_ta, url, tu_khoa, sso, an, thu_tu, xoa_luc, sua_luc) SELECT 'x' || i, 'muc-x' || i, 'X', '', 'https://a.gov.vn/', '[]', 0, 0, 0, '2026-12-17', '2026-12-17' FROM t`);
    expect(await goi(chu, 'POST', '/api/danh-ba/muc', MUC)).toMatchObject({ status: 409, j: { loi: 'qua-nhieu-muc' } });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${id}/khoi-phuc`, { phien_ban: 2 })).status).toBe(200);
  });

  it('trần sửa nháp theo ngày của một tài khoản: vượt ⇒ 429, không ghi thêm gì ngoài một dòng kiểm toán', async () => {
    const chu = seedChu();
    await themMuc(chu);
    sqlite.exec('UPDATE dem_tan_suat SET dem = 3000');
    for (let i = 0; i < 3; i++) expect(await goi(chu, 'POST', '/api/danh-ba/muc', MUC)).toMatchObject({ status: 429, j: { loi: 'qua-tran-ngay' } });
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM dm_muc').get()).toEqual({ c: 1 });
    expect(dongKiemToan().filter((d) => d.hanh_dong === 'tan_suat.vuot')).toHaveLength(1);
    expect((sqlite.prepare('SELECT MAX(dem) AS d FROM dem_tan_suat').get() as { d: number }).d).toBe(3000);
  });

  it('ký tự vô hình trong tên, liên kết chưa ở dạng NFC hoặc có ký tự vô hình ⇒ từ chối (cùng danh sách với content.rs)', async () => {
    const chu = seedChu();
    for (const c of [0xad, 0x34f, 0x61c, 0x115f, 0x17b4, 0x180e, 0x200b, 0x2028, 0x202e, 0x2066, 0x2800, 0x3164, 0xfe00, 0xfeff, 0xffa0, 0xfffb, 0x1d173, 0xe0041].map((x) => String.fromCodePoint(x))) {
      expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, ten: `Cổng${c}tỉnh` })).toMatchObject({ status: 400, j: { loi: 'ten' } });
      expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, url: `https://a.gov.vn/a${c}b` })).toMatchObject({ status: 400, j: { loi: 'url-cu-phap' } });
    }
    expect(await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, url: `https://a.gov.vn/?q=a${String.fromCodePoint(0x37e)}token=abc` })).toMatchObject({ status: 400, j: { loi: 'url-cu-phap' } });
  });

  it('sắp thứ tự trong nhóm, không chạm nhóm khác; vị trí ngoài danh sách ⇒ 400', async () => {
    const chu = seedChu();
    const nhom = await themNhom(chu, 'Y tế');
    const a = await themMuc(chu, { nhom, ten: 'A' });
    await themMuc(chu, { nhom, ten: 'B' });
    const c = await themMuc(chu, { nhom, ten: 'C' });
    await themMuc(chu, { ten: 'Ngoài nhóm' });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${c}/vi-tri`, { phien_ban: 1, vi_tri: 0 })).status).toBe(200);
    const ten = (await xem(chu)).muc.filter((m) => m.nhom === nhom).map((m) => m.ten);
    expect(ten).toEqual(['C', 'A', 'B']);
    expect((await xem(chu)).muc.find((m) => m.ten === 'Ngoài nhóm')?.thu_tu).toBe(0);
    // Trần ngày tính cả số dòng phải đánh số lại.
    expect((sqlite.prepare('SELECT MAX(dem) AS d FROM dem_tan_suat').get() as { d: number }).d).toBeGreaterThan(sqlite.prepare('SELECT id FROM dm_muc').all().length);
    expect(await goi(chu, 'POST', `/api/danh-ba/muc/${a}/vi-tri`, { phien_ban: 1, vi_tri: 3 })).toMatchObject({ status: 400, j: { loi: 'vi-tri' } });
    const n2 = await themNhom(chu, 'Giáo dục');
    expect((await goi(chu, 'POST', `/api/danh-ba/nhom/${n2}/vi-tri`, { phien_ban: 1, vi_tri: 0 })).status).toBe(200);
    expect((await xem(chu)).nhom.map((x) => x.ten)).toEqual(['Giáo dục', 'Y tế']);
  });

  it('đổi nhóm ⇒ xếp cuối nhóm mới', async () => {
    const chu = seedChu();
    const nhom = await themNhom(chu, 'Y tế');
    await themMuc(chu, { nhom, ten: 'A' });
    await themMuc(chu, { nhom, ten: 'B' });
    const x = await themMuc(chu, { ten: 'X' });
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${x}`, { ...MUC, nhom, ten: 'X', phien_ban: 1 })).status).toBe(200);
    expect((await xem(chu)).muc.map((m) => m.ten)).toEqual(['A', 'B', 'X']);
  });

  it('mọi lượt sửa ghi người sửa + dòng kiểm toán trong chuỗi', async () => {
    const chu = seedChu();
    const bt = await taoNguoi(chu, 'bt@example.com', 'bien_tap');
    expect((await xem(chu)).nguoi_sua).toEqual([]);
    await themMuc(bt);
    expect((await xem(chu)).nguoi_sua.map((x) => x.ten)).toEqual(['bt']);
    expect(dongKiemToan().at(-1)).toMatchObject({ ai: `tk:${bt.id}`, hanh_dong: 'danh_ba.muc.them' });
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
  });
});

describe('hợp đồng openapi.yaml ⇄ bộ định tuyến', () => {
  it('số đường khớp hai phía; đường khai dưới /nhay/ đúng là đường có cờ nhạy (đúng tiền tố tới được, sai tiền tố ⇒ 404)', async () => {
    const chu = seedChu();
    const dong = readFileSync(join(import.meta.dirname, '..', 'openapi.yaml'), 'utf8').split('\n');
    const cap: ['GET' | 'POST', string][] = [];
    let duong = '';
    for (const l of dong) {
      const d = /^ {2}(\/\S+):$/.exec(l);
      if (d) duong = d[1] ?? '';
      const m = /^ {4}(get|post):/.exec(l);
      if (m && (duong.startsWith('/api/') || duong.startsWith('/nhay/api/'))) cap.push([m[1] === 'get' ? 'GET' : 'POST', duong]);
    }
    expect(cap).toHaveLength(SO_DUONG_API);
    expect(new Set(cap.map(([pt, d]) => `${pt} ${d}`)).size).toBe(cap.length);
    const khongTuoi = ['api-404', 'csrf', 'can-xac-thuc-lai', 'chua-duoc-cap-vai-tro', 'tai-khoan-khoa'];
    let soNhay = 0;
    for (const [pt, d] of cap) {
      const that = d.replace('{so}', '1').replace('{id}', 'AAAAAAAAAAAAAAAA').replace('{dv}', DV_THU);
      const nhay = that.startsWith('/nhay/');
      if (nhay) soNhay++;
      const dung = await goi(chu, pt, that, pt === 'POST' ? {} : undefined);
      expect(khongTuoi, `${pt} ${d}: ${dung.ma}`).not.toContain(dung.ma);
      const sai = await goi(chu, pt, nhay ? that.slice('/nhay'.length) : `/nhay${that}`, pt === 'POST' ? {} : undefined);
      expect(sai.ma, `${pt} ${d} sai tiền tố`).toBe('api-404');
    }
    // Số đường nhạy trong hợp đồng = số đường mang cờ trong bảng.
    expect(soNhay).toBe(DUONG_PHIEN.filter((x) => x[3] === 'nhay').length);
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
    const cap = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    congKhai = cap.publicKey;
    const khac = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    envKy = {
      DB: env.DB,
      KHO: r2.la(),
      KHOA_KY: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', cap.privateKey))),
      // Khoá đang dùng + một khoá dự phòng (giả).
      KHOA_CONG_KHAI: `${b64url(new Uint8Array(await crypto.subtle.exportKey('raw', cap.publicKey)))},${b64url(new Uint8Array(await crypto.subtle.exportKey('raw', khac.publicKey)))}`,
    };
    env.KY = { fetch: (u: string | Request, init?: RequestInit) => kyWorker.fetch(new Request(u, init), envKy) } as unknown as Fetcher;
  });

  // Nhích đồng hồ giữa các thao tác để các mốc thời gian (trần theo giờ, yêu cầu chờ) không dồn vào một giây.
  const nhich = () => vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1000);
  const xemTruoc = async (b: Ban) => (await goi(b, 'GET', '/api/danh-ba/xem-truoc')).j as J & { bam: string; khac_biet: { them: string[]; sua: string[]; xoa: string[]; doi_mien: unknown[] }; toi_da_sua: boolean; dong_bang: boolean; hai_nguoi: boolean };
  const hdPhat = (bam: string, hong: boolean, so: number | null): HD => ['danh_ba.phat_hanh', 'nhap', { bam, ban_truoc_hong: hong ? '1' : '0', hien_hanh_so: String(so ?? '') }];
  async function phat(b: Ban, bam?: string, hong = false) {
    nhich();
    const xt = await xemTruoc(b);
    const bm = bam ?? xt.bam;
    const so = (xt['hien_hanh_so'] ?? null) as number | null;
    return nhayPost(b, '/api/danh-ba/phat-hanh', { bam: bm, hien_hanh_so: so, ban_truoc_hong: hong, ly_do: 'phat hanh thu' }, hdPhat(bm, hong, so));
  }
  async function khoiPhuc(b: Ban, soGoc: number) {
    nhich();
    return nhayPost(b, '/api/danh-ba/khoi-phuc', { so_goc: soGoc, ly_do: 'khoi phuc thu' }, ['danh_ba.khoi_phuc', `ban:${String(soGoc)}`, {}]);
  }
  async function dongBang(b: Ban) {
    nhich();
    return nhayPost(b, '/api/danh-ba/dong-bang', { ly_do: 'nghi bi chiem' }, ['danh_ba.dong_bang', 'he-thong', {}]);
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

  it('một người: xem trước → phát hành → tệp trên R2 kiểm được chữ ký, số tăng dần; mục ẩn không vào bản phát', async () => {
    const chu = seedChu();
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

  it('người phát hành mới thêm qua API (vai trò chu/quan_tri, hoạt động) phát hành được ngay, không cần thiết bị/khoá nào khác', async () => {
    const chu = seedChu();
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    await themMuc(qt);
    // Hai người phát hành ⇒ luật hai người: qt đã sửa nháp nên chủ phát.
    expect((await phat(qt)).j.loi).toBe('tu-sua-tu-phat');
    expect((await phat(chu)).status).toBe(200);
    expect(dongBanPhat()).toMatchObject([{ so: 1, tu_duyet: 0, duyet_boi: chu.id }]);
  });

  it('nháp đổi sau khi xem ⇒ 409; băm hành động thiếu/sai ⇒ 400/409; chưa có Worker ký ⇒ 503; không có gì lên R2', async () => {
    const chu = seedChu();
    await themMuc(chu);
    nhich();
    const xt = await xemTruoc(chu);
    await themMuc(chu, { ten: 'Thêm sau khi xem' });
    expect(await phat(chu, xt.bam)).toMatchObject({ status: 409, j: { loi: 'nhap-da-doi' } });
    nhich();
    const moi = (await xemTruoc(chu)).bam;
    const than = { bam: moi, hien_hanh_so: null, ban_truoc_hong: false, ly_do: 'phat hanh thu' };
    expect(await nhayPost(chu, '/api/danh-ba/phat-hanh', than)).toMatchObject({ status: 400, j: { loi: 'bam-hanh-dong' } });
    expect(await nhayPost(chu, '/api/danh-ba/phat-hanh', than, hdPhat(xt.bam, false, null))).toMatchObject({ status: 409, j: { loi: 'hanh-dong-da-doi' } });
    expect(await nhayPost(chu, '/api/danh-ba/phat-hanh', than, hdPhat(moi, true, null))).toMatchObject({ status: 409, j: { loi: 'hanh-dong-da-doi' } });
    expect(r2.kho.size).toBe(0);
    expect(dongBanPhat()).toEqual([]);
    delete env.KY;
    expect((await phat(chu)).status).toBe(503);
    expect(r2.kho.size).toBe(0);
  });

  it('phát hành chỉ qua /nhay/: aud thường ⇒ 403; qua /api ⇒ 404; JWT cũ hơn 15 phút ⇒ 403; không ghi gì', async () => {
    const chu = seedChu();
    await themMuc(chu);
    const bam = (await xemTruoc(chu)).bam;
    const than = { bam, hien_hanh_so: null, ban_truoc_hong: false, ly_do: 'phat hanh thu', bam_hanh_dong: await bamHanhDong(...hdPhat(bam, false, null)) };
    expect(await goi(chu, 'POST', '/nhay/api/danh-ba/phat-hanh', than, { aud: [AUD] })).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    expect(await goi(chu, 'POST', '/nhay/api/danh-ba/phat-hanh', than, { tuoi: 901 })).toMatchObject({ status: 403, j: { loi: 'can-xac-thuc-lai' } });
    expect((await goi(chu, 'POST', '/api/danh-ba/phat-hanh', than)).status).toBe(404);
    expect(r2.kho.size).toBe(0);
    expect(dongBanPhat()).toEqual([]);
    expect((await goi(chu, 'POST', '/nhay/api/danh-ba/phat-hanh', than, { tuoi: 900 })).status).toBe(200);
  });

  it.each(['bien_tap', 'giam_sat'])('vai trò %s: xem được, không phát hành/khôi phục/đóng băng được', async (vai) => {
    seedChu();
    const b = seedTk(`${vai}@example.com`, vai);
    expect((await goi(b, 'GET', '/api/danh-ba/xem-truoc')).status).toBe(200);
    expect((await goi(b, 'GET', '/api/danh-ba/ban-phat')).status).toBe(200);
    for (const d of ['/api/danh-ba/phat-hanh', '/api/danh-ba/khoi-phuc', '/api/danh-ba/ban-phat/1/hong', '/api/danh-ba/dong-bang', '/api/he-thong/dong-bang/go', '/api/danh-ba/yeu-cau/AAAAAAAAAAAAAAAA/duyet', '/api/danh-ba/yeu-cau/AAAAAAAAAAAAAAAA/huy']) {
      expect((await goi(b, 'POST', `/nhay${d}`, { ly_do: 'thu quyen', bam: '0'.repeat(64), so_goc: 1 })), d).toMatchObject({ status: 403, j: { loi: 'khong-du-quyen' } });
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

  it('đóng băng: không thu hồi phiên nào, chặn phát hành; vẫn khôi phục đúng bản liền trước một mình; gỡ cần người khác duyệt, không chờ 24 giờ', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).j['so']).toBe(1);
    await themMuc(chu, { ten: 'Mục thứ hai' });
    expect((await phat(qt)).j['so']).toBe(2);
    const db = await dongBang(qt);
    expect(db.status).toBe(200);
    // Không còn phiên riêng để thu hồi: cả hai vẫn vào được, không set-cookie (xuLyApi không đặt cookie).
    expect((await goi(chu, 'GET', '/api/toi')).status).toBe(200);
    expect((await goi(qt, 'GET', '/api/toi')).status).toBe(200);
    expect((await xemTruoc(chu)).dong_bang).toBe(true);
    expect(await phat(chu)).toMatchObject({ status: 409, j: { loi: 'dong-bang' } });
    expect((await dongBang(qt)).j.loi).toBe('da-dong-bang');
    // Bản liền trước (#1) do qt duyệt ⇒ chu khôi phục một mình, kể cả khi đóng băng; nội dung = bản #1, số MỚI.
    const kp = await khoiPhuc(chu, 1);
    expect(kp).toMatchObject({ status: 200, j: { so: 3 } });
    const bin = (k: string) => new TextDecoder().decode(r2.kho.get(k)?.bin.subarray(64));
    const muc = (k: string) => (JSON.parse(bin(k)) as { muc: unknown }).muc;
    expect(muc(DUONG_BAN)).toEqual(muc(duongLichSu(1)));
    // Gỡ đóng băng: đề nghị, chính mình không duyệt được, người khác duyệt ⇒ thực hiện ngay.
    nhich();
    const dn = await nhayPost(chu, '/api/he-thong/dong-bang/go', { ly_do: 'da kiem tra' }, ['he_thong.go_dong_bang', 'co:dong_bang', {}]);
    expect(dn.status).toBe(202);
    const id = dn.j['de_nghi'] as string;
    expect((await duyet(chu, id)).status).toBe(403);
    expect((await duyet(qt, id)).status).toBe(200);
    expect((await thucHien(chu, id)).status).toBe(200);
    expect((await xemTruoc(chu)).dong_bang).toBe(false);
  });

  it('một người không gỡ được đóng băng (không ai duyệt ⇒ runbook)', async () => {
    const chu = seedChu();
    expect((await dongBang(chu)).status).toBe(200);
    nhich();
    const dn = await nhayPost(chu, '/api/he-thong/dong-bang/go', { ly_do: 'tu go' }, ['he_thong.go_dong_bang', 'co:dong_bang', {}]);
    expect(dn.status).toBe(202);
    expect((await duyet(chu, dn.j['de_nghi'] as string)).status).toBe(403);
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
    const duyetKp = (b: Ban) => nhayPost(b, `/api/danh-ba/yeu-cau/${id}/duyet`, { ly_do: 'dong y' }, ['danh_ba.duyet', id, { so_goc: '1' }]);
    expect((await duyetKp(qt)).j['loi']).toBe('tu-duyet');
    expect((await goi(chu, 'GET', '/api/danh-ba/ban-phat')).j['cho_duyet']).toHaveLength(1);
    nhich();
    expect(await duyetKp(chu)).toMatchObject({ status: 200, j: { so: 4 } });
    expect(dongBanPhat().at(-1)).toMatchObject({ so: 4, so_goc: 1, duyet_boi: chu.id });
    // Đã dùng ⇒ duyệt lại bị từ chối.
    nhich();
    expect((await duyetKp(chu)).status).toBe(409);
    // Bản đang phục vụ không "khôi phục" được.
    expect((await khoiPhuc(chu, 4)).j['loi']).toBe('dang-phuc-vu');
  });

  it('trần toàn hệ: phát hành 6/giờ, 30/ngày; khôi phục bộ đếm riêng 12/giờ; vượt ghi kiểm toán một lần', async () => {
    const chu = seedChu();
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
    const chu = seedChu();
    const kt = (...ma: number[]) => String.fromCharCode(...ma);
    for (const ten of [`Cổng${kt(0x202e)}tỉnh`, `Cổng${kt(0x200b)}tỉnh`, `Cổng${kt(0xfeff)}tỉnh`, `Cổng${kt(0x2066)}tỉnh`]) {
      expect((await goi(chu, 'POST', '/api/danh-ba/muc', { ...MUC, ten })).status, JSON.stringify(ten)).toBe(400);
    }
  });

  // ----- Hồi quy rà độc lập PR3b (17/12/2026) -----

  it('A: bản xấu vừa rút không đưa lại một mình được (đang phục vụ là bản khôi phục ⇒ luôn cần người thứ hai)', async () => {
    const { chu, qt } = await haiNguoi();
    const c = seedTk('c@example.com', 'quan_tri');
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(c, { ten: 'Nội dung xấu' });
    expect((await phat(qt)).j['so']).toBe(2);
    expect((await dongBang(chu)).status).toBe(200);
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
    const deNghiGo = async (b: Ban, nguoiDuyet: Ban) => {
      nhich();
      const id = (await nhayPost(b, '/api/he-thong/dong-bang/go', { ly_do: 'go dong bang' }, ['he_thong.go_dong_bang', 'co:dong_bang', {}])).j['de_nghi'] as string;
      nhich();
      expect((await duyet(nguoiDuyet, id)).status).toBe(200);
      return id;
    };
    const cuaChu = await deNghiGo(chu, qt);
    const cuaQt = await deNghiGo(qt, chu);
    nhich();
    const hdQt = await bamDeNghi(qt, cuaQt, 'de_nghi.thuc_hien'); // đề nghị cũ sẽ biến mất khỏi danh sách khi đóng băng lần sau ⇒ tính băm trước
    expect((await thucHien(chu, cuaChu)).status).toBe(200);
    expect((await dongBang(chu)).status).toBe(200);
    nhich();
    const thucQt = () => nhayPost(qt, `/api/de-nghi/${cuaQt}/thuc-hien`, {}, hdQt);
    expect((await thucQt()).status).toBe(409);
    // Kể cả khi trạng thái đề nghị cũ còn sót: mốc đóng băng không khớp ⇒ rào chắn chặn.
    sqlite.prepare("UPDATE de_nghi SET trang_thai = 'da_duyet' WHERE id = ?").run(cuaQt);
    expect((await thucQt()).status).toBe(409);
    expect((await xemTruoc(chu)).dong_bang).toBe(true);
  });

  it('D: R2 đã ghi nhưng đứt kết nối ⇒ ghi đúng da_phat; không đọc lại được ⇒ giữ giu_cho, lượt sau đối soát', async () => {
    const chu = seedChu();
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
    const chu = seedChu();
    await themMuc(chu);
    r2.truocKhiGhi = (k) => {
      if (k === DUONG_BAN) return;
      sqlite.exec("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('dong_bang', '1', '2026-12-17T00:00:00Z')");
    };
    expect(await phat(chu)).toMatchObject({ status: 409, j: { loi: 'dieu-kien-da-doi' } });
    expect(r2.kho.has(DUONG_BAN)).toBe(false);
    // Bản đã ký mà bị huỷ không được nằm lại trên kho công khai.
    expect(r2.kho.size).toBe(0);
    expect(dongBanPhat()).toMatchObject([{ trang_thai: 'huy' }]);
  });

  it('E2: bản đã huỷ bị chép đè lên bản đang phục vụ ⇒ không công nhận, ghi sự cố một lần, lượt phát sau đè số lớn hơn', async () => {
    const chu = seedChu();
    await themMuc(chu);
    expect((await phat(chu)).j['so']).toBe(1);
    await themMuc(chu, { ten: 'Xấu' });
    expect((await phat(chu)).j['so']).toBe(2);
    sqlite.exec("UPDATE ban_phat SET trang_thai = 'huy' WHERE so = 2");
    expect((await khoiPhuc(chu, 1)).j['so']).toBe(3);
    expect(dongBanPhat().map((d) => d.trang_thai)).toEqual(['da_phat', 'huy', 'da_phat']);
    expect(await banDangPhuc()).toBe(3);
    expect(dongKiemToan().filter((d) => d.hanh_dong === 'danh_ba.ky.ban_huy_tren_r2')).toHaveLength(1);
    expect(dongKiemToan().some((d) => d.hanh_dong === 'danh_ba.ky.doi_soat')).toBe(false);
  });

  it('E4: ghi lịch sử xong mới đứt kết nối ⇒ vẫn gỡ tệp đã ký; gỡ không được thì dòng huỷ ghi rõ', async () => {
    const chu = seedChu();
    await themMuc(chu);
    const put = r2.put.bind(r2);
    r2.put = async (k, g, t) => {
      await put(k, g, t);
      throw new Error('dut ket noi');
    };
    expect((await phat(chu)).status).toBe(500);
    expect(r2.kho.size).toBe(0);
    r2.delete = () => Promise.reject(new Error('r2 loi'));
    expect((await phat(chu)).status).toBe(500);
    expect(dongKiemToan().filter((d) => d.hanh_dong === 'danh_ba.ky.huy').map((d) => (d.sau ?? '').includes('con_tep_lich_su'))).toEqual([false, true]);
  });

  it('E5: kho phát mất tệp ⇒ khôi phục được về chính bản hiện hành', async () => {
    const chu = seedChu();
    await themMuc(chu);
    expect((await phat(chu)).j['so']).toBe(1);
    expect(await khoiPhuc(chu, 1)).toMatchObject({ status: 409, j: { loi: 'dang-phuc-vu' } });
    r2.kho.delete(DUONG_BAN);
    expect((await khoiPhuc(chu, 1)).j['so']).toBe(2);
    expect(await banDangPhuc()).toBe(2);
  });

  it('E6: hai người, sổ lệch kho phát ⇒ khôi phục thành đề nghị thay vì bị máy chủ ký từ chối lặp lại', async () => {
    const { chu, qt } = await haiNguoi();
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Hai' });
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'Ba' });
    expect((await phat(qt)).j['so']).toBe(3);
    sqlite.exec("UPDATE ban_phat SET trang_thai = 'huy' WHERE so = 3");
    expect((await khoiPhuc(chu, 1)).status).toBe(202);
  });

  it('E3: sổ có số nhảy xa bản đang phục vụ ⇒ không ký, không đốt số; dọn dòng lạ thì phát tiếp', async () => {
    const chu = seedChu();
    await themMuc(chu);
    expect((await phat(chu)).j['so']).toBe(1);
    sqlite.exec("INSERT INTO ban_phat (so, loai, bam, trang_thai, phat_boi, ly_do, phat_luc) SELECT 9007199254740990, loai, bam, 'huy', phat_boi, ly_do, phat_luc FROM ban_phat WHERE so = 1");
    await themMuc(chu, { ten: 'Mới' });
    expect(await phat(chu)).toMatchObject({ status: 409, j: { loi: 'so-nhay-bat-thuong' } });
    expect(await banDangPhuc()).toBe(1);
    sqlite.exec('DELETE FROM ban_phat WHERE so = 9007199254740990');
    expect((await phat(chu)).j['so']).toBe(2);
  });

  it('G, H: xem trước liệt kê mục ẩn; xem được nội dung + khác biệt của bản cũ trước khi duyệt', async () => {
    const chu = seedChu();
    await themMuc(chu);
    await themMuc(chu, { ten: 'Đang ẩn', an: true });
    expect((await xemTruoc(chu))['muc_an']).toMatchObject([{ ten: 'Đang ẩn' }]);
    expect((await phat(chu)).status).toBe(200);
    await themMuc(chu, { ten: 'Thêm' });
    expect((await phat(chu)).status).toBe(200);
    const x = await goi(chu, 'GET', '/api/danh-ba/ban-phat/1');
    expect(x).toMatchObject({ status: 200, j: { so: 1, hien_hanh_so: 2, loi: [], khac_biet: { them: [] } } });
    const kbCu = x.j['khac_biet'] as { xoa: string[]; ten_xoa: Record<string, string> };
    expect(kbCu.xoa).toHaveLength(1);
    expect(Object.keys(kbCu.ten_xoa)).toEqual(kbCu.xoa);
    expect(Object.values(kbCu.ten_xoa)[0]).toBeTruthy();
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
    expect((await khoiPhuc(chu, 1)).j['so']).toBe(3);
    expect(await banDangPhuc()).toBe(3);
  });

  it('L: bản hỏng đã được thay bằng bản phát mới không đưa lại một mình được; đánh dấu hỏng đòi băm đúng số bản, làm được cả sau khi phát', async () => {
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
    const danhDau = (hd?: HD) => nhayPost(qt, '/api/danh-ba/ban-phat/3/hong', { ly_do: 'con loi' }, hd);
    expect((await danhDau()).j.loi).toBe('bam-hanh-dong');
    expect((await danhDau(['danh_ba.ban_hong', 'ban:2', {}])).j.loi).toBe('hanh-dong-da-doi');
    expect((await danhDau(['danh_ba.ban_hong', 'ban:3', {}])).status).toBe(200);
    expect((await danhDau(['danh_ba.ban_hong', 'ban:3', {}])).status).toBe(409);
    expect((await khoiPhuc(chu, 3)).status).toBe(202);
    expect((await nhayPost(qt, '/api/danh-ba/phat-hanh', { bam: '0'.repeat(64), ly_do: 'thieu co' })).j['loi']).toBe('ban-truoc-hong');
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
    expect((await nhayPost(qt, '/api/danh-ba/phat-hanh', { bam, hien_hanh_so: 2, ban_truoc_hong: true, ly_do: 'xem tu truoc' }, hdPhat(bam, true, 2))).j['loi']).toBe('ban-hien-hanh-da-doi');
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

  it('bản khác lên đúng lúc người bấm đang chuẩn bị ⇒ 409, không ghi yêu cầu', async () => {
    const chu = seedChu();
    await themMuc(chu);
    expect((await phat(chu)).status).toBe(200);
    nhich();
    const bam = (await xemTruoc(chu)).bam;
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = (ds) => {
      sqlite.exec("INSERT OR IGNORE INTO ban_phat (so, loai, bam, trang_thai, phat_boi, ly_do, phat_luc) SELECT 2, 'phat_hanh', 'x', 'da_phat', phat_boi, 'chen', phat_luc FROM ban_phat WHERE so = 1");
      return batch(ds);
    };
    const r = await nhayPost(chu, '/api/danh-ba/phat-hanh', { bam, hien_hanh_so: 1, ban_truoc_hong: false, ly_do: 'chen giua' }, hdPhat(bam, false, 1));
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

  it('I: huỷ yêu cầu khôi phục chỉ qua đường nhạy, đòi băm đúng yêu cầu', async () => {
    const { chu, qt } = await haiNguoi();
    for (const ten of ['A', 'B', 'C']) {
      await themMuc(chu, { ten });
      expect((await phat(qt)).status).toBe(200);
    }
    const id = (await khoiPhuc(qt, 1)).j['yeu_cau'] as string;
    nhich();
    const hd: HD = ['danh_ba.huy_yeu_cau', id, { so_goc: '1' }];
    const than = { ly_do: 'khong can nua', bam_hanh_dong: await bamHanhDong(...hd) };
    expect((await goi(chu, 'POST', `/api/danh-ba/yeu-cau/${id}/huy`, than)).status).toBe(404);
    expect((await goi(chu, 'POST', `/nhay/api/danh-ba/yeu-cau/${id}/huy`, than, { aud: [AUD] })).j.loi).toBe('can-xac-thuc-lai');
    expect((await nhayPost(chu, `/api/danh-ba/yeu-cau/${id}/huy`, { ly_do: 'khong can nua' })).j.loi).toBe('bam-hanh-dong');
    expect((await nhayPost(chu, `/api/danh-ba/yeu-cau/${id}/huy`, { ly_do: 'khong can nua' }, ['danh_ba.huy_yeu_cau', id, { so_goc: '2' }])).j.loi).toBe('hanh-dong-da-doi');
    expect((await nhayPost(chu, `/api/danh-ba/yeu-cau/${id}/huy`, { ly_do: 'khong can nua' }, hd)).status).toBe(200);
  });

  it('sau khi gỡ bốn bảng cũ (passkey, phien, loi_moi, thu_thach - dự kiến migration 0006) luồng chính vẫn chạy: thêm người, soạn nháp, phát hành, khôi phục, đóng băng', async () => {
    for (const b of ['thu_thach', 'phien', 'loi_moi', 'passkey']) sqlite.exec(`DROP TABLE IF EXISTS ${b}`);
    const chu = seedChu();
    const qt = await taoNguoi(chu, 'qt@example.com', 'quan_tri');
    await themMuc(chu);
    expect((await phat(qt)).status).toBe(200);
    await themMuc(chu, { ten: 'B' });
    expect((await phat(qt)).j['so']).toBe(2);
    expect((await khoiPhuc(chu, 1)).status).toBe(200);
    expect((await dongBang(chu)).status).toBe(200);
    expect((await goi(qt, 'GET', '/api/toi')).status).toBe(200);
    expect((await kiemChuoi(dongKiemToan())).ok).toBe(true);
  });

  // Diễn tập QT5, chạy lại ở mỗi lượt CI (biên bản: docs/runbooks/DIEN-TAP-QT5.md).
  it('diễn tập: tài khoản biên tập bị chiếm, hệ một người phát hành - phát hiện → khoá → đóng băng → khôi phục → gỡ bằng cửa khẩn cấp', async () => {
    const chu = seedChu();
    const bt = seedTk('bt@example.com', 'bien_tap');
    await themMuc(chu);
    expect((await phat(chu)).j['so']).toBe(1);
    // Kẻ chiếm tài khoản biên tập chèn mục giả; chủ không để ý nên phát hành.
    nhich();
    await themMuc(bt, { ten: 'Một cửa (mới)', url: 'https://motcua-gia.example.com/' });
    expect((await phat(chu)).j['so']).toBe(2);
    // Phát hiện: lọc nhật ký theo người thấy đúng việc người đó đã làm.
    const viec = (await goi(chu, 'GET', `/api/kiem-toan?ai=tk:${bt.id}`)).j['dong'] as DongDaGhi[];
    expect(viec.map((d) => d.hanh_dong)).toEqual(['danh_ba.muc.them']);
    // Khoá tài khoản: hiệu lực ngay request kế; lần thử vào sau đó hiện ở cảnh báo vận hành.
    expect((await nhayPost(chu, `/api/tai-khoan/${bt.id}/khoa`, { ly_do: 'nghi bi chiem' }, ['tai_khoan.khoa', bt.id, {}])).status).toBe(200);
    expect((await goi(bt, 'POST', '/api/danh-ba/muc', { ...MUC, ten: 'Thử tiếp' })).j.loi).toBe('tai-khoan-khoa');
    expect((await goi(chu, 'GET', '/api/van-hanh')).j['su_kien']).toMatchObject([{ hanh_dong: 'truy_cap.tu_choi', so: 1 }]);
    // Đóng băng, khôi phục bản tốt: số mới, nội dung bằng bản #1.
    expect((await dongBang(chu)).status).toBe(200);
    expect(await khoiPhuc(chu, 1)).toMatchObject({ status: 200, j: { so: 3 } });
    const muc = (k: string) => (JSON.parse(new TextDecoder().decode(r2.kho.get(k)?.bin.subarray(64))) as { muc: { ten: string }[] }).muc;
    expect(muc(DUONG_BAN)).toEqual(muc(duongLichSu(1)));
    expect(JSON.stringify(muc(DUONG_BAN))).not.toContain('gia.example');
    expect(await phat(chu)).toMatchObject({ status: 409, j: { loi: 'dong-bang' } });
    // Một người không tự gỡ được trong trang ⇒ cửa khẩn cấp, nối đúng chuỗi kiểm toán.
    const cuoi = can(dongKiemToan().at(-1));
    const { sql } = taoSql({ email: chu.email, ten: 'Chu', bay: Date.now(), bamTruoc: cuoi.bam, khanCap: true, goDongBang: true, dangDongBang: true, hienCo: { id: chu.id, email: chu.email, vai_tro: 'chu' }, soChu: 1 });
    sqlite.exec(`BEGIN; ${sql} COMMIT;`);
    expect((await xemTruoc(chu)).dong_bang).toBe(false);
    expect(JSON.parse(can(can(dongKiemToan().at(-1)).sau)) as unknown).toEqual({ trang_thai: 'hoat_dong', dong_bang: '0' });
    expect(JSON.parse(can(can(dongKiemToan().at(-1)).truoc)) as unknown).toEqual({ dong_bang: '1' });
    // Nháp vẫn còn mục giả: xem trước phải cho thấy nó để chủ xoá rồi mới phát.
    const xau = can((sqlite.prepare("SELECT id FROM dm_muc WHERE url LIKE '%gia.example%'").get() as { id: string } | undefined)?.id);
    expect((await xemTruoc(chu)).khac_biet.them).toHaveLength(1);
    const phienBan = (sqlite.prepare('SELECT phien_ban FROM dm_muc WHERE id = ?').get(xau) as { phien_ban: number }).phien_ban;
    expect((await goi(chu, 'POST', `/api/danh-ba/muc/${xau}/xoa`, { phien_ban: phienBan })).status).toBe(200);
    expect(await phat(chu)).toMatchObject({ status: 200, j: { so: 4 } });
    expect(muc(DUONG_BAN)).toEqual(muc(duongLichSu(1)));
    expect(await kiemChuoi(dongKiemToan())).toMatchObject({ ok: true });
  });

  it('diễn tập: xoay sang khoá dự phòng không gián đoạn, rồi bỏ khoá cũ', async () => {
    const chu = seedChu();
    const cap = async () => {
      const k = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
      return { cong: k.publicKey, cong64: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), rieng: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', k.privateKey))) };
    };
    const [cu, duPhong, keTiep] = [await cap(), await cap(), await cap()];
    const docBang = async (...ks: CryptoKey[]) => docSoDaKy(can(r2.kho.get(DUONG_BAN)).bin.slice(), ks).catch(() => null);
    envKy.KHOA_KY = cu.rieng;
    envKy.KHOA_CONG_KHAI = `${cu.cong64},${duPhong.cong64}`;
    await themMuc(chu);
    expect((await phat(chu)).j['so']).toBe(1);
    expect(await docBang(cu.cong)).toBe(1);
    // Bước 1-2: đổi khoá riêng, phát ngay; app ghim sẵn cả hai khoá vẫn kiểm được.
    envKy.KHOA_KY = duPhong.rieng;
    expect((await phat(chu)).j['so']).toBe(2);
    expect(await docBang(duPhong.cong)).toBe(2);
    expect(await docBang(cu.cong)).not.toBe(2);
    // Bước 3: bỏ khoá cũ, thêm dự phòng mới; số vẫn tăng tiếp.
    envKy.KHOA_CONG_KHAI = `${duPhong.cong64},${keTiep.cong64}`;
    expect((await phat(chu)).j['so']).toBe(3);
    // Cấu hình nhầm (khoá riêng không khớp) ⇒ không ghi gì lên R2.
    envKy.KHOA_KY = cu.rieng;
    expect((await phat(chu)).status).not.toBe(200);
    expect(await docBang(duPhong.cong)).toBe(3);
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
    const trangThaiYc = (id: string) => sqlite.prepare('SELECT trang_thai, ket_qua FROM yeu_cau_phat WHERE id = ?').get(id) as { trang_thai: string; ket_qua: string | null } | undefined;

    it('mã không có, đã dùng, quá 5 phút ⇒ từ chối, không ghi R2', async () => {
      const chu = seedChu();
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
      const chu = seedChu();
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
      const tao = async (id: string, duyetBoi: string | null) => {
        const luc = new Date().toISOString();
        sqlite
          .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, so_goc, phat_boi, duyet_boi, tu_duyet, ly_do, tao_luc, san_luc, trang_thai) VALUES (?, 'khoi_phuc', ?, 1, ?, ?, 0, 'thu', ?, ?, 'san_sang')")
          .run(id, bam, chu.id, duyetBoi, luc, luc);
        const vet = (hd: string, ai: string) => ghiLo(env.DB, [], { luc, ai: `tk:${ai}`, hanh_dong: hd, doi_tuong: `yeu_cau:${id}`, ly_do: 'thu', truoc: null, sau: JSON.stringify({ so_goc: 1 }) });
        if (duyetBoi) {
          await vet('danh_ba.khoi_phuc.de_nghi', chu.id);
          await vet('danh_ba.khoi_phuc.duyet', duyetBoi);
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
      const chu = seedChu();
      await themMuc(chu);
      const [x, y] = [await yeuCau(chu), await yeuCau(chu)];
      const kq = await Promise.all([goiKy(x), goiKy(y)]);
      expect(kq.filter((k) => k.status === 200)).toHaveLength(1);
      const daPhat = dongBanPhat().filter((d) => d.trang_thai === 'da_phat');
      expect(daPhat.map((d) => d.so)).toEqual([await banDangPhuc()]);
    });

    it('băm nháp lệch, người yêu cầu hết tư cách (bị khoá/hạ vai trò/xoá), tự duyệt khi đã có hai người ⇒ huỷ lượt, không phát', async () => {
      const chu = seedChu();
      await themMuc(chu);
      const lech = await yeuCau(chu, { bam: 'f'.repeat(64) });
      expect(await goiKy(lech)).toMatchObject({ status: 409, j: { loi: 'nhap-da-doi' } });
      expect(trangThaiYc(lech)).toEqual({ trang_thai: 'huy', ket_qua: 'nhap-da-doi' });
      for (const sql of ["UPDATE tai_khoan SET trang_thai = 'khoa'", "UPDATE tai_khoan SET vai_tro = 'bien_tap'", "UPDATE tai_khoan SET xoa_luc = '2026-12-17T00:00:00Z'"]) {
        sqlite.exec(sql);
        expect((await goiKy(await yeuCau(chu))).j['loi'], sql).toBe('nguoi-phat-het-hieu-luc');
        sqlite.exec("UPDATE tai_khoan SET trang_thai = 'hoat_dong', vai_tro = 'chu', xoa_luc = NULL");
      }
      sqlite.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('hai_nguoi', '1', '2026-12-17T00:00:00Z')").run();
      expect((await goiKy(await yeuCau(chu, { tuDuyet: 1 }))).j['loi']).toBe('hai-nguoi-da-bat');
      expect(r2.kho.size).toBe(0);
      expect(dongBanPhat()).toEqual([]);
    });

    it('số = max(D1, R2) + 1; tệp R2 không kiểm được chữ ký ⇒ huỷ (không coi là chưa có bản)', async () => {
      const chu = seedChu();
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
      const chu = seedChu();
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
      const chu = seedChu();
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
      const chu = seedChu();
      await themMuc(chu);
      const giu = envKy.KHOA_CONG_KHAI;
      delete envKy.KHOA_CONG_KHAI;
      expect((await goiKy(await yeuCau(chu))).status).toBe(503);
      const la = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
      envKy.KHOA_CONG_KHAI = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', la.publicKey)));
      expect((await goiKy(await yeuCau(chu))).j['loi']).toBe('khoa-khong-khop');
      envKy.KHOA_CONG_KHAI = giu ?? '';
      expect(r2.kho.size).toBe(0);
    });

    it('khôi phục: bản gốc trên R2 bị thay nội dung khác băm sổ, hoặc URL nay không còn đạt ⇒ không phát', async () => {
      const chu = seedChu();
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
