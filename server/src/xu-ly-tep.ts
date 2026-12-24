// Durable Object chỉ để TÍNH TOÁN trên tệp (TT6): nhận luồng tải lên, kiểm ADR-0017 bằng WASM, băm, mã hoá theo khối. Tách khỏi `DonVi` để việc
// nặng không chặn lệnh và WebSocket của đơn vị; không nằm ở Worker vì gói Free chỉ cho Worker 10 ms CPU mỗi yêu cầu. Không lưu gì trong DO.
// Mỗi lúc MỘT tệp (bộ nhớ 128 MB: bản rõ 30 MiB trong WASM + từng khối bản mã 1 MiB).
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import module from './gen/kiem-tep.wasm';
import { BoKiemTep, TRAN_TEP } from './kiem-tep';
import { type NhanTep, coBanMa, maHoaTep } from './ma-hoa-tep';
import type { MaLoi } from './phan-hoi';

export type KetQuaXuLy = { ok: true; ten: string; mime: string; sha256: string; co: number } | { ok: false; ma: MaLoi; chi_tiet?: string };

export function hex(b: ArrayBuffer): string {
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
}

export function nhapDek(tho: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', tho, 'HKDF', false, ['deriveKey']);
}

export class XuLyTep extends DurableObject<Env> {
  private kiem: BoKiemTep | null = null;
  private hang: Promise<unknown> = Promise.resolve();

  private lanLuot<T>(viec: () => Promise<T>): Promise<T> {
    const kq = this.hang.then(viec);
    this.hang = kq.catch(() => undefined);
    return kq;
  }

  // Đọc đúng `co` byte khai báo ⇒ kiểm tên + nội dung ⇒ băm. Bản rõ còn trong bộ nhớ của `bo` cho bước sau.
  private async nhan(bo: BoKiemTep, ten: string, co: number, luong: ReadableStream<Uint8Array>): Promise<KetQuaXuLy> {
    if (co > TRAN_TEP || !bo.batDau(ten, co)) return { ok: false, ma: 'qua_lon' };
    const doc = luong.getReader();
    const dem = bo.noiDung();
    let o = 0;
    for (;;) {
      const { done, value } = await doc.read();
      if (done) break;
      if (o + value.length > co) {
        await doc.cancel();
        return { ok: false, ma: 'du_lieu_sai', chi_tiet: 'Nội dung dài hơn Content-Length.' };
      }
      dem.set(value, o);
      o += value.length;
    }
    if (o !== co) return { ok: false, ma: 'du_lieu_sai', chi_tiet: 'Nội dung ngắn hơn Content-Length.' };
    const kq = bo.kiem();
    if (!kq.ok) return kq;
    return { ok: true, ten: kq.ten, mime: kq.mime, co, sha256: hex(await crypto.subtle.digest('SHA-256', bo.noiDung())) };
  }

  // CHỈ staging (đường `/thu/do-tep`): chạy cả đường ống với khoá tạm rồi bỏ kết quả - đo xem một tệp lớn có lọt hạn CPU của gói không.
  thuDo(ten: string, co: number, luong: ReadableStream<Uint8Array>): Promise<KetQuaXuLy & { ban_ma?: number }> {
    return this.lanLuot(async () => {
      const bo = (this.kiem ??= new BoKiemTep(module));
      try {
        const kq = await this.nhan(bo, ten, co, luong);
        if (!kq.ok) return kq;
        const nhan: NhanTep = { don_vi: 'thu', id: 'thu', sha256: kq.sha256, co: kq.co };
        const dek = await nhapDek(crypto.getRandomValues(new Uint8Array(32)));
        let banMa = 0;
        for await (const k of maHoaTep(dek, nhan, () => bo.noiDung())) banMa += k.length;
        if (banMa !== coBanMa(co)) throw new Error('co_ban_ma_sai');
        return { ...kq, ban_ma: banMa };
      } finally {
        bo.xoa();
      }
    });
  }
}
