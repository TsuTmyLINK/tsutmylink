// Sao lưu hằng ngày (ADR-0022 mục 2.9): mỗi DO tự đặt Alarm 02:30 giờ Việt Nam, xuất dữ liệu của mình, mã hoá `age` bằng khoá CÔNG KHAI (khoá
// riêng không ở máy chủ), ghi R2 riêng `<don_vi>/<YYYY-MM-DD>/<luc>.ndjson.gz.age` (không ghi đè), ghi siêu dữ liệu (seq, băm) vào D1 để cảnh báo khi
// một đơn vị không sao lưu được. Dùng Alarm thay Cron Trigger: tài khoản gói Free chỉ có 5 cron cho mọi Worker, và Alarm chạy song song theo đơn vị.
import { Encrypter } from 'age-encryption';
import type { DonVi } from './don-vi';
import type { Env } from './env';

export interface KetQuaSaoLuu {
  don_vi: string;
  khoa_r2: string | null;
  seq: number | null;
  bam: string | null;
  ket_qua: 'dat' | 'loi' | 'bo_qua';
}

const GIO_VN_MS = 7 * 3600 * 1000;
// 02:30 giờ Việt Nam = 19:30 UTC hôm trước.
const MOC_TRONG_NGAY_VN_MS = (2 * 60 + 30) * 60 * 1000;
const NGAY_MS = 24 * 3600 * 1000;

export function ngayVietNam(ms: number): string {
  return new Date(ms + GIO_VN_MS).toISOString().slice(0, 10);
}

// Mốc 02:30 giờ Việt Nam kế tiếp, NGHIÊM NGẶT sau `ms`.
export function lanSaoLuuKe(ms: number): number {
  const dauNgayVn = Math.floor((ms + GIO_VN_MS) / NGAY_MS) * NGAY_MS - GIO_VN_MS;
  const moc = dauNgayVn + MOC_TRONG_NGAY_VN_MS;
  return moc > ms ? moc : moc + NGAY_MS;
}

export function khoaCongKhaiHopLe(k: string): boolean {
  return /^age1[02-9ac-hj-np-z]{58}$/.test(k);
}

// Mã hoá theo luồng: không giữ bản rõ hay bản mã trọn vẹn trong bộ nhớ.
export async function maHoaLuong(nguoiNhan: string, ro: ReadableStream<Uint8Array>): Promise<ReadableStream<Uint8Array>> {
  if (!khoaCongKhaiHopLe(nguoiNhan)) throw new Error('SAO_LUU_NGUOI_NHAN không phải khoá công khai age');
  const ma = new Encrypter();
  ma.addRecipient(nguoiNhan);
  return ma.encrypt(ro);
}

export function nenGzip(ro: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  return ro.pipeThrough(new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
}

// R2 đòi mọi phần (trừ phần cuối) cùng cỡ và >= 5 MiB.
const CO_PHAN = 8 * 1024 * 1024;

// Tải một luồng chưa biết độ dài lên R2. `duyet` chạy khi đã tải hết, trước khi đối tượng hiện ra: trả `false` ⇒ bỏ lượt tải.
export async function taiNhieuPhan(kho: R2Bucket, khoa: string, meta: Record<string, string>, luong: ReadableStream<Uint8Array>, duyet: () => boolean): Promise<boolean> {
  const len = await kho.createMultipartUpload(khoa, { customMetadata: meta });
  const doc = luong.getReader();
  try {
    const phan: R2UploadedPart[] = [];
    let dem = new Uint8Array(CO_PHAN);
    let co = 0;
    const gui = async (): Promise<void> => {
      phan.push(await len.uploadPart(phan.length + 1, dem.subarray(0, co)));
      dem = new Uint8Array(CO_PHAN);
      co = 0;
    };
    for (;;) {
      const { done, value } = await doc.read();
      if (done) break;
      for (let o = 0; o < value.byteLength; ) {
        const n = Math.min(value.byteLength - o, CO_PHAN - co);
        dem.set(value.subarray(o, o + n), co);
        co += n;
        o += n;
        if (co === CO_PHAN) await gui();
      }
    }
    if (co > 0) await gui();
    if (!duyet()) {
      await len.abort();
      return false;
    }
    await len.complete(phan);
    return true;
  } catch (e) {
    await doc.cancel().catch(() => undefined);
    await len.abort().catch(() => undefined);
    throw e;
  }
}

export function stubDonVi(env: Env, doTen: string): DurableObjectStub<DonVi> {
  return env.DON_VI.get(env.DON_VI.idFromName(doTen), { locationHint: 'apac' });
}
