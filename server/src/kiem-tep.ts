// Bộ kiểm tệp đính kèm: CHÍNH mã Rust của app (crates/tmylink-attachment, ADR-0017) biên dịch sang WASM. Tệp nằm trong bộ nhớ WASM một lần
// duy nhất (Durable Object chỉ có 128 MB): luồng tải lên ghi thẳng vào đó, băm và mã hoá cũng đọc từ đó. Vùng chứa cố định, không phình theo tệp.
import type { MaLoi } from './phan-hoi';

export const TRAN_TEP = 30 * 1024 * 1024; // khớp MAX_FILE_BYTES

// Khớp `ma()` trong crates/tmylink-attachment-wasm. Mã lạ ⇒ từ chối.
const MA_TU_CHOI: Readonly<Record<number, { ma: MaLoi; chi_tiet: string }>> = {
  1: { ma: 'tep_bi_tu_choi', chi_tiet: 'Tệp rỗng.' },
  2: { ma: 'qua_lon', chi_tiet: 'Tệp lớn hơn mức cho phép của loại tệp này.' },
  3: { ma: 'tep_bi_tu_choi', chi_tiet: 'Tên tệp không hợp lệ.' },
  4: { ma: 'tep_bi_tu_choi', chi_tiet: 'Loại tệp không được phép hoặc nội dung không khớp đuôi tệp.' },
  5: { ma: 'tep_bi_tu_choi', chi_tiet: 'Tệp có nội dung chạy được (macro, JavaScript, tệp nhúng).' },
  6: { ma: 'nghi_van_ban_mat', chi_tiet: 'Tên tệp có dấu hiệu văn bản mật.' },
};

export interface Xuat {
  memory: WebAssembly.Memory;
  cap: (ten: number, noiDung: number) => number;
  kiem: () => number;
  ten_vung: () => number;
  ten_dai: () => number;
  mime_vung: () => number;
  mime_dai: () => number;
  xoa: () => void;
}

export interface TuChoi {
  ok: false;
  ma: MaLoi;
  chi_tiet: string;
}
export type KetQuaKiem = { ok: true; ten: string; mime: string } | TuChoi;

const TRAN_TEN = 4096; // khớp TRAN_TEN của vỏ WASM

export class BoKiemTep {
  private readonly w: Xuat;
  private dau = 0;
  private dai = 0;

  // `Xuat` truyền thẳng chỉ để test đường WASM hoảng.
  constructor(nguon: WebAssembly.Module | Xuat) {
    this.w = nguon instanceof WebAssembly.Module ? (new WebAssembly.Instance(nguon, {}).exports as unknown as Xuat) : nguon;
  }

  // Cấp chỗ cho tên + `dai` byte nội dung. Khác `null` ⇒ từ chối.
  batDau(ten: string, dai: number): TuChoi | null {
    const t = new TextEncoder().encode(ten);
    if (t.length > TRAN_TEN) return { ok: false, ma: 'tep_bi_tu_choi', chi_tiet: 'Tên tệp quá dài.' };
    const p = dai > TRAN_TEP ? 0 : this.w.cap(t.length, dai);
    if (p === 0) return { ok: false, ma: 'qua_lon', chi_tiet: 'Tệp lớn hơn mức cho phép.' };
    new Uint8Array(this.w.memory.buffer, p, t.length).set(t);
    this.dau = p + t.length;
    this.dai = dai;
    return null;
  }

  // Khung nhìn vào nội dung. KHÔNG giữ qua `kiem()` hay `batDau()`: bộ nhớ WASM lớn lên thì khung cũ mất hiệu lực.
  noiDung(): Uint8Array<ArrayBuffer> {
    return new Uint8Array(this.w.memory.buffer, this.dau, this.dai);
  }

  kiem(): KetQuaKiem {
    let ma: number;
    try {
      ma = this.w.kiem();
    } catch {
      // WASM hoảng vì chính tệp này ⇒ từ chối hẳn (lỗi 500 thì app gửi lại mãi). `xoa()` sau đó báo phải bỏ bộ kiểm.
      return { ok: false, ma: 'tep_bi_tu_choi', chi_tiet: 'Không kiểm được nội dung tệp.' };
    }
    if (ma !== 0) {
      const l = MA_TU_CHOI[ma] ?? { ma: 'tep_bi_tu_choi' as const, chi_tiet: 'Tệp bị từ chối.' };
      return { ok: false, ...l };
    }
    const chu = (p: number, n: number): string => new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(new Uint8Array(this.w.memory.buffer, p, n));
    return { ok: true, ten: chu(this.w.ten_vung(), this.w.ten_dai()), mime: chu(this.w.mime_vung(), this.w.mime_dai()) };
  }

  // Ghi đè bản rõ bằng 0 (vùng nhớ dùng lại cho tệp sau). `false` ⇒ WASM đã hoảng: ghi 0 cả bộ nhớ từ ngoài, KHÔNG dùng lại đối tượng này.
  xoa(): boolean {
    this.dai = 0;
    try {
      this.w.xoa();
      return true;
    } catch {
      new Uint8Array(this.w.memory.buffer).fill(0);
      return false;
    }
  }
}
