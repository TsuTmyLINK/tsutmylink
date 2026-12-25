// Ngừng sử dụng một đơn vị: đóng mọi đường ngay, mở lại được trong 90 ngày, sau đó xoá trọn dữ liệu và tệp, đơn vị khác không bị đụng.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { danhSachDonVi, khoiPhucDonVi, lenhQuanTri, moLaiDonVi, ngungDonVi, tongQuanDonVi, xacNhanTrao } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import { napXong, saoLuuNgay } from './ban-thu';
import { type DonViGia, capMa, dangNhap, denMocSaoLuu, goi, guiLo, kichHoat, kichHoatTho, lenh, phienCua, spki, taoCapKhoa, taoDonViGia, thietBiGia, uuid7 } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-test' } as const;
const NGAY = 24 * 3600 * 1000;
const kho = (ten: string) => stubDonVi(env, ten);
const chuong = (ten: string) => runDurableObjectAlarm(kho(ten));
const lich = (ten: string) => runInDurableObject(kho(ten), (_o: DonVi, st) => st.storage.getAlarm());
const soDong = (ten: string) =>
  runInDurableObject(kho(ten), (_o: DonVi, st) => Number(st.storage.sql.exec('SELECT (SELECT count(*) FROM don_vi) + (SELECT count(*) FROM tai_khoan) + (SELECT count(*) FROM van_ban) + (SELECT count(*) FROM nhat_ky) + (SELECT count(*) FROM _meta) AS n').one()['n']));
const dong = async (dv: string) => (await danhSachDonVi(env, CHU)).find((d) => d.id === dv);
const loiCua = (p: Promise<unknown>) => p.then(() => 'khong_loi', (e: unknown) => (e as { ma?: string }).ma);
const tepCua = async (dv: string) => (await env.TEP.list({ prefix: `${dv}/` })).objects.length;
const taoVb = (tb: string) => lenh(tb, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Văn bản giả' } });

// Xác nhận trao cho lượt ngừng đang ghi ở D1.
const trao = async (dv: string) => xacNhanTrao(env, CHU, dv, (await dong(dv))?.ngung_luc ?? 0);

// Lùi lúc ngừng ở cả kho và D1, và cho mốc 02:30 tới hạn.
async function luiNgung(dv: string, ngay: number, o: { kho?: boolean; d1?: boolean } = {}): Promise<void> {
  const luc = Date.now() - ngay * NGAY;
  if (o.kho !== false)
    await runInDurableObject(kho(dv), (_o: DonVi, st) => {
      st.storage.sql.exec("UPDATE _meta SET gia_tri = ? WHERE khoa = 'ngung_luc'", String(luc));
      st.storage.sql.exec("UPDATE _meta SET gia_tri = '0' WHERE khoa = 'sao_luu_ke'");
    });
  if (o.d1 !== false) await env.DB.prepare('UPDATE don_vi SET ngung_luc = ? WHERE id = ?').bind(luc, dv).run();
}

async function daNgung(daTrao = true): Promise<DonViGia> {
  const dv = await taoDonViGia();
  await taoVb(dv.tb.van_thu);
  for (let i = 0; i < 3; i++) await env.TEP.put(`${dv.don_vi}/${uuid7()}/${uuid7()}`, 'ban ma gia');
  await ngungDonVi(env, CHU, dv.don_vi);
  if (daTrao) await trao(dv.don_vi);
  return dv;
}

describe('ngừng sử dụng', () => {
  it('mọi máy bị thu hồi và được lệnh xoá bản đệm; mã đang chờ hết tác dụng; quản trị không sửa được gì', async () => {
    const dv = await taoDonViGia();
    await taoVb(dv.tb.van_thu);
    const phien = await phienCua(dv.tb.chu_tich);
    const ma = await capMa(dv.don_vi, dv.tk.truong_a);
    const { ngung_luc, xoa_tu } = await ngungDonVi(env, CHU, dv.don_vi);
    expect(xoa_tu - ngung_luc).toBe(90 * NGAY);
    const r = await guiLo(dv.tb.van_thu, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } }] });
    expect(r.status).toBe(401);
    expect(await r.json()).toMatchObject({ loi: 'thu_hoi', xoa_ban_dem: true });
    expect((await goi('/v1/thay-doi?tu=0', undefined, { khoa: phien })).status).toBe(401);
    for (const phuongThuc of ['GET', 'PUT']) expect((await goi(`/v1/tep/${uuid7()}`, undefined, { khoa: phien, phuongThuc })).status).toBe(401);
    expect(await (await dangNhap(thietBiGia(dv.tb.truong_a))).json()).toMatchObject({ loi: 'thu_hoi' });
    expect((await kichHoatTho(ma, await spki(await taoCapKhoa()))).status).toBe(401);
    expect(await loiCua(lenhQuanTri(env, CHU, dv.don_vi, { loai: 'cap_ma_kich_hoat', id: dv.tk.truong_a }))).toBe('da_ngung');
    // Kho tự đóng, không dựa vào D1.
    const kq = await runInDurableObject(kho(dv.don_vi), (o: DonVi) => o.keoThayDoi(dv.tb.van_thu, 0, 10));
    expect(kq).toMatchObject({ ok: false, loi: 'thu_hoi' });
    expect((await tongQuanDonVi(env, CHU, dv.don_vi)).ngung_luc).toBe(ngung_luc);
    expect(await dong(dv.don_vi)).toMatchObject({ ngung_luc, xoa_luc: null, xoa_xong_luc: null });
  });

  it('bấm lại giữ nguyên lúc ngừng; chỉ chủ hệ thống', async () => {
    const dv = await taoDonViGia();
    const a = await ngungDonVi(env, CHU, dv.don_vi);
    expect(await ngungDonVi(env, CHU, dv.don_vi)).toEqual(a);
    const qt = { loai: 'quan_tri', tai_khoan: dv.tk.van_thu } as const;
    expect(await loiCua(ngungDonVi(env, qt, dv.don_vi))).toBe('khong_du_quyen');
    expect(await loiCua(moLaiDonVi(env, qt, dv.don_vi))).toBe('khong_du_quyen');
  });

  it('mã đã huỷ không sống lại khi lượt kích hoạt dở dang được trả mã', async () => {
    const dv = await taoDonViGia();
    const kq = await runInDurableObject(kho(dv.don_vi), async (o: DonVi, st) => {
      st.storage.sql.exec("INSERT INTO ma_kich_hoat (bam, tai_khoan, het_han, tao_luc, tao_boi, dung_luc) VALUES ('bam-gia', ?, ?, 0, 't', 1)", dv.tk.truong_a, Date.now() + NGAY);
      o.ngung('he_thong:t', null);
      o.huyKichHoat(uuid7(), 'bam-gia');
      return o.kichHoat('bam-gia', uuid7(), await spki(await taoCapKhoa()), 'Máy', 'windows', null);
    });
    expect(kq).toEqual({ ok: false, loi: 'ma_khong_hop_le' });
  });

  it('dấu ngừng cũ còn sót trong kho ⇒ bấm Ngừng tính lại đủ 90 ngày, không xoá ngay trong đêm', async () => {
    const dv = await daNgung();
    // Mở lại dở: D1 đã bỏ dấu, kho chưa.
    await env.DB.prepare('UPDATE don_vi SET ngung_luc = NULL WHERE id = ?').bind(dv.don_vi).run();
    await luiNgung(dv.don_vi, 95, { d1: false });
    const { ngung_luc } = await ngungDonVi(env, CHU, dv.don_vi);
    expect(Date.now() - ngung_luc).toBeLessThan(NGAY);
    await denMocSaoLuu(kho(dv.don_vi));
    await chuong(dv.don_vi);
    expect(await tepCua(dv.don_vi)).toBe(3);
    expect(await dong(dv.don_vi)).toMatchObject({ ngung_luc, xoa_luc: null });
  });

  it('Ngừng xen giữa hai bước của Mở lại ⇒ kho vẫn đóng', async () => {
    const dv = await daNgung();
    const loi = await runInDurableObject(kho(dv.don_vi), (o: DonVi) => o.moLai('he_thong:t').then(() => 'da_mo', () => 'giu'));
    expect(loi).toBe('giu');
    expect((await tongQuanDonVi(env, CHU, dv.don_vi)).ngung_luc).not.toBeNull();
    // Mở lại dở (D1 đã bỏ dấu, kho chưa) thì bấm Mở lại lần nữa là xong.
    await env.DB.prepare('UPDATE don_vi SET ngung_luc = NULL WHERE id = ?').bind(dv.don_vi).run();
    await moLaiDonVi(env, CHU, dv.don_vi);
    expect((await tongQuanDonVi(env, CHU, dv.don_vi)).ngung_luc).toBeNull();
  });

  it('không khôi phục được đơn vị đã ngừng, kể cả khi lượt khôi phục đã bắt đầu trước', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const nap = () => napXong(khoiPhucDonVi(env, dv.don_vi, ban.bam, new Response(ban.gz).body as ReadableStream<Uint8Array>, true));
    await ngungDonVi(env, CHU, dv.don_vi);
    expect(await loiCua(nap())).toBe('da_ngung');
    // D1 chưa kịp ghi dấu ngừng: kho cũ vẫn không chịu chuyển đi.
    await env.DB.prepare('UPDATE don_vi SET ngung_luc = NULL WHERE id = ?').bind(dv.don_vi).run();
    expect(await loiCua(nap())).toBe('da_chuyen_luot_khac');
  });

  it('trong hạn giữ: vẫn sao lưu hằng ngày, không xoá; mở lại thì kích hoạt lại và dùng tiếp', async () => {
    const dv = await daNgung();
    await luiNgung(dv.don_vi, 89);
    await denMocSaoLuu(kho(dv.don_vi));
    await chuong(dv.don_vi);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM sao_luu WHERE don_vi = ? AND ket_qua = 'dat'").bind(dv.don_vi).first('n')).toBe(1);
    expect(await lich(dv.don_vi)).toBeGreaterThan(Date.now());
    expect(await tepCua(dv.don_vi)).toBe(3);
    await moLaiDonVi(env, CHU, dv.don_vi);
    expect((await guiLo(dv.tb.van_thu, { v: 1, lenh: [] })).status).toBe(401);
    const moi = await kichHoat(dv.don_vi, dv.tk.van_thu);
    expect((await taoVb(moi.id))[0]?.ket_qua).toBe('ap');
    expect(await dong(dv.don_vi)).toMatchObject({ ngung_luc: null, ten: 'THỬ Xã Giả Lập' });
  });
});

describe('xoá sau 90 ngày', () => {
  it('xoá tệp, dữ liệu, tên đơn vị; máy cũ vẫn nhận lệnh xoá; không mở lại được; đơn vị khác nguyên vẹn', async () => {
    const khac = await taoDonViGia();
    await env.TEP.put(`${khac.don_vi}/${uuid7()}/${uuid7()}`, 'ban ma gia');
    const dv = await daNgung();
    await luiNgung(dv.don_vi, 91);
    await chuong(dv.don_vi);
    expect(await tepCua(dv.don_vi)).toBe(0);
    expect(await soDong(dv.don_vi)).toBe(0);
    expect(await lich(dv.don_vi)).toBeNull();
    const d = await dong(dv.don_vi);
    expect(d?.ten).toBe('');
    expect(d?.xoa_xong_luc).not.toBeNull();
    expect(await (await dangNhap(thietBiGia(dv.tb.van_thu))).json()).toMatchObject({ loi: 'thu_hoi', xoa_ban_dem: true });
    expect(await loiCua(moLaiDonVi(env, CHU, dv.don_vi))).toBe('da_ngung');
    expect(await tepCua(khac.don_vi)).toBe(1);
    expect((await taoVb(khac.tb.van_thu))[0]?.ket_qua).toBe('ap');
  });

  it('quá 90 ngày, đã trao, nhưng chưa tới 02:30 ⇒ kho thức dậy hay Alarm nổ sớm cũng không xoá, còn mở lại được', async () => {
    const dv = await daNgung();
    await luiNgung(dv.don_vi, 95);
    const moc = Date.now() + 2 * 3600 * 1000;
    const datMoc = () =>
      runInDurableObject(kho(dv.don_vi), async (o: DonVi, st) => {
        st.storage.sql.exec("UPDATE _meta SET gia_tri = ? WHERE khoa = 'sao_luu_ke'", String(moc));
        st.storage.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('nhac_ke', '1') ON CONFLICT (khoa) DO UPDATE SET gia_tri = '1'");
        await st.storage.deleteAlarm();
        // Như hàm khởi tạo làm khi kho thức dậy.
        await (o as unknown as { datLich(): Promise<void> }).datLich();
      });
    await datMoc();
    expect(await lich(dv.don_vi)).toBe(moc);
    await chuong(dv.don_vi);
    expect(await lich(dv.don_vi)).toBe(moc);
    expect(await tepCua(dv.don_vi)).toBe(3);
    expect(await dong(dv.don_vi)).toMatchObject({ xoa_luc: null });
    await moLaiDonVi(env, CHU, dv.don_vi);
    expect(await dong(dv.don_vi)).toMatchObject({ ngung_luc: null });
  });

  it('chưa xác nhận đã trao bản xuất ⇒ quá 90 ngày vẫn không xoá, vẫn sao lưu; xác nhận rồi mới xoá', async () => {
    const dv = await daNgung(false);
    await luiNgung(dv.don_vi, 200);
    await denMocSaoLuu(kho(dv.don_vi));
    await chuong(dv.don_vi);
    expect(await tepCua(dv.don_vi)).toBe(3);
    expect(await dong(dv.don_vi)).toMatchObject({ xoa_luc: null, trao_luc: null });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM sao_luu WHERE don_vi = ? AND ket_qua = 'dat'").bind(dv.don_vi).first('n')).toBe(1);
    await trao(dv.don_vi);
    await denMocSaoLuu(kho(dv.don_vi));
    await chuong(dv.don_vi);
    expect(await soDong(dv.don_vi)).toBe(0);
  });

  it('xác nhận trao chỉ khi đang ngừng; mở lại hay ngừng lượt mới thì phải trao lại', async () => {
    const dv = await taoDonViGia();
    expect(await loiCua(trao(dv.don_vi))).toBe('trang_thai_sai');
    expect(await loiCua(xacNhanTrao(env, { loai: 'quan_tri', tai_khoan: dv.tk.van_thu }, dv.don_vi, 1))).toBe('khong_du_quyen');
    const { ngung_luc } = await ngungDonVi(env, CHU, dv.don_vi);
    expect(await loiCua(xacNhanTrao(env, CHU, dv.don_vi, ngung_luc - 1))).toBe('trang_thai_sai');
    const { trao_luc } = await trao(dv.don_vi);
    await ngungDonVi(env, CHU, dv.don_vi);
    expect(await dong(dv.don_vi)).toMatchObject({ trao_luc });
    await moLaiDonVi(env, CHU, dv.don_vi);
    await ngungDonVi(env, CHU, dv.don_vi);
    expect(await dong(dv.don_vi)).toMatchObject({ trao_luc: null });
    // Dấu cũ còn sót: lúc ngừng tính lại thì lượt trao cũ cũng bỏ.
    await trao(dv.don_vi);
    await luiNgung(dv.don_vi, 95, { kho: false });
    await ngungDonVi(env, CHU, dv.don_vi);
    expect(await dong(dv.don_vi)).toMatchObject({ trao_luc: null });
  });

  it('kho và D1 không cùng một lúc ngừng (D1 chưa ghi, đã mở lại, hoặc trỏ kho khác) ⇒ không xoá', async () => {
    const dv = await daNgung();
    await luiNgung(dv.don_vi, 91, { d1: false });
    await chuong(dv.don_vi);
    expect(await tepCua(dv.don_vi)).toBe(3);
    await env.DB.prepare('UPDATE don_vi SET ngung_luc = NULL WHERE id = ?').bind(dv.don_vi).run();
    await chuong(dv.don_vi);
    expect(await tepCua(dv.don_vi)).toBe(3);
    await luiNgung(dv.don_vi, 91);
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`${dv.don_vi}~kp-khac`, dv.don_vi).run();
    await chuong(dv.don_vi);
    expect(await tepCua(dv.don_vi)).toBe(3);
    expect(await soDong(dv.don_vi)).toBeGreaterThan(0);
    expect(await lich(dv.don_vi)).not.toBeNull();
  });

  it('R2 lỗi giữa chừng ⇒ dữ liệu còn, không mở lại được, lượt sau làm nốt', async () => {
    const dv = await daNgung();
    await luiNgung(dv.don_vi, 91);
    await runInDurableObject(kho(dv.don_vi), async (o: DonVi) => {
      const x = o as unknown as { env: typeof env };
      const that = x.env;
      x.env = new Proxy(that, { get: (g, k) => (k === 'TEP' ? { list: () => Promise.reject(new Error('R2 lỗi giả')) } : (Reflect.get(g, k) as unknown)) });
      await o.alarm();
      x.env = that;
    });
    expect(await soDong(dv.don_vi)).toBeGreaterThan(0);
    expect(await dong(dv.don_vi)).toMatchObject({ xoa_xong_luc: null, ten: 'THỬ Xã Giả Lập' });
    expect(await loiCua(moLaiDonVi(env, CHU, dv.don_vi))).toBe('da_ngung');
    expect(await loiCua(ngungDonVi(env, CHU, dv.don_vi))).toBe('da_ngung');
    // Lượt lỗi cũng dời mốc: Alarm nổ sớm hay kho thức dậy giữa ngày không xoá, chờ 02:30 kế tiếp.
    expect(await lich(dv.don_vi)).toBeGreaterThan(Date.now());
    await chuong(dv.don_vi);
    expect(await soDong(dv.don_vi)).toBeGreaterThan(0);
    await denMocSaoLuu(kho(dv.don_vi));
    await chuong(dv.don_vi);
    expect(await soDong(dv.don_vi)).toBe(0);
    expect(await tepCua(dv.don_vi)).toBe(0);
  });

  it('kho cũ còn lại sau một lần khôi phục cũng bị xoá khi đơn vị đã xoá', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const kp = await napXong(khoiPhucDonVi(env, dv.don_vi, ban.bam, new Response(ban.gz).body as ReadableStream<Uint8Array>, true));
    await denMocSaoLuu(kho(dv.don_vi));
    await chuong(dv.don_vi);
    expect(await soDong(dv.don_vi)).toBeGreaterThan(0);
    await env.DB.prepare('UPDATE don_vi SET ngung_luc = 1, xoa_luc = 2 WHERE id = ? AND do_ten = ?').bind(dv.don_vi, kp.do_ten).run();
    await chuong(dv.don_vi);
    expect(await soDong(dv.don_vi)).toBe(0);
  });
});
