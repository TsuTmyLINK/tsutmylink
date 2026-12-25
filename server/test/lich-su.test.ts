// VB2 (ADR-0024): lịch sử sửa từng văn bản.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { stubDonVi } from '../src/sao-luu';
import { type DonViGia, goi, lenh, phienCua, taoDonViGia, uuid7 } from './tien-ich';

interface Muc {
  version: number;
  luc: number;
  nguoi: string;
  lenh: string;
  doi: Record<string, [unknown, unknown]>;
}

async function doc(tb: string, id: string, them = ''): Promise<{ status: number; muc: Muc[]; con_nua: boolean; loi?: unknown }> {
  const r = await goi(`/v1/lich-su?van_ban=${id}${them}`, undefined, { khoa: await phienCua(tb) });
  return { status: r.status, ...(await r.json<{ muc: Muc[]; con_nua: boolean }>()) };
}

async function ap(tb: string, l: Record<string, unknown>): Promise<void> {
  const [k] = await lenh(tb, l);
  expect(k?.ket_qua, JSON.stringify(k)).toBe('ap');
}

async function taoVb(dv: DonViGia, them: Record<string, unknown> = {}): Promise<string> {
  const id = uuid7();
  await ap(dv.tb.chu_tich, { loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: 'Bản đầu', bo_phan_chu_tri: dv.bp.a, nguoi_chu_tri: dv.tk.cong_chuc_a, han_xu_ly: '2099-01-10', ...them } });
  return id;
}

describe('lịch sử sửa', () => {
  it('ghi đúng ai, lệnh gì, giá trị cũ và mới của đúng trường đã đổi; lệnh không đổi gì thì không thêm dòng', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    await ap(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Bản hai', do_khan: 0 } });
    await ap(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 2, du_lieu: { trich_yeu: 'Bản hai' } });
    await ap(dv.tb.chu_tich, { loai: 'giao_viec', id, base_version: 2, du_lieu: { bo_phan_phoi_hop: [dv.bp.b] } });
    const gh = uuid7();
    await ap(dv.tb.cong_chuc_a, { loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: id, han_de_nghi: '2099-02-10', ly_do: 'chờ xác minh' } });
    await ap(dv.tb.chu_tich, { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: true } });
    await ap(dv.tb.van_thu, { loai: 'xoa_van_ban', id, base_version: 5, du_lieu: {} });
    expect((await doc(dv.tb.van_thu, id)).status).toBe(404);
    await ap(dv.tb.van_thu, { loai: 'khoi_phuc_van_ban', id, base_version: 6, du_lieu: {} });
    const { status, muc, con_nua } = await doc(dv.tb.cong_chuc_a, id);
    expect([status, con_nua]).toEqual([200, false]);
    expect(muc.map((m) => [m.version, m.nguoi, m.lenh, m.doi])).toEqual([
      [7, dv.tk.van_thu, 'khoi_phuc_van_ban', {}],
      [6, dv.tk.van_thu, 'xoa_van_ban', {}],
      [5, dv.tk.chu_tich, 'duyet_gia_han', { han_xu_ly: ['2099-01-10', '2099-02-10'], gia_han: ['cho', 'dong_y'] }],
      [4, dv.tk.cong_chuc_a, 'de_nghi_gia_han', { gia_han: [null, 'cho'], han_de_nghi: [null, '2099-02-10'], ly_do: [null, 'chờ xác minh'] }],
      [3, dv.tk.chu_tich, 'giao_viec', { bo_phan_phoi_hop: [[], [dv.bp.b]] }],
      [2, dv.tk.van_thu, 'sua_thong_tin_so', { trich_yeu: ['Bản đầu', 'Bản hai'] }],
      [1, dv.tk.chu_tich, 'tao_van_ban', {}],
    ]);
  });

  it('chỉ được chia sẻ ⇒ 403; không thấy văn bản ⇒ 404 như không tồn tại; tham số sai ⇒ 400', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv, { nguoi_chu_tri: null });
    expect((await doc(dv.tb.cong_chuc_a, id)).status).toBe(404);
    expect((await doc(dv.tb.chu_tich, uuid7())).status).toBe(404);
    await ap(dv.tb.chu_tich, { loai: 'chia_se', id, base_version: 1, du_lieu: { chia_se: [dv.tk.cong_chuc_a] } });
    expect((await doc(dv.tb.cong_chuc_a, id)).status).toBe(403);
    expect((await doc(dv.tb.van_thu, id)).status).toBe(200);
    expect((await doc(dv.tb.van_thu, 'khong-phai-ma')).status).toBe(400);
    expect((await doc(dv.tb.van_thu, id, '&truoc=0')).status).toBe(400);
    expect((await doc(dv.tb.van_thu, id, '&la=1')).status).toBe(400);
    expect((await goi(`/v1/lich-su?van_ban=${id}`, undefined, { khoa: 'sai' })).status).toBe(401);
  });

  it('chia trang 50 dòng; giữ 500 lần sửa gần nhất; xoá hẳn thì lịch sử mất theo, văn bản khác còn nguyên', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    const khac = await taoVb(dv);
    await runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) => {
      for (let v = 2; v <= 549; v++) st.storage.sql.exec("INSERT INTO lich_su (van_ban, version, luc, nguoi, lenh, doi) VALUES (?, ?, 1, 'x', 'sua_thong_tin_so', '{}')", id, v);
      st.storage.sql.exec('UPDATE van_ban SET version = 549 WHERE id = ?', id);
    });
    await ap(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 549, du_lieu: { ghi_chu_so: 'mới' } });
    const dem = async (vb: string): Promise<{ n: number; dau: number | null }> =>
      runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) => st.storage.sql.exec<{ n: number; dau: number | null }>('SELECT count(*) AS n, min(version) AS dau FROM lich_su WHERE van_ban = ?', vb).one());
    expect(await dem(id)).toEqual({ n: 500, dau: 51 });
    const t1 = await doc(dv.tb.van_thu, id);
    expect([t1.muc.length, t1.con_nua, t1.muc[0]?.version, t1.muc.at(-1)?.version]).toEqual([50, true, 550, 501]);
    const t2 = await doc(dv.tb.van_thu, id, '&truoc=501');
    expect(t2.muc[0]?.version).toBe(500);
    const cuoi = await doc(dv.tb.van_thu, id, '&truoc=101');
    expect([cuoi.muc.length, cuoi.con_nua]).toEqual([50, false]);
    await ap(dv.tb.chu_tich, { loai: 'xoa_van_ban', id, base_version: 550, du_lieu: {} });
    await ap(dv.tb.chu_tich, { loai: 'xoa_han_van_ban', id, base_version: 551, du_lieu: {} });
    expect(await dem(id)).toEqual({ n: 0, dau: null });
    expect((await dem(khac)).n).toBe(1);
  });

  it('sao lưu: khối dừng theo cỡ chữ mà không sót dòng nào', async () => {
    const dv = await taoDonViGia();
    const id = await taoVb(dv);
    const stub = stubDonVi(env, dv.don_vi);
    const [dem, dong] = await runInDurableObject(stub, (o: DonVi, st) => {
      for (let v = 2; v <= 121; v++) st.storage.sql.exec("INSERT INTO lich_su (van_ban, version, luc, nguoi, lenh, doi) VALUES (?, ?, 1, 'x', 'giao_viec', ?)", id, v, JSON.stringify({ y_kien_chi_dao: ['', 'ấ'.repeat(40_000)] }));
      let d = 0;
      let lonNhat = 0;
      for (const k of (o as unknown as { khoiBan(): Generator<string> }).khoiBan()) {
        lonNhat = Math.max(lonNhat, k.length);
        d += k.split('"giao_viec"').length - 1;
      }
      return [d, lonNhat];
    });
    expect(dem).toBe(120);
    expect(dong).toBeLessThan(2_100_000);
  });
});
