// Durable Object chỉ để TÍNH TOÁN trên tệp (TT6): nhận luồng tải lên, kiểm ADR-0017 bằng WASM, băm, mã hoá theo khối. Tách khỏi `DonVi` để việc
// nặng không chặn lệnh và WebSocket của đơn vị; không nằm ở Worker vì gói Free chỉ cho Worker 10 ms CPU mỗi yêu cầu. Không lưu gì trong DO.
// Mỗi lúc MỘT tệp (bộ nhớ 128 MB): WASM giữ một vùng cố định khoảng 31 MiB dùng lại cho mọi tệp, cộng từng khối bản mã 1 MiB. Mọi việc đọc
// `BoKiemTep.noiDung()` (kể cả tiêu thụ `maHoaTep`) phải xong bên trong `lanLuot`.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import module from './gen/kiem-tep.wasm';
import { BoKiemTep } from './kiem-tep';
import { type NhanTep, coBanMa, maHoaTep } from './ma-hoa-tep';
import type { MaLoi } from './phan-hoi';

export type KetQuaXuLy = { ok: true; ten: string; mime: string; sha256: string; co: number } | { ok: false; ma: MaLoi; chi_tiet?: string };

// Bên gửi chậm hay treo không được giữ hàng đợi mãi: hạn giữa hai mẩu và hạn cả tệp (30 MiB ở 1 Mbit/s mất khoảng 4 phút).
export const HAN = { giua_mau: 20_000, ca_tep: 5 * 60_000 };
// Số tệp chờ + đang xử lý; quá thì bảo app thử lại sau.
export const TRAN_CHO = 8;

export function hex(b: ArrayBuffer): string {
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

export function nhapDek(tho: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', tho, 'HKDF', false, ['deriveKey']);
}

const HET_HAN = Symbol('het_han');

async function trongHan<T>(viec: Promise<T>, ms: number): Promise<T | typeof HET_HAN> {
  let hen: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      viec,
      new Promise<typeof HET_HAN>((xong) => {
        hen = setTimeout(() => { xong(HET_HAN); }, ms);
      }),
    ]);
  } finally {
    clearTimeout(hen);
  }
}

// Đọc đúng `co` byte khai báo ⇒ kiểm tên + nội dung ⇒ băm. Bản rõ còn trong bộ nhớ của `bo` cho bước sau. Luồng luôn được huỷ khi ra khỏi hàm.
export async function nhanTep(bo: BoKiemTep, ten: string, co: number, luong: ReadableStream<Uint8Array>, han = HAN): Promise<KetQuaXuLy> {
  const doc = luong.getReader();
  try {
    const loi = bo.batDau(ten, co);
    if (loi !== null) return loi;
    const dem = bo.noiDung();
    const het = Date.now() + han.ca_tep;
    let o = 0;
    for (;;) {
      const r = await trongHan(doc.read(), Math.min(han.giua_mau, het - Date.now()));
      if (r === HET_HAN) return { ok: false, ma: 'qua_nhieu', chi_tiet: 'Tải lên quá chậm hoặc bị ngắt, hãy thử lại.' };
      if (r.done) break;
      if (o + r.value.length > co) return { ok: false, ma: 'du_lieu_sai', chi_tiet: 'Nội dung dài hơn Content-Length.' };
      dem.set(r.value, o);
      o += r.value.length;
    }
    if (o !== co) return { ok: false, ma: 'du_lieu_sai', chi_tiet: 'Nội dung ngắn hơn Content-Length.' };
    const kq = bo.kiem();
    if (!kq.ok) return kq;
    return { ok: true, ten: kq.ten, mime: kq.mime, co, sha256: hex(await crypto.subtle.digest('SHA-256', bo.noiDung())) };
  } finally {
    // Không chờ: bên gửi có thể đã ngắt.
    void doc.cancel().catch(() => undefined);
  }
}

export class XuLyTep extends DurableObject<Env> {
  private bo: BoKiemTep | null = null;
  private hang: Promise<unknown> = Promise.resolve();
  private soCho = 0;

  // Lần lượt từng tệp trên một bộ kiểm. WASM hoảng (trap) để lại trạng thái hỏng vĩnh viễn ⇒ bỏ bộ kiểm đó, tệp sau dựng bộ mới.
  private async lanLuot<T>(luong: ReadableStream<Uint8Array>, viec: (bo: BoKiemTep) => Promise<T>): Promise<T | { ok: false; ma: MaLoi; chi_tiet?: string }> {
    if (this.soCho >= TRAN_CHO) {
      void luong.cancel().catch(() => undefined);
      return { ok: false, ma: 'qua_nhieu' };
    }
    this.soCho++;
    const kq = this.hang.then(async () => {
      const bo = (this.bo ??= new BoKiemTep(module));
      try {
        return await viec(bo);
      } finally {
        if (!bo.xoa()) this.bo = null;
      }
    });
    this.hang = kq.catch(() => undefined);
    try {
      return await kq;
    } finally {
      this.soCho--;
    }
  }

  // CHỈ staging (đường `/thu/do-tep`): chạy cả đường ống với khoá tạm rồi bỏ kết quả - đo xem một tệp lớn có lọt hạn CPU của gói không.
  thuDo(ten: string, co: number, luong: ReadableStream<Uint8Array>): Promise<KetQuaXuLy & { ban_ma?: number }> {
    return this.lanLuot(luong, async (bo): Promise<KetQuaXuLy & { ban_ma?: number }> => {
      const kq = await nhanTep(bo, ten, co, luong);
      if (!kq.ok) return kq;
      const nhan: NhanTep = { don_vi: 'thu', id: 'thu', sha256: kq.sha256, co: kq.co };
      const dek = await nhapDek(crypto.getRandomValues(new Uint8Array(32)));
      let banMa = 0;
      for await (const k of maHoaTep(dek, nhan, () => bo.noiDung())) banMa += k.length;
      if (banMa !== coBanMa(co)) throw new Error('co_ban_ma_sai');
      return { ...kq, ban_ma: banMa };
    });
  }
}
