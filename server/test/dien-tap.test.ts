// Diễn tập sự cố đơn vị (TT8, W5): mỗi bài là MỘT câu chuyện nối liền như người vận hành làm thật, chạy lại ở mỗi PR. Biên bản: docs/runbooks/DIEN-TAP-DON-VI.md.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import { DonVi } from '../src/don-vi';
import type { Env } from '../src/env';
import { khoiPhucDonVi, lenhQuanTri } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import { hex, stubXuLyTep } from '../src/xu-ly-tep';
import { banR2, saoLuuNgay, napXong } from './ban-thu';
import { type DonViGia, GOC, capMa, chay, dangNhap, goi, guiLo, kichHoat, kichHoatTho, lenh, phienCua, spki, taoCapKhoa, taoDonViGia, thietBiGia, trangThai, uuid7 } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-dien-tap' } as const;
const PDF = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n${' '.repeat(3000)}\n%%EOF\n`);
const bam = async (b: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> => hex(await crypto.subtle.digest('SHA-256', b));

async function doHienTai(dv: DonViGia): Promise<string> {
  return (await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>())?.do_ten ?? '';
}

async function taoVb(dv: DonViGia, trichYeu: string): Promise<string> {
  const id = uuid7();
  const [k] = await lenh(dv.tb.chu_tich, { loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: trichYeu, bo_phan_chu_tri: dv.bp.a, nguoi_chu_tri: dv.tk.cong_chuc_a } });
  expect(k?.ket_qua).toBe('ap');
  return id;
}

async function guiTep(dv: DonViGia, vb: string): Promise<string> {
  const id = uuid7();
  const h = { authorization: `Bearer ${await phienCua(dv.tb.cong_chuc_a)}`, 'cf-connecting-ip': uuid7(), 'x-van-ban': vb, 'x-ten-tep': 'a.pdf', 'x-sha256': await bam(PDF), 'content-length': String(PDF.length) };
  expect((await chay(new Request(`${GOC}/v1/tep/${id}`, { method: 'PUT', headers: h, body: PDF }))).status).toBe(201);
  return id;
}

const taiTep = async (tb: string, id: string): Promise<Response> => goi(`/v1/tep/${id}`, undefined, { khoa: await phienCua(tb) });

// Đổi `KEK_TEP` của các DO đang giữ đơn vị, như đặt lại secret rồi triển khai.
async function datKek(dv: DonViGia, k: string | undefined): Promise<void> {
  for (const s of [stubDonVi(env, await doHienTai(dv)), stubXuLyTep(env, dv.don_vi)])
    await runInDurableObject(s as DurableObjectStub, (o) => {
      const e = (o as unknown as { env: Env }).env;
      (o as unknown as { env: Env }).env = Object.assign(Object.create(Object.getPrototypeOf(e) as object) as Env, e, { KEK_TEP: k });
    });
}

const khoiPhuc = (dv: DonViGia, b: { gz: Uint8Array<ArrayBuffer>; bam: string }) => napXong(khoiPhucDonVi(env, dv.don_vi, b.bam, new Response(b.gz).body as ReadableStream<Uint8Array>, true));

describe('diễn tập sự cố đơn vị', () => {
  it('máy bị mất: thu hồi ⇒ máy đó bị chặn ngay ở mọi đường, chủ máy kích hoạt máy mới; khôi phục bản cũ hơn KHÔNG cho máy mất sống lại', async () => {
    const dv = await taoDonViGia();
    await taoVb(dv, 'Trước khi mất máy');
    const maCu = await capMa(dv.don_vi, dv.tk.pho_ct_b);
    const ban = await saoLuuNgay(dv.don_vi);
    const mat = dv.tb.cong_chuc_a;
    const phienMat = await phienCua(mat);
    // Mã còn treo trong bản sao lưu được dùng SAU mốc đó.
    expect((await kichHoatTho(maCu, await spki(await taoCapKhoa()))).status).toBe(201);

    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: mat });
    // Phiên đang mở của máy mất chết ngay, không chờ hết hạn; ký thách thức mới cũng không được.
    for (const duong of ['/v1/anh-chup', '/v1/thay-doi?tu=0']) expect((await goi(duong, undefined, { khoa: phienMat })).status, duong).toBe(401);
    expect((await dangNhap(thietBiGia(mat))).status).toBe(401);
    const moi = await kichHoat(dv.don_vi, dv.tk.cong_chuc_a);
    expect((await goi('/v1/anh-chup', undefined, { khoa: await phienCua(moi.id) })).status).toBe(200);

    const kp = await khoiPhuc(dv, ban);
    expect(kp).toMatchObject({ da_chuyen: true, thu_hoi_het: false, so_may_can_ma: 2 });
    // Hai máy kích hoạt sau mốc (máy dùng mã treo, máy thay thế) phải kích hoạt lại; máy mất đã thu hồi từ trước nên không tính.
    expect((await dangNhap(moi)).status).toBe(401);
    expect((await dangNhap(thietBiGia(mat))).status).toBe(401);
    // Mã đã dùng không dùng lại được (mã không nằm trong bản sao lưu, D1 cũng đã xoá).
    expect((await kichHoatTho(maCu, await spki(await taoCapKhoa()))).status).toBe(401);
    expect((await dangNhap(thietBiGia(dv.tb.chu_tich))).status).toBe(200);
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('mất sạch dữ liệu máy chủ của đơn vị: khôi phục ra đủ văn bản, MỌI thiết bị bị thu hồi (người bị hạ quyền sau mốc sao lưu không tự vào lại với quyền cũ), kích hoạt lại là làm việc tiếp', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv, 'Còn sau thảm hoạ');
    const ban = await saoLuuNgay(dv.don_vi);
    // Hạ quyền SAU mốc sao lưu: bản sao lưu vẫn ghi quyền cũ, D1 không biết.
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.pho_ct_b, thay: { vai_tro: 'cong_chuc', bo_phan: dv.bp.b, phu_trach: [] } });
    // DO mất dữ liệu: định tuyến trỏ tới một DO trống.
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`mat-${uuid7()}`, dv.don_vi).run();
    // Chưa khôi phục: máy vẫn mở app chỉ được báo tạm ngưng, KHÔNG bị ra lệnh xoá bản đệm (việc chưa gửi có thể là bản duy nhất).
    const phien = { khoa: await phienCua(dv.tb.van_thu) };
    const ws = await chay(new Request(`${GOC}/v1/ws?tu=0`, { headers: { upgrade: 'websocket', authorization: `Bearer ${phien.khoa}`, 'cf-connecting-ip': uuid7() } }));
    const tra = [await dangNhap(thietBiGia(dv.tb.van_thu)), await goi('/v1/thay-doi?tu=0', undefined, phien), await goi('/v1/anh-chup', undefined, phien), await goi(`/v1/tep/${uuid7()}`, undefined, phien), await guiLo(dv.tb.van_thu, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: {} }] }), ws];
    for (const r of tra) {
      expect(r.status).toBe(503);
      expect(await r.text()).not.toContain('xoa_ban_dem');
    }
    const kp = await khoiPhuc(dv, ban);
    expect(kp).toMatchObject({ da_chuyen: true, thu_hoi_het: true, so_may_can_ma: 5, trang_thai: { chuoi_toan_ven: true } });
    for (const [ai, tb] of Object.entries(dv.tb)) expect((await dangNhap(thietBiGia(tb))).status, ai).toBe(401);
    const moi = await kichHoat(dv.don_vi, dv.tk.chu_tich);
    const anh = await (await goi('/v1/anh-chup', undefined, { khoa: await phienCua(moi.id) })).json<{ ban_ghi: { id: string }[] }>();
    expect(anh.ban_ghi.map((b) => b.id)).toContain(vb);
  });

  it('mất sạch, khôi phục nhầm bản cũ rồi khôi phục tiếp bản mới hơn: máy kích hoạt giữa hai bản KHÔNG vào lại với quyền đã bị hạ', async () => {
    const dv = await taoDonViGia();
    const banA = await saoLuuNgay(dv.don_vi);
    const may2 = await kichHoat(dv.don_vi, dv.tk.pho_ct_b);
    await taoVb(dv, 'Giữa hai bản');
    const banB = await saoLuuNgay(dv.don_vi);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.pho_ct_b, thay: { vai_tro: 'cong_chuc', bo_phan: dv.bp.b, phu_trach: [] } });
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`mat-${uuid7()}`, dv.don_vi).run();
    expect(await khoiPhuc(dv, banA)).toMatchObject({ thu_hoi_het: true, so_lieu: { van_ban: 0, tai_khoan: 5, chuoi_toan_ven: true } });
    expect(await khoiPhuc(dv, banB)).toMatchObject({ thu_hoi_het: false, so_may_can_ma: 1, so_lieu: { van_ban: 1 } });
    expect((await dangNhap(may2)).status).toBe(401);
    for (const tb of Object.values(dv.tb)) expect((await dangNhap(thietBiGia(tb))).status).toBe(401);
  });

  it('chuyển hỏng ngay sau khi áp quyền rồi chuyển lại ⇒ vẫn báo đủ số máy phải cấp mã; lời gọi tới muộn của lượt hỏng không mở lại quyền đã thu', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const cu = stubDonVi(env, dv.don_vi);
    const anhCu = await cu.anNinh();
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`mat-${uuid7()}`, dv.don_vi).run();
    // eslint-disable-next-line @typescript-eslint/unbound-method -- gọi lại bằng apply với đúng đối tượng
    const goc = DonVi.prototype.apAnNinh;
    const hong = vi.spyOn(DonVi.prototype, 'apAnNinh').mockImplementationOnce(function (this: DonVi, ...x) {
      goc.apply(this, x);
      throw new Error('mất phản hồi');
    });
    try {
      await expect(khoiPhuc(dv, ban)).rejects.toThrow('mất phản hồi');
    } finally {
      hong.mockRestore();
    }
    const doNap = await env.DB.prepare('SELECT do_ten FROM nap_do WHERE don_vi = ?').bind(dv.don_vi).first<string>('do_ten');
    const moi = stubDonVi(env, doNap ?? '');
    await runInDurableObject(moi, async (o: DonVi) => {
      await o.nhanLuot('hai');
      expect(() => o.apAnNinh(anhCu, 'mot')).toThrow('đã có thay đổi');
    });
    expect(await khoiPhuc(dv, ban)).toMatchObject({ do_ten: doNap, da_chuyen: true, thu_hoi_het: true, so_may_can_ma: 5 });
  });

  it('mất dữ liệu lần thứ hai ⇒ chỉ đếm máy bị thu hồi ở lần khôi phục này, không cộng máy của lần trước', async () => {
    const dv = await taoDonViGia();
    const matSach = () => env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`mat-${uuid7()}`, dv.don_vi).run();
    const ban1 = await saoLuuNgay(dv.don_vi);
    await matSach();
    expect((await khoiPhuc(dv, ban1)).so_may_can_ma).toBe(5);
    await kichHoat(dv.don_vi, dv.tk.chu_tich);
    const o = stubDonVi(env, await doHienTai(dv));
    const kq = await o.saoLuu(Date.now());
    const ban2 = { gz: await banR2(kq.khoa_r2 ?? ''), bam: kq.bam ?? '' };
    await matSach();
    expect(await khoiPhuc(dv, ban2)).toMatchObject({ thu_hoi_het: true, so_may_can_ma: 1 });
  });

  it('lỗi khi đọc số liệu bản vừa nạp ⇒ đơn vị CHƯA bị chuyển; số liệu là của bản sao lưu, không lẫn dòng nhật ký lúc khôi phục', async () => {
    const dv = await taoDonViGia();
    const ban = await saoLuuNgay(dv.don_vi);
    const cuoi = await runInDurableObject(stubDonVi(env, dv.don_vi), (o: DonVi) => o.soLieu().nhat_ky_cuoi);
    const hong = vi.spyOn(DonVi.prototype, 'soLieu').mockImplementation(() => {
      throw new Error('hỏng');
    });
    try {
      await expect(khoiPhuc(dv, ban)).rejects.toThrow();
      expect(hong).toHaveBeenCalledOnce();
    } finally {
      hong.mockRestore();
    }
    expect(await doHienTai(dv)).toBe(dv.don_vi);
    const kp = await khoiPhuc(dv, ban);
    expect(kp.so_lieu.nhat_ky_cuoi).toBe(cuoi);
    expect(kp.so_may_can_ma).toBe(0);
  });

  it('khoá tài khoản khẩn cấp: mọi máy của người đó bị chặn ngay, lệnh không vào, mã đang treo vô hiệu; máy lạ thu hồi TRƯỚC khi mở khoá thì không sống lại', async () => {
    const dv = await taoDonViGia();
    const may2 = await kichHoat(dv.don_vi, dv.tk.van_thu);
    const phien = [await phienCua(dv.tb.van_thu), await phienCua(may2.id)];
    const maTreo = await capMa(dv.don_vi, dv.tk.van_thu);
    const truoc = (await trangThai(dv.don_vi)).so_thay_doi;
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.van_thu, khoa: true });
    for (const p of phien) expect((await goi('/v1/lenh', { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'x' } }] }, { khoa: p })).status).toBe(401);
    expect((await kichHoatTho(maTreo, await spki(await taoCapKhoa()))).status).toBe(401);
    // Chỉ có dòng khoá tài khoản, không lệnh nào của người bị khoá lọt vào.
    expect((await trangThai(dv.don_vi)).so_thay_doi).toBe(truoc + 1);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: may2.id });
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.van_thu, khoa: false });
    expect((await dangNhap(may2)).status).toBe(401);
    expect((await dangNhap(thietBiGia(dv.tb.van_thu))).status).toBe(200);
  });

  it('xoay KEK rồi khôi phục bản sao lưu CŨ: thiếu khoá cũ ⇒ tệp báo tạm ngưng, văn bản vẫn dùng được; đặt lại khoá cũ ⇒ tệp mở đúng từng byte và tự bọc lại', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv, 'Có tệp');
    const tep = await guiTep(dv, vb);
    const goc = env.KEK_TEP;
    const kekMoi = `9:${btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))}`;
    const ban = await saoLuuNgay(dv.don_vi);
    await datKek(dv, `${kekMoi},${goc ?? ''}`);
    expect((await taiTep(dv.tb.cong_chuc_a, tep)).status).toBe(200);
    // Bỏ khoá cũ: đơn vị đã bọc lại nên không ảnh hưởng.
    await datKek(dv, kekMoi);
    expect((await taiTep(dv.tb.cong_chuc_a, tep)).status).toBe(200);
    // Khôi phục bản TRƯỚC khi xoay, máy chủ chỉ còn khoá mới.
    await khoiPhuc(dv, ban);
    await datKek(dv, kekMoi);
    expect((await taiTep(dv.tb.cong_chuc_a, tep)).status).toBe(503);
    expect((await guiLo(dv.tb.chu_tich, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Vẫn làm việc' } }] })).status).toBe(200);
    await datKek(dv, `${kekMoi},${goc ?? ''}`);
    const r = await taiTep(dv.tb.cong_chuc_a, tep);
    expect(r.status).toBe(200);
    expect(await bam(await r.arrayBuffer())).toBe(await bam(PDF));
    const kek = await runInDurableObject(stubDonVi(env, await doHienTai(dv)), (_o: DonVi, st) => st.storage.sql.exec('SELECT kek FROM khoa_du_lieu').one()['kek']);
    expect(kek).toBe(9);
    await datKek(dv, goc);
  });
});
