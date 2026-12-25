// VB1 (ADR-0023): thùng rác - xoá, khôi phục, xoá hẳn, danh sách, tự dọn.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { lenhQuanTri } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import { type DonViGia, GOC, chay, docTho, goi, lenh, phienCua, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const BI_MAT = 'CHUBIMAT';
const NGAY = 24 * 3600 * 1000;

async function sql<T extends Record<string, SqlStorageValue>>(dv: DonViGia, cau: string, ...ts: SqlStorageValue[]): Promise<T[]> {
  return runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) => st.storage.sql.exec<T>(cau, ...ts).toArray());
}

async function taoVb(dv: DonViGia, them: Record<string, unknown> = {}): Promise<string> {
  const id = uuid7();
  const [k] = await lenh(dv.tb.chu_tich, { loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: `${BI_MAT} trích yếu`, bo_phan_chu_tri: dv.bp.a, nguoi_chu_tri: dv.tk.cong_chuc_a, ...them } });
  expect(k?.ket_qua).toBe('ap');
  return id;
}

async function mot(tb: string, loai: string, id: string, base = 1): Promise<string> {
  const [k] = await lenh(tb, { loai, id, base_version: base });
  return k?.ket_qua === 'tu_choi' ? (k.ma_loi ?? '?') : (k?.ket_qua ?? '?');
}

interface Dong {
  id: string;
  version: number;
  nguoi_xoa: string;
  xoa_han: boolean;
}
async function rac(tb: string): Promise<Dong[]> {
  const r = await goi('/v1/thung-rac', undefined, { khoa: await phienCua(tb) });
  expect(r.status).toBe(200);
  return (await r.json<{ van_ban: Dong[] }>()).van_ban;
}

interface Keo {
  den: number;
  thay_doi: { loai: string; kieu: string; id: string; du_lieu?: Record<string, unknown> }[];
}
async function keo(tb: string, tu: number): Promise<Keo> {
  return (await goi(`/v1/thay-doi?tu=${String(tu)}`, undefined, { khoa: await phienCua(tb) })).json<Keo>();
}

async function guiTep(tb: string, vb: string): Promise<string> {
  const than = new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n${uuid7()}\n%%EOF\n`);
  const bam = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', than)), (x) => x.toString(16).padStart(2, '0')).join('');
  const id = uuid7();
  const r = await chay(
    new Request(`${GOC}/v1/tep/${id}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${await phienCua(tb)}`, 'cf-connecting-ip': uuid7(), 'x-van-ban': vb, 'x-ten-tep': encodeURIComponent(`${BI_MAT}.pdf`), 'x-sha256': bam, 'content-length': String(than.length) },
      body: than,
    }),
  );
  expect(r.status).toBe(201);
  return id;
}

describe('thùng rác', () => {
  it('xoá ⇒ rời máy người đang thấy; khôi phục ⇒ về lại nguyên vẹn; mỗi vai trò đúng quyền, người không khôi phục được thì như không tồn tại', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    const { den: tu } = await keo(dv.tb.cong_chuc_a, 0);
    expect(await mot(dv.tb.cong_chuc_a, 'xoa_van_ban', id)).toBe('khong_du_quyen');
    expect(await mot(dv.tb.truong_a, 'xoa_van_ban', id)).toBe('khong_du_quyen');
    // Phó chủ tịch phụ trách bộ phận khác: không thấy văn bản.
    expect(await mot(dv.tb.pho_ct_b, 'xoa_van_ban', id)).toBe('khong_tim_thay');
    expect(await mot(dv.tb.chu_tich, 'xoa_han_van_ban', id)).toBe('trang_thai_sai');
    expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id, 9)).toBe('du_lieu_sai');
    expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id)).toBe('ap');
    expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id)).toBe('khong_tim_thay');
    const sau = await keo(dv.tb.cong_chuc_a, tu);
    expect(sau.thay_doi).toMatchObject([{ loai: 'thu_hoi', kieu: 'van_ban', id }]);

    for (const tb of [dv.tb.van_thu, dv.tb.chu_tich]) expect(await rac(tb)).toMatchObject([{ id, nguoi_xoa: dv.tk.van_thu, xoa_han: tb === dv.tb.chu_tich }]);
    for (const tb of [dv.tb.pho_ct_b, dv.tb.truong_a, dv.tb.cong_chuc_a]) {
      expect(await rac(tb)).toEqual([]);
      for (const l of ['khoi_phuc_van_ban', 'xoa_han_van_ban', 'xoa_van_ban']) expect(await mot(tb, l, id)).toBe('khong_tim_thay');
    }
    expect(await mot(dv.tb.van_thu, 'xoa_han_van_ban', id)).toBe('khong_du_quyen');
    expect((await goi('/v1/thung-rac', undefined, { khoa: null })).status).toBe(401);
    expect((await goi('/v1/thung-rac?x=1', undefined, { khoa: await phienCua(dv.tb.van_thu) })).status).toBe(400);

    // Hoàn tác từ chính máy vừa xoá: base_version trước khi xoá vẫn áp; gửi lần nữa không đổi gì.
    expect(await mot(dv.tb.van_thu, 'khoi_phuc_van_ban', id)).toBe('ap');
    const seq = (await trangThai(dv.don_vi)).seq;
    expect(await mot(dv.tb.van_thu, 'khoi_phuc_van_ban', id)).toBe('ap');
    expect((await trangThai(dv.don_vi)).seq).toBe(seq);
    const ve = (await keo(dv.tb.cong_chuc_a, sau.den)).thay_doi;
    expect(ve).toMatchObject([{ loai: 'ban_ghi', id, du_lieu: { trich_yeu: `${BI_MAT} trích yếu`, nguoi_chu_tri: dv.tk.cong_chuc_a, xoa_luc: null } }]);
    expect(ve[0]?.du_lieu).not.toHaveProperty('nguoi_xoa');
  });

  it('người khác vừa sửa rồi mới tới lệnh xoá soạn trên bản cũ ⇒ vẫn áp, khôi phục còn nguyên bản sửa', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    await lenh(dv.tb.cong_chuc_a, { loai: 'cap_nhat_tien_do', id, base_version: 1, du_lieu: { tien_do_phan_tram: 40 } });
    expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id, 1)).toBe('ap');
    const [k] = await lenh(dv.tb.van_thu, { loai: 'khoi_phuc_van_ban', id, base_version: 1 });
    expect(k?.ban_ghi).toMatchObject({ tien_do_phan_tram: 40, version: 4 });
  });

  it('xoá hẳn ⇒ không còn chữ nào trong kho và ở máy, tệp rời R2 ngay, mã không dùng lại được, chuỗi kiểm toán còn toàn vẹn', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv, { han_xu_ly: '2099-01-05' });
    const { den: tu } = await keo(dv.tb.cong_chuc_a, 0);
    const [dd] = await lenh(dv.tb.chu_tich, { loai: 'don_doc', du_lieu: { van_ban: id, nguoi_nhan: [dv.tk.cong_chuc_a], loi_nhan: `${BI_MAT} đôn đốc` } });
    expect(dd?.ket_qua).toBe('ap');
    const idDd = (await sql<{ id: string }>(dv, 'SELECT id FROM don_doc'))[0]?.id ?? '';
    const [ph] = await lenh(dv.tb.cong_chuc_a, { loai: 'phan_hoi_don_doc', id: idDd, du_lieu: { phan_hoi: `${BI_MAT} phản hồi` } });
    expect(ph?.ket_qua).toBe('ap');
    const [gh] = await lenh(dv.tb.cong_chuc_a, { loai: 'de_nghi_gia_han', id: uuid7(), du_lieu: { van_ban: id, han_de_nghi: '2099-02-01', ly_do: BI_MAT } });
    expect(gh?.ket_qua).toBe('ap');
    await sql(dv, "INSERT INTO nhac (id, van_ban, nguoi_nhan, moc, ngay, version, seq) VALUES (?, ?, ?, 'dung_han', '2099-01-05', 1, 1)", uuid7(), id, dv.tk.cong_chuc_a);
    const tep = [await guiTep(dv.tb.cong_chuc_a, id), await guiTep(dv.tb.cong_chuc_a, id)];
    // Một tệp đã xoá trước đó, còn chờ dọn 30 ngày: cũng phải đi cùng.
    await lenh(dv.tb.cong_chuc_a, { loai: 'xoa_tep', id: tep[1] });
    const khoaR2 = (await sql<{ k: string }>(dv, 'SELECT khoa_r2 AS k FROM tep')).map((r) => r.k);
    expect(khoaR2).toHaveLength(2);

    expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id)).toBe('ap');
    expect(await mot(dv.tb.chu_tich, 'xoa_han_van_ban', id)).toBe('ap');
    expect(await rac(dv.tb.chu_tich)).toEqual([]);
    for (const l of ['khoi_phuc_van_ban', 'xoa_han_van_ban']) expect(await mot(dv.tb.chu_tich, l, id)).toBe('khong_tim_thay');

    // Lệnh tự xoá ở R2, không chờ lượt dọn hằng ngày.
    await expect.poll(async () => (await Promise.all(khoaR2.map((k) => env.TEP.head(k)))).filter((o) => o !== null).length).toBe(0);
    await expect.poll(async () => (await sql(dv, 'SELECT id FROM tep')).length).toBe(0);
    for (const b of ['van_ban', 'gia_han', 'nhac', 'tep', 'don_doc', 'thay_doi', 'nhat_ky', 'lenh_da_ap']) {
      const dong = await sql(dv, `SELECT * FROM ${b}`);
      expect(JSON.stringify(dong), b).not.toContain(BI_MAT);
      if (['van_ban', 'gia_han', 'nhac', 'tep'].includes(b)) expect(dong, b).toEqual([]);
    }
    // Máy đang giữ văn bản nhận lệnh bỏ và đôn đốc đã trống chữ; không chữ nào còn đi ra.
    const sau = await keo(dv.tb.cong_chuc_a, tu);
    expect(sau.thay_doi).toContainEqual(expect.objectContaining({ loai: 'xoa', kieu: 'van_ban', id }));
    expect(sau.thay_doi).toContainEqual(expect.objectContaining({ kieu: 'don_doc', id: idDd, du_lieu: expect.objectContaining({ loi_nhan: '', phan_hoi: null }) as unknown }));
    expect(JSON.stringify(sau)).not.toContain(BI_MAT);
    const [lai] = await lenh(dv.tb.cong_chuc_a, { loai: 'phan_hoi_don_doc', id: idDd, du_lieu: { phan_hoi: 'chữ mới' } });
    expect(lai?.ma_loi).toBe('khong_tim_thay');
    const [tao] = await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: 'sống lại' } });
    expect(tao?.ma_loi).toBe('du_lieu_sai');
    expect((await docTho(dv.don_vi, 'nhat-ky')).filter((d) => d['hanh_dong'] === 'xoa_han_van_ban' && d['ket_qua'] === 'ap')).toMatchObject([{ nguoi: dv.tk.chu_tich, doi_tuong: `van_ban:${id}` }]);
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('một người xoá hẳn tối đa 20 văn bản trong 24 giờ; người khác không bị ảnh hưởng', async () => {
    const dv = await taoDonViGia();
    const ids = Array.from({ length: 21 }, () => uuid7());
    await lenh(dv.tb.van_thu, ...ids.map((id) => ({ loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: 'x', bo_phan_chu_tri: dv.bp.b } })));
    await lenh(dv.tb.van_thu, ...ids.map((id) => ({ loai: 'xoa_van_ban', id, base_version: 1 })));
    const kq = (await lenh(dv.tb.chu_tich, ...ids.map((id) => ({ loai: 'xoa_han_van_ban', id, base_version: 1 })))).map((k) => k.ma_loi ?? k.ket_qua);
    expect(kq.filter((k) => k === 'ap')).toHaveLength(20);
    expect(kq.at(-1)).toBe('qua_nhieu');
    expect(await mot(dv.tb.pho_ct_b, 'xoa_han_van_ban', ids.at(-1) ?? '')).toBe('ap');
  });

  it('tự xoá hẳn sau 30 ngày, trong lượt bảo trì; văn bản mới xoá còn nguyên', async () => {
    const dv = await taoDonViGia();
    const cu = await taoVb(dv);
    const moi = await taoVb(dv);
    for (const id of [cu, moi]) expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id)).toBe('ap');
    const bay = Date.now();
    await sql(dv, 'UPDATE van_ban SET xoa_luc = ? WHERE id = ?', bay - 30 * NGAY - 1000, cu);
    await runInDurableObject(stubDonVi(env, dv.don_vi), (o: DonVi) => o.baoTri(bay));
    expect((await rac(dv.tb.van_thu)).map((d) => d.id)).toEqual([moi]);
    expect((await docTho(dv.don_vi, 'nhat-ky')).at(-1)).toMatchObject({ nguoi: 'he_thong', hanh_dong: 'xoa_han_van_ban', doi_tuong: `van_ban:${cu}` });
  });

  it('lãnh đạo chỉ phụ trách bộ phận PHỐI HỢP, hoặc chỉ là người chỉ đạo: thấy văn bản nhưng không xoá, khôi phục, xoá hẳn được', async () => {
    const dv = await taoDonViGia();
    for (const them of [{ bo_phan_phoi_hop: [dv.bp.b] }, { lanh_dao_chi_dao: dv.tk.pho_ct_b }]) {
      const id = await taoVb(dv, them);
      expect((await keo(dv.tb.pho_ct_b, 0)).thay_doi.map((t) => t.id)).toContain(id);
      expect(await mot(dv.tb.pho_ct_b, 'xoa_van_ban', id)).toBe('khong_du_quyen');
      // Không giành văn bản về bộ phận mình để rồi xoá được.
      const [gianh] = await lenh(dv.tb.pho_ct_b, { loai: 'giao_viec', id, base_version: 1, du_lieu: { bo_phan_chu_tri: dv.bp.b, nguoi_chu_tri: null } });
      expect(gianh?.ma_loi).toBe('khong_du_quyen');
      expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id)).toBe('ap');
      expect(await rac(dv.tb.pho_ct_b)).toEqual([]);
      for (const l of ['khoi_phuc_van_ban', 'xoa_han_van_ban']) expect(await mot(dv.tb.pho_ct_b, l, id)).toBe('khong_tim_thay');
    }
  });

  it('nơi cũ sau khi đơn vị chuyển sang bản khôi phục: lượt bảo trì không xoá gì', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    expect(await mot(dv.tb.van_thu, 'xoa_van_ban', id)).toBe('ap');
    const bay = Date.now();
    await sql(dv, 'UPDATE van_ban SET xoa_luc = ?', bay - 31 * NGAY);
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(`moi-${uuid7()}`, dv.don_vi).run();
    await runInDurableObject(stubDonVi(env, dv.don_vi), (o: DonVi) => o.baoTri(bay));
    expect(await sql(dv, 'SELECT id FROM van_ban')).toEqual([{ id }]);
  });

  it('đôn đốc trống chữ của văn bản đã xoá hẳn tự dọn sau 60 ngày; trần xoá hẳn đếm bằng chỉ mục', async () => {
    const dv = await taoDonViGia();
    const [mat, con] = [await taoVb(dv), await taoVb(dv)];
    for (const v of [mat, con]) await lenh(dv.tb.chu_tich, { loai: 'don_doc', du_lieu: { van_ban: v, nguoi_nhan: [dv.tk.cong_chuc_a] } });
    await mot(dv.tb.van_thu, 'xoa_van_ban', mat);
    expect(await mot(dv.tb.chu_tich, 'xoa_han_van_ban', mat)).toBe('ap');
    const don = (ngay: number): Promise<number> => runInDurableObject(stubDonVi(env, dv.don_vi), (o: DonVi) => o.donNhac(Date.now() + ngay * NGAY));
    await don(59);
    expect(await sql(dv, 'SELECT id FROM don_doc')).toHaveLength(2);
    await don(61);
    expect(await sql(dv, 'SELECT van_ban FROM don_doc')).toEqual([{ van_ban: con }]);
    expect(await sql(dv, "SELECT DISTINCT id FROM thay_doi WHERE loai_ban_ghi = 'don_doc'")).toHaveLength(1);
    const kh = await sql<{ detail: string }>(dv, "EXPLAIN QUERY PLAN SELECT count(*) FROM thay_doi WHERE lenh = 'xoa_han_van_ban' AND loai_ban_ghi = 'van_ban' AND nguoi = 'x' AND luc > 0");
    expect(kh[0]?.detail).toContain('thay_doi_xoa_han');
  });

  it('máy đang giữ đôn đốc cũ, mất mạng lúc văn bản bị xoá hẳn: lượt dọn không làm nó bỏ sót lệnh thu hồi', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    await lenh(dv.tb.chu_tich, { loai: 'don_doc', du_lieu: { van_ban: id, nguoi_nhan: [dv.tk.cong_chuc_a], loi_nhan: BI_MAT } });
    const cu = Date.now() - 70 * NGAY;
    await sql(dv, 'UPDATE don_doc SET gui_luc = ?', cu);
    await sql(dv, "UPDATE thay_doi SET luc = ? WHERE loai_ban_ghi = 'don_doc'", cu);
    const { den: tu } = await keo(dv.tb.chu_tich, 0);
    await mot(dv.tb.van_thu, 'xoa_van_ban', id);
    expect(await mot(dv.tb.chu_tich, 'xoa_han_van_ban', id)).toBe('ap');
    await runInDurableObject(stubDonVi(env, dv.don_vi), (o: DonVi) => o.baoTri(Date.now()));
    const loai = (await keo(dv.tb.chu_tich, tu)).thay_doi.map((t) => `${t.kieu}:${t.loai}`);
    expect(loai).toContain('don_doc:thu_hoi');
    expect(loai).toContain('van_ban:xoa');
  });

  it('lãnh đạo bị thu hẹp phạm vi ⇒ thùng rác thu theo ngay', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv, { bo_phan_chu_tri: dv.bp.b, nguoi_chu_tri: null });
    expect(await mot(dv.tb.pho_ct_b, 'xoa_van_ban', id)).toBe('ap');
    expect(await rac(dv.tb.pho_ct_b)).toHaveLength(1);
    await lenhQuanTri(env, { loai: 'he_thong', id: 'chu-thu' }, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.pho_ct_b, thay: { phu_trach: [dv.bp.a] } });
    expect(await rac(dv.tb.pho_ct_b)).toEqual([]);
    expect(await mot(dv.tb.pho_ct_b, 'khoi_phuc_van_ban', id)).toBe('khong_tim_thay');
  });
});
