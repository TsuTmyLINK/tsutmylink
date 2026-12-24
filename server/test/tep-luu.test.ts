// TT6 mốc A2: tải lên, tải xuống, xoá tệp qua HTTP với DO + R2 thật (bản cục bộ): quyền, trần, chống gửi trùng, mã hoá, khoá, dọn dẹp, khôi phục.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import type { Env } from '../src/env';
import { LoiKhoa, bocDek, docKek, moBocDek, taoDek } from '../src/khoa-du-lieu';
import { tongQuanDonVi } from '../src/quan-tri';
import { stubDonVi } from '../src/sao-luu';
import module from '../src/gen/kiem-tep.wasm';
import { BoKiemTep } from '../src/kiem-tep';
import { HAN, TAI_XUONG, type XuLyTep, hex, nhanTep, stubXuLyTep } from '../src/xu-ly-tep';
import { napBan, xuatBan } from './ban-thu';
import { type DonViGia, GOC, chay, docTho, goi, kichHoat, lenh, phienCua, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const MIB = 1024 * 1024;

function pdf(co: number, chu = ''): Uint8Array<ArrayBuffer> {
  const ma = new TextEncoder();
  const ra = new Uint8Array(co).fill(0x20);
  ra.set(ma.encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${chu}\ntrailer\n`));
  ra.set(ma.encode('\n%%EOF\n'), co - 7);
  return ra;
}

interface Gui {
  id?: string;
  ten?: string;
  than: Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>;
  sha256?: string;
  co?: string;
}

async function bam(b: Uint8Array<ArrayBuffer>): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', b));
}

async function taiLen(tb: string, vanBan: string, g: Gui, e: Env = env): Promise<Response> {
  const h: Record<string, string> = {
    authorization: `Bearer ${await phienCua(tb)}`,
    'cf-connecting-ip': uuid7(),
    'x-van-ban': vanBan,
    'x-ten-tep': encodeURIComponent(g.ten ?? 'báo cáo.pdf'),
    'x-sha256': g.sha256 ?? (g.than instanceof Uint8Array ? await bam(g.than) : ''),
    'content-length': g.co ?? (g.than instanceof Uint8Array ? String(g.than.length) : ''),
  };
  return chay(new Request(`${GOC}/v1/tep/${g.id ?? uuid7()}`, { method: 'PUT', headers: h, body: g.than }), e);
}

async function taiXuong(tb: string, id: string): Promise<Response> {
  return goi(`/v1/tep/${id}`, undefined, { khoa: await phienCua(tb) });
}

async function loiCua(r: Response): Promise<string> {
  return (await r.json<{ loi: string }>()).loi;
}

async function taoVb(dv: DonViGia, them: Record<string, unknown> = {}): Promise<string> {
  const id = uuid7();
  const [k] = await lenh(dv.tb.chu_tich, {
    loai: 'tao_van_ban',
    id,
    du_lieu: { chieu: 'den', trich_yeu: 'Báo cáo quý', bo_phan_chu_tri: dv.bp.a, nguoi_chu_tri: dv.tk.cong_chuc_a, ...them },
  });
  expect(k?.ket_qua).toBe('ap');
  return id;
}

async function stub(dv: DonViGia): Promise<DurableObjectStub<DonVi>> {
  const r = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>();
  return stubDonVi(env, r?.do_ten ?? '');
}

async function sql<T extends Record<string, SqlStorageValue>>(dv: DonViGia, cau: string, ...ts: SqlStorageValue[]): Promise<T[]> {
  return runInDurableObject(await stub(dv), (_o: DonVi, st) => st.storage.sql.exec<T>(cau, ...ts).toArray());
}

async function docR2(khoa: string): Promise<Uint8Array<ArrayBuffer>> {
  const v = await env.TEP.get(khoa);
  if (v === null) throw new Error('R2 không có đối tượng');
  return new Uint8Array(await v.arrayBuffer());
}

async function doiTuongR2(dv: DonViGia): Promise<string[]> {
  return (await env.TEP.list({ prefix: `${dv.don_vi}/` })).objects.map((o) => o.key);
}

describe('tải lên, tải xuống', () => {
  it('ảnh chụp mang đủ tệp đính kèm, kể cả văn bản ở hai đầu và giữa một khối đọc', async () => {
    const dv = await taoDonViGia();
    const vb: string[] = [];
    for (let i = 0; i < 5; i++) vb.push(await taoVb(dv));
    vb.sort();
    const co = new Map<string, string>();
    for (const v of [vb[0] ?? '', vb[2] ?? '', vb[4] ?? '']) {
      const id = uuid7();
      expect((await taiLen(dv.tb.cong_chuc_a, v, { id, than: pdf(2000) })).status).toBe(201);
      co.set(v, id);
    }
    const anh = await (await goi('/v1/anh-chup', undefined, { khoa: await phienCua(dv.tb.cong_chuc_a) })).json<{ ban_ghi: { id: string; kieu: string; du_lieu: { tep?: { id: string }[] } }[] }>();
    const thay = anh.ban_ghi.filter((b) => b.kieu === 'van_ban').map((b) => [b.id, (b.du_lieu.tep ?? []).map((t) => t.id)]);
    expect(thay).toEqual(vb.map((v) => [v, co.has(v) ? [co.get(v)] : []]));
  });

  it('công chức xử lý gửi tệp nhiều khối ⇒ người thấy văn bản tải về đúng từng byte; người ngoài phạm vi nhận 404', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const id = uuid7();
    const than = pdf(2 * MIB + 12_345, 'noi dung ro');
    const r = await taiLen(dv.tb.cong_chuc_a, vb, { id, than });
    expect(r.status).toBe(201);
    const kq = await r.json<{ ket_qua: string; ban_ghi: { version: number; tep: Record<string, unknown>[] } }>();
    expect(kq.ket_qua).toBe('ap');
    expect(kq.ban_ghi.version).toBe(2);
    expect(kq.ban_ghi.tep).toEqual([
      { id, ten: 'báo cáo.pdf', mime: 'application/pdf', co: than.length, sha256: await bam(than), nguoi_tai_len: dv.tk.cong_chuc_a, tai_len_luc: expect.any(Number) as number },
    ]);

    const t = await taiXuong(dv.tb.van_thu, id);
    expect(t.status).toBe(200);
    expect(t.headers.get('x-sha256')).toBe(await bam(than));
    expect(t.headers.get('content-type')).toBe('application/octet-stream');
    expect(t.headers.get('content-disposition')).toBe('attachment');
    expect(t.headers.get('cache-control')).toBe('no-store');
    expect(await bam(new Uint8Array(await t.arrayBuffer()))).toBe(await bam(than));

    const c = await taiXuong(dv.tb.pho_ct_b, id);
    expect([c.status, await loiCua(c)]).toEqual([404, 'khong_tim_thay']);

    // R2 chỉ có bản mã.
    const [khoa] = await doiTuongR2(dv);
    const ma = await docR2(khoa ?? '');
    expect(new TextDecoder().decode(ma.subarray(0, 4))).toBe('TMT1');
    expect(new TextDecoder('latin1').decode(ma)).not.toContain('noi dung ro');

    const nk = (await docTho(dv.don_vi, 'nhat-ky')).filter((d) => d['doi_tuong'] === `tep:${id}`).map((d) => `${String(d['hanh_dong'])}:${String(d['ket_qua'])}`);
    expect(nk).toEqual(['them_tep:ap', 'tai_tep:ap', 'tai_tep:tu_choi:khong_tim_thay']);
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('không đủ quyền: người chỉ được chia sẻ nhận 403, ngoài phạm vi 404, chưa đăng nhập 401', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv, { nguoi_chu_tri: dv.tk.truong_a });
    const than = pdf(500);
    expect((await taiLen(dv.tb.pho_ct_b, vb, { than })).status).toBe(404);
    const [k] = await lenh(dv.tb.chu_tich, { loai: 'chia_se', id: vb, base_version: 1, du_lieu: { chia_se: [dv.tk.cong_chuc_a] } });
    expect(k?.ket_qua).toBe('ap');
    const r = await taiLen(dv.tb.cong_chuc_a, vb, { than });
    expect([r.status, await loiCua(r)]).toEqual([403, 'khong_du_quyen']);
    expect((await goi(`/v1/tep/${uuid7()}`, undefined, { khoa: null })).status).toBe(401);
    expect(await doiTuongR2(dv)).toEqual([]);
  });

  it('tệp sai loại, macro, tên có dấu mật, sai băm, sai cỡ ⇒ từ chối, không để lại gì ở R2 hay bảng', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const tb = dv.tb.cong_chuc_a;
    const than = pdf(5000);
    const js = pdf(5000, '\n2 0 obj\n<< /S /JavaScript /JS (x) >>\nendobj');
    const ma = async (g: Gui): Promise<string> => loiCua(await taiLen(tb, vb, g));
    expect(await ma({ than, ten: 'a.exe' })).toBe('tep_bi_tu_choi');
    expect(await ma({ than, ten: 'a.docx' })).toBe('tep_bi_tu_choi');
    expect(await ma({ than: js })).toBe('tep_bi_tu_choi');
    expect(await ma({ than, ten: 'Tài liệu mật.pdf' })).toBe('nghi_van_ban_mat');
    expect(await ma({ than, sha256: 'a'.repeat(64) })).toBe('du_lieu_sai');
    expect(await ma({ than, co: '4999' })).toBe('du_lieu_sai');
    expect(await ma({ than, co: '5001' })).toBe('du_lieu_sai');
    expect(await ma({ than, co: String(30 * MIB + 1) })).toBe('qua_lon');
    for (const co of ['', '0', '-1', '1e3']) expect(await ma({ than, co })).toBe('du_lieu_sai');
    expect(await doiTuongR2(dv)).toEqual([]);
    expect(await sql(dv, 'SELECT * FROM tep_cho WHERE bo = 0 OR co > 0')).toEqual([]);
    expect(await sql(dv, 'SELECT * FROM tep')).toEqual([]);
  });

  it('gửi lại cùng tệp sau khi mất phản hồi ⇒ trung, không ghi thêm; cùng mã khác nội dung ⇒ từ chối, tệp cũ còn nguyên', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const id = uuid7();
    const than = pdf(3000);
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than })).status).toBe(201);
    const lai = await taiLen(dv.tb.cong_chuc_a, vb, { id, than });
    expect(lai.status).toBe(200);
    expect((await lai.json<{ ket_qua: string }>()).ket_qua).toBe('trung');
    expect(await loiCua(await taiLen(dv.tb.cong_chuc_a, vb, { id, than: pdf(3000, 'khac') }))).toBe('du_lieu_sai');
    expect(await loiCua(await taiLen(dv.tb.van_thu, vb, { id, than }))).toBe('du_lieu_sai');
    expect(await doiTuongR2(dv)).toHaveLength(1);
    expect(await bam(new Uint8Array(await (await taiXuong(dv.tb.chu_tich, id)).arrayBuffer()))).toBe(await bam(than));
  });

  it('mất quyền trong lúc đang gửi ⇒ không chốt, đối tượng R2 bị xoá', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const than = pdf(4000);
    let phan = 0;
    const cham = new ReadableStream<Uint8Array>({
      async pull(c) {
        if (phan++ === 0) {
          c.enqueue(than.slice(0, 2000));
          return;
        }
        const [k] = await lenh(dv.tb.chu_tich, { loai: 'giao_viec', id: vb, base_version: 1, du_lieu: { nguoi_chu_tri: dv.tk.truong_a } });
        expect(k?.ket_qua).toBe('ap');
        c.enqueue(than.slice(2000));
        c.close();
      },
    });
    const r = await taiLen(dv.tb.cong_chuc_a, vb, { than: cham, sha256: await bam(than), co: '4000' });
    expect(r.status).toBe(404);
    expect(await doiTuongR2(dv)).toEqual([]);
    expect(await sql(dv, 'SELECT * FROM tep_cho WHERE bo = 0 OR co > 0')).toEqual([]);
  });

  it('lần gửi mới của cùng thiết bị thay lần đang treo', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const than = pdf(4000);
    let daHuy = false;
    const treo = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(than.slice(0, 10));
      },
      cancel() {
        daHuy = true;
      },
    });
    const cu = taiLen(dv.tb.cong_chuc_a, vb, { than: treo, sha256: await bam(than), co: '4000' });
    await new Promise((x) => setTimeout(x, 300));
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { than })).status).toBe(201);
    expect(await loiCua(await cu)).toBe('qua_nhieu');
    expect(daHuy).toBe(true);
    const nk = (await docTho(dv.don_vi, 'nhat-ky')).filter((d) => d['hanh_dong'] === 'them_tep').map((d) => d['ket_qua']);
    expect(nk).toEqual(['tu_choi:thay_the', 'ap']);
    expect(await doiTuongR2(dv)).toHaveLength(1);
  });
});

describe('không ai chặn được người khác', () => {
  it('hai thiết bị của hai người gửi song song đều được; có người chờ thì tệp gửi chậm bị cắt sớm', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const r = await Promise.all([dv.tb.cong_chuc_a, dv.tb.van_thu, dv.tb.chu_tich].map((tb) => taiLen(tb, vb, { than: pdf(5000) })));
    expect(r.map((x) => x.status)).toEqual([201, 201, 201]);

    const cham = (): ReadableStream<Uint8Array> =>
      new ReadableStream({
        async pull(c) {
          await new Promise((x) => setTimeout(x, 20));
          c.enqueue(new Uint8Array(10));
        },
      });
    const han = { giua_mau: 1000, ca_tep: 1500, ca_tep_dong: 200, them_dong: 0, mien: 60_000, toc_do: 1 };
    const do_ = async (cho: boolean): Promise<number> => {
      const dau = Date.now();
      expect(await nhanTep(new BoKiemTep(module), 'a.pdf', 1_000_000, cham(), han, undefined, () => cho)).toMatchObject({ ok: false, ma: 'qua_nhieu' });
      return Date.now() - dau;
    };
    expect(await do_(true)).toBeLessThan(1000);
    expect(await do_(false)).toBeGreaterThan(1400);
    // Người chờ tới muộn: tệp đang nhận còn `them_dong` tính từ lúc đó, không bị cắt ngay.
    const dau = Date.now();
    await nhanTep(new BoKiemTep(module), 'a.pdf', 1_000_000, cham(), { ...han, ca_tep: 5000, them_dong: 400 }, undefined, () => Date.now() - dau > 500);
    expect(Date.now() - dau).toBeGreaterThan(850);
    expect(Date.now() - dau).toBeLessThan(2500);
  });

  it('mỗi tài khoản tối đa 3 luồng tải xuống đang mở; đọc xong, huỷ, hay ngừng đọc quá hạn đều trả chỗ', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const id = uuid7();
    const than = pdf(3 * MIB);
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than })).status).toBe(201);
    const mo = await Promise.all([1, 2, 3].map(() => taiXuong(dv.tb.van_thu, id)));
    expect(mo.map((x) => x.status)).toEqual([200, 200, 200]);
    const bon = await taiXuong(dv.tb.van_thu, id);
    expect([bon.status, await loiCua(bon)]).toEqual([429, 'qua_nhieu']);
    expect((await taiXuong(dv.tb.chu_tich, id)).status).toBe(200);
    expect(await bam(new Uint8Array(await (mo[0] ?? new Response()).arrayBuffer()))).toBe(await bam(than));
    const lai = await taiXuong(dv.tb.van_thu, id);
    expect(lai.status).toBe(200);

    // Ngừng đọc quá hạn: luồng hỏng, không kết thúc êm, chỗ được trả.
    const goc = TAI_XUONG.ngung_doc;
    TAI_XUONG.ngung_doc = 100;
    try {
      const t = await runInDurableObject(stubXuLyTep(env, dv.don_vi), async (o: XuLyTep) => {
        const d = (await sql<{ khoa_r2: string; sha256: string; co: number }>(dv, 'SELECT khoa_r2, sha256, co FROM tep WHERE id = ?', id))[0];
        const [k] = await sql<{ kek: number; boc: string }>(dv, 'SELECT kek, boc FROM khoa_du_lieu');
        if (d === undefined || k === undefined) throw new Error('thiếu dòng');
        const y = { ...d, id, don_vi: dv.don_vi, tai_khoan: 'ngung-doc', boc: k };
        const l = await o.docTep(y);
        if (typeof l === 'string') return l;
        await new Promise((x) => setTimeout(x, 300));
        const hong = await new Response(l).arrayBuffer().then(() => 'het', () => 'hong');
        const m = await o.docTep(y);
        if (typeof m !== 'string') await m.cancel();
        return `${hong}:${typeof m}`;
      });
      expect(t).toBe('hong:object');
    } finally {
      TAI_XUONG.ngung_doc = goc;
    }
  });

  it('huỷ giữa chừng trả chỗ tải xuống; R2 không trả lời ⇒ 429 và trả chỗ', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const id = uuid7();
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than: pdf(3 * MIB) })).status).toBe(201);
    const [d] = await sql<{ khoa_r2: string; sha256: string; co: number }>(dv, 'SELECT khoa_r2, sha256, co FROM tep WHERE id = ?', id);
    const [boc] = await sql<{ kek: number; boc: string }>(dv, 'SELECT kek, boc FROM khoa_du_lieu');
    if (d === undefined || boc === undefined) throw new Error('thiếu dòng');
    const goc = TAI_XUONG.mo;
    try {
      await runInDurableObject(stubXuLyTep(env, dv.don_vi), async (o: XuLyTep) => {
        const v = o as unknown as { env: Env; dangTai: Map<string, number> };
        const y = { ...d, id, don_vi: dv.don_vi, tai_khoan: 'huy', boc };
        const l = await o.docTep(y);
        if (typeof l === 'string') throw new Error(l);
        expect(v.dangTai.get('huy')).toBe(1);
        const doc = l.getReader();
        await doc.read();
        await doc.cancel();
        expect(v.dangTai.has('huy')).toBe(false);

        const e = v.env;
        TAI_XUONG.mo = 50;
        v.env = { ...e, TEP: { get: () => new Promise(() => undefined) } as unknown as R2Bucket };
        try {
          expect(await o.docTep(y)).toBe('qua_nhieu');
        } finally {
          v.env = e;
        }
        expect(v.dangTai.has('huy')).toBe(false);
      });
    } finally {
      TAI_XUONG.mo = goc;
    }
  });

  it('hai thiết bị của CÙNG tài khoản gửi song song không huỷ nhau', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const hai = (await kichHoat(dv.don_vi, dv.tk.cong_chuc_a)).id;
    const than = pdf(5000);
    let gui: ReadableStreamDefaultController<Uint8Array> | undefined;
    const doDang = new ReadableStream<Uint8Array>({
      start(c) {
        gui = c;
        c.enqueue(than.slice(0, 100));
      },
    });
    const mot = taiLen(dv.tb.cong_chuc_a, vb, { than: doDang, sha256: await bam(than), co: '5000' });
    await new Promise((x) => setTimeout(x, 300));
    // Thiết bị thứ hai vào hàng trong lúc thiết bị thứ nhất còn đang gửi dở.
    const nhi = taiLen(hai, vb, { than });
    await new Promise((x) => setTimeout(x, 300));
    gui?.enqueue(than.slice(100));
    gui?.close();
    expect([(await mot).status, (await nhi).status]).toEqual([201, 201]);
  });

  it('có người chờ thật trong hàng ⇒ tệp đang gửi chậm bị cắt, người chờ gửi được', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const goc = { ...HAN };
    Object.assign(HAN, { ca_tep_dong: 300, them_dong: 300 });
    try {
      const cham = new ReadableStream<Uint8Array>({
        async pull(c) {
          await new Promise((x) => setTimeout(x, 50));
          c.enqueue(new Uint8Array(10));
        },
      });
      let xong = false;
      const cu = taiLen(dv.tb.cong_chuc_a, vb, { than: cham, sha256: 'a'.repeat(64), co: '1000000' }).finally(() => {
        xong = true;
      });
      await new Promise((x) => setTimeout(x, 800));
      expect(xong).toBe(false); // chưa ai chờ ⇒ chưa bị cắt dù quá 300 ms
      const luc = Date.now();
      expect((await taiLen(dv.tb.van_thu, vb, { than: pdf(1000) })).status).toBe(201);
      expect(Date.now() - luc).toBeLessThan(5000); // không phải chờ tới hạn tốc độ tối thiểu (15 giây)
      expect(await loiCua(await cu)).toBe('qua_nhieu');
    } finally {
      Object.assign(HAN, goc);
    }
  });

  it('ghi R2 treo ⇒ lần gửi hỏng sau hạn, hàng không kẹt, dòng giữ chỗ còn lại để dọn đối tượng ghi muộn', { timeout: 20_000 }, async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const xl = stubXuLyTep(env, dv.don_vi);
    const goc = HAN.ghi_r2;
    HAN.ghi_r2 = 200;
    let e: Env | undefined;
    await runInDurableObject(xl, (o: XuLyTep) => {
      const v = o as unknown as { env: Env };
      e = v.env;
      v.env = { ...v.env, TEP: { put: () => new Promise(() => undefined) } as unknown as R2Bucket };
    });
    try {
      expect((await taiLen(dv.tb.cong_chuc_a, vb, { than: pdf(3000) })).status).toBe(500);
    } finally {
      HAN.ghi_r2 = goc;
      await runInDurableObject(xl, (o: XuLyTep) => {
        (o as unknown as { env: Env | undefined }).env = e;
      });
    }
    const [cho] = await sql<{ khoa_r2: string; bo: number; co: number }>(dv, 'SELECT khoa_r2, bo, co FROM tep_cho');
    expect(cho).toMatchObject({ bo: 1, co: 0 });
    await env.TEP.put(cho?.khoa_r2 ?? '', 'ghi muộn');
    expect((await taiLen(dv.tb.van_thu, vb, { than: pdf(1000) })).status).toBe(201);
    await runInDurableObject(await stub(dv), (o: DonVi) => o.baoTri(Date.now() + 2 * 3_600_000));
    expect(await env.TEP.head(cho?.khoa_r2 ?? '')).toBeNull();
    expect(await doiTuongR2(dv)).toHaveLength(1);
  });

  it('nhiều lần gửi của một thiết bị đan nhau khi R2 chậm ⇒ một chỗ sống, tệp đã chốt không bao giờ mất đối tượng', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const tb = dv.tb.cong_chuc_a;
    await sql(dv, "INSERT INTO tep_cho (khoa_r2, id, tai_khoan, thiet_bi, van_ban, co, sha256, luc) VALUES ('do', 'x', 'x', ?, 'x', 1, 'x', ?)", tb, Date.now());
    await runInDurableObject(await stub(dv), async (o: DonVi) => {
      const v = o as unknown as { env: Env };
      const e = v.env;
      const cham = {
        delete: async (k: string | string[]) => {
          await new Promise((x) => setTimeout(x, 100));
          await e.TEP.delete(k);
        },
      } as unknown as R2Bucket;
      v.env = { ...e, TEP: cham };
      try {
        const giu = async (): Promise<string> => {
          const k = await o.giuChoTep(tb, { id: uuid7(), van_ban: vb, ten: 'a.pdf', co: 10, sha256: 'a'.repeat(64) });
          if (!k.ok || k.trung) throw new Error('giữ chỗ hỏng');
          await e.TEP.put(k.khoa_r2, 'x');
          return k.khoa_r2;
        };
        const chot = (k: string) => o.chotTep(tb, k, { ten: 'a.pdf', mime: 'application/pdf' });
        const hai = await Promise.all([giu(), giu()]);
        const ba = giu();
        await new Promise((x) => setTimeout(x, 30));
        const giua = hai.map((k) => chot(k).ok);
        const cuoi = await ba;
        // Chỗ mới nhất chốt được; các chỗ cũ thì không.
        expect(giua).toEqual([false, false]);
        expect(chot(cuoi).ok).toBe(true);
        await giu();
      } finally {
        v.env = e;
      }
    });
    const con = await sql<{ khoa_r2: string }>(dv, 'SELECT khoa_r2 FROM tep WHERE da_xoa = 0');
    expect(con).toHaveLength(1);
    for (const c of con) expect(await env.TEP.head(c.khoa_r2)).not.toBeNull();
    expect(await sql(dv, 'SELECT 1 FROM tep_cho WHERE bo = 0')).toHaveLength(1);
  });

  it('thiết bị bị thu hồi trong lúc chờ khoá dữ liệu ⇒ không giữ được chỗ, không nhận lại bản ghi, không mở được tệp', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const tb = dv.tb.cong_chuc_a;
    const id = uuid7();
    const than = pdf(1000);
    expect((await taiLen(tb, vb, { id, than })).status).toBe(201);
    const t = { id, van_ban: vb, ten: 'báo cáo.pdf', co: than.length, sha256: await bam(than) };
    await runInDurableObject(await stub(dv), async (o: DonVi, st) => {
      const v = o as unknown as { layBocDek: (d: string) => Promise<unknown> };
      const goc = v.layBocDek.bind(o);
      const thuHoi = (bat: boolean) => st.storage.sql.exec('UPDATE thiet_bi SET trang_thai = ? WHERE id = ?', bat ? 'thu_hoi' : 'hoat_dong', tb);
      v.layBocDek = async (d) => {
        const k = await goc(d);
        thuHoi(true);
        return k;
      };
      expect(await o.giuChoTep(tb, t)).toEqual({ ok: false, ma: 'thu_hoi' });
      thuHoi(false);
      expect(await o.moTep(tb, id)).toEqual({ ok: false, ma: 'thu_hoi' });
      thuHoi(false);
      v.layBocDek = goc;
      expect(await o.giuChoTep(tb, t)).toMatchObject({ ok: true, trung: true });
    });
  });

  it('lần gửi mới thay chỗ bỏ dở đúng lúc bảo trì đang chờ R2 ⇒ chỉ một dòng kiểm toán', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const tb = dv.tb.cong_chuc_a;
    await sql(dv, "INSERT INTO tep_cho (khoa_r2, id, tai_khoan, thiet_bi, van_ban, co, sha256, luc) VALUES ('do', 'bo-do', 'x', ?, 'x', 1, 'x', 1)", tb);
    await runInDurableObject(await stub(dv), async (o: DonVi) => {
      const v = o as unknown as { env: Env };
      const e = v.env;
      const cham = { delete: () => new Promise((x) => setTimeout(x, 200)) } as unknown as R2Bucket;
      v.env = { ...e, TEP: cham };
      try {
        const don = o.baoTri(Date.now());
        await new Promise((x) => setTimeout(x, 100));
        expect(await o.giuChoTep(tb, { id: uuid7(), van_ban: vb, ten: 'a.pdf', co: 10, sha256: 'a'.repeat(64) })).toMatchObject({ ok: true });
        await don;
        await new Promise((x) => setTimeout(x, 250));
      } finally {
        v.env = e;
      }
    });
    expect((await docTho(dv.don_vi, 'nhat-ky')).filter((d) => d['doi_tuong'] === 'tep:bo-do').map((d) => d['ket_qua'])).toEqual(['tu_choi:thay_the']);
  });

  it('R2 lỗi lúc dọn ⇒ neo kiểm toán của ngày vẫn được ghi', async () => {
    const dv = await taoDonViGia();
    await sql(dv, "INSERT INTO tep_cho (khoa_r2, id, tai_khoan, thiet_bi, van_ban, co, sha256, luc) VALUES ('k', 'x', 'x', 'x', 'x', 1, 'x', 1)");
    await runInDurableObject(await stub(dv), async (o: DonVi) => {
      const v = o as unknown as { env: Env };
      const goc = v.env;
      const hong = { delete: () => Promise.reject(new Error('r2')) } as unknown as R2Bucket;
      v.env = { DB: goc.DB, TEP: hong } as Env;
      await o.baoTri(Date.now());
      v.env = goc;
    });
    const n = await env.DB.prepare('SELECT count(*) AS n FROM neo_kiem_toan WHERE don_vi = ?').bind(dv.don_vi).first<{ n: number }>();
    expect(n?.n).toBe(1);
  });
});

describe('đồng bộ, xoá, trần', () => {
  it('thêm tệp ⇒ thiết bị khác kéo được văn bản kèm tệp; xoá ⇒ tệp mất khỏi văn bản và không tải được nữa', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const { seq } = await trangThai(dv.don_vi);
    const id = uuid7();
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than: pdf(900) })).status).toBe(201);
    const keo = async (tb: string, tu: number): Promise<{ kieu: string; du_lieu?: { tep: { id: string }[] } }[]> =>
      (await (await goi(`/v1/thay-doi?tu=${String(tu)}`, undefined, { khoa: await phienCua(tb) })).json<{ thay_doi: { kieu: string; du_lieu?: { tep: { id: string }[] } }[] }>()).thay_doi;
    const td = await keo(dv.tb.van_thu, seq);
    expect(td.map((x) => [x.kieu, x.du_lieu?.tep.map((t) => t.id)])).toEqual([['van_ban', [id]]]);
    expect(await keo(dv.tb.pho_ct_b, seq)).toEqual([]);

    // Sửa trường khác với base_version trước khi có tệp ⇒ trộn được.
    const [sua] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: vb, base_version: 1, du_lieu: { so_ky_hieu: '12/BC' } });
    expect(sua?.ket_qua).toBe('ap');

    // Trưởng bộ phận không phải người tải lên ⇒ không xoá được; người tải lên trong 24 giờ thì được.
    expect((await lenh(dv.tb.truong_a, { loai: 'xoa_tep', id }))[0]?.ma_loi).toBe('khong_du_quyen');
    expect((await lenh(dv.tb.pho_ct_b, { loai: 'xoa_tep', id }))[0]?.ma_loi).toBe('khong_tim_thay');
    expect((await lenh(dv.tb.cong_chuc_a, { loai: 'xoa_tep', id, du_lieu: { la: 1 } }))[0]?.ma_loi).toBe('du_lieu_sai');
    const khoa = uuid7();
    const [xoa] = await lenh(dv.tb.cong_chuc_a, { khoa, loai: 'xoa_tep', id });
    expect(xoa).toMatchObject({ ket_qua: 'ap', ban_ghi: { id: vb, tep: [] } });
    const [lai] = await lenh(dv.tb.cong_chuc_a, { khoa, loai: 'xoa_tep', id });
    expect(lai).toMatchObject({ ket_qua: 'trung', ban_ghi: { id: vb, tep: [] } });
    expect((await lenh(dv.tb.cong_chuc_a, { loai: 'xoa_tep', id }))[0]?.ma_loi).toBe('khong_tim_thay');
    expect((await taiXuong(dv.tb.cong_chuc_a, id)).status).toBe(404);
    // Lệnh không được dùng để THÊM tệp.
    expect((await lenh(dv.tb.van_thu, { loai: 'them_tep', id: uuid7() }))[0]?.ma_loi).toBe('lenh_la');
  });

  it('trần 20 tệp và 100 MiB mỗi văn bản, 5 GiB mỗi đơn vị (tệp đã xoá còn ở R2 vẫn tính)', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const chen = async (n: number, co: number, vanBan: string, daXoa = 0): Promise<void> => {
      await runInDurableObject(await stub(dv), (_o: DonVi, st) => {
        for (let i = 0; i < n; i++)
          st.storage.sql.exec("INSERT INTO tep (id, van_ban, ten, mime, co, sha256, nguoi_tai_len, tai_len_luc, da_xoa, version, seq, khoa_r2) VALUES (?, ?, 'x', 'x', ?, 'x', 'x', 0, ?, 1, 1, ?)", uuid7(), vanBan, co, daXoa, uuid7());
      });
    };
    const gui = async (): Promise<string> => {
      const r = await taiLen(dv.tb.cong_chuc_a, vb, { than: pdf(1000) });
      return r.status === 201 ? 'ap' : loiCua(r);
    };
    await chen(19, 10, vb);
    expect(await gui()).toBe('ap');
    expect(await gui()).toBe('vuot_tran_tep');
    await sql(dv, 'DELETE FROM tep');
    await chen(1, 100 * MIB - 999, vb);
    expect(await gui()).toBe('vuot_tran_tep');
    await sql(dv, 'DELETE FROM tep');
    await chen(1, 5 * 1024 * MIB - 999, uuid7(), 1);
    expect(await gui()).toBe('vuot_tran_tep');
    await chen(2, 10, vb);
    // Trang quản trị thấy đúng phần tính vào trần (gồm tệp đã xoá chưa dọn); số tệp chỉ đếm tệp đang dùng.
    expect((await tongQuanDonVi(env, { loai: 'he_thong', id: 'chu' }, dv.don_vi)).tep).toEqual({ so: 2, co: 5 * 1024 * MIB - 999 + 20, tran: 5 * 1024 * MIB });
    await sql(dv, 'UPDATE tep SET khoa_r2 = NULL');
    expect((await tongQuanDonVi(env, { loai: 'he_thong', id: 'chu' }, dv.don_vi)).tep.co).toBe(0);
    expect(await gui()).toBe('ap');
    // Một người gửi - xoá lặp lại chỉ tự khoá mình, không khoá cả đơn vị.
    await chen(1, 501 * MIB, uuid7(), 1);
    await sql(dv, 'UPDATE tep SET nguoi_tai_len = ?1, nguoi_xoa = ?2 WHERE da_xoa = 1 AND khoa_r2 IS NOT NULL', dv.tk.cong_chuc_a, dv.tk.van_thu);
    expect(await gui()).toBe('ap');
    await sql(dv, 'UPDATE tep SET nguoi_xoa = nguoi_tai_len WHERE da_xoa = 1');
    expect(await gui()).toBe('vuot_tran_tep');
    expect((await taiLen(dv.tb.van_thu, vb, { than: pdf(1000) })).status).toBe(201);
  });
});

describe('khoá dữ liệu', () => {
  const b64 = (n: number): string => btoa(String.fromCharCode(...new Uint8Array(32).fill(n)));

  it('KEK sai khuôn ⇒ lỗi không chứa giá trị; bọc/mở đúng, sai đơn vị hoặc sai KEK ⇒ không mở được', async () => {
    for (const s of [undefined, '', 'abc', `0:${b64(1)}`, `1:${b64(1)},1:${b64(2)}`, `1:${btoa('ngan')}`]) expect(() => docKek(s)).toThrow(LoiKhoa);
    expect(() => docKek(`1:${b64(1)}x`)).toThrow(/^kek_sai_khuon$/);
    const ds = docKek(`2:${b64(2)},1:${b64(1)}`);
    const dek = crypto.getRandomValues(new Uint8Array(32));
    const b = await bocDek(ds[0], 'dv', dek);
    expect(b.kek).toBe(2);
    expect(await moBocDek(ds, 'dv', b)).toEqual(dek);
    await expect(moBocDek(ds, 'dv2', b)).rejects.toThrow('boc_sai');
    await expect(moBocDek(ds, 'dv', { ...b, kek: 1 })).rejects.toThrow('boc_sai');
    await expect(moBocDek(docKek(`1:${b64(1)}`), 'dv', b)).rejects.toThrow('khong_co_kek');
    expect((await taoDek(ds[0], 'dv')).boc).not.toBe((await taoDek(ds[0], 'dv')).boc);
  });

  it('xoay KEK: bọc lại DEK, tệp cũ vẫn đọc được; bỏ KEK cũ quá sớm hay thiếu KEK ⇒ tam_ngung, không mất gì', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const id = uuid7();
    const than = pdf(2000);
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than })).status).toBe(201);
    const goc = env.KEK_TEP ?? '';
    const datKek = async (k: string | undefined): Promise<void> => {
      for (const s of [await stub(dv), stubXuLyTep(env, dv.don_vi)])
        await runInDurableObject(s as DurableObjectStub, (o) => {
          const e = (o as unknown as { env: Env }).env;
          (o as unknown as { env: Env }).env = Object.assign(Object.create(Object.getPrototypeOf(e) as object) as Env, e, { KEK_TEP: k });
        });
    };
    try {
      await datKek(`7:${b64(7)}`);
      const r = await taiXuong(dv.tb.cong_chuc_a, id);
      expect([r.status, await loiCua(r)]).toEqual([503, 'tam_ngung']);
      await datKek(`1:${b64(9)}`);
      const saiGiaTri = await taiXuong(dv.tb.cong_chuc_a, id);
      expect([saiGiaTri.status, await loiCua(saiGiaTri)]).toEqual([503, 'tam_ngung']);
      expect(await loiCua(await taiLen(dv.tb.cong_chuc_a, vb, { than }))).toBe('tam_ngung');
      await datKek(undefined);
      expect(await loiCua(await taiLen(dv.tb.cong_chuc_a, vb, { than }))).toBe('tam_ngung');
      await datKek(`7:${b64(7)},${goc}`);
      expect((await taiXuong(dv.tb.cong_chuc_a, id)).status).toBe(200);
      expect(await sql(dv, 'SELECT kek FROM khoa_du_lieu')).toEqual([{ kek: 7 }]);
      await datKek(`7:${b64(7)}`);
      const sau = await taiXuong(dv.tb.cong_chuc_a, id);
      expect(await bam(new Uint8Array(await sau.arrayBuffer()))).toBe(await bam(than));
    } finally {
      await datKek(goc);
    }
  });

  it('bản mã ở R2 bị sửa hoặc bị tráo ⇒ không trả byte nào sai', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const [x, y] = [uuid7(), uuid7()];
    for (const id of [x, y]) expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than: pdf(2000, id) })).status).toBe(201);
    const khoa = await doiTuongR2(dv);
    const kx = khoa.find((k) => k.includes(x)) ?? '';
    const ky = khoa.find((k) => k.includes(y)) ?? '';
    await env.TEP.put(kx, await docR2(ky));
    expect((await taiXuong(dv.tb.cong_chuc_a, x)).status).toBe(500);
    const b = await docR2(ky);
    b[100] = (b[100] ?? 0) ^ 1;
    await env.TEP.put(ky, b);
    expect((await taiXuong(dv.tb.cong_chuc_a, y)).status).toBe(500);
    await env.TEP.delete(ky);
    expect((await taiXuong(dv.tb.cong_chuc_a, y)).status).toBe(404);
  });
});

describe('dọn dẹp, sao lưu', () => {
  it('chỗ giữ bỏ dở và tệp xoá quá 30 ngày được dọn khỏi R2; chưa tới hạn thì giữ; DO không còn định tuyến không xoá gì', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const [giu, xoaCu, xoaMoi] = [uuid7(), uuid7(), uuid7()];
    for (const id of [giu, xoaCu, xoaMoi]) expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than: pdf(800, id) })).status).toBe(201);
    for (const id of [xoaCu, xoaMoi]) expect((await lenh(dv.tb.cong_chuc_a, { loai: 'xoa_tep', id }))[0]?.ket_qua).toBe('ap');
    const bay = Date.now();
    await sql(dv, 'UPDATE tep SET xoa_luc = ? WHERE id = ?', bay - 31 * 24 * 3600 * 1000, xoaCu);
    const doDang = `${dv.don_vi}/${uuid7()}/${uuid7()}`;
    await env.TEP.put(doDang, 'x');
    await sql(dv, "INSERT INTO tep_cho (khoa_r2, id, tai_khoan, thiet_bi, van_ban, co, sha256, luc) VALUES (?, 'x', 'x', 'x', 'x', 1, 'x', ?)", doDang, bay - 2 * 3600 * 1000);

    const don = async (): Promise<number> => runInDurableObject(await stub(dv), (o: DonVi) => o.donTep(bay));
    const s = await stub(dv);
    await env.DB.prepare('UPDATE don_vi SET do_ten = do_ten || ? WHERE id = ?').bind('-moi', dv.don_vi).run();
    expect(await runInDurableObject(s, (o: DonVi) => o.donTep(bay))).toBe(0);
    expect(await doiTuongR2(dv)).toHaveLength(4);
    await env.DB.prepare("UPDATE don_vi SET do_ten = replace(do_ten, '-moi', '') WHERE id = ?").bind(dv.don_vi).run();

    expect(await don()).toBe(2);
    const con = await doiTuongR2(dv);
    expect(con).toHaveLength(2);
    expect(con.some((k) => k.includes(giu)) && con.some((k) => k.includes(xoaMoi))).toBe(true);
    expect(await don()).toBe(0);
    expect((await docTho(dv.don_vi, 'nhat-ky')).some((d) => d['doi_tuong'] === 'tep:x' && d['ket_qua'] === 'tu_choi:bo_do')).toBe(true);
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
    expect((await taiXuong(dv.tb.van_thu, giu)).status).toBe(200);
  });

  it('khôi phục bản sao lưu vào DO mới ⇒ tệp vẫn tải được (DEK đã bọc nằm trong bản sao lưu, DEK trần thì không)', async () => {
    const dv = await taoDonViGia();
    const vb = await taoVb(dv);
    const id = uuid7();
    const than = pdf(1500);
    expect((await taiLen(dv.tb.cong_chuc_a, vb, { id, than })).status).toBe(201);
    const ban = await xuatBan(await stub(dv));
    expect(ban.bang['khoa_du_lieu']?.dong).toHaveLength(1);
    expect(ban.bang['tep_cho']).toBeUndefined();
    const moi = `kp-${uuid7()}`;
    expect(await napBan(stubDonVi(env, moi), ban, moi)).toBe('dat');
    await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(moi, dv.don_vi).run();
    const r = await taiXuong(dv.tb.van_thu, id);
    expect(r.status).toBe(200);
    expect(await bam(new Uint8Array(await r.arrayBuffer()))).toBe(await bam(than));
  });
});
