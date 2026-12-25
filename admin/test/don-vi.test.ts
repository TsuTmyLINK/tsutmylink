// Test đường đơn vị (TT2 mốc B, phiếu BG-0024 mục 2.10): ánh xạ tác nhân, cô lập đơn vị, đường nhạy + băm, trần thân theo đường,
// ánh xạ lỗi RPC, mã kích hoạt không vào kiểm toán. D1 = SQLite thật (d1-gia.ts), cổng `QuanTriApi` = bản giả ghi lại lượt gọi (api-gia.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';
import type { DanhTinhAccess } from '../worker/access-jwt';
import { bamHanhDong, xuLyApi } from '../worker/api';
import { maHttpRpc } from '../worker/don-vi';
import type { Env } from '../worker/env';
import { jsonChuan, laUuidV7, noiDungKhoiPhuc, noiDungLenh, noiDungTao } from '../worker/lenh-don-vi';
import { thongDiepMa } from '../web/dom';
import { bamHanhDong as bamWeb, goiNhayTep } from '../web/goi-api';
import { ghiLo } from '../worker/kiem-toan';
import { kiemChuoi, type DongDaGhi } from '../worker/kiem-toan-bam';
import { taoD1 } from './d1-gia';
import { apiGia, DV_KHAC, DV_THU, TKDV_CC, TKDV_QT } from './api-gia';

const MIEN = 'quantri.thu.example';
const ORIGIN = `https://${MIEN}`;
const BAM_BAN = 'ab'.repeat(32);

type J = Record<string, unknown> & { loi?: string };
let env: Env;
let sqlite: DatabaseSync;
let gia: ReturnType<typeof apiGia>;

interface Ban {
  id: string;
  email: string;
}

function seedTk(email: string, vai: string): Ban {
  const id = randomBytes(12).toString('base64url');
  const luc = new Date().toISOString();
  sqlite
    .prepare('INSERT INTO tai_khoan (id, email, ten, vai_tro, trang_thai, webauthn_id, xoa_luc, tao_luc, tao_boi, sua_luc) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)')
    .run(id, email, email.split('@')[0] ?? email, vai, 'hoat_dong', randomBytes(16).toString('base64url'), luc, 'thu', luc);
  return { id, email };
}

function gan(b: Ban, dv: string, tkdv: string): void {
  sqlite.prepare('INSERT INTO gan_don_vi (tai_khoan, don_vi, tai_khoan_don_vi, tao_luc, tao_boi) VALUES (?, ?, ?, ?, ?)').run(b.id, dv, tkdv, 'x', 'thu');
}

function danhTinh(email: string, laNhay: boolean): DanhTinhAccess {
  const s = Math.floor(Date.now() / 1000);
  return { email, dichVu: null, sub: 's', exp: s + 600, aud: [laNhay ? 'aud-nhay' : 'aud-thuong'], iat: s };
}

async function goiTho(b: Ban, method: 'GET' | 'POST', duong: string, than?: string): Promise<{ status: number; j: J; ma: string }> {
  const h = new Headers({ origin: ORIGIN, 'cf-connecting-ip': '203.0.113.9' });
  if (method === 'POST') {
    h.set('content-type', 'application/json');
    h.set('x-tmy-yeu-cau', '1');
  }
  const req = new Request(`${ORIGIN}${duong}`, { method, headers: h, ...(method === 'POST' ? { body: than ?? '{}' } : {}) });
  const { res, ma } = await xuLyApi(req, env, danhTinh(b.email, duong.startsWith('/nhay/')));
  return { status: res.status, j: await res.json<J>(), ma };
}

const goi = (b: Ban, method: 'GET' | 'POST', duong: string, than?: unknown) => goiTho(b, method, duong, than === undefined ? undefined : JSON.stringify(than));

async function nhay(b: Ban, duong: string, than: Record<string, unknown>, hd: [string, string, Record<string, string>]) {
  return goi(b, 'POST', `/nhay${duong}`, { ...than, bam_hanh_dong: await bamHanhDong(...hd) });
}

// Khôi phục: thân là tệp nén, tham số ở tiêu đề. `doi` đè tham số SAU khi đã tính băm hành động.
async function guiBan(b: Ban, tep: Uint8Array<ArrayBuffer>, doi: Record<string, unknown> = {}, dai = String(tep.length)): Promise<{ status: number; j: J }> {
  const bam = await bamHanhDong('don_vi.khoi_phuc', DV_THU, noiDungKhoiPhuc(BAM_BAN, false));
  const chu8 = new TextEncoder().encode(JSON.stringify({ bam: BAM_BAN, chuyen: false, ly_do: 'thử nghiệm', bam_hanh_dong: bam, ...doi }));
  const ts = btoa(String.fromCharCode(...chu8)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const headers = new Headers({ origin: ORIGIN, 'cf-connecting-ip': '203.0.113.9', 'x-tmy-yeu-cau': '1', 'content-type': 'application/gzip', 'content-length': dai, 'x-khoi-phuc': ts });
  const { res } = await xuLyApi(new Request(`${ORIGIN}/nhay/api/don-vi/${DV_THU}/khoi-phuc`, { method: 'POST', headers, body: tep }), env, danhTinh(b.email, true));
  return { status: res.status, j: await res.json<J>() };
}

const lenhNhay = (b: Ban, dv: string, lenh: Record<string, unknown>) => nhay(b, `/api/don-vi/${dv}/lenh`, { lenh, ly_do: 'thu nghiem' }, ['don_vi.lenh', dv, noiDungLenh(lenh)]);

const kiemToan = () => sqlite.prepare('SELECT * FROM kiem_toan ORDER BY id').all() as unknown as DongDaGhi[];

let chu: Ban;
let qt: Ban;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2026-12-22T08:00:00Z'));
  const d = taoD1();
  sqlite = d.sqlite;
  gia = apiGia();
  env = {
    ASSETS: {} as Fetcher,
    DB: d.d1,
    ACCESS_TEAM: 'thu.cloudflareaccess.com',
    ACCESS_AUD: 'aud-thuong',
    ACCESS_AUD_NHAY: 'aud-nhay',
    MOI_TRUONG: 'staging',
    TEN_MIEN: MIEN,
    RL_DOC: { limit: () => Promise.resolve({ success: true }) },
    RL_GHI: { limit: () => Promise.resolve({ success: true }) },
    API: gia.cong,
  };
  chu = seedTk('chu@example.com', 'chu');
  qt = seedTk('qt@example.com', 'quan_tri');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('nhật ký trang quản trị theo đơn vị', () => {
  it('quản trị chỉ thấy dòng về đơn vị đang được gắn, dòng mình làm và dòng gắn chính mình; chủ và giám sát thấy hết', async () => {
    const DV_KHAC = '01920000-0000-7000-8000-0000000000ff';
    const khac = seedTk('khac@example.com', 'quan_tri');
    const gs = seedTk('gs@example.com', 'giam_sat');
    gan(qt, DV_THU, '01920000-0000-7000-8000-0000000000aa');
    const ghiDong = (ai: string, hd: string, dt: string, ly: string) =>
      ghiLo(env.DB, [], { luc: '2026-12-22T07:00:00.000Z', ai, hanh_dong: hd, doi_tuong: dt, ly_do: ly, truoc: null, sau: null });
    await ghiDong(`tk:${chu.id}`, 'don_vi.tao', `don_vi:${DV_THU}`, 'cua-toi');
    await ghiDong(`tk:${khac.id}`, 'don_vi.lenh', `don_vi:${DV_KHAC}`, 'cua-nguoi');
    await ghiDong(`tk:${chu.id}`, 'don_vi.gan', `tk:${khac.id}`, 'gan-nguoi');
    await ghiDong(`tk:${chu.id}`, 'don_vi.gan', `tk:${qt.id}`, 'gan-toi');
    await ghiDong(`tk:${qt.id}`, 'don_vi.lenh', `don_vi:${DV_KHAC}`, 'toi-tung-lam');
    await ghiDong(`tk:${chu.id}`, 'danh_ba.ky', 'he_thong', 'chung');
    const ly = async (b: Ban, loc = '') => ((await goi(b, 'GET', `/api/kiem-toan${loc}`)).j['dong'] as { ly_do: string }[]).map((d) => d.ly_do).sort();
    expect(await ly(qt)).toEqual(['chung', 'cua-toi', 'gan-toi', 'toi-tung-lam']);
    expect(await ly(qt, '?hanh_dong=don_vi')).toEqual(['cua-toi', 'gan-toi', 'toi-tung-lam']);
    expect(await ly(qt, `?ai=tk:${khac.id}`)).toEqual([]);
    expect(await ly(khac)).toEqual(['chung', 'cua-nguoi', 'gan-nguoi']);
    expect(await ly(chu)).toHaveLength(6);
    expect(await ly(gs)).toHaveLength(6);
    sqlite.exec('DELETE FROM gan_don_vi');
    expect(await ly(qt)).toEqual(['chung', 'gan-toi', 'toi-tung-lam']);
  });
});

describe('ngừng sử dụng đơn vị', () => {
  const TEN = 'UBND xã Thử';
  const ngung = (b: Ban, ten: string, bamTen = ten) => nhay(b, `/api/don-vi/${DV_THU}/ngung`, { ten, ly_do: 'hết thoả thuận' }, ['don_vi.ngung', DV_THU, { ten: bamTen }]);
  const demGan = () => (sqlite.prepare('SELECT count(*) AS n FROM gan_don_vi').get() as { n: number }).n;

  it('đúng tên ⇒ gọi máy chủ với tư cách hệ thống, gỡ mọi quản trị viên đã gắn, có dòng kiểm toán kèm lý do', async () => {
    gan(qt, DV_THU, TKDV_QT);
    gan(qt, DV_KHAC, TKDV_QT);
    expect(await ngung(chu, TEN)).toMatchObject({ status: 200, j: { ngung_luc: 5, xoa_tu: 95, kiem_toan: true } });
    expect(gia.luot.at(-1)).toEqual({ ham: 'ngungDonVi', tn: { loai: 'he_thong', id: chu.id }, doi: [DV_THU] });
    expect(demGan()).toBe(1);
    expect(kiemToan().at(-1)).toMatchObject({ hanh_dong: 'don_vi.ngung', doi_tuong: `don_vi:${DV_THU}`, ly_do: 'hết thoả thuận' });
  });

  it('sai tên, băm không khớp, hoặc máy chủ từ chối ⇒ không ngừng, không gỡ gắn, không kiểm toán', async () => {
    gan(qt, DV_THU, TKDV_QT);
    expect(await ngung(chu, 'UBND xã Khác')).toMatchObject({ status: 400, j: { loi: 'ten-khong-khop' } });
    expect((await ngung(chu, TEN, 'UBND xã Khác')).status).toBeGreaterThanOrEqual(400);
    expect(gia.luot.some((l) => l.ham === 'ngungDonVi')).toBe(false);
    gia.tra.ngungDonVi = { ok: false, loi: 'da_ngung' };
    expect(await ngung(chu, TEN)).toMatchObject({ status: 409, j: { loi: 'da-ngung' } });
    expect(demGan()).toBe(1);
    expect(kiemToan()).toEqual([]);
  });

  it('quản trị viên đã gắn cũng không ngừng, mở lại, xác nhận trao được', async () => {
    gan(qt, DV_THU, TKDV_QT);
    expect((await ngung(qt, TEN)).status).toBe(403);
    expect((await nhay(qt, `/api/don-vi/${DV_THU}/mo-lai`, { ly_do: 'thử nghiệm' }, ['don_vi.mo_lai', DV_THU, {}])).status).toBe(403);
    expect((await nhay(qt, `/api/don-vi/${DV_THU}/trao`, { ngung_luc: '5', ly_do: 'thử nghiệm' }, ['don_vi.trao', DV_THU, { ngung_luc: '5' }])).status).toBe(403);
    expect(gia.luot).toEqual([]);
  });

  it('mở lại và xác nhận trao: gọi đúng hàm, băm của việc này không dùng được cho việc kia', async () => {
    const gui = (duong: string, loai: string, nd: Record<string, string> = {}, bam = nd) => nhay(chu, `/api/don-vi/${DV_THU}/${duong}`, { ...nd, ly_do: 'thử nghiệm' }, [loai, DV_THU, bam]);
    const luot = { ngung_luc: '5' };
    expect((await gui('trao', 'don_vi.trao', luot, { ngung_luc: '4' })).status).toBeGreaterThanOrEqual(400);
    expect(await gui('trao', 'don_vi.trao')).toMatchObject({ status: 400, j: { loi: 'tham-so' } });
    expect((await gui('trao', 'don_vi.mo_lai', luot)).status).toBeGreaterThanOrEqual(400);
    expect(gia.luot).toEqual([]);
    expect(await gui('trao', 'don_vi.trao', luot)).toMatchObject({ status: 200, j: { trao_luc: 7 } });
    expect(gia.luot.at(-1)?.doi).toEqual([DV_THU, 5]);
    expect((await gui('mo-lai', 'don_vi.mo_lai')).status).toBe(200);
    expect(gia.luot.map((l) => l.ham)).toEqual(['xacNhanTrao', 'moLaiDonVi']);
    expect(kiemToan().map((d) => d.hanh_dong)).toEqual(['don_vi.trao', 'don_vi.mo_lai']);
  });
});

describe('ánh xạ tác nhân', () => {
  it('chu ⇒ {he_thong, id: tài khoản trang}; thấy mọi đơn vị và danh sách gắn', async () => {
    expect(await goi(chu, 'GET', '/api/don-vi')).toMatchObject({ status: 200, j: { don_vi: [{ id: DV_THU, ten: 'UBND xã Thử' }] } });
    const r = await goi(chu, 'GET', `/api/don-vi/${DV_THU}`);
    expect(r.status).toBe(200);
    expect(r.j['gan']).toEqual([]);
    expect(r.j['tep']).toEqual({ so: 3, co: 1536 * 1024 * 1024, tran: 5 * 1024 * 1024 * 1024 });
    expect(r.j['vong_doi']).toEqual({ kho_ngung_luc: null, ngung_luc: null, xoa_tu: null, trao_luc: null, xoa_luc: null, xoa_xong_luc: null });
    expect(gia.luot.map((l) => l.ham)).toEqual(['danhSachDonVi', 'tongQuan', 'danhSachDonVi']);
    expect(gia.luot.every((l) => l.tn.loai === 'he_thong' && l.tn.id === chu.id)).toBe(true);
  });

  it('quan_tri có gắn ⇒ {quan_tri, tai_khoan: tài khoản đơn vị}; chỉ thấy đơn vị đã gắn, không thấy danh sách gắn', async () => {
    gan(qt, DV_THU, TKDV_QT);
    expect(await goi(qt, 'GET', '/api/don-vi')).toMatchObject({ status: 200, j: { don_vi: [{ id: DV_THU, ten: 'UBND xã Thử' }] } });
    const r = await goi(qt, 'GET', `/api/don-vi/${DV_THU}`);
    expect(r.status).toBe(200);
    expect(r.j).not.toHaveProperty('gan');
    await goi(qt, 'POST', `/api/don-vi/${DV_THU}/co-cau`, { thao_tac: 'them', ten: 'Tổ một cửa' });
    expect(gia.luot.every((l) => l.tn.loai === 'quan_tri' && l.tn.tai_khoan === TKDV_QT)).toBe(true);
    expect(gia.luot.some((l) => l.ham === 'danhSachDonVi')).toBe(false);
  });

  it('sửa lịch nhắc: gửi trọn cấu hình với đúng đơn vị; kiểm toán ghi số ngày lễ; máy chủ từ chối ⇒ 400, không ghi kiểm toán', async () => {
    gan(qt, DV_THU, TKDV_QT);
    const ch = { truoc_ngay: [3], gio: '08:00', qua_han: 'khong', ngay_nghi: [7], ngay_le: ['2027-09-02', '2027-09-03'], tong_hop_lanh_dao: true };
    expect((await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).j['don_vi']).toMatchObject({ version: 4 });
    expect(await goi(qt, 'POST', `/api/don-vi/${DV_THU}/nhac`, { ...ch, version: 4 })).toMatchObject({ status: 200, j: { kiem_toan: true } });
    expect(gia.luot.at(-1)).toMatchObject({ ham: 'lenh', tn: { loai: 'quan_tri', tai_khoan: TKDV_QT }, doi: [DV_THU, { loai: 'cau_hinh_nhac', id: DV_THU, version: 4, cau_hinh: ch }] });
    const kt = kiemToan().at(-1) as unknown as Record<string, unknown>;
    expect(kt).toMatchObject({ hanh_dong: 'don_vi.nhac', doi_tuong: `don_vi:${DV_THU}` });
    expect(JSON.parse(String(kt['sau']))).toEqual({ truoc_ngay: [3], gio: '08:00', qua_han: 'khong', ngay_nghi: [7], so_ngay_le: 2, tong_hop_lanh_dao: true });
    const n = kiemToan().length;
    gia.tra.lenh = { ok: false, loi: 'du_lieu_sai', chi_tiet: 'cau_hinh' };
    expect(await goi(qt, 'POST', `/api/don-vi/${DV_THU}/nhac`, {})).toMatchObject({ status: 400, j: { loi: 'du-lieu-sai' } });
    gia.tra.lenh = { ok: false, loi: 'xung_dot' };
    expect(await goi(qt, 'POST', `/api/don-vi/${DV_THU}/nhac`, { ...ch, version: 3 })).toMatchObject({ status: 409, j: { loi: 'xung-dot' } });
    expect(kiemToan()).toHaveLength(n);
    expect((await goi(qt, 'POST', `/api/don-vi/${DV_KHAC}/nhac`, ch)).status).toBe(403);
  });

  it('quan_tri gắn đơn vị A gọi đơn vị B ⇒ 403 khong-du-quyen giống hệt đơn vị không tồn tại, không có lượt RPC nào', async () => {
    gan(qt, DV_THU, TKDV_QT);
    const kq = [];
    for (const dv of [DV_KHAC, '0193f000-0000-7000-8000-0000000fffff']) {
      kq.push(await goi(qt, 'GET', `/api/don-vi/${dv}`));
      kq.push(await goi(qt, 'GET', `/api/don-vi/${dv}/nhat-ky`));
      kq.push(await goi(qt, 'POST', `/api/don-vi/${dv}/co-cau`, { thao_tac: 'them', ten: 'X' }));
      kq.push(await lenhNhay(qt, dv, { loai: 'cap_ma_kich_hoat', id: TKDV_QT }));
    }
    for (const r of kq) expect(r).toMatchObject({ status: 403, j: { loi: 'khong-du-quyen' } });
    expect(gia.luot).toEqual([]);
  });

  it('bien_tap, giam_sat (kể cả có dòng gắn lạc) ⇒ 403 mọi đường đơn vị', async () => {
    for (const vai of ['bien_tap', 'giam_sat']) {
      const b = seedTk(`${vai}@example.com`, vai);
      gan(b, DV_THU, vai === 'bien_tap' ? '0193f000-0000-7000-8000-00000000c001' : '0193f000-0000-7000-8000-00000000c002');
      for (const [m, d] of [['GET', '/api/don-vi'], ['GET', `/api/don-vi/${DV_THU}`], ['GET', `/api/don-vi/${DV_THU}/nhat-ky`], ['POST', `/api/don-vi/${DV_THU}/co-cau`], ['GET', '/api/gan-don-vi']] as const) {
        expect(await goi(b, m, d, m === 'POST' ? {} : undefined), `${vai} ${m} ${d}`).toMatchObject({ status: 403, j: { loi: 'khong-du-quyen' } });
      }
      expect((await lenhNhay(b, DV_THU, { loai: 'cap_ma_kich_hoat', id: TKDV_QT })).status).toBe(403);
    }
    expect(gia.luot).toEqual([]);
  });

  it('quan_tri không tạo đơn vị, không khôi phục, không gắn (kể cả đơn vị đã gắn)', async () => {
    gan(qt, DV_THU, TKDV_QT);
    expect((await goi(qt, 'POST', '/nhay/api/don-vi', {})).status).toBe(403);
    expect((await goi(qt, 'POST', `/nhay/api/don-vi/${DV_THU}/khoi-phuc`, {})).status).toBe(403);
    expect((await goi(qt, 'POST', '/nhay/api/gan-don-vi', {})).status).toBe(403);
    expect((await goi(qt, 'POST', '/nhay/api/gan-don-vi/go', {})).status).toBe(403);
  });
});

describe('đường nhạy, băm hành động, binding', () => {
  it('lệnh nhạy qua đường thường ⇒ 404; sửa cơ cấu qua đường nhạy ⇒ 404; sua_co_cau gửi vào /lenh ⇒ 400', async () => {
    const l = { loai: 'cap_ma_kich_hoat', id: TKDV_QT };
    expect((await goi(chu, 'POST', `/api/don-vi/${DV_THU}/lenh`, { lenh: l })).ma).toBe('api-404');
    expect((await goi(chu, 'POST', `/nhay/api/don-vi/${DV_THU}/co-cau`, { thao_tac: 'them', ten: 'X' })).ma).toBe('api-404');
    expect((await goi(chu, 'POST', '/api/don-vi', {})).ma).toBe('api-404');
    const cc = { loai: 'sua_co_cau', thao_tac: 'them', id: TKDV_QT, ten: 'X' };
    expect(await lenhNhay(chu, DV_THU, cc)).toMatchObject({ status: 400, j: { loi: 'lenh' } });
    expect(gia.luot).toEqual([]);
  });

  it('sai băm ⇒ 409 hanh-dong-da-doi, không RPC; băm đúng không phụ thuộc thứ tự khoá', async () => {
    const l = { loai: 'khoa_tai_khoan', id: TKDV_CC, khoa: true };
    const sai = await nhay(chu, `/api/don-vi/${DV_THU}/lenh`, { lenh: l, ly_do: 'thu nghiem' }, ['don_vi.lenh', DV_THU, noiDungLenh({ ...l, khoa: false })]);
    expect(sai).toMatchObject({ status: 409, j: { loi: 'hanh-dong-da-doi' } });
    expect(gia.luot).toEqual([]);
    const dao = { khoa: true, id: TKDV_CC, loai: 'khoa_tai_khoan' };
    expect(jsonChuan(dao)).toBe(jsonChuan(l));
    expect((await nhay(chu, `/api/don-vi/${DV_THU}/lenh`, { lenh: dao, ly_do: 'thu nghiem' }, ['don_vi.lenh', DV_THU, noiDungLenh(l)])).status).toBe(200);
    // Giao diện và Worker tính cùng một băm.
    expect(await bamWeb('don_vi.lenh', DV_THU, noiDungLenh(l))).toBe(await bamHanhDong('don_vi.lenh', DV_THU, noiDungLenh(l)));
  });

  it('thiếu binding API ⇒ 503 chua-noi-api (sau bước quyền: người không quyền vẫn 403)', async () => {
    delete env.API;
    gan(qt, DV_THU, TKDV_QT);
    expect(await goi(chu, 'GET', '/api/don-vi')).toMatchObject({ status: 503, j: { loi: 'chua-noi-api' } });
    expect(await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).toMatchObject({ status: 503, j: { loi: 'chua-noi-api' } });
    expect(await lenhNhay(chu, DV_THU, { loai: 'cap_ma_kich_hoat', id: TKDV_QT })).toMatchObject({ status: 503 });
    const bt = seedTk('bt@example.com', 'bien_tap');
    expect((await goi(bt, 'GET', '/api/don-vi')).status).toBe(403);
  });

  it('tạo tài khoản: Worker sinh id UUIDv7; giao diện gửi id ⇒ 400', async () => {
    const l = { loai: 'tao_tai_khoan', ho_ten: 'Nguyễn A', chuc_vu: '', bo_phan: null, vai_tro: 'cong_chuc', phu_trach: [] };
    const r = await lenhNhay(chu, DV_THU, l);
    expect(r.status).toBe(200);
    const gui = gia.luot[0]?.doi[1] as Record<string, unknown>;
    expect(laUuidV7(gui['id'])).toBe(true);
    expect(r.j['id']).toBe(gui['id']);
    expect(await lenhNhay(chu, DV_THU, { ...l, id: TKDV_CC })).toMatchObject({ status: 400, j: { loi: 'lenh' } });
  });

  it('tạo đơn vị (chu): mọi id do Worker sinh, băm theo nội dung đã chuẩn hoá, có dòng kiểm toán', async () => {
    const k = { ten: 'UBND xã Mới', bo_phan: ['Văn phòng', 'Địa chính'], quan_tri: { ho_ten: 'Trần B', chuc_vu: 'Công chức VP' } };
    const r = await nhay(chu, '/api/don-vi', { ...k, ly_do: 'thu nghiem' }, ['don_vi.tao', 'moi', noiDungTao(k)]);
    expect(r.status, JSON.stringify(r.j)).toBe(201);
    const gui = gia.luot[0]?.doi[0] as { id: string; bo_phan: { id: string }[]; quan_tri: { id: string } };
    expect([gui.id, gui.quan_tri.id, ...gui.bo_phan.map((b) => b.id)].every(laUuidV7)).toBe(true);
    expect(kiemToan().at(-1)).toMatchObject({ hanh_dong: 'don_vi.tao', doi_tuong: `don_vi:${gui.id}`, ai: `tk:${chu.id}` });
    // Bộ phận trùng tên ⇒ 400.
    const k2 = { ...k, bo_phan: ['A', 'A'] };
    expect((await nhay(chu, '/api/don-vi', { ...k2, ly_do: 'thu nghiem' }, ['don_vi.tao', 'moi', noiDungTao(k2)])).status).toBe(400);
  });
});

describe('trần thân theo đường', () => {
  it('khôi phục chuyển nguyên luồng tệp nén; khai quá 95 MiB ⇒ 413; đường khác vẫn 413 từ 16 KiB', async () => {
    const ok = await guiBan(chu, new Uint8Array(12 * 1024 * 1024));
    expect(ok.status, JSON.stringify(ok.j)).toBe(200);
    expect(gia.luot.filter((l) => l.ham === 'khoiPhuc').map((l) => l.doi)).toEqual([[DV_THU, BAM_BAN, 12 * 1024 * 1024, false]]);
    expect(kiemToan().at(-1)).toMatchObject({ hanh_dong: 'don_vi.khoi_phuc' });
    expect((await guiBan(chu, new Uint8Array(1), {}, String(95 * 1024 * 1024 + 1))).status).toBe(413);
    const vua = JSON.stringify({ thao_tac: 'them', ten: 'x'.repeat(17 * 1024) });
    expect((await goiTho(chu, 'POST', `/api/don-vi/${DV_THU}/co-cau`, vua)).status).toBe(413);
    expect((await goiTho(chu, 'POST', `/nhay/api/don-vi/${DV_THU}/lenh`, vua)).status).toBe(413);
    expect((await goiTho(chu, 'POST', '/nhay/api/don-vi', vua)).status).toBe(413);
  });
});

describe('khôi phục chia nhiều ngày', () => {
  it('máy chủ đơn vị dừng vì hết phần ghi của ngày ⇒ trả số dòng đã nạp, lúc nạp tiếp, ghi kiểm toán "đang dở"', async () => {
    gia.tra.khoiPhuc = { ok: true, gia_tri: { dang_do: true, do_ten: `${DV_THU}~kp-1`, da_nap: 40_000, tiep_luc: 1_798_243_200_000 } };
    const r = await guiBan(chu, new Uint8Array(8));
    expect(r).toMatchObject({ status: 200, j: { dang_do: true, da_nap: 40_000, tiep_luc: 1_798_243_200_000 } });
    expect(kiemToan().at(-1)?.sau).toContain('dang_do');
  });
});

describe('rà độc lập PR #139', () => {
  it('tệp khôi phục chỉ được chuyển đi khi người gửi là chu còn phiên nhạy, đúng băm hành động; vai trò khác bị cắt ở 16 KiB trước bước danh tính', async () => {
    const lon = new Uint8Array(64 * 1024);
    for (const vai of ['quan_tri', 'giam_sat']) expect((await guiBan(seedTk(`${vai}-lon@example.com`, vai), lon)).status, vai).toBe(413);
    // Thiếu hoặc sai băm hành động, sai tham số, sai kiểu nội dung ⇒ không gọi máy chủ đơn vị.
    expect((await guiBan(chu, lon, { bam_hanh_dong: undefined })).j['loi']).toBe('bam-hanh-dong');
    expect((await guiBan(chu, lon, { chuyen: true })).j['loi']).toBe('hanh-dong-da-doi');
    expect((await guiBan(chu, lon, { bam: 'x' })).j['loi']).toBe('ban');
    expect((await guiBan(chu, lon, { ly_do: '' })).j['loi']).toBe('ly-do');
    expect((await goi(chu, 'POST', `/nhay/api/don-vi/${DV_THU}/khoi-phuc`, {})).status).toBe(415);
    expect(gia.luot.filter((l) => l.ham === 'khoiPhuc')).toHaveLength(0);
  });

  it('khôi phục chưa rõ kết quả hoặc bị lượt khác chen ⇒ mã riêng có câu dặn không làm lại; chưa rõ thì vẫn ghi kiểm toán', async () => {
    const bam = await bamHanhDong('don_vi.khoi_phuc', DV_THU, noiDungKhoiPhuc(BAM_BAN, true));
    const gui = () => guiBan(chu, new Uint8Array(8), { chuyen: true, bam_hanh_dong: bam });
    const truoc = kiemToan().length;
    gia.tra.khoiPhuc = { ok: false, loi: 'da_chuyen_luot_khac' };
    expect(await gui()).toMatchObject({ status: 409, j: { loi: 'da-chuyen-luot-khac' } });
    expect(kiemToan()).toHaveLength(truoc);
    gia.tra.khoiPhuc = { ok: false, loi: 'chuyen_chua_ro' };
    expect(await gui()).toMatchObject({ status: 503, j: { loi: 'chuyen-chua-ro' } });
    gia.tra.khoiPhuc = () => Promise.reject(new Error('mất liên lạc'));
    expect(await gui()).toMatchObject({ status: 503, j: { loi: 'chuyen-chua-ro' } });
    expect((await guiBan(chu, new Uint8Array(8))).status).toBe(502);
    const dong = kiemToan().slice(truoc);
    expect(dong).toHaveLength(2);
    expect(dong[0]?.sau).toContain('chua_ro');
    for (const ma of ['chuyen-chua-ro', 'da-chuyen-luot-khac']) expect(thongDiepMa(ma)).toContain('KHÔNG khôi phục lại');
  });

  it('trình duyệt mất kết quả lúc khôi phục có chuyển ⇒ cũng báo chưa rõ; không chuyển thì báo lỗi thường', async () => {
    const gui = (chuyen: boolean) => goiNhayTep('/api/x', new Blob(['x']), { chuyen }, { loai: 'don_vi.khoi_phuc', doi_tuong: DV_THU, noi_dung: noiDungKhoiPhuc(BAM_BAN, chuyen) });
    try {
      for (const f of [() => Promise.reject(new TypeError('đứt mạng')), () => Promise.resolve(new Response('<html>', { status: 524 }))]) {
        vi.stubGlobal('document', { querySelectorAll: () => [], getElementById: () => null });
        vi.stubGlobal('fetch', f);
        await expect(gui(true)).rejects.toMatchObject({ ma: 'chuyen-chua-ro' });
        await expect(gui(false)).rejects.toMatchObject({ ma: 'loi' });
      }
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"do_ten": "x', { status: 200 })));
      await expect(gui(true)).rejects.toMatchObject({ ma: 'chuyen-chua-ro' });
      vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ loi: 'ly-do' }, { status: 400 })));
      await expect(gui(true)).rejects.toMatchObject({ ma: 'ly-do' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('hạ vai trò khỏi quan_tri / xoá tài khoản ⇒ dòng gắn bị gỡ cùng lô (nâng lại không tự có lại quyền đơn vị)', async () => {
    // Luật hai người đã tắt (không thì đổi vai trò người phát hành thành đề nghị 202 - phần đó test ở api.test.ts).
    sqlite.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('hai_nguoi', '0', 'x')").run();
    gan(qt, DV_THU, TKDV_QT);
    const r = await nhay(chu, `/api/tai-khoan/${qt.id}/vai-tro`, { vai_tro: 'giam_sat', ly_do: 'ha vai tro' }, ['tai_khoan.doi_vai_tro', qt.id, { vai_tro: 'giam_sat' }]);
    expect(r.status, JSON.stringify(r.j)).toBe(200);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM gan_don_vi').get()).toEqual({ c: 0 });
    await nhay(chu, `/api/tai-khoan/${qt.id}/vai-tro`, { vai_tro: 'quan_tri', ly_do: 'nang lai' }, ['tai_khoan.doi_vai_tro', qt.id, { vai_tro: 'quan_tri' }]);
    expect((await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).status).toBe(403);
    gan(qt, DV_THU, TKDV_QT);
    const x = await nhay(chu, `/api/tai-khoan/${qt.id}/xoa`, { ly_do: 'xoa tai khoan' }, ['tai_khoan.xoa', qt.id, {}]);
    expect(x.status, JSON.stringify(x.j)).toBe(200);
    expect(sqlite.prepare('SELECT COUNT(*) AS c FROM gan_don_vi').get()).toEqual({ c: 0 });
  });

  it('ghi kiểm toán hỏng sau khi RPC đã làm ⇒ vẫn 200 kèm kiem_toan: false (không 500 để người bấm làm lại thành trùng)', async () => {
    sqlite.exec("CREATE TRIGGER chan_kt BEFORE INSERT ON kiem_toan BEGIN SELECT RAISE(ABORT, 'thu loi'); END");
    const r = await lenhNhay(chu, DV_THU, { loai: 'cap_ma_kich_hoat', id: TKDV_QT });
    expect(r).toMatchObject({ status: 200, j: { kiem_toan: false, ma: { ma: 'ABCD-EFGH-JKLM' } } });
  });
});

describe('kiểm toán + lỗi RPC + dữ liệu trả ra', () => {
  it('cấp mã: mã rõ + liên kết chỉ trong phản hồi, KHÔNG có trong kiem_toan; chuỗi băm vẫn đúng', async () => {
    const r = await lenhNhay(chu, DV_THU, { loai: 'cap_ma_kich_hoat', id: TKDV_QT });
    expect(r).toMatchObject({ status: 200, j: { ma: { ma: 'ABCD-EFGH-JKLM' } } });
    const kt = kiemToan();
    expect(kt.at(-1)).toMatchObject({ hanh_dong: 'don_vi.lenh.cap_ma_kich_hoat', doi_tuong: `don_vi:${DV_THU}`, ly_do: 'thu nghiem' });
    expect(JSON.stringify(kt)).not.toContain('ABCD-EFGH-JKLM');
    expect(JSON.stringify(kt)).not.toContain('kich-hoat#');
    expect((await kiemChuoi(kt)).ok).toBe(true);
  });

  it('xoá tài khoản đơn vị chỉ đi qua đường nhạy, kèm lý do, vào nhật ký', async () => {
    const l = { loai: 'xoa_tai_khoan', id: TKDV_CC };
    expect((await goi(chu, 'POST', `/api/don-vi/${DV_THU}/lenh`, { ...l, ly_do: 'thu nghiem' })).status).toBeGreaterThanOrEqual(400);
    expect((await lenhNhay(chu, DV_THU, l)).status).toBe(200);
    expect(kiemToan().at(-1)).toMatchObject({ hanh_dong: 'don_vi.lenh.xoa_tai_khoan', doi_tuong: `don_vi:${DV_THU}`, ly_do: 'thu nghiem' });
  });

  it('họ tên, chức vụ cán bộ không vào nhật ký trang (nhật ký không xoá được), chỉ ghi là đã đổi', async () => {
    const tao = { loai: 'tao_tai_khoan', ho_ten: 'Người Nghỉ Việc', chuc_vu: 'Chức Vụ Cũ', bo_phan: null, vai_tro: 'cong_chuc', phu_trach: [] };
    expect((await lenhNhay(chu, DV_THU, tao)).status).toBe(200);
    expect((await lenhNhay(chu, DV_THU, { loai: 'sua_tai_khoan', id: TKDV_CC, thay: { ho_ten: 'Tên Sửa Lại', vai_tro: 'van_thu' } })).status).toBe(200);
    const s = JSON.stringify(kiemToan());
    for (const c of ['Người Nghỉ Việc', 'Chức Vụ Cũ', 'Tên Sửa Lại']) expect(s).not.toContain(c);
    for (const c of ['truong_ca_nhan', 'chuc_vu', 'van_thu']) expect(s).toContain(c);
  });

  it('mã lỗi máy chủ đơn vị ⇒ HTTP theo bảng, `_` ⇒ `-`, chi_tiet ≤ 200; RPC ném ⇒ 502 không lộ thông điệp; không ghi kiểm toán khi lỗi', async () => {
    expect([maHttpRpc('khong_du_quyen'), maHttpRpc('khong_tim_thay'), maHttpRpc('xung_dot'), maHttpRpc('trang_thai_sai'), maHttpRpc('qua_nhieu'), maHttpRpc('loi_may_chu'), maHttpRpc('du_lieu_sai'), maHttpRpc('constructor')]).toEqual([403, 404, 409, 409, 429, 502, 400, 400]);
    const truoc = kiemToan().length;
    gia.tra.lenh = { ok: false, loi: 'trang_thai_sai', chi_tiet: 'c'.repeat(300) };
    const r = await lenhNhay(chu, DV_THU, { loai: 'khoa_tai_khoan', id: TKDV_CC, khoa: true });
    expect(r.status).toBe(409);
    expect(r.j['loi']).toBe('trang-thai-sai');
    expect((r.j['chi_tiet'] as string).length).toBe(200);
    gia.tra.lenh = () => Promise.reject(new Error('noi bo: SELECT * FROM bi_mat'));
    const r2 = await lenhNhay(chu, DV_THU, { loai: 'khoa_tai_khoan', id: TKDV_CC, khoa: true });
    expect(r2).toMatchObject({ status: 502, j: { loi: 'loi-may-chu' } });
    expect(JSON.stringify(r2.j)).not.toContain('bi_mat');
    expect(kiemToan().length).toBe(truoc);
  });

  it('thiết bị chỉ trả cột cần thiết (không khoá công khai, không mã đánh thức)', async () => {
    const r = await goi(chu, 'GET', `/api/don-vi/${DV_THU}`);
    const s = JSON.stringify(r.j);
    expect(s).not.toContain('BÍ-MẬT-KHÔNG-HIỆN');
    expect(s).not.toContain('fcm-khong-hien');
    expect(s).toContain('Máy A');
    expect(s).toContain('"khoa_phan_cung":0');
  });

  it('nhật ký: mặc định 100, trần 500, sai khuôn ⇒ 400 tham-so', async () => {
    expect((await goi(chu, 'GET', `/api/don-vi/${DV_THU}/nhat-ky`)).status).toBe(200);
    expect(gia.luot.at(-1)?.doi).toEqual([DV_THU, 0, 100]);
    await goi(chu, 'GET', `/api/don-vi/${DV_THU}/nhat-ky?tu=7&gioi_han=500`);
    expect(gia.luot.at(-1)?.doi).toEqual([DV_THU, 7, 500]);
    await goi(chu, 'GET', `/api/don-vi/${DV_THU}/nhat-ky?truoc=0&nguoi=he_thong:khoi_phuc&gioi_han=50`);
    expect(gia.luot.at(-1)).toMatchObject({ ham: 'nhatKyMoi', doi: [DV_THU, 0, 'he_thong:khoi_phuc', 50] });
    for (const q of ['gioi_han=501', 'tu=-1', 'tu=1e3', 'gioi_han=abc', 'truoc=-1', 'truoc=0&nguoi=a%20b', 'nguoi=abc']) expect((await goi(chu, 'GET', `/api/don-vi/${DV_THU}/nhat-ky?${q}`)).status, q).toBe(400);
  });
});

describe('gắn tài khoản trang ⇒ quản trị đơn vị', () => {
  const ganHd = (tk: string, dv: string, tkdv: string) => ['don_vi.gan', dv, { tai_khoan: tk, tai_khoan_don_vi: tkdv }] as [string, string, Record<string, string>];
  const ganNhay = (tk: string, dv: string, tkdv: string) => nhay(chu, '/api/gan-don-vi', { tai_khoan: tk, don_vi: dv, tai_khoan_don_vi: tkdv, ly_do: 'giao quan tri' }, ganHd(tk, dv, tkdv));

  it('gắn hợp lệ ⇒ quan_tri vào được đơn vị; gỡ ⇒ hết quyền; có kiểm toán gắn + gỡ', async () => {
    expect((await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).status).toBe(403);
    expect((await ganNhay(qt.id, DV_THU, TKDV_QT)).status).toBe(201);
    expect((await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).status).toBe(200);
    expect((await goi(chu, 'GET', '/api/gan-don-vi')).j['gan']).toMatchObject([{ tai_khoan: qt.id, don_vi: DV_THU, tai_khoan_don_vi: TKDV_QT, email: qt.email }]);
    const go = await nhay(chu, '/api/gan-don-vi/go', { tai_khoan: qt.id, don_vi: DV_THU, ly_do: 'thoi giao' }, ['don_vi.go_gan', DV_THU, { tai_khoan: qt.id }]);
    expect(go.status).toBe(200);
    expect((await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).status).toBe(403);
    expect(kiemToan().map((d) => d.hanh_dong).filter((h) => h.startsWith('don_vi.'))).toEqual(['don_vi.gan', 'don_vi.go_gan']);
  });

  it('từ chối: tài khoản trang không phải quan_tri; tài khoản đơn vị không phải quan_tri; gắn trùng; sai băm', async () => {
    const bt = seedTk('bt@example.com', 'bien_tap');
    expect(await ganNhay(bt.id, DV_THU, TKDV_QT)).toMatchObject({ status: 400, j: { loi: 'tai-khoan' } });
    expect(await ganNhay(qt.id, DV_THU, TKDV_CC)).toMatchObject({ status: 400, j: { loi: 'tai-khoan-don-vi' } });
    expect((await ganNhay(qt.id, DV_THU, TKDV_QT)).status).toBe(201);
    expect(await ganNhay(qt.id, DV_THU, TKDV_QT)).toMatchObject({ status: 409, j: { loi: 'da-gan' } });
    // Tài khoản đơn vị đã gắn cho người khác.
    const qt2 = seedTk('qt2@example.com', 'quan_tri');
    expect(await ganNhay(qt2.id, DV_THU, TKDV_QT)).toMatchObject({ status: 409, j: { loi: 'da-gan' } });
    const sai = await nhay(chu, '/api/gan-don-vi', { tai_khoan: qt2.id, don_vi: DV_THU, tai_khoan_don_vi: TKDV_QT, ly_do: 'giao quan tri' }, ganHd(qt2.id, DV_KHAC, TKDV_QT));
    expect(sai).toMatchObject({ status: 409, j: { loi: 'hanh-dong-da-doi' } });
  });

  it('tài khoản trang bị hạ vai trò sau khi gắn ⇒ hết quyền ngay (dòng gắn không tự cấp quyền)', async () => {
    gan(qt, DV_THU, TKDV_QT);
    sqlite.prepare("UPDATE tai_khoan SET vai_tro = 'giam_sat' WHERE id = ?").run(qt.id);
    expect((await goi(qt, 'GET', `/api/don-vi/${DV_THU}`)).status).toBe(403);
  });
});
