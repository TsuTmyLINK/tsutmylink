// Kho không còn được định tuyến (nơi cũ sau khôi phục, nơi nạp thử) tự xoá sạch sau 30 ngày, chỉ khi D1 xác nhận đơn vị ở kho khác đã có bản sao lưu.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { khoiPhucDonVi } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import { napXong, saoLuuNgay } from './ban-thu';
import { denMocSaoLuu, lenh, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const NGAY = 24 * 3600 * 1000;
type Ban = Awaited<ReturnType<typeof saoLuuNgay>>;

const nap = (dv: string, b: Ban, chuyen: boolean) => napXong(khoiPhucDonVi(env, dv, b.bam, new Response(b.gz).body as ReadableStream<Uint8Array>, chuyen));
const kho = (ten: string) => stubDonVi(env, ten);
const soVanBan = (ten: string) => runInDurableObject(kho(ten), (_o: DonVi, st) => Number(st.storage.sql.exec('SELECT (SELECT count(*) FROM don_vi) + (SELECT count(*) FROM tai_khoan) + (SELECT count(*) FROM nhat_ky) AS n').one()['n']));
const lich = (ten: string) => runInDurableObject(kho(ten), (_o: DonVi, st) => st.storage.getAlarm());
const chuong = (ten: string) => runDurableObjectAlarm(kho(ten));
// Sao lưu ở kho đơn vị đang dùng (`saoLuuNgay` luôn dùng kho gốc).
const saoLuuMoi = async (ten: string): Promise<void> => {
  expect((await runInDurableObject(kho(ten), (o: DonVi) => o.saoLuu(Date.now()))).ket_qua).toBe('dat');
};

// Lùi lúc nhận ra bị bỏ về `ngay` ngày trước.
const lui = (ten: string, ngay: number) =>
  runInDurableObject(kho(ten), (_o: DonVi, st) => {
    st.storage.sql.exec("UPDATE _meta SET gia_tri = ? WHERE khoa = 'thoi_sao_luu'", String(Date.now() - ngay * NGAY));
  });

// Đơn vị đã khôi phục sang kho mới; kho cũ (tên = mã đơn vị) đã nhận ra mình bị bỏ.
async function daChuyen(): Promise<{ dv: Awaited<ReturnType<typeof taoDonViGia>>; cu: string; moi: string; ban: Ban }> {
  const dv = await taoDonViGia();
  const ban = await saoLuuNgay(dv.don_vi);
  const kp = await nap(dv.don_vi, ban, true);
  await denMocSaoLuu(kho(dv.don_vi));
  expect(await chuong(dv.don_vi)).toBe(true);
  return { dv, cu: dv.don_vi, moi: kp.do_ten, ban };
}

describe('kho bị bỏ', () => {
  it('chưa đủ 30 ngày ⇒ giữ; đủ và kho mới có bản sao lưu ⇒ xoá sạch, không còn lịch; đơn vị vẫn chạy', async () => {
    const { dv, cu, moi } = await daChuyen();
    await saoLuuMoi(moi);
    await lui(cu, 29);
    await saoLuuMoi(moi);
    await chuong(cu);
    expect(await soVanBan(cu)).toBeGreaterThan(0);
    expect(await lich(cu)).not.toBeNull();
    await lui(cu, 31);
    await chuong(cu);
    expect(await soVanBan(cu)).toBe(0);
    expect(await lich(cu)).toBeNull();
    expect(await runInDurableObject(kho(cu), (_o: DonVi, st) => st.storage.sql.exec('SELECT count(*) AS n FROM _meta').one()['n'])).toBe(0);
    expect(await soVanBan(moi)).toBeGreaterThan(0);
    const [kq] = await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Sau khi dọn' } });
    expect(kq?.ket_qua).toBe('ap');
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('kho mới chưa sao lưu được, hoặc D1 không còn dòng đơn vị ⇒ không xoá', async () => {
    const { dv, cu, moi } = await daChuyen();
    await env.DB.prepare('DELETE FROM sao_luu WHERE don_vi = ?').bind(dv.don_vi).run();
    await lui(cu, 40);
    await chuong(cu);
    expect(await soVanBan(cu)).toBeGreaterThan(0);
    await saoLuuMoi(moi);
    // Đơn vị lạ với D1: đổi mã trong kho thay cho việc xoá dòng (khoá ngoại).
    await runInDurableObject(kho(cu), (_o: DonVi, st) => {
      st.storage.sql.exec('UPDATE don_vi SET id = ?', uuid7());
    });
    await chuong(cu);
    expect(await soVanBan(cu)).toBeGreaterThan(0);
    expect(await lich(cu)).not.toBeNull();
  });

  it('kho mới chỉ có bản sao lưu đã cũ (các lượt gần đây hỏng) ⇒ không xoá', async () => {
    const { dv, cu, moi } = await daChuyen();
    await saoLuuMoi(moi);
    await env.DB.prepare('UPDATE sao_luu SET luc = luc - ? WHERE don_vi = ?').bind(3 * NGAY, dv.don_vi).run();
    await lui(cu, 40);
    await chuong(cu);
    expect(await soVanBan(cu)).toBeGreaterThan(0);
  });

  it('D1 bị trỏ ngược về kho cũ ⇒ kho mới (dữ liệu mới nhất) không tự xoá dù kho cũ sao lưu đạt', async () => {
    const { dv, cu, moi } = await daChuyen();
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(cu, dv.don_vi).run();
    await saoLuuMoi(cu);
    await denMocSaoLuu(kho(moi));
    await chuong(moi);
    await lui(moi, 40);
    await chuong(moi);
    expect(await soVanBan(moi)).toBeGreaterThan(0);
    expect(await lich(moi)).not.toBeNull();
  });

  it('kho không được định tuyến chạy bảo trì ⇒ không đè neo kiểm toán trong ngày của kho đang dùng', async () => {
    const { dv, cu, moi } = await daChuyen();
    const neo = () => env.DB.prepare('SELECT seq, bam_chuoi FROM neo_kiem_toan WHERE don_vi = ? ORDER BY luc DESC').bind(dv.don_vi).first();
    const luc = Date.now();
    await runInDurableObject(kho(moi), (o: DonVi) => o.baoTri(luc));
    const truoc = await neo();
    expect(truoc).not.toBeNull();
    await runInDurableObject(kho(cu), (o: DonVi) => o.baoTri(luc + 1));
    expect(await neo()).toEqual(truoc);
  });

  it('người vận hành trỏ đơn vị về lại kho cũ ⇒ không xoá, chạy lịch sao lưu lại', async () => {
    const { dv, cu, moi } = await daChuyen();
    await saoLuuMoi(moi);
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(cu, dv.don_vi).run();
    await lui(cu, 40);
    await chuong(cu);
    expect(await soVanBan(cu)).toBeGreaterThan(0);
    expect(await lich(cu)).toBeLessThan(Date.now() + 2 * NGAY);
    expect(await runInDurableObject(kho(cu), (_o: DonVi, st) => st.storage.sql.exec("SELECT count(*) AS n FROM _meta WHERE khoa = 'thoi_sao_luu'").one()['n'])).toBe(0);
  });

  it('kho nạp thử: khôi phục thật nhận lại thì thôi chờ xoá; đã xoá rồi thì nạp lại bản đó vẫn được', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const thu = (await nap(dv.don_vi, ban, false)).do_ten;
    await denMocSaoLuu(kho(thu));
    await chuong(thu);
    await saoLuuNgay(dv.don_vi);
    await lui(thu, 40);
    await chuong(thu);
    expect(await soVanBan(thu)).toBe(0);
    const lai = await nap(dv.don_vi, ban, false);
    expect(lai.trang_thai.chuoi_toan_ven).toBe(true);
    await denMocSaoLuu(kho(lai.do_ten));
    await chuong(lai.do_ten);
    await lui(lai.do_ten, 40);
    const that = await nap(dv.don_vi, ban, true);
    expect(that).toMatchObject({ da_chuyen: true, do_ten: lai.do_ten });
    await chuong(that.do_ten);
    expect(await soVanBan(that.do_ten)).toBeGreaterThan(0);
  });
});
