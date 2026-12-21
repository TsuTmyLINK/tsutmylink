// Đọc thân JSON có trần (dong-bo.md: 256 KiB trừ tệp). Kiểm `Content-Length` TRƯỚC khi đọc, rồi đếm byte khi đọc luồng (không tin tiêu đề).
import { LoiApi, V } from './phan-hoi';

export const TRAN_THAN = 256 * 1024;

export async function docJson(req: Request, tran = TRAN_THAN): Promise<Record<string, unknown>> {
  const kieu = req.headers.get('content-type') ?? '';
  if (!/^application\/json(\s*;\s*charset=utf-8)?$/i.test(kieu.trim())) throw new LoiApi('du_lieu_sai', 'Thân yêu cầu phải là JSON.');
  const dai = req.headers.get('content-length');
  if (dai !== null && (!/^\d+$/.test(dai) || Number(dai) > tran)) throw new LoiApi('qua_lon');
  if (req.body === null) throw new LoiApi('du_lieu_sai');
  const doc = req.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const manh: Uint8Array[] = [];
  let tong = 0;
  for (;;) {
    const { done, value } = await doc.read();
    if (done) break;
    tong += value.byteLength;
    if (tong > tran) {
      await doc.cancel();
      throw new LoiApi('qua_lon');
    }
    manh.push(value);
  }
  const gop = new Uint8Array(tong);
  let o = 0;
  for (const m of manh) {
    gop.set(m, o);
    o += m.byteLength;
  }
  let x: unknown;
  try {
    x = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(gop));
  } catch {
    throw new LoiApi('du_lieu_sai', 'JSON không hợp lệ.');
  }
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new LoiApi('du_lieu_sai');
  const o2 = x as Record<string, unknown>;
  if (o2['v'] !== V) throw new LoiApi('phien_ban_la');
  return o2;
}

// Lược đồ chặt: khoá lạ ⇒ `truong_la`; thiếu khoá bắt buộc ⇒ `du_lieu_sai`.
export function chiCoKhoa(o: Record<string, unknown>, batBuoc: readonly string[], tuyChon: readonly string[] = []): void {
  for (const k of Object.keys(o)) if (!batBuoc.includes(k) && !tuyChon.includes(k)) throw new LoiApi('truong_la', `Trường lạ: ${k.slice(0, 40)}`);
  for (const k of batBuoc) if (!(k in o)) throw new LoiApi('du_lieu_sai', `Thiếu trường: ${k}`);
}

export function laDoiTuong(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;
}
