// TT6: bộ kiểm tệp WASM, mã hoá theo khối, đường ống trong Durable Object XuLyTep.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import module from '../src/gen/kiem-tep.wasm';
import { BoKiemTep, TRAN_TEP, type Xuat } from '../src/kiem-tep';
import { KHOI, type NhanTep, coBanMa, giaiMaTep, maHoaTep } from '../src/ma-hoa-tep';
import { TRAN_CHO, type XuLyTep, hex, nhanTep, nhapDek } from '../src/xu-ly-tep';
import { GOC, KHOA_THU, chay, uuid7 } from './tien-ich';

const PDF = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n';

// PDF hợp khuôn, đệm chú thích cho đủ cỡ.
function pdf(co: number): Uint8Array<ArrayBuffer> {
  const dau = new TextEncoder().encode(PDF);
  const ra = new Uint8Array(co).fill(0x20);
  ra.set(dau);
  ra.set(new TextEncoder().encode('\n%%EOF\n'), co - 7);
  return ra;
}

function luong(b: Uint8Array, manh: number): ReadableStream<Uint8Array> {
  let o = 0;
  return new ReadableStream({
    pull(c) {
      if (o >= b.length) {
        c.close();
        return;
      }
      c.enqueue(b.slice(o, o + manh));
      o += manh;
    },
  });
}

async function gop(g: AsyncIterable<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const ds: Uint8Array[] = [];
  for await (const k of g) ds.push(k);
  const ra = new Uint8Array(ds.reduce((t, k) => t + k.length, 0));
  let o = 0;
  for (const k of ds) {
    ra.set(k, o);
    o += k.length;
  }
  return ra;
}

describe('bộ kiểm tệp (WASM)', () => {
  const kiem = (ten: string, b: Uint8Array): ReturnType<BoKiemTep['kiem']> => {
    const bo = new BoKiemTep(module);
    expect(bo.batDau(ten, b.length)).toBeNull();
    bo.noiDung().set(b);
    return bo.kiem();
  };

  it('nhận PDF, làm sạch tên', () => {
    expect(kiem('C:\\hồ sơ\\Tờ  trình.PDF', pdf(200))).toEqual({ ok: true, ten: 'Tờ trình.PDF', mime: 'application/pdf' });
  });

  it('từ chối: sai loại, nội dung chạy được, tên mật, tên hỏng, rỗng', () => {
    expect(kiem('a.exe', pdf(200))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(kiem('a.png', pdf(200))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(kiem('a.pdf', new TextEncoder().encode(PDF.replace('/Catalog', '/Catalog /JavaScript 1')))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(kiem('Văn bản mật.pdf', pdf(200))).toMatchObject({ ok: false, ma: 'nghi_van_ban_mat' });
    expect(kiem('con.pdf', pdf(200))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(kiem('a.pdf', new Uint8Array(0))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
  });

  it('vượt trần ⇒ không cấp bộ nhớ', () => {
    const bo = new BoKiemTep(module);
    expect(bo.batDau('a.pdf', TRAN_TEP + 1)).toMatchObject({ ma: 'qua_lon' });
    expect(bo.batDau(`${'a'.repeat(5000)}.pdf`, 10)).toMatchObject({ ma: 'tep_bi_tu_choi' });
  });

  it('xoá bản rõ sau khi dùng', () => {
    const bo = new BoKiemTep(module);
    bo.batDau('a.pdf', 200);
    const khung = bo.noiDung();
    khung.set(pdf(200));
    bo.xoa();
    expect(khung.every((x) => x === 0)).toBe(true);
  });
});

describe('bộ kiểm tệp: Office, ảnh, dùng lại, bộ nhớ, hoảng', () => {
  // ZIP lưu không nén, dựng tay (cục bộ + thư mục trung tâm + EOCD); CRC không kiểm vì bộ kiểm không giải nén.
  const zip = (ten: string[], ghiChu = 0): Uint8Array<ArrayBuffer> => {
    const b: number[] = [];
    const n16 = (x: number): number[] => [x & 255, (x >> 8) & 255];
    const n32 = (x: number): number[] => [...n16(x & 0xffff), ...n16(x >>> 16)];
    const tt: number[] = [];
    for (const t of ten) {
      const chu = [...new TextEncoder().encode(t)];
      const chung = [...n16(20), ...n16(0), ...n16(0), ...n16(0), ...n16(0x21), ...n32(0), ...n32(0), ...n32(0), ...n16(chu.length), ...n16(0)];
      tt.push(...n32(0x02014b50), ...n16(20), ...chung, ...n16(ghiChu), ...n16(0), ...n16(0), ...n32(0), ...n32(b.length), ...chu);
      for (let i = 0; i < ghiChu; i++) tt.push(0x20);
      b.push(...n32(0x04034b50), ...chung, ...chu);
    }
    const dau = b.length;
    for (const x of tt) b.push(x); // không trải mảng: thư mục lớn làm tràn ngăn xếp
    b.push(...n32(0x06054b50), ...n16(0), ...n16(0), ...n16(ten.length), ...n16(ten.length), ...n32(tt.length), ...n32(dau), ...n16(0));
    return new Uint8Array(b);
  };
  const DOCX = zip(['[Content_Types].xml', 'word/document.xml']);
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0]);
  const dua = (bo: BoKiemTep, ten: string, b: Uint8Array): ReturnType<BoKiemTep['kiem']> => {
    expect(bo.batDau(ten, b.length)).toBeNull();
    bo.noiDung().set(b);
    return bo.kiem();
  };

  it('nhiều tệp liên tiếp trên cùng một bộ kiểm: docx, xlsx, png đạt; macro, sai loại bị từ chối', () => {
    const bo = new BoKiemTep(module);
    expect(dua(bo, 'a.docx', DOCX)).toMatchObject({ ok: true, ten: 'a.docx' });
    expect(dua(bo, 'b.xlsx', zip(['[Content_Types].xml', 'xl/workbook.xml']))).toMatchObject({ ok: true });
    expect(dua(bo, 'c.png', PNG)).toMatchObject({ ok: true, mime: 'image/png' });
    expect(dua(bo, 'd.docx', zip(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin']))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(dua(bo, 'e.xlsx', DOCX)).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(dua(bo, 'g.doc', PNG)).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
    expect(dua(bo, 'h.docx', DOCX)).toMatchObject({ ok: true });
  });

  it('thư mục ZIP phình bằng ghi chú ⇒ từ chối, bộ kiểm không hoảng', () => {
    const bo = new BoKiemTep(module);
    const lon = zip(['[Content_Types].xml', 'word/document.xml', ...Array.from({ length: 58 }, (_, i) => `word/m${String(i)}.xml`)], 60_000);
    expect(dua(bo, 'a.docx', lon)).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi', chi_tiet: expect.stringContaining('Loại tệp') as string });
    expect(bo.xoa()).toBe(true);
    expect(dua(bo, 'b.docx', DOCX)).toMatchObject({ ok: true });
  });

  it('cỡ tệp tăng dần không làm bộ nhớ WASM phình', () => {
    const w = new WebAssembly.Instance(module, {}).exports as unknown as Xuat;
    const bo = new BoKiemTep(w);
    for (const mib of [1.86, 3.73, 7.47, 14.95, 29.93, 30]) {
      expect(bo.batDau('a.pdf', Math.floor(mib * 1024 * 1024))).toBeNull();
      expect(bo.xoa()).toBe(true);
    }
    expect(w.memory.buffer.byteLength).toBeLessThan(40 * 1024 * 1024);
  });

  it('WASM hoảng ⇒ bản rõ vẫn bị ghi 0, bộ kiểm bị bỏ, tệp kế chạy bình thường', async () => {
    const memory = new WebAssembly.Memory({ initial: 1 });
    const hong = (): never => {
      throw new WebAssembly.RuntimeError('unreachable');
    };
    const bo = new BoKiemTep({ memory, cap: () => 16, kiem: hong, xoa: hong, ten_vung: () => 0, ten_dai: () => 0, mime_vung: () => 0, mime_dai: () => 0 });
    await runInDurableObject(env.XU_LY_TEP.get(env.XU_LY_TEP.idFromName(uuid7())), async (doi: XuLyTep) => {
      (doi as unknown as { bo: BoKiemTep }).bo = bo;
      const b = pdf(300);
      expect(await doi.thuDo('a.pdf', b.length, luong(b, 100))).toMatchObject({ ok: false, ma: 'tep_bi_tu_choi' });
      expect(new Uint8Array(memory.buffer).every((x) => x === 0)).toBe(true);
      expect(await doi.thuDo('a.pdf', b.length, luong(b, 100))).toMatchObject({ ok: true });
    });
  });

  it('bên gửi treo ⇒ hết hạn thì từ chối và huỷ luồng', async () => {
    let daHuy = false;
    const treo = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(10));
      },
      cancel() {
        daHuy = true;
      },
    });
    expect(await nhanTep(new BoKiemTep(module), 'a.pdf', 100, treo, { giua_mau: 30, ca_tep: 1000, ca_tep_dong: 1000, them_dong: 1000, mien: 1000, toc_do: 1 })).toMatchObject({ ok: false, ma: 'qua_nhieu' });
    expect(daHuy).toBe(true);
  });

  it('quá số tệp chờ ⇒ báo thử lại sau, không xếp thêm', async () => {
    await runInDurableObject(env.XU_LY_TEP.get(env.XU_LY_TEP.idFromName(uuid7())), async (doi: XuLyTep) => {
      const b = pdf(300);
      const kq = await Promise.all(Array.from({ length: TRAN_CHO + 1 }, () => doi.thuDo('a.pdf', b.length, luong(b, 100))));
      expect(kq.filter((k) => k.ok)).toHaveLength(TRAN_CHO);
      expect(kq[TRAN_CHO]).toMatchObject({ ok: false, ma: 'qua_nhieu' });
    });
  });
});

describe('mã hoá tệp theo khối', () => {
  const dung = async (co: number): Promise<{ dek: CryptoKey; n: NhanTep; ro: Uint8Array<ArrayBuffer>; ma: Uint8Array<ArrayBuffer> }> => {
    const ro = new Uint8Array(co).map((_, i) => (i * 7 + (i >> 8)) & 0xff);
    const dek = await nhapDek(crypto.getRandomValues(new Uint8Array(32)));
    const n: NhanTep = { don_vi: uuid7(), id: uuid7(), sha256: hex(await crypto.subtle.digest('SHA-256', ro)), co };
    return { dek, n, ro, ma: await gop(maHoaTep(dek, n, () => ro)) };
  };
  const giai = (dek: CryptoKey, n: NhanTep, ma: Uint8Array): Promise<Uint8Array> => gop(giaiMaTep(dek, n, luong(ma, 65_537)));

  it.each([1, KHOI - 1, KHOI, KHOI + 1, 2 * KHOI + 5])('đi về %i byte', async (co) => {
    const { dek, n, ro, ma } = await dung(co);
    expect(ma.length).toBe(coBanMa(co));
    expect(hex(await crypto.subtle.digest('SHA-256', (await giai(dek, n, ma))))).toBe(hex(await crypto.subtle.digest('SHA-256', ro)));
  });

  it('hai lần mã hoá cùng tệp ⇒ bản mã khác nhau', async () => {
    const { dek, n, ro, ma } = await dung(100);
    expect(await gop(maHoaTep(dek, n, () => ro))).not.toEqual(ma);
  });

  it('sửa byte, cắt khối cuối, thừa byte, đảo khối ⇒ từ chối', async () => {
    const { dek, n, ma } = await dung(2 * KHOI + 5);
    const sua = ma.slice();
    sua[KHOI] = (sua[KHOI] ?? 0) ^ 1;
    await expect(giai(dek, n, sua)).rejects.toThrow('sai_the');
    await expect(giai(dek, n, ma.slice(0, 20 + 2 * (KHOI + 16)))).rejects.toThrow('thieu_byte');
    // Cắt gọn tới hết khối 2 và khai cỡ khớp: cờ khối cuối làm thẻ sai.
    await expect(giai(dek, { ...n, co: 2 * KHOI }, ma.slice(0, 20 + 2 * (KHOI + 16)))).rejects.toThrow('sai_the');
    const thua = new Uint8Array(ma.length + 1);
    thua.set(ma);
    await expect(giai(dek, n, thua)).rejects.toThrow('thua_byte');
    const dao = ma.slice();
    dao.set(ma.subarray(20, 20 + KHOI + 16), 20 + KHOI + 16);
    dao.set(ma.subarray(20 + KHOI + 16, 20 + 2 * (KHOI + 16)), 20);
    await expect(giai(dek, n, dao)).rejects.toThrow('sai_the');
  });

  it('cỡ khai sai (0, âm, lẻ, vượt trần) ⇒ dừng, không trả tệp rỗng chưa xác thực', async () => {
    const { dek, n, ma } = await dung(100);
    for (const co of [0, -1, 1.5, TRAN_TEP + 1]) await expect(giai(dek, { ...n, co }, ma)).rejects.toThrow('co_sai');
  });

  it('mẩu rỗng ở cuối luồng không bị coi là thừa byte', async () => {
    const { dek, n, ma } = await dung(100);
    const s = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(ma);
        c.enqueue(new Uint8Array(0));
        c.close();
      },
    });
    expect((await gop(giaiMaTep(dek, n, s))).length).toBe(100);
  });

  it('tráo sang mã tệp, đơn vị, băm hay khoá khác ⇒ từ chối', async () => {
    const { dek, n, ma } = await dung(100);
    await expect(giai(dek, { ...n, id: uuid7() }, ma)).rejects.toThrow('sai_the');
    await expect(giai(dek, { ...n, don_vi: uuid7() }, ma)).rejects.toThrow('sai_the');
    await expect(giai(dek, { ...n, sha256: '0'.repeat(64) }, ma)).rejects.toThrow('sai_the');
    await expect(giai(await nhapDek(new Uint8Array(32)), n, ma)).rejects.toThrow('sai_the');
  });
});

describe('đường ống trong Durable Object (/thu/do-tep, chỉ staging)', () => {
  const gui = (ten: string, b: Uint8Array<ArrayBuffer>, khoa = KHOA_THU, co = b.length): Promise<Response> =>
    chay(
      new Request(`${GOC}/thu/do-tep`, {
        method: 'POST',
        headers: { authorization: `Bearer ${khoa}`, 'x-ten-tep': encodeURIComponent(ten), 'x-co': String(co), 'cf-connecting-ip': uuid7() },
        body: b,
      }),
    );

  it('PDF 30 MiB qua hết đường ống', async () => {
    const b = pdf(TRAN_TEP);
    const r = await gui('Tờ trình.pdf', b);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ v: 1, ten: 'Tờ trình.pdf', co: TRAN_TEP, ban_ma: coBanMa(TRAN_TEP), sha256: hex(await crypto.subtle.digest('SHA-256', b)) });
  });

  it('khai sai cỡ, sai loại, không khoá ⇒ từ chối', async () => {
    expect((await gui('a.pdf', pdf(300), KHOA_THU, 299)).status).toBe(400);
    expect((await gui('a.pdf', pdf(300), KHOA_THU, 301)).status).toBe(400);
    expect((await gui('a.exe', pdf(300))).status).toBe(422);
    expect((await gui('a.pdf', pdf(300), 'sai')).status).toBe(401);
  });
});
