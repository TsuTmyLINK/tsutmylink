// Neo chuỗi kiểm toán (rà độc lập PR #130): xoá dòng nhật ký > 12 tháng mà chuỗi vẫn kiểm được từ neo, bản sao lưu sau khi xoá vẫn nạp được,
// neo băm cuối chuỗi ra D1 mỗi ngày.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/chuan-hoa';
import type { DonVi } from '../src/don-vi';
import { napBan, xuatBan } from './ban-thu';
import { uuid7 } from './tien-ich';

const NAM = 400 * 24 * 3600 * 1000;

// Chèn n dòng nhật ký CŨ (luc lùi 400 ngày) với băm nối đúng công thức của DO - như dữ liệu thật đã nằm đó hơn một năm.
function chenCu(sql: SqlStorage, n: number): void {
  let truoc = '';
  const luc = Date.now() - NAM;
  for (let seq = 1; seq <= n; seq++) {
    const e = [seq, luc + seq, 'nguoi-cu', null, 'tao_van_ban', `van_ban:${String(seq)}`, 'ap', null, null];
    const bam = sha256Hex(`${truoc}\n${JSON.stringify(e)}`);
    sql.exec('INSERT INTO nhat_ky (seq, luc, nguoi, thiet_bi, hanh_dong, doi_tuong, ket_qua, bam_truoc, bam_sau, bam_chuoi) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ...e, bam);
    truoc = bam;
  }
}

function khoiTao(dv: string): Parameters<DonVi['khoiTao']>[0] {
  return { don_vi: { id: dv, ten: 'THỬ Neo' }, bo_phan: [], tai_khoan: [{ id: uuid7(), ho_ten: 'A', chuc_vu: '', bo_phan: null, vai_tro: 'lanh_dao', phu_trach: [] }] };
}

describe('neo chuỗi kiểm toán', () => {
  it('xoá dòng > 12 tháng: neo tiến tới dòng cuối bị xoá, chuỗi vẫn toàn vẹn, dòng mới nối tiếp; sao lưu sau khi xoá nạp được', async () => {
    const dv = uuid7();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv));
    await runInDurableObject(stub, async (o: DonVi, st) => {
      chenCu(st.storage.sql, 3);
      await o.khoiTao(khoiTao(dv), dv, 'he_thong:test');
      const truoc = o.trangThai();
      expect(truoc.chuoi_toan_ven).toBe(true);
      expect(o.donNhatKy(Date.now())).toBe(3);
      const sau = o.trangThai();
      expect(sau.so_nhat_ky).toBe(truoc.so_nhat_ky - 3);
      expect(sau.chuoi_toan_ven).toBe(true);
      expect(st.storage.sql.exec<{ seq: number }>('SELECT seq FROM neo_kiem_toan').one().seq).toBe(3);
      // Neo không lùi được.
      expect(() => st.storage.sql.exec('UPDATE neo_kiem_toan SET seq = 1')).toThrow(/neo chi tien/);
      // Dòng trẻ hơn 12 tháng vẫn không xoá được.
      expect(() => st.storage.sql.exec('DELETE FROM nhat_ky')).toThrow(/12 thang/);
    });
    const ban = await xuatBan(stub);
    const moi = env.DON_VI.get(env.DON_VI.idFromName(`${dv}~nap`));
    expect(await napBan(moi, ban, `${dv}~nap`)).toBe('dat');
    await runInDurableObject(moi, (o: DonVi) => {
      const tt = o.trangThai();
      expect(tt.chuoi_toan_ven).toBe(true);
      expect(tt.bam_du_lieu).toBe(ban.bam);
    });
  });

  it('mọi dòng đều cũ ⇒ xoá hết; dòng kế mang seq liền sau neo, chuỗi nối từ băm neo', async () => {
    const dv = uuid7();
    await runInDurableObject(env.DON_VI.get(env.DON_VI.idFromName(dv)), async (o: DonVi, st) => {
      chenCu(st.storage.sql, 2);
      expect(o.donNhatKy(Date.now())).toBe(2);
      expect(st.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM nhat_ky').one().n).toBe(0);
      await o.khoiTao(khoiTao(dv), dv, 'he_thong:test');
      expect(st.storage.sql.exec<{ seq: number }>('SELECT min(seq) AS seq FROM nhat_ky').one().seq).toBe(3);
      expect(o.trangThai().chuoi_toan_ven).toBe(true);
      // Sửa băm neo ⇒ chuỗi báo hỏng.
      st.storage.sql.exec("UPDATE neo_kiem_toan SET seq = 99, bam_chuoi = 'x'");
      expect(o.trangThai().chuoi_toan_ven).toBe(false);
    });
  });

  it('bảo trì hằng ngày ghi neo băm cuối chuỗi ra D1', async () => {
    const dv = uuid7();
    await env.DB.prepare('INSERT INTO don_vi (id, ten, do_ten, thu, tao_luc) VALUES (?, ?, ?, 1, ?)').bind(dv, 'THỬ Neo', dv, Date.now()).run();
    await runInDurableObject(env.DON_VI.get(env.DON_VI.idFromName(dv)), async (o: DonVi) => {
      await o.khoiTao(khoiTao(dv), dv, 'he_thong:test');
      await o.baoTri(Date.now());
      const c = o.dauChuoi();
      const d1 = await env.DB.prepare('SELECT seq, bam_chuoi FROM neo_kiem_toan WHERE don_vi = ?').bind(dv).first<{ seq: number; bam_chuoi: string }>();
      expect(d1).toEqual({ seq: c.seq, bam_chuoi: c.bam_chuoi });
    });
  });
});
