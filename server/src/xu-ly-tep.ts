// Durable Object chỉ để TÍNH TOÁN trên tệp (TT6): nhận luồng tải lên, kiểm ADR-0017 bằng WASM, băm, mã hoá theo khối, ghi R2; giải mã khi tải
// xuống. Tách khỏi `DonVi` để việc nặng không chặn lệnh và WebSocket của đơn vị; không nằm ở Worker vì gói Free chỉ cho Worker 10 ms CPU mỗi yêu
// cầu. Không lưu gì trong DO; quyền và trần do `DonVi` quyết TRƯỚC khi tới đây.
// Mỗi lúc MỘT tệp tải lên (bộ nhớ 128 MB): WASM giữ một vùng cố định khoảng 31 MiB dùng lại cho mọi tệp, cộng từng khối bản mã 1 MiB. Mọi việc
// đọc `BoKiemTep.noiDung()` (kể cả tiêu thụ `maHoaTep`) phải xong bên trong `lanLuot`. Các DO có thể chung một isolate ⇒ chỉ có `SO_XU_LY` DO.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import module from './gen/kiem-tep.wasm';
import { type BocDek, docKek, moBocDek } from './khoa-du-lieu';
import { BoKiemTep } from './kiem-tep';
import { type NhanTep, coBanMa, giaiMaTep, maHoaTep } from './ma-hoa-tep';
import type { MaLoi } from './phan-hoi';

export type KetQuaXuLy = { ok: true; ten: string; mime: string; sha256: string; co: number } | { ok: false; ma: MaLoi; chi_tiet?: string };
type TuChoi = Extract<KetQuaXuLy, { ok: false }>;

// Bên gửi chậm hay treo không được giữ hàng đợi mãi: hạn giữa hai mẩu, hạn cả tệp, tốc độ tối thiểu (byte/giây, xét sau
// `mien` ms), hạn chờ tới lượt.
export const HAN = { giua_mau: 20_000, ca_tep: 5 * 60_000, mien: 15_000, toc_do: 64 * 1024, cho: 2 * 60_000 };
// Số tệp chờ + đang xử lý; quá thì bảo app thử lại sau.
export const TRAN_CHO = 8;
export const SO_XU_LY = 2;

export function hex(b: ArrayBuffer): string {
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

export function nhapDek(tho: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', tho, 'HKDF', false, ['deriveKey']);
}

// Một đơn vị luôn về cùng một DO xử lý (để giữ được "mỗi tài khoản một tệp đang gửi").
export function stubXuLyTep(env: Env, donVi: string): DurableObjectStub<XuLyTep> {
  const so = parseInt(donVi.slice(-4), 16) % SO_XU_LY;
  return env.XU_LY_TEP.get(env.XU_LY_TEP.idFromName(`tep-${String(so)}`), { locationHint: 'apac' });
}

const HET_HAN = Symbol('het_han');
const QUA_CHAM: TuChoi = { ok: false, ma: 'qua_nhieu', chi_tiet: 'Tải lên quá chậm hoặc bị ngắt, hãy thử lại.' };

// Chờ `viec` tối đa `ms`; `tin` huỷ sớm (có lần gửi mới hơn).
async function trongHan<T>(viec: Promise<T>, ms: number, tin?: AbortSignal): Promise<T | typeof HET_HAN> {
  let hen: ReturnType<typeof setTimeout> | undefined;
  let bo: (() => void) | undefined;
  try {
    return await Promise.race([
      viec,
      new Promise<typeof HET_HAN>((xong) => {
        bo = (): void => { xong(HET_HAN); };
        if (tin?.aborted === true) bo();
        tin?.addEventListener('abort', bo);
        hen = setTimeout(bo, ms);
      }),
    ]);
  } finally {
    clearTimeout(hen);
    if (bo !== undefined) tin?.removeEventListener('abort', bo);
  }
}

// Đọc đúng `co` byte khai báo ⇒ kiểm tên + nội dung ⇒ băm. Bản rõ còn trong bộ nhớ của `bo` cho bước sau. Luồng luôn được huỷ khi ra khỏi hàm.
export async function nhanTep(
  bo: BoKiemTep,
  ten: string,
  co: number,
  luong: ReadableStream<Uint8Array>,
  han: Omit<typeof HAN, 'cho'> = HAN,
  tin?: AbortSignal,
): Promise<KetQuaXuLy> {
  const doc = luong.getReader();
  try {
    const loi = bo.batDau(ten, co);
    if (loi !== null) return loi;
    const dem = bo.noiDung();
    const dau = Date.now();
    let o = 0;
    for (;;) {
      const r = await trongHan(doc.read(), Math.min(han.giua_mau, dau + han.ca_tep - Date.now()), tin);
      if (r === HET_HAN) return QUA_CHAM;
      if (r.done) break;
      if (o + r.value.length > co) return { ok: false, ma: 'du_lieu_sai', chi_tiet: 'Nội dung dài hơn Content-Length.' };
      dem.set(r.value, o);
      o += r.value.length;
      const qua = Date.now() - dau;
      if (o < co && qua > han.mien && o < (qua / 1000) * han.toc_do) return QUA_CHAM;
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

export interface YeuCauLuu extends NhanTep {
  tai_khoan: string;
  ten: string;
  boc: BocDek;
  khoa_r2: string;
}

export interface YeuCauDoc extends NhanTep {
  boc: BocDek;
  khoa_r2: string;
}

export class XuLyTep extends DurableObject<Env> {
  private bo: BoKiemTep | null = null;
  private hang: Promise<unknown> = Promise.resolve();
  private soCho = 0;
  // Mỗi tài khoản một tệp đang gửi: lần gửi mới huỷ lần cũ (app thử lại sau khi rớt mạng không phải chờ lần cũ hết hạn).
  private readonly dangGui = new Map<string, AbortController>();

  // Lần lượt từng tệp trên một bộ kiểm. WASM hoảng (trap) để lại trạng thái hỏng vĩnh viễn ⇒ bỏ bộ kiểm đó, tệp sau dựng bộ mới.
  private async lanLuot<T>(luong: ReadableStream<Uint8Array>, viec: (bo: BoKiemTep) => Promise<T>, tin?: AbortSignal): Promise<T | TuChoi> {
    if (this.soCho >= TRAN_CHO) {
      void luong.cancel().catch(() => undefined);
      return { ok: false, ma: 'qua_nhieu' };
    }
    this.soCho++;
    const cho = { bo: false };
    const truoc = this.hang;
    const luot = truoc.then(async (): Promise<T | TuChoi> => {
      if (cho.bo) return QUA_CHAM;
      const bo = (this.bo ??= new BoKiemTep(module));
      try {
        return await viec(bo);
      } finally {
        if (!bo.xoa()) this.bo = null;
      }
    });
    this.hang = luot.catch(() => undefined);
    try {
      if ((await trongHan(truoc, HAN.cho, tin)) === HET_HAN) {
        // Chưa tới lượt ⇒ bỏ hẳn; vừa tới lượt mà bị huỷ ⇒ `viec` tự dừng theo `tin`.
        cho.bo = true;
        void luong.cancel().catch(() => undefined);
        return QUA_CHAM;
      }
      return await luot;
    } finally {
      this.soCho--;
    }
  }

  // Tải lên: kiểm ⇒ băm khớp ⇒ mã hoá ⇒ ghi R2 `khoa_r2` (mỗi lần gửi một khoá, không bao giờ đè).
  async luuTep(y: YeuCauLuu, luong: ReadableStream<Uint8Array>): Promise<KetQuaXuLy> {
    this.dangGui.get(y.tai_khoan)?.abort();
    const huy = new AbortController();
    this.dangGui.set(y.tai_khoan, huy);
    try {
      return await this.lanLuot(
        luong,
        async (bo): Promise<KetQuaXuLy> => {
          const kq = await nhanTep(bo, y.ten, y.co, luong, HAN, huy.signal);
          if (!kq.ok) return kq;
          if (kq.sha256 !== y.sha256) return { ok: false, ma: 'du_lieu_sai', chi_tiet: 'Nội dung nhận được khác băm đã khai.' };
          await this.ghiR2(y, bo);
          return kq;
        },
        huy.signal,
      );
    } finally {
      if (this.dangGui.get(y.tai_khoan) === huy) this.dangGui.delete(y.tai_khoan);
    }
  }

  private async ghiR2(y: YeuCauLuu, bo: BoKiemTep): Promise<void> {
    const dek = await nhapDek(await moBocDek(docKek(this.env.KEK_TEP), y.don_vi, y.boc));
    const ong = new FixedLengthStream(coBanMa(y.co));
    const ghi = this.env.TEP.put(y.khoa_r2, ong.readable);
    // Lỗi được ném lại ở `await ghi` bên dưới; dòng này chỉ tránh "unhandled rejection" khi vòng ghi hỏng trước.
    ghi.catch(() => undefined);
    const w = ong.writable.getWriter();
    try {
      for await (const k of maHoaTep(dek, y, () => bo.noiDung())) await w.write(k);
      await w.close();
    } catch (e) {
      await w.abort(e).catch(() => undefined);
      await ghi.catch(() => undefined);
      throw e;
    }
    await ghi;
  }

  // Tải xuống: luồng bản rõ, mọi byte trả ra đã xác thực. Khối đầu giải mã TRƯỚC khi trả luồng (hỏng khoá/tệp ⇒ lỗi hẳn, không phải phản hồi 200
  // cụt); hỏng giữa chừng ⇒ luồng bị ngắt bằng lỗi. `null` ⇒ R2 không còn đối tượng.
  async docTep(y: YeuCauDoc): Promise<ReadableStream<Uint8Array> | null> {
    const dek = await nhapDek(await moBocDek(docKek(this.env.KEK_TEP), y.don_vi, y.boc));
    const vat = await this.env.TEP.get(y.khoa_r2);
    if (vat === null) return null;
    const khoi = giaiMaTep(dek, y, vat.body as ReadableStream<Uint8Array>);
    let ke: IteratorResult<Uint8Array<ArrayBuffer>, void> | null = await khoi.next();
    return new ReadableStream({
      type: 'bytes',
      async pull(c: ReadableByteStreamController): Promise<void> {
        try {
          const r = ke ?? (await khoi.next());
          ke = null;
          if (r.done === true) {
            c.close();
            c.byobRequest?.respond(0);
          } else c.enqueue(r.value);
        } catch (e) {
          c.error(e);
        }
      },
      async cancel(): Promise<void> {
        await khoi.return();
      },
    });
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
