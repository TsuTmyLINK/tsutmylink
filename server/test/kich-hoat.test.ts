// Kích hoạt thiết bị + phiên (dong-bo.md mục 2, THREAT_MODEL T53-T54): mã một lần, không phân biệt lý do sai, tối đa 3 thiết bị, thách thức
// một lần, chữ ký ràng buộc thiết bị + miền, phiên 10 phút, thu hồi/khoá có hiệu lực ngay.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { lenhQuanTri, tongQuanDonVi } from '../src/quan-tri';
import {
  capMa,
  dangNhap,
  docTho,
  goi,
  guiLo,
  kichHoat,
  kichHoatTho,
  kySo,
  lenh,
  spki,
  taoCapKhoa,
  taoDonViGia,
  taoDonViTho,
  thietBiGia,
  uuid7,
} from './tien-ich';

const VB = { chieu: 'den', trich_yeu: 'Văn bản giả', do_khan: 0 };
const CHU = { loai: 'he_thong', id: 'chu-test' } as const;

async function json<T>(r: Response): Promise<T> {
  return r.json<T>();
}

describe('kích hoạt thiết bị', () => {
  it('mã đúng ⇒ 201 kèm thiết bị, tài khoản, đơn vị; mã dùng một lần; máy chủ chỉ lưu băm', async () => {
    const dv = await taoDonViTho();
    const ma = await capMa(dv.don_vi, dv.tk.cong_chuc_a);
    expect(ma).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
    const k = await taoCapKhoa();
    const r = await kichHoatTho(ma, await spki(k));
    expect(r.status).toBe(201);
    const b = await json<{ thiet_bi: string; tai_khoan: { id: string; vai_tro: string }; don_vi: { id: string } }>(r);
    expect(b.tai_khoan).toMatchObject({ id: dv.tk.cong_chuc_a, vai_tro: 'cong_chuc' });
    expect(b.don_vi.id).toBe(dv.don_vi);
    const lai = await kichHoatTho(ma, await spki(await taoCapKhoa()));
    expect(lai.status).toBe(401);
    expect(await lai.json()).toEqual({ v: 1, loi: 'ma_khong_hop_le' });
    // Mã rõ không nằm ở D1 lẫn DO.
    const d1 = await env.DB.prepare('SELECT count(*) AS n FROM ma_kich_hoat WHERE bam = ?').bind(ma).first<{ n: number }>();
    expect(d1?.n).toBe(0);
    await runInDurableObject(env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi)), (_o, st) => {
      const tat = JSON.stringify(st.storage.sql.exec('SELECT * FROM ma_kich_hoat').toArray());
      expect(tat).not.toContain(ma);
    });
  });

  it('mã gõ chữ thường, có gạch, O/I/L nhầm ⇒ vẫn nhận (Crockford)', async () => {
    const dv = await taoDonViTho();
    const ma = await capMa(dv.don_vi, dv.tk.van_thu);
    const go = `${ma.slice(0, 4)}-${ma.slice(4, 8)} ${ma.slice(8)}`.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'l');
    expect((await kichHoatTho(go, await spki(await taoCapKhoa()))).status).toBe(201);
  });

  it('mã sai, hết hạn, đã huỷ (cấp mã mới), tài khoản bị khoá ⇒ cùng một câu trả lời 401 ma_khong_hop_le', async () => {
    const dv = await taoDonViTho();
    const k = await spki(await taoCapKhoa());
    const cu = await capMa(dv.don_vi, dv.tk.van_thu);
    const moi = await capMa(dv.don_vi, dv.tk.van_thu);
    const hetHan = await capMa(dv.don_vi, dv.tk.truong_a);
    await env.DB.prepare('UPDATE ma_kich_hoat SET het_han = 1 WHERE don_vi = ? AND het_han > 1 AND bam IN (SELECT bam FROM ma_kich_hoat ORDER BY rowid DESC LIMIT 1)').bind(dv.don_vi).run();
    const khoa = await capMa(dv.don_vi, dv.tk.cong_chuc_a);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.cong_chuc_a, khoa: true });
    const than = new Set<string>();
    for (const ma of ['0000-0000-0000', 'KHONG-DUNG', cu, hetHan, khoa]) {
      const r = await kichHoatTho(ma, k);
      expect(r.status, ma).toBe(401);
      than.add(await r.text());
    }
    expect(than.size).toBe(1);
    expect((await kichHoatTho(moi, k)).status).toBe(201);
  });

  it('khoá công khai hỏng (RSA, sai khuôn) ⇒ 400 và đếm lần sai của mã; 5 lần ⇒ mã bị huỷ', async () => {
    const dv = await taoDonViTho();
    const ma = await capMa(dv.don_vi, dv.tk.van_thu);
    const rsa = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const spkiRsa = (await spki(rsa)).slice(0, 500);
    for (let i = 0; i < 5; i++) {
      const r = await kichHoatTho(ma, i === 0 ? spkiRsa : 'AAAA');
      expect(r.status).toBe(400);
    }
    expect((await kichHoatTho(ma, await spki(await taoCapKhoa()))).status).toBe(401);
  });

  it('tối đa 3 thiết bị hoạt động mỗi tài khoản; thu hồi một cái thì kích hoạt được tiếp', async () => {
    const dv = await taoDonViTho();
    const tb = [];
    for (let i = 0; i < 3; i++) tb.push(await kichHoat(dv.don_vi, dv.tk.van_thu));
    const ma = await capMa(dv.don_vi, dv.tk.van_thu);
    const r = await kichHoatTho(ma, await spki(await taoCapKhoa()));
    expect(r.status).toBe(403);
    expect((await json<{ loi: string }>(r)).loi).toBe('khong_du_quyen');
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: tb[0]?.id });
    // Mã chưa bị tiêu (lần trước bị từ chối) ⇒ dùng lại được.
    expect((await kichHoatTho(ma, await spki(await taoCapKhoa()))).status).toBe(201);
  });

  it('giới hạn 10 lần kích hoạt / 15 phút / IP ⇒ 429', async () => {
    const k = await spki(await taoCapKhoa());
    let cuoi: Response | undefined;
    for (let i = 0; i < 11; i++) cuoi = await kichHoatTho('0000-0000-0000', k, { ip: '198.51.100.50' });
    expect(cuoi?.status).toBe(429);
  });

  it('nơi giữ khoá theo lời khai của máy: ghi 1/0, máy cũ không khai ⇒ null; quản trị thấy', async () => {
    const dv = await taoDonViTho();
    for (const khai of [true, false, undefined]) {
      const ma = await capMa(dv.don_vi, dv.tk.van_thu);
      const than = { v: 1, ma, khoa_cong_khai: await spki(await taoCapKhoa()), ten_thiet_bi: 'Máy', nen_tang: 'windows', ...(khai === undefined ? {} : { khoa_phan_cung: khai }) };
      expect((await goi('/v1/thiet-bi/kich-hoat', than, { khoa: null })).status).toBe(201);
    }
    const tq = await tongQuanDonVi(env, CHU, dv.don_vi);
    const tb = tq.tai_khoan.find((t) => t.tai_khoan['id'] === dv.tk.van_thu)?.thiet_bi ?? [];
    expect(tb.map((t) => t['khoa_phan_cung']).sort()).toEqual([1, 0, null].sort());
  });

  it('khuôn chặt: trường lạ, nền tảng lạ, tên rỗng ⇒ 400', async () => {
    const k = await spki(await taoCapKhoa());
    for (const than of [
      { v: 1, ma: 'x', khoa_cong_khai: k, ten_thiet_bi: 'a', nen_tang: 'windows', la: 1 },
      { v: 1, ma: 'x', khoa_cong_khai: k, ten_thiet_bi: 'a', nen_tang: 'ios' },
      { v: 1, ma: 'x', khoa_cong_khai: k, ten_thiet_bi: '  ', nen_tang: 'android' },
      { v: 1, ma: 'x', khoa_cong_khai: k, ten_thiet_bi: 'a', nen_tang: 'android', khoa_phan_cung: 1 },
    ]) {
      expect((await goi('/v1/thiet-bi/kich-hoat', than, { khoa: null })).status).toBe(400);
    }
  });
});

describe('phiên', () => {
  it('ký đúng ⇒ phiên 10 phút kèm tài khoản, vai trò, seq; kiểm toán ghi đăng nhập + lần đăng nhập cuối', async () => {
    const dv = await taoDonViTho();
    const tb = await kichHoat(dv.don_vi, dv.tk.truong_a);
    const r = await dangNhap(tb);
    expect(r.status).toBe(200);
    const b = await json<{ phien: string; het_han: number; tai_khoan: string; vai_tro: string; seq_hien_tai: number }>(r);
    expect(b.phien).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(b.het_han - Date.now()).toBeGreaterThan(9 * 60 * 1000);
    expect(b.het_han - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);
    expect(b).toMatchObject({ tai_khoan: dv.tk.truong_a, vai_tro: 'truong_bo_phan' });
    const nk = await docTho(dv.don_vi, 'nhat-ky');
    expect(nk.at(-1)).toMatchObject({ hanh_dong: 'dang_nhap', thiet_bi: tb.id, ket_qua: 'ap' });
    const d1 = await env.DB.prepare('SELECT count(*) AS n FROM phien WHERE bam = ?').bind(b.phien).first<{ n: number }>();
    expect(d1?.n).toBe(0);
  });

  it('thách thức dùng một lần; ký bằng khoá khác, cho miền khác, cho thiết bị khác ⇒ 401 chu_ky_sai', async () => {
    const dv = await taoDonViTho();
    const tb = await kichHoat(dv.don_vi, dv.tk.van_thu);
    const tb2 = await kichHoat(dv.don_vi, dv.tk.cong_chuc_a);
    const layTt = async (id: string): Promise<string> =>
      (await json<{ thach_thuc: string }>(await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: id }, { khoa: null }))).thach_thuc;
    const thu = async (id: string, tt: string, k: CryptoKey, mien = 'api-thu-tmylink.tsumind.com', kyCho = id): Promise<Response> =>
      goi('/v1/phien', { v: 1, thiet_bi: id, thach_thuc: tt, chu_ky: await kySo(k, `tmylink-phien-v1\n${kyCho}\n${tt}\n${mien}`) }, { khoa: null });
    const lacKhoa = await taoCapKhoa();
    const cases: [string, () => Promise<Response>][] = [
      ['khoá khác', async () => thu(tb.id, await layTt(tb.id), lacKhoa.privateKey)],
      ['miền production', async () => thu(tb.id, await layTt(tb.id), tb.khoa.privateKey, 'api-tmylink.tsumind.com')],
      ['thách thức của thiết bị khác', async () => thu(tb.id, await layTt(tb2.id), tb.khoa.privateKey)],
      ['chữ ký cho thiết bị khác', async () => thu(tb.id, await layTt(tb.id), tb.khoa.privateKey, undefined, tb2.id)],
    ];
    for (const [ten, f] of cases) {
      const r = await f();
      expect(r.status, ten).toBe(401);
      expect((await json<{ loi: string }>(r)).loi, ten).toBe('chu_ky_sai');
    }
    const tt = await layTt(tb.id);
    expect((await thu(tb.id, tt, tb.khoa.privateKey)).status).toBe(200);
    expect((await thu(tb.id, tt, tb.khoa.privateKey)).status).toBe(401);
  });

  it('thách thức quá 60 giây ⇒ chu_ky_sai; phiên quá hạn ⇒ 401 phien_het_han', async () => {
    const dv = await taoDonViGia();
    const tb = thietBiGia(dv.tb.van_thu);
    const t = await json<{ thach_thuc: string }>(await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: tb.id }, { khoa: null }));
    await env.DB.prepare('UPDATE thach_thuc SET het_han = ? WHERE thiet_bi = ?').bind(Date.now() - 1, tb.id).run();
    const ck = await kySo(tb.khoa.privateKey, `tmylink-phien-v1\n${tb.id}\n${t.thach_thuc}\napi-thu-tmylink.tsumind.com`);
    expect((await json<{ loi: string }>(await goi('/v1/phien', { v: 1, thiet_bi: tb.id, thach_thuc: t.thach_thuc, chu_ky: ck }, { khoa: null }))).loi).toBe('chu_ky_sai');
    await env.DB.prepare('UPDATE phien SET het_han = ? WHERE thiet_bi = ?').bind(Date.now() - 1, tb.id).run();
    const r = await guiLo(tb.id, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }] });
    expect(r.status).toBe(401);
    expect((await json<{ loi: string }>(r)).loi).toBe('phien_het_han');
  });

  it('giới hạn 30 lần thách thức + phiên / 10 phút / thiết bị ⇒ 429', async () => {
    const dv = await taoDonViTho();
    const tb = await kichHoat(dv.don_vi, dv.tk.van_thu);
    let cuoi: Response | undefined;
    for (let i = 0; i < 31; i++) cuoi = await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: tb.id }, { khoa: null });
    expect(cuoi?.status).toBe(429);
  });
});

describe('thu hồi và khoá có hiệu lực ngay', () => {
  it('quản trị thu hồi thiết bị ⇒ phiên đang có bị từ chối 401 thu_hoi + xoa_ban_dem; thiết bị khác của cùng người vẫn chạy', async () => {
    const dv = await taoDonViGia();
    const tb2 = await kichHoat(dv.don_vi, dv.tk.van_thu);
    expect((await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }))[0]?.ket_qua).toBe('ap');
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: dv.tb.van_thu });
    const r = await guiLo(dv.tb.van_thu, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }] });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ v: 1, loi: 'thu_hoi', xoa_ban_dem: true });
    expect((await dangNhap(thietBiGia(dv.tb.van_thu))).status).toBe(401);
    expect((await lenh(tb2.id, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }))[0]?.ket_qua).toBe('ap');
  });

  it('khoá tài khoản ⇒ phiên đang có trả 401 thu_hoi + xoa_ban_dem, đăng nhập lại ⇒ thu_hoi; mở khoá ⇒ đăng nhập lại được', async () => {
    const dv = await taoDonViGia();
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.cong_chuc_a, khoa: true });
    const cu = await guiLo(dv.tb.cong_chuc_a, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }] });
    expect(await cu.json()).toEqual({ v: 1, loi: 'thu_hoi', xoa_ban_dem: true });
    const tb = thietBiGia(dv.tb.cong_chuc_a);
    const r = await dangNhap(tb);
    expect(r.status).toBe(401);
    expect((await json<{ loi: string; xoa_ban_dem: boolean }>(r)).xoa_ban_dem).toBe(true);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.cong_chuc_a, khoa: false });
    expect((await dangNhap(tb)).status).toBe(200);
  });

  it('DO vẫn chặn khi D1 chưa kịp đánh dấu (phòng thủ nhiều lớp)', async () => {
    const dv = await taoDonViGia();
    await runInDurableObject(env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi)), (_o, st) => {
      st.storage.sql.exec("UPDATE thiet_bi SET trang_thai = 'thu_hoi' WHERE id = ?", dv.tb.truong_a);
    });
    const r = await guiLo(dv.tb.truong_a, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }] });
    expect(r.status).toBe(401);
    expect((await json<{ loi: string }>(r)).loi).toBe('thu_hoi');
  });
});
