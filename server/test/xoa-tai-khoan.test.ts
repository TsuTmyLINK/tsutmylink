// Xoá dữ liệu cá nhân đúng thời hạn ở docs/DATA_MAP.md: xoá tài khoản (bỏ họ tên), dọn thiết bị đã thu hồi quá 90 ngày, dọn lượt sao lưu quá 12 tháng.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { LoiApi } from '../src/phan-hoi';
import { khoiPhucDonVi, lenhQuanTri, tongQuanDonVi } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import { napXong, saoLuuNgay } from './ban-thu';
import { type DonViGia, capMa, dangNhap, goi, kichHoatTho, lenh, phienCua, spki, taoCapKhoa, taoDonViGia, thietBiGia, trangThai, uuid7 } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-test' } as const;
const NGAY = 24 * 3600 * 1000;

async function maLoi(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof LoiApi) return e.ma;
    throw e;
  }
}

const lam = (dv: DonViGia, l: Record<string, unknown>) => lenhQuanTri(env, CHU, dv.don_vi, l);

async function xoa(dv: DonViGia, id: string): Promise<void> {
  await lam(dv, { loai: 'khoa_tai_khoan', id, khoa: true });
  await lam(dv, { loai: 'xoa_tai_khoan', id });
}

async function anhChup(thietBi: string): Promise<string> {
  const r = await goi('/v1/anh-chup', undefined, { khoa: await phienCua(thietBi) });
  expect(r.status).toBe(200);
  return r.text();
}

async function doTen(dv: string): Promise<string> {
  return (await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv).first<{ do_ten: string }>())?.do_ten ?? '';
}

// Toàn bộ kho của đơn vị dạng chữ, để chắc không còn sót họ tên ở bảng nào.
async function caKho(dv: string): Promise<string> {
  return runInDurableObject(stubDonVi(env, await doTen(dv)), (_o: DonVi, st) => {
    const bang = st.storage.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray();
    return bang
      .filter(({ name }) => /^[a-z][a-z_]*$/.test(name) && !name.startsWith('sqlite_'))
      .map(({ name }) => JSON.stringify(st.storage.sql.exec(`SELECT * FROM ${name}`).toArray()))
      .join('\n');
  });
}

const baoTri = async (dv: string, luc: number): Promise<void> => runInDurableObject(stubDonVi(env, await doTen(dv)), (o: DonVi) => o.baoTri(luc));

const soThietBi = async (dv: string, id: string): Promise<number> =>
  runInDurableObject(stubDonVi(env, await doTen(dv)), (_o: DonVi, st) => st.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM thiet_bi WHERE id = ?', id).one().n);

describe('xoá tài khoản', () => {
  it('bỏ họ tên, chức vụ, tên máy khỏi mọi bảng; văn bản còn nguyên; người khác thấy "Tài khoản đã xoá"', async () => {
    const dv = await taoDonViGia();
    const vb = uuid7();
    const [kq] = await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: vb, du_lieu: { chieu: 'den', trich_yeu: 'Của người sắp nghỉ' } });
    expect(kq?.ket_qua).toBe('ap');
    await lam(dv, { loai: 'sua_tai_khoan', id: dv.tk.van_thu, thay: { ho_ten: 'Người Nghỉ Việc', chuc_vu: 'Chức Vụ Cũ' } });
    expect(await caKho(dv.don_vi)).toContain('Người Nghỉ Việc');
    await xoa(dv, dv.tk.van_thu);

    const kho = await caKho(dv.don_vi);
    expect(kho).not.toContain('Người Nghỉ Việc');
    expect(kho).not.toContain('Chức Vụ Cũ');
    const may = (await tongQuanDonVi(env, CHU, dv.don_vi)).tai_khoan.find((t) => t.tai_khoan['id'] === dv.tk.van_thu);
    expect(may?.tai_khoan).toMatchObject({ ho_ten: 'Tài khoản đã xoá', chuc_vu: '', trang_thai: 'khoa' });
    expect(may?.tai_khoan['xoa_luc']).toBeTypeOf('number');
    expect(may?.thiet_bi).toMatchObject([{ ten: 'Thiết bị đã xoá', trang_thai: 'thu_hoi' }]);

    const anh = await anhChup(dv.tb.chu_tich);
    expect(anh).toContain('Của người sắp nghỉ');
    expect(anh).toContain('Tài khoản đã xoá');
    // Cột mới chỉ dành cho trang quản trị: app cũ không được nhận trường lạ.
    const nguoi = (JSON.parse(anh) as { ban_ghi: { kieu: string; du_lieu: Record<string, unknown> }[] }).ban_ghi.filter((b) => b.kieu === 'tai_khoan');
    expect(nguoi).toHaveLength(5);
    for (const n of nguoi) expect(Object.keys(n.du_lieu)).not.toContain('xoa_luc');
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('phải khoá trước; xoá rồi thì không mở khoá, sửa, cấp mã hay xoá lại được; máy và mã đang chờ hết hiệu lực', async () => {
    const dv = await taoDonViGia();
    const id = dv.tk.cong_chuc_a;
    expect(await maLoi(lam(dv, { loai: 'xoa_tai_khoan', id }))).toBe('trang_thai_sai');
    expect(await maLoi(lam(dv, { loai: 'xoa_tai_khoan', id: uuid7() }))).toBe('khong_tim_thay');
    expect(await maLoi(lam(dv, { loai: 'xoa_tai_khoan', id, khoa: true }))).toBe('truong_la');
    const ma = await capMa(dv.don_vi, id);
    await xoa(dv, id);
    for (const l of [
      { loai: 'khoa_tai_khoan', id, khoa: false },
      { loai: 'sua_tai_khoan', id, thay: { ho_ten: 'Quay lại' } },
      { loai: 'cap_ma_kich_hoat', id },
      { loai: 'xoa_tai_khoan', id },
    ])
      expect(await maLoi(lam(dv, l)), l.loai).toBe('trang_thai_sai');
    expect((await dangNhap(thietBiGia(dv.tb.cong_chuc_a))).status).toBe(401);
    expect((await kichHoatTho(ma, await spki(await taoCapKhoa()))).status).toBe(401);
  });

  it('quản trị đơn vị không xoá được chính mình hay quản trị khác', async () => {
    const dv = await taoDonViGia();
    const qt = [uuid7(), uuid7()] as const;
    for (const id of qt) await lam(dv, { loai: 'tao_tai_khoan', id, ho_ten: 'Quản trị', chuc_vu: '', bo_phan: null, vai_tro: 'quan_tri', phu_trach: [] });
    await lam(dv, { loai: 'khoa_tai_khoan', id: qt[1], khoa: true });
    for (const id of qt) expect(await maLoi(lenhQuanTri(env, { loai: 'quan_tri', tai_khoan: qt[0] }, dv.don_vi, { loai: 'xoa_tai_khoan', id }))).toBe('khong_du_quyen');
  });

  it('bộ phận chỉ còn tài khoản đã xoá thì xoá được', async () => {
    const dv = await taoDonViGia();
    const bp = uuid7();
    const id = uuid7();
    await lam(dv, { loai: 'sua_co_cau', thao_tac: 'them', id: bp, ten: 'Bộ phận sắp bỏ' });
    await lam(dv, { loai: 'tao_tai_khoan', id, ho_ten: 'A', chuc_vu: '', bo_phan: bp, vai_tro: 'cong_chuc', phu_trach: [] });
    await lam(dv, { loai: 'khoa_tai_khoan', id, khoa: true });
    expect(await maLoi(lam(dv, { loai: 'sua_co_cau', thao_tac: 'xoa', id: bp }))).toBe('trang_thai_sai');
    await lam(dv, { loai: 'xoa_tai_khoan', id });
    expect(await maLoi(lam(dv, { loai: 'sua_co_cau', thao_tac: 'xoa', id: bp }))).toBe('ok');
  });

  it('khôi phục từ bản sao lưu TRƯỚC lúc xoá: họ tên và tên máy không quay lại', async () => {
    const dv = await taoDonViGia();
    await lam(dv, { loai: 'sua_tai_khoan', id: dv.tk.cong_chuc_a, thay: { ho_ten: 'Người Nghỉ Việc' } });
    const tenMay = 'Máy của Người Nghỉ';
    await runInDurableObject(stubDonVi(env, await doTen(dv.don_vi)), (_o: DonVi, st) => {
      st.storage.sql.exec('UPDATE thiet_bi SET ten = ? WHERE id = ?', tenMay, dv.tb.cong_chuc_a);
    });
    const ban = await saoLuuNgay(dv.don_vi);
    await xoa(dv, dv.tk.cong_chuc_a);
    const kp = await napXong(khoiPhucDonVi(env, dv.don_vi, ban.bam, new Response(ban.gz).body as ReadableStream<Uint8Array>, true));
    expect(kp).toMatchObject({ da_chuyen: true, thu_hoi_het: false });
    const kho = await caKho(dv.don_vi);
    expect(kho).not.toContain('Người Nghỉ');
    expect(await maLoi(lam(dv, { loai: 'khoa_tai_khoan', id: dv.tk.cong_chuc_a, khoa: false }))).toBe('trang_thai_sai');
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('khôi phục hai lần sau khi mất sạch dữ liệu: bản cũ trước, rồi bản đã xoá ⇒ người đã xoá không sống lại, không bị báo cần tạo lại', async () => {
    const dv = await taoDonViGia();
    const id = dv.tk.cong_chuc_a;
    await lam(dv, { loai: 'sua_tai_khoan', id, thay: { ho_ten: 'Người Nghỉ Việc' } });
    const nap = async (b: { bam: string; gz: Uint8Array }) => napXong(khoiPhucDonVi(env, dv.don_vi, b.bam, new Response(b.gz).body as ReadableStream<Uint8Array>, true));
    const b1 = await saoLuuNgay(dv.don_vi);
    // Người vào sau mốc b1 rồi cũng bị xoá: không nằm trong danh sách "cần tạo lại".
    const sau = uuid7();
    await lam(dv, { loai: 'tao_tai_khoan', id: sau, ho_ten: 'B', chuc_vu: '', bo_phan: null, vai_tro: 'quan_tri', phu_trach: [] });
    await xoa(dv, id);
    await xoa(dv, sau);
    const b2 = await saoLuuNgay(dv.don_vi);
    const lan1 = await nap(b1);
    expect(lan1).toMatchObject({ da_chuyen: true, tai_khoan_thieu: [] });
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`trong-${uuid7()}`, dv.don_vi).run();
    await nap(b1);
    expect(await caKho(dv.don_vi)).toContain('Người Nghỉ Việc');
    await nap(b2);
    expect(await caKho(dv.don_vi)).not.toContain('Người Nghỉ Việc');
    expect(await maLoi(lam(dv, { loai: 'khoa_tai_khoan', id, khoa: false }))).toBe('trang_thai_sai');
  });
});

describe('dọn theo thời hạn', () => {
  it('thiết bị thu hồi quá 90 ngày bị xoá khỏi kho; máy thất lạc nối lại sau đó vẫn bị bảo xoá bản đệm; máy đang dùng giữ nguyên', async () => {
    const dv = await taoDonViGia();
    await lam(dv, { loai: 'thu_hoi_thiet_bi', id: dv.tb.cong_chuc_a });
    await baoTri(dv.don_vi, Date.now() + 89 * NGAY);
    expect(await soThietBi(dv.don_vi, dv.tb.cong_chuc_a)).toBe(1);
    // Định tuyến lỡ mất cờ thu hồi (lỗi D1 lúc thu hồi): lượt dọn phải đặt lại.
    await env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 0 WHERE id = ?').bind(dv.tb.cong_chuc_a).run();
    await baoTri(dv.don_vi, Date.now() + 91 * NGAY);
    expect(await soThietBi(dv.don_vi, dv.tb.cong_chuc_a)).toBe(0);
    expect(await soThietBi(dv.don_vi, dv.tb.chu_tich)).toBe(1);
    const r = await dangNhap(thietBiGia(dv.tb.cong_chuc_a));
    expect(r.status).toBe(401);
    expect(await r.text()).toContain('xoa_ban_dem');
    const tt = await trangThai(dv.don_vi);
    expect(tt.chuoi_toan_ven).toBe(true);
    // Bản sao lưu sau khi dọn vẫn nạp được.
    const ban = await saoLuuNgay(dv.don_vi);
    expect(await napXong(khoiPhucDonVi(env, dv.don_vi, ban.bam, new Response(ban.gz).body as ReadableStream<Uint8Array>, false))).toMatchObject({ trang_thai: { chuoi_toan_ven: true } });
  });

  it('xoá tài khoản không lùi mốc 90 ngày của máy đã thu hồi từ trước', async () => {
    const dv = await taoDonViGia();
    const may = dv.tb.cong_chuc_a;
    await lam(dv, { loai: 'thu_hoi_thiet_bi', id: may });
    await runInDurableObject(stubDonVi(env, await doTen(dv.don_vi)), (_o: DonVi, st) => {
      st.storage.sql.exec("UPDATE thay_doi SET luc = luc - ? WHERE loai_ban_ghi = 'thiet_bi' AND id = ?", 80 * NGAY, may);
      st.storage.sql.exec('UPDATE thiet_bi SET tao_luc = tao_luc - ? WHERE id = ?', 200 * NGAY, may);
    });
    await xoa(dv, dv.tk.cong_chuc_a);
    await baoTri(dv.don_vi, Date.now() + 9 * NGAY);
    expect(await soThietBi(dv.don_vi, may)).toBe(1);
    await baoTri(dv.don_vi, Date.now() + 11 * NGAY);
    expect(await soThietBi(dv.don_vi, may)).toBe(0);
  });

  it('mã kích hoạt hết hạn quá 30 ngày mà không dùng bị xoá khỏi D1', async () => {
    const dv = await taoDonViGia();
    await capMa(dv.don_vi, dv.tk.cong_chuc_a);
    const con = async () => (await env.DB.prepare('SELECT count(*) AS n FROM ma_kich_hoat WHERE don_vi = ?').bind(dv.don_vi).first<{ n: number }>())?.n;
    const truoc = await con();
    expect(truoc).toBeGreaterThan(0);
    await baoTri(dv.don_vi, Date.now() + 30 * NGAY);
    expect(await con()).toBe(truoc);
    await baoTri(dv.don_vi, Date.now() + 32 * NGAY);
    expect(await con()).toBe(0);
  });

  it('nhật ký lượt sao lưu quá 12 tháng bị xoá, chỉ của chính đơn vị', async () => {
    const a = await taoDonViGia();
    const b = await taoDonViGia();
    const chen = (dv: string, ngay: string, luc: number) =>
      env.DB.prepare("INSERT INTO sao_luu (don_vi, ngay, ket_qua, luc) VALUES (?, ?, 'dat', ?)").bind(dv, ngay, luc).run();
    const cu = Date.now() - 400 * NGAY;
    await chen(a.don_vi, '2025-01-01', cu);
    await chen(a.don_vi, '2026-12-01', Date.now() - NGAY);
    await chen(b.don_vi, '2025-01-01', cu);
    await baoTri(a.don_vi, Date.now());
    const con = async (dv: string) => (await env.DB.prepare('SELECT ngay FROM sao_luu WHERE don_vi = ? ORDER BY ngay').bind(dv).all<{ ngay: string }>()).results.map((r) => r.ngay);
    expect(await con(a.don_vi)).toEqual(['2026-12-01']);
    expect(await con(b.don_vi)).toEqual(['2025-01-01']);
  });

  it('bộ đếm theo băm địa chỉ IP bị dọn mỗi ngày, cửa sổ đang đếm được giữ', async () => {
    const a = await taoDonViGia();
    const luc = Date.now();
    const chen = (khoa: string, cuaSo: number) => env.DB.prepare('INSERT INTO dem_tan_suat (khoa, cua_so, dem) VALUES (?, ?, 10)').bind(khoa, cuaSo).run();
    await chen('ip-cu', luc - 2 * 3600 * 1000);
    await chen('ip-dang-dem', luc - 10 * 60 * 1000);
    await baoTri(a.don_vi, luc);
    const con = (await env.DB.prepare("SELECT khoa FROM dem_tan_suat WHERE khoa LIKE 'ip-%'").all<{ khoa: string }>()).results.map((r) => r.khoa);
    expect(con).toEqual(['ip-dang-dem']);
  });
});
