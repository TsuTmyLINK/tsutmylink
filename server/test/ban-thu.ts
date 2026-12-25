// Trợ giúp test: mở bản sao lưu thành đối tượng để xem và sửa, rồi đóng gói lại (tính lại băm như kẻ có bản rõ làm được).
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { Decrypter } from 'age-encryption';
import { BamBan, type O, docBan, dongBang, dongDau, dongHet, dongO } from '../src/ban-sao-luu';
import type { DonVi } from '../src/don-vi';
import { nenGzip } from '../src/sao-luu';
import { goi } from './tien-ich';

export interface Ban {
  don_vi: string;
  luc: number;
  luoc_do: number;
  seq: number;
  bam: string;
  bang: Record<string, { cot: string[]; dong: O[][] }>;
}

const luong = (b: Uint8Array): ReadableStream<Uint8Array> => new Response(b).body as ReadableStream<Uint8Array>;
const gop = async (s: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await new Response(s).arrayBuffer());

export async function moGoi(gz: Uint8Array): Promise<Ban> {
  const b: Ban = { don_vi: '', luc: 0, luoc_do: 0, seq: 0, bam: '', bang: {} };
  let ten = '';
  for await (const d of docBan(luong(gz))) {
    if (d.loai === 'dau') Object.assign(b, { don_vi: d.dau.don_vi, luc: d.dau.luc, luoc_do: d.dau.luoc_do, seq: d.dau.seq });
    else if (d.loai === 'bang') {
      ten = d.ten;
      b.bang[ten] = { cot: d.cot, dong: [] };
    } else if (d.loai === 'dong') b.bang[ten]?.dong.push(d.o);
    else b.bam = d.bam;
  }
  return b;
}

// Đóng gói lại đúng nội dung hiện tại; `bam` tính lại từ nội dung.
export async function dongGoi(b: Ban): Promise<{ bam: string; gz: Uint8Array<ArrayBuffer> }> {
  const h = new BamBan(b.luoc_do);
  const giua = Object.entries(b.bang)
    .map(([ten, p]) => dongBang(ten, p.cot) + p.dong.map(dongO).join(''))
    .join('');
  h.them(giua);
  const bam = h.xong();
  const chu = dongDau({ v: 2, dinh_dang: 'tsutmylink-don-vi', don_vi: b.don_vi, luc: b.luc, luoc_do: b.luoc_do, seq: b.seq }) + giua + dongHet(bam);
  return { bam, gz: await gop(nenGzip(luong(new TextEncoder().encode(chu)))) };
}

// Bản trên R2, giải mã bằng khoá riêng của test: còn nén gzip, đúng thứ người vận hành có sau `age -d`.
export async function banR2(khoa: string): Promise<Uint8Array<ArrayBuffer>> {
  const o = await env.SAO_LUU.get(khoa);
  if (o === null) throw new Error('thiếu đối tượng R2');
  const d = new Decrypter();
  d.addIdentity(env.TEST_DANH_TINH_AGE);
  return new Uint8Array(await d.decrypt(new Uint8Array(await o.arrayBuffer())));
}

export async function xuatBan(stub: DurableObjectStub<DonVi>): Promise<Ban> {
  const gz = await runInDurableObject(stub, async (o: DonVi, st) => {
    const dv = st.storage.sql.exec<{ id: string }>('SELECT id FROM don_vi').toArray()[0]?.id ?? '';
    return gop(nenGzip(o.luongBan(dv, () => undefined)));
  });
  return moGoi(gz);
}

// Trả 'dat' hoặc câu lỗi.
export async function napBan(stub: DurableObjectStub<DonVi>, b: Ban, doTen = 'thu'): Promise<string> {
  const { bam, gz } = await dongGoi(b);
  return napGoi(stub, gz, bam, b.don_vi, doTen);
}

export async function napGoi(stub: DurableObjectStub<DonVi>, gz: Uint8Array, bam: string, donVi: string, doTen = 'thu'): Promise<string> {
  return runInDurableObject(stub, async (o: DonVi) => {
    try {
      await o.nhapSaoLuu(luong(gz), bam, donVi, doTen);
      return 'dat';
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  });
}

export async function khoiPhuc(donVi: string, b: Ban, chuyen = false): Promise<Response> {
  const { bam, gz } = await dongGoi(b);
  return khoiPhucGoi(donVi, gz, bam, chuyen);
}

export async function khoiPhucGoi(donVi: string, gz: Uint8Array<ArrayBuffer>, bam: string, chuyen = false): Promise<Response> {
  return goi(`/thu/khoi-phuc?don_vi=${donVi}&bam=${bam}${chuyen ? '&chuyen=1' : ''}`, gz, { kieu: 'application/gzip' });
}

// Sao lưu ngay (gọi thẳng DO, dùng được với đơn vị không phải đơn vị thử) và trả bản đã giải mã, còn nén.
export async function saoLuuNgay(donVi: string): Promise<{ gz: Uint8Array<ArrayBuffer>; bam: string }> {
  const kq = await env.DON_VI.get(env.DON_VI.idFromName(donVi)).saoLuu(Date.now());
  if (kq.ket_qua !== 'dat') throw new Error(JSON.stringify(kq));
  return { gz: await banR2(kq.khoa_r2 ?? ''), bam: kq.bam ?? '' };
}

// Bỏ nhánh "dừng giữa chừng" của kiểu trả về: đơn vị thử nhỏ, luôn nạp xong trong một lượt.
export async function napXong<T extends { dang_do?: unknown }>(p: Promise<T>): Promise<Exclude<T, { dang_do: true }>> {
  const kq = await p;
  if (kq.dang_do === true) throw new Error('khôi phục dừng giữa chừng');
  return kq as Exclude<T, { dang_do: true }>;
}
