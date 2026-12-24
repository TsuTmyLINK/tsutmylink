// Định dạng bản sao lưu một đơn vị, v2 (TT8): đọc và ghi theo LUỒNG để cỡ đơn vị không bị chặn bởi bộ nhớ 128 MB của Durable Object.
// Tệp trên R2 = age( gzip( NDJSON ) ), tên `*.ndjson.gz.age`. Các dòng NDJSON:
//   {"v":2,"dinh_dang":"tsutmylink-don-vi","don_vi":…,"luc":…,"luoc_do":…,"seq":…}      đầu
//   {"bang":"van_ban","cot":[…]}                                                       mở một bảng (thứ tự BANG_SAO_LUU)
//   […]                                                                                một dòng của bảng đang mở
//   {"het":true,"bam":"…"}                                                             cuối; `bam` = SHA-256 của lược đồ + mọi dòng ở giữa
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export type O = string | number | null;

export interface DauBan {
  v: 2;
  dinh_dang: 'tsutmylink-don-vi';
  don_vi: string;
  luc: number;
  luoc_do: number;
  seq: number;
}

export type DongBan = { loai: 'dau'; dau: DauBan } | { loai: 'bang'; ten: string; cot: string[] } | { loai: 'dong'; o: O[] } | { loai: 'het'; bam: string };

// Trần sau giải nén (chống bom nén) và trần một dòng: dòng lớn nhất là một văn bản, các trường chữ đã có trần riêng.
const TRAN_TONG = 1024 * 1024 * 1024;
const TRAN_DONG = 1024 * 1024;

const MA_HOA = new TextEncoder();

export class BamBan {
  private readonly h = sha256.create();
  constructor(luocDo: number) {
    this.h.update(MA_HOA.encode(`tsutmylink-don-vi/2\n${String(luocDo)}\n`));
  }
  // `chu`: một hoặc nhiều dòng NDJSON trọn vẹn, mỗi dòng kết bằng `\n`.
  them(chu: string): void {
    this.h.update(MA_HOA.encode(chu));
  }
  xong(): string {
    return bytesToHex(this.h.digest());
  }
}

export const dongDau = (d: DauBan): string => `${JSON.stringify(d)}\n`;
export const dongHet = (bam: string): string => `${JSON.stringify({ het: true, bam })}\n`;
export const dongBang = (ten: string, cot: readonly string[]): string => `${JSON.stringify({ bang: ten, cot })}\n`;
export const dongO = (o: readonly unknown[]): string => `${JSON.stringify(o)}\n`;

const hong = (m: string): never => {
  throw new Error(`NAP: ${m}`);
};

function laO(x: unknown): x is O {
  return x === null || typeof x === 'string' || typeof x === 'number';
}

function phanTich(chu: string): DongBan {
  let x: unknown;
  try {
    x = JSON.parse(chu);
  } catch {
    return hong('bản sao lưu có dòng không phải JSON');
  }
  if (Array.isArray(x)) return x.every(laO) ? { loai: 'dong', o: x } : hong('dòng dữ liệu sai kiểu');
  if (typeof x !== 'object' || x === null) return hong('bản sao lưu có dòng lạ');
  const o = x as Record<string, unknown>;
  if (o['het'] === true && typeof o['bam'] === 'string') return { loai: 'het', bam: o['bam'] };
  if (typeof o['bang'] === 'string' && Array.isArray(o['cot'])) {
    if (!o['cot'].every((c): c is string => typeof c === 'string' && /^[a-z_0-9]+$/.test(c))) return hong('tên cột sai');
    return { loai: 'bang', ten: o['bang'], cot: o['cot'] };
  }
  const { v, dinh_dang: dd, don_vi: dv, luc, luoc_do: ld, seq } = o;
  if (v === 2 && dd === 'tsutmylink-don-vi' && typeof dv === 'string' && typeof luc === 'number' && typeof ld === 'number' && typeof seq === 'number')
    return { loai: 'dau', dau: { v, dinh_dang: dd, don_vi: dv, luc, luoc_do: ld, seq } };
  return hong('bản sao lưu sai định dạng');
}

// Đọc bản đã giải mã age (còn nén gzip) thành từng dòng. Lỗi nén, cụt, sai chữ ⇒ lỗi `NAP:` (400), không phải 500.
export async function* docBan(luong: ReadableStream<Uint8Array>): AsyncGenerator<DongBan, void> {
  const doc = luong.pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const giai = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  // Phần đầu của dòng chưa trọn, giữ thành nhiều mảnh: chỉ tìm `\n` trong mảnh mới, dòng dài không bị quét lại từ đầu.
  let du: string[] = [];
  let dai = 0;
  let tong = 0;
  try {
    for (;;) {
      let k: { done: boolean; value?: Uint8Array | undefined };
      let them: string;
      try {
        k = await doc.read();
        them = k.done ? giai.decode() : giai.decode(k.value, { stream: true });
      } catch {
        return hong('không giải nén được bản sao lưu (tệp hỏng, cụt, hoặc chưa giải mã age)');
      }
      tong += k.value?.byteLength ?? 0;
      if (tong > TRAN_TONG) return hong('bản sao lưu quá lớn');
      const manh = them.split('\n');
      const cuoi = manh.pop() ?? '';
      for (const m of manh) {
        if (dai + m.length > TRAN_DONG) return hong('bản sao lưu có dòng quá dài');
        du.push(m);
        const dong = du.join('');
        du = [];
        dai = 0;
        yield phanTich(dong);
      }
      if (cuoi !== '') du.push(cuoi);
      dai += cuoi.length;
      if (dai > TRAN_DONG) return hong('bản sao lưu có dòng quá dài');
      if (k.done) break;
    }
    if (dai > 0) return hong('bản sao lưu bị cụt');
  } finally {
    // Dừng sớm (lỗi ở bên đọc) ⇒ thôi nhận phần còn lại.
    await doc.cancel().catch(() => undefined);
  }
}
