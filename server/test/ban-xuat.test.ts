// Bản xuất trao đơn vị (N4): đủ dữ liệu, tệp đúng từng byte, không lọt khoá, và từ chối mọi đầu vào sai thay vì ra gói thiếu.
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { BO_CHU_Y, COT_XUAT, type NguonXuat, kiemBanXuat, oCsv, taoBanXuat } from '../cong-cu/ban-xuat';
import type { DonVi } from '../src/don-vi';
import { BANG_SAO_LUU } from '../src/luoc-do';
import { stubDonVi } from '../src/sao-luu';
import { hex } from '../src/xu-ly-tep';
import { dongGoi, moGoi, saoLuuNgay } from './ban-thu';
import { GOC, chay, lenh, phienCua, taoDonViGia, uuid7 } from './tien-ich';

const MK = 'mat-khau-gia-khong-phai-bi-mat';
const DOC = '<img src=x onerror=alert(1)>';
const luong = (b: Uint8Array): ReadableStream<Uint8Array> => new Response(b).body as ReadableStream<Uint8Array>;

function pdf(co: number, chu: string): Uint8Array<ArrayBuffer> {
  const ma = new TextEncoder();
  const ra = new Uint8Array(co).fill(0x20);
  ra.set(ma.encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${chu}\ntrailer\n`));
  ra.set(ma.encode('\n%%EOF\n'), co - 7);
  return ra;
}

async function taiLen(tb: string, vanBan: string, ten: string, than: Uint8Array<ArrayBuffer>): Promise<string> {
  const id = uuid7();
  const h = {
    authorization: `Bearer ${await phienCua(tb)}`,
    'cf-connecting-ip': uuid7(),
    'x-van-ban': vanBan,
    'x-ten-tep': encodeURIComponent(ten),
    'x-sha256': hex(await crypto.subtle.digest('SHA-256', than)),
    'content-length': String(than.length),
  };
  const r = await chay(new Request(`${GOC}/v1/tep/${id}`, { method: 'PUT', headers: h, body: than }));
  expect(r.status).toBeLessThan(300);
  return id;
}

async function dung() {
  const dv = await taoDonViGia();
  const vb = uuid7();
  await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: vb, du_lieu: { chieu: 'den', so_ky_hieu: '12/BC', trich_yeu: `=1+1 ${DOC}` } });
  const than = pdf(1_300_000, 'giữ');
  const giu = await taiLen(dv.tb.van_thu, vb, 'báo cáo <mật>.pdf', than);
  const bo = await taiLen(dv.tb.van_thu, vb, 'bỏ đi.pdf', pdf(2000, 'bỏ'));
  expect((await lenh(dv.tb.van_thu, { loai: 'xoa_tep', id: bo }))[0]?.ket_qua).toBe('ap');
  const { gz, bam } = await saoLuuNgay(dv.don_vi);
  const n = (them: Partial<NguonXuat> = {}): NguonXuat => ({
    banSaoLuu: luong(gz),
    bam,
    donVi: dv.don_vi,
    kek: env.KEK_TEP ?? '',
    taiTep: async (k) => {
      const o = await env.TEP.get(k);
      if (o === null) throw new Error('thiếu tệp');
      return o.body;
    },
    matKhau: MK,
    luc: Date.now(),
    thu: false,
    ...them,
  });
  return { dv, vb, giu, bo, than, gz, bam, n };
}

async function xuat(n: NguonXuat): Promise<Uint8Array> {
  const manh: Uint8Array<ArrayBuffer>[] = [];
  await taoBanXuat(n, new WritableStream<Uint8Array>({ write: (k: Uint8Array) => void manh.push(new Uint8Array(k)) }));
  return new Uint8Array(await new Blob(manh).arrayBuffer());
}

async function moZip(z: Uint8Array): Promise<Map<string, Uint8Array>> {
  const m = new Map<string, Uint8Array>();
  for (const e of await new ZipReader(new Uint8ArrayReader(z), { password: MK, useWebWorkers: false }).getEntries()) if (!e.directory) m.set(e.filename, await e.getData(new Uint8ArrayWriter()));
  return m;
}
const loi = (p: Promise<unknown>): Promise<string> => p.then(() => 'khong_loi', (e: unknown) => (e instanceof Error ? e.message : 'khac'));

describe('bản xuất trao đơn vị', () => {
  it('đủ văn bản, tệp đúng từng byte, tệp đã xoá chỉ còn tên; bảng kê khớp; tên trong ZIP không lộ nội dung', async () => {
    const d = await dung();
    const z = await xuat(d.n());
    const m = await moZip(z);
    expect(await kiemBanXuat(new Uint8ArrayReader(z), MK)).toBe(m.size - 1);
    expect([...m.keys()].filter((k) => k.startsWith('tep/'))).toEqual(['tep/0001.pdf']);
    expect(m.get('tep/0001.pdf')).toEqual(d.than);
    const chu = (k: string): string => new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(m.get(k));
    expect([...m.keys()].filter((k) => k.startsWith('csv/')).sort()).toEqual(Object.keys(COT_XUAT).map((t) => `csv/${t}.csv`).sort());
    const trang = chu('van-ban/0001.html');
    expect(trang).toContain('../tep/0001.pdf');
    expect(trang).toContain('bỏ đi.pdf (đã xoá)');
    for (const t of [trang, chu('index.html')]) {
      expect(t).not.toContain('<img');
      expect(t).toContain("default-src 'none'");
    }
    expect(chu('csv/van_ban.csv')).toContain(`'=1+1`);
    expect(chu('csv/van_ban.csv').startsWith('\uFEFF')).toBe(true);
  });

  it('không lọt khoá dữ liệu, khoá công khai và địa chỉ đánh thức của thiết bị, khoá đối tượng R2', async () => {
    const d = await dung();
    const cam = await runInDurableObject(stubDonVi(env, d.dv.don_vi), (_o: DonVi, st) => {
      const s = st.storage.sql;
      return [
        s.exec<{ boc: string }>('SELECT boc FROM khoa_du_lieu').one().boc,
        ...s.exec<{ k: string }>('SELECT khoa_cong_khai AS k FROM thiet_bi').toArray().map((x) => x.k),
        ...s.exec<{ k: string }>('SELECT khoa_r2 AS k FROM tep WHERE khoa_r2 IS NOT NULL').toArray().map((x) => x.k),
      ];
    });
    expect(cam.length).toBeGreaterThan(3);
    const tatCa = [...(await moZip(await xuat(d.n())))].filter(([k]) => !k.startsWith('tep/')).map(([, v]) => new TextDecoder().decode(v)).join('\n');
    for (const c of cam) expect(tatCa.includes(c)).toBe(false);
  });

  it('mọi bảng, cột của bản sao lưu hoặc được xuất, hoặc nằm trong danh sách cố ý bỏ; không cột nào ở cả hai', async () => {
    const dv = await taoDonViGia();
    const that = await runInDurableObject(stubDonVi(env, dv.don_vi), (_o: DonVi, st) =>
      BANG_SAO_LUU.map(([t]) => [t, st.storage.sql.exec<{ name: string }>(`SELECT name FROM pragma_table_info('${t}')`).toArray().map((x) => x.name)] as const),
    );
    expect(Object.keys(COT_XUAT).filter((t) => !that.some(([x]) => x === t))).toEqual([]);
    for (const [t, cot] of that) {
      const bo = BO_CHU_Y[t] ?? [];
      if (bo === '*') expect(COT_XUAT[t]).toBeUndefined();
      else expect([...(COT_XUAT[t] ?? []), ...bo].sort(), t).toEqual([...cot].sort());
    }
  });

  it('bản sao lưu sai băm, bị sửa, của đơn vị khác ⇒ từ chối', async () => {
    const d = await dung();
    expect(await loi(xuat(d.n({ bam: 'a'.repeat(64) })))).toContain('không phải bản đã ghi nhận');
    expect(await loi(xuat(d.n({ donVi: uuid7() })))).toContain('không phải bản đã ghi nhận');
    const b = await moGoi(d.gz);
    b.bang['van_ban']?.dong.pop();
    const sua = await dongGoi(b);
    expect(await loi(xuat(d.n({ banSaoLuu: luong(sua.gz) })))).toContain('không phải bản đã ghi nhận');
    expect(await loi(xuat(d.n({ banSaoLuu: luong(d.gz.slice(0, -40)) })))).not.toBe('khong_loi');
  });

  it('bản sao lưu khác lược đồ, thiếu bảng hay thiếu cột ⇒ từ chối, không ra gói thiếu', async () => {
    const d = await dung();
    const thu = async (sua: (b: Awaited<ReturnType<typeof moGoi>>) => void): Promise<string> => {
      const b = await moGoi(d.gz);
      sua(b);
      const g = await dongGoi(b);
      return loi(xuat(d.n({ banSaoLuu: luong(g.gz), bam: g.bam })));
    };
    expect(await thu(() => undefined)).toBe('khong_loi');
    expect(await thu((b) => {
      b.luoc_do++;
    })).toContain('cập nhật mã');
    expect(await thu((b) => {
      b.luoc_do--;
    })).toContain('cập nhật mã');
    expect(await thu((b) => {
      delete b.bang['don_doc'];
    })).toContain('thiếu bảng don_doc');
    expect(
      await thu((b) => {
        const v = b.bang['van_ban'];
        if (v) v.cot = v.cot.map((c) => (c === 'trich_yeu' ? 'trich_yeu_moi' : c));
      }),
    ).toContain('thiếu cột van_ban.trich_yeu');
  });

  it('gói lập khi đơn vị còn dùng ghi rõ là bản thử', async () => {
    const d = await dung();
    for (const thu of [true, false]) {
      const m = await moZip(await xuat(d.n({ thu })));
      for (const k of ['DOC-TRUOC.txt', 'index.html']) expect(new TextDecoder().decode(m.get(k)).includes('KHÔNG TRAO')).toBe(thu);
    }
  });

  it('tệp mất, bị sửa, hoặc sai KEK ⇒ báo lỗi, không ra gói thiếu', async () => {
    const d = await dung();
    expect(await loi(xuat(d.n({ taiTep: () => Promise.reject(new Error('mất tệp')) })))).toBe('mất tệp');
    const doc = d.n().taiTep;
    const hong = async (k: string): Promise<ReadableStream<Uint8Array>> => {
      const b = new Uint8Array(await new Response(await doc(k)).arrayBuffer());
      b[500_000] = (b[500_000] ?? 0) ^ 1;
      return luong(b);
    };
    expect(await loi(xuat(d.n({ taiTep: hong })))).not.toBe('khong_loi');
    expect(await loi(xuat(d.n({ kek: `1:${btoa('test-kek-khac-khong-phai-bi-mat0')}` })))).toBe('boc_sai');
  });

  it('gói sai mật khẩu hoặc bị sửa ⇒ bước tự kiểm bắt được', async () => {
    const d = await dung();
    const z = await xuat(d.n());
    expect(await loi(kiemBanXuat(new Uint8ArrayReader(z), 'sai-mat-khau-sai-mat-khau'))).not.toBe('khong_loi');
    const s = z.slice();
    s[700_000] = (s[700_000] ?? 0) ^ 1;
    expect(await loi(kiemBanXuat(new Uint8ArrayReader(s), MK))).not.toBe('khong_loi');
    expect(await loi(xuat(d.n({ matKhau: 'ngan' })))).toContain('mật khẩu');
  });

  it('ô CSV: chặn công thức, giữ dấu nháy và xuống dòng', () => {
    expect(oCsv('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(oCsv('a,b\n"c"')).toBe('"a,b\n""c"""');
    expect(oCsv('abc;=HYPERLINK(1)\n @x')).toBe(`"abc;'=HYPERLINK(1)\n '@x"`);
    expect(oCsv('abc;"=1+1;x')).toBe(`"abc;""'=1+1;x"`);
    expect(oCsv('a\n\n \t=1')).toBe(`"a\n\n \t'=1"`);
    const bay = Date.now();
    oCsv('\n'.repeat(200_000));
    expect(Date.now() - bay).toBeLessThan(2000);
    expect(oCsv('12-BC;a+b')).toBe('12-BC;a+b');
    expect(oCsv(-5)).toBe('-5');
    expect(oCsv(null)).toBe('');
  });
});
