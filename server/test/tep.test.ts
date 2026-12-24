// TT6: bộ kiểm tệp WASM, mã hoá theo khối, đường ống trong Durable Object XuLyTep.
import { describe, expect, it } from 'vitest';
import module from '../src/gen/kiem-tep.wasm';
import { BoKiemTep, TRAN_TEP } from '../src/kiem-tep';
import { KHOI, type NhanTep, coBanMa, giaiMaTep, maHoaTep } from '../src/ma-hoa-tep';
import { hex, nhapDek } from '../src/xu-ly-tep';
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
    expect(bo.batDau(ten, b.length)).toBe(true);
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
    expect(bo.batDau('a.pdf', TRAN_TEP + 1)).toBe(false);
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
