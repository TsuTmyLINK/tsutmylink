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
    // Xong thì không còn dấu nạp dở, gửi lại cùng bản thì dùng luôn.
    expect(await runInDurableObject(o, (_x: DonVi, st) => st.storage.sql.exec("SELECT khoa FROM _meta WHERE khoa IN ('nap_han', 'nap_vi_tri')").toArray())).toEqual([]);
    expect(await nap(o, b, 1)).toEqual(kq);
  });

  it('ngày sau tệp tới một nửa hoặc máy chủ lỗi ⇒ giữ phần đã nạp, gửi lại thì nạp tiếp; nội dung sai ⇒ xoá, nhưng phần ghi hôm nay vẫn tính', async () => {
    const b = await donViLon();
    const o = stub(uuid7());
    const viTri = () => runInDurableObject(o, (_x: DonVi, st) => Number(st.storage.sql.exec("SELECT gia_tri FROM _meta WHERE khoa = 'nap_vi_tri'").toArray()[0]?.['gia_tri'] ?? 0));
    const { da_nap } = (await nap(o, b, 1500)) as NapDo;
    await sangNgay(o);
    expect(await nap(o, { ...b, gz: b.gz.slice(0, Math.floor(b.gz.length / 4)) }, 1500)).toMatch(/^NAP: /);
    expect(await viTri()).toBeGreaterThanOrEqual(da_nap);
    await runInDurableObject(o, (x: DonVi) => {
      (x as unknown as { chotNap?: () => void }).chotNap = () => {
        throw new Error('Exceeded allowed rows written');
      };
    });
    expect(await nap(o, b, 1e9)).toMatch(/^Exceeded/);
    expect(await viTri()).toBeGreaterThan(da_nap);
    await runInDurableObject(o, (x: DonVi) => {
      delete (x as unknown as { chotNap?: () => void }).chotNap;
    });
    // Mọi dòng đã nằm sẵn ⇒ chốt được dù hôm nay hết phần ghi.
    expect(await nap(o, b, 1)).toMatchObject({ bam_du_lieu: b.bam, chuoi_toan_ven: true });

    const o2 = stub(uuid7());
    expect(await nap(o2, b, 1500)).toMatchObject({ dang_do: true });
    const khac = await donViLon();
    expect(await nap(o2, { ...khac, don_vi: b.don_vi, bam: b.bam }, 1e9)).toMatch(/không thuộc đơn vị/);
    // Chỉ mấy bảng nhỏ đầu tệp (chưa đủ một khối) được nạp thêm.
    const lai = (await nap(o2, b, 1500)) as NapDo;
    expect(lai.dang_do).toBe(true);
    expect(lai.da_nap).toBeLessThan(100);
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
    // Nạp xong để xem trước rồi mới chuyển: cùng một nơi, không nạp lại; chuyển hỏng thì lần sau vẫn dùng bản đã nạp.
    const xem = await khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), false);
    expect(xem).toMatchObject({ do_ten: l1.do_ten, da_chuyen: false });
    tran = 1;
    const hong = new Proxy(env.DB, {
      get: (t, k): unknown =>
        k === 'prepare'
          ? (cau: string) => {
              if (cau.startsWith('UPDATE don_vi SET do_ten')) throw new Error('D1 hỏng');
              return t.prepare(cau);
            }
          : (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t),
    });
    await expect(khoiPhucDonVi({ ...e, DB: hong }, b.don_vi, b.bam, luong(b.gz), true)).rejects.toThrow('D1 hỏng');
    expect(await doCua()).toBe(cu);
    const l2 = await mot();
    expect(l2).toMatchObject({ do_ten: l1.do_ten, da_chuyen: true, so_lieu: { van_ban: 1200, chuoi_toan_ven: true } });
    expect(await doCua()).toBe(l1.do_ten);
    const con = () => env.DB.prepare('SELECT count(*) AS n FROM nap_do WHERE don_vi = ?').bind(b.don_vi).first('n');
    expect(await con()).toBe(0);
    // Lời gọi tới muộn của một lượt cũ không đè được lên đơn vị đang chạy.
    await expect(runInDurableObject(stub(l1.do_ten), (x: DonVi) => x.apAnNinh(x.anNinh(), 'muon'))).rejects.toThrow('đã có thay đổi');
    // Dấu sót lại trỏ tới DO đơn vị đang dùng ⇒ lần khôi phục sau nạp vào nơi mới.
    await env.DB.prepare('INSERT INTO nap_do (don_vi, bam, do_ten, luc) VALUES (?, ?, ?, 0)').bind(b.don_vi, b.bam, l1.do_ten).run();
    tran = 1e9;
    const l3 = await khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), false);
    expect(l3.do_ten).not.toBe(l1.do_ten);
    // Nơi nạp đã bị sửa ⇒ không dùng lại: từ chối lần này, lần sau nạp vào nơi mới.
    await runInDurableObject(stub(l3.do_ten), (_x: DonVi, st) => { st.storage.sql.exec("UPDATE bo_dem SET gia_tri = gia_tri + 1 WHERE ten = 'seq'"); });
    await expect(khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), false)).rejects.toMatchObject({ ma: 'du_lieu_sai' });
    expect((await khoiPhucDonVi(e, b.don_vi, b.bam, luong(b.gz), false)).do_ten).not.toBe(l3.do_ten);
  });
});
