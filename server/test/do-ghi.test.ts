// Giữ 0 đồng (KP0, ADR-0026): số dòng ghi của mỗi lệnh và khôi phục chia nhiều ngày. Gói miễn phí cho 100.000 dòng ghi/ngày cho MỌI đơn vị.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { type DonVi, type NapDo, TRAN_LENH } from '../src/don-vi';
import { LUOC_DO, dungLaiLuocDo } from '../src/luoc-do';
import { khoiPhucDonVi } from '../src/quan-tri';
import { saoLuuNgay } from './ban-thu';
import { lenh, taoDonViGia, uuid7 } from './tien-ich';

const NGAY = 24 * 3600 * 1000;
const luong = (b: Uint8Array): ReadableStream<Uint8Array> => new Response(b).body as ReadableStream<Uint8Array>;
const stub = (ten: string): DurableObjectStub<DonVi> => env.DON_VI.get(env.DON_VI.idFromName(ten));

// Đếm `rowsWritten` (đúng con số Cloudflare tính hạn mức) của mọi câu SQL chạy trong `viec`.
async function demGhi(o: DurableObjectStub<DonVi>, viec: () => Promise<unknown>): Promise<number> {
  let tong = 0;
  await runInDurableObject(o, (x: DonVi) => {
    const dt = x as unknown as { sql: SqlStorage };
    const goc = dt.sql;
    dt.sql = new Proxy(goc, {
      get: (t, k): unknown =>
        k === 'exec'
          ? (q: string, ...b: SqlStorageValue[]) => {
              const c = t.exec(q, ...b);
              tong += c.rowsWritten;
              return c;
            }
          : Reflect.get(t, k, t),
    });
  });
  await viec();
  return tong;
}

describe('số dòng ghi mỗi lệnh', () => {
  it('tạo tối đa 8 dòng, giao và sửa tối đa 7 dòng ⇒ trần lệnh của một đơn vị dưới nửa hạn mức ngày', async () => {
    const dv = await taoDonViGia();
    const o = stub(dv.don_vi);
    const ids = Array.from({ length: 50 }, uuid7);
    const lo = async (tb: string, loai: string, du_lieu: Record<string, unknown>, base?: number): Promise<void> => {
      const kq = await lenh(tb, ...ids.map((id) => ({ loai, id, du_lieu, ...(base === undefined ? {} : { base_version: base }) })));
      expect(kq.every((k) => k.ket_qua === 'ap')).toBe(true);
    };
    const tao = await demGhi(o, () => lo(dv.tb.van_thu, 'tao_van_ban', { chieu: 'den', so_ky_hieu: '7/BC', trich_yeu: 'Báo cáo', ngay_den: '2026-12-01' }));
    const giao = await demGhi(o, () => lo(dv.tb.chu_tich, 'giao_viec', { bo_phan_chu_tri: dv.bp.a, han_xu_ly: '2099-01-30' }, 1));
    const sua = await demGhi(o, () => lo(dv.tb.van_thu, 'sua_thong_tin_so', { trich_yeu: 'Đã sửa' }, 2));
    // Dư 10 dòng cho cả lô: bộ đếm trần, lịch.
    expect(tao).toBeGreaterThan(50);
    expect(tao).toBeLessThanOrEqual(8 * 50 + 10);
    expect(giao).toBeLessThanOrEqual(7 * 50 + 10);
    expect(sua).toBeLessThanOrEqual(7 * 50 + 10);
    expect(TRAN_LENH.don_vi_ngay * 8).toBeLessThanOrEqual(45_000);
  });
});

describe('khôi phục chia nhiều ngày', () => {
  // Đơn vị đủ lớn để bản sao lưu dài hơn một khối nạp (500 dòng/bảng).
  async function donViLon(): Promise<{ don_vi: string; gz: Uint8Array<ArrayBuffer>; bam: string }> {
    const dv = await taoDonViGia();
    for (let i = 0; i < 12; i++)
      await lenh(dv.tb.van_thu, ...Array.from({ length: 100 }, (_, k) => ({ loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: `Việc ${String(i * 100 + k)}` } })));
    return { don_vi: dv.don_vi, ...(await saoLuuNgay(dv.don_vi)) };
  }
  const nap = (o: DurableObjectStub<DonVi>, b: { don_vi: string; gz: Uint8Array; bam: string }, tran: number, bam = b.bam): Promise<unknown> =>
    runInDurableObject(o, async (x: DonVi) => {
      x.tranNapNgay = tran;
      return x.nhapSaoLuu(luong(b.gz), bam, b.don_vi, 'thu').catch((e: unknown) => (e instanceof Error ? e.message : 'lỗi'));
    });
  const sangNgay = (o: DurableObjectStub<DonVi>): Promise<void> =>
    runInDurableObject(o, (_x: DonVi, st) => {
      st.storage.sql.exec("UPDATE _meta SET gia_tri = CAST(gia_tri AS INTEGER) - 1 WHERE khoa = 'nap_ngay'");
    });

  it('dừng khi hết phần ghi của ngày, cùng ngày gửi lại không ghi thêm, sang ngày nạp tiếp tới khi xong và ra đúng băm', async () => {
    const b = await donViLon();
    const o = stub(uuid7());
    const dau = (await nap(o, b, 1500)) as NapDo;
    expect(dau.dang_do).toBe(true);
    expect(dau.da_nap).toBeGreaterThan(0);
    expect(dau.tiep_luc % NGAY).toBe(0);
    expect(dau.tiep_luc).toBeGreaterThan(Date.now());
    expect(await nap(o, b, 1500)).toEqual(dau);
    let kq: unknown = dau;
    let luot = 0;
    let truoc = dau.da_nap;
    while ((kq as Partial<NapDo>).dang_do === true) {
      expect(++luot).toBeLessThan(20);
      await sangNgay(o);
      kq = await nap(o, b, 1500);
      if ((kq as Partial<NapDo>).dang_do === true) {
        expect((kq as NapDo).da_nap).toBeGreaterThan(truoc);
        truoc = (kq as NapDo).da_nap;
      }
    }
    expect(luot).toBeGreaterThan(1);
    expect(kq).toMatchObject({ bam_du_lieu: b.bam, chuoi_toan_ven: true });
    // Xong thì không còn dấu nạp dở.
    expect(await runInDurableObject(o, (_x: DonVi, st) => st.storage.sql.exec("SELECT khoa FROM _meta WHERE khoa LIKE 'nap_%'").toArray())).toEqual([]);
  });

  it('đang dở mà đưa bản khác hoặc quá hạn ⇒ không trộn hai bản: từ chối, và Alarm dọn về DO rỗng', async () => {
    const b = await donViLon();
    const o = stub(uuid7());
    expect(await nap(o, b, 1500)).toMatchObject({ dang_do: true });
    expect(await nap(o, b, 1500, 'a'.repeat(64))).toBe('NAP: DO đích không rỗng');
    expect(await runDurableObjectAlarm(o)).toBe(true);
    expect(await runInDurableObject(o, (x: DonVi) => x.trangThai())).toMatchObject({ seq: 0, so_nhat_ky: 0, luoc_do: LUOC_DO.length });
    expect(await nap(o, b, 1e9)).toMatchObject({ bam_du_lieu: b.bam });
  });

  it('DO thức lại giữa hai ngày khi đang nạp bản lược đồ cũ ⇒ giữ lược đồ cũ, không nâng giữa chừng', async () => {
    const o = stub(uuid7());
    const phienBan = (st: DurableObjectState): unknown => st.storage.sql.exec('SELECT phien_ban FROM _luoc_do').one()['phien_ban'];
    await runInDurableObject(o, (_x: DonVi, st) => {
      st.storage.transactionSync(() => {
        dungLaiLuocDo(st.storage.sql, 8);
      });
      st.storage.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('nap_han', ?)", String(Date.now() + NGAY));
    });
    await runInDurableObject(o, (_x: DonVi, st) => { st.abort('thử khởi động lại'); }).catch(() => undefined);
    expect(await runInDurableObject(stub(o.name ?? ''), (_x: DonVi, st) => phienBan(st))).toBe(8);
  });

  it('qua Worker: lần gửi sau tìm đúng DO đang nạp dở; đơn vị chỉ chuyển khi nạp xong', async () => {
    const b = await donViLon();
    const ha = (o: DurableObjectStub<DonVi>, tran: number): Promise<void> => runInDurableObject(o, (x: DonVi) => { x.tranNapNgay = tran; });
    const goc = env.DON_VI;
    let tran = 1500;
    const e = {
      ...env,
      DON_VI: new Proxy(goc, {
        get: (t, k): unknown => {
          if (k !== 'get') return typeof Reflect.get(t, k) === 'function' ? (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t) : Reflect.get(t, k);
          return (id: DurableObjectId) => {
            const s = t.get(id);
            return new Proxy(s, {
              get: (u, m): unknown =>
                m === 'nhapSaoLuu'
                  ? async (l: ReadableStream<Uint8Array>, bam: string, dv: string, ten: string) => {
                      await ha(s, tran);
                      return s.nhapSaoLuu(l, bam, dv, ten);
                    }
                  : Reflect.get(u, m),
            });
          };
        },
      }),
    };
    const mot = () => khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), true);
    const doCua = async () => (await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(b.don_vi).first<{ do_ten: string }>())?.do_ten;
    const cu = await doCua();
    const l1 = await mot();
    expect(l1.dang_do).toBe(true);
    expect(await doCua()).toBe(cu);
    tran = 1e9;
    const l2 = await mot();
    expect(l2).toMatchObject({ do_ten: l1.do_ten, da_chuyen: true });
    expect(await doCua()).toBe(l1.do_ten);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM nap_do WHERE don_vi = ?').bind(b.don_vi).first('n')).toBe(0);
    // Dấu "đang dở" sót lại (xoá bị lỗi) trỏ tới DO đã xong: lần đầu bị từ chối và bỏ dấu, lần sau nạp vào DO mới.
    await env.DB.prepare('INSERT INTO nap_do (don_vi, bam, do_ten, luc) VALUES (?, ?, ?, 0)').bind(b.don_vi, b.bam, l1.do_ten).run();
    await expect(khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), false)).rejects.toMatchObject({ ma: 'du_lieu_sai' });
    const l3 = await khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), false);
    expect(l3.dang_do).toBeUndefined();
    expect(l3.do_ten).not.toBe(l1.do_ten);
  });
});
