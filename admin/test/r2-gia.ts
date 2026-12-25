// R2 giả cho test Worker ký: get/put với điều kiện `onlyIf` (etagMatches / etagDoesNotMatch '*') như R2 thật - trượt điều kiện ⇒ put trả null.
// `truocKhiGhi` cho test chen một lượt ghi khác ngay trước put (giả lập hai bên ghi đua nhau).
export class R2Gia {
  readonly kho = new Map<string, { bin: Uint8Array; etag: string; cache: string | undefined }>();
  private dem = 0;
  truocKhiGhi: ((khoa: string) => void) | null = null;

  datTho(khoa: string, bin: Uint8Array): void {
    this.kho.set(khoa, { bin, etag: `e${String(++this.dem)}`, cache: undefined });
  }

  get(khoa: string): Promise<{ size: number; etag: string; arrayBuffer: () => Promise<ArrayBuffer> } | null> {
    const o = this.kho.get(khoa);
    if (!o) return Promise.resolve(null);
    return Promise.resolve({ size: o.bin.length, etag: o.etag, arrayBuffer: () => Promise.resolve(o.bin.slice().buffer) });
  }

  put(khoa: string, gia: Uint8Array, tuy: { onlyIf?: { etagMatches?: string; etagDoesNotMatch?: string }; httpMetadata?: { cacheControl?: string } } = {}): Promise<{ etag: string } | null> {
    this.truocKhiGhi?.(khoa);
    const cu = this.kho.get(khoa);
    const dk = tuy.onlyIf;
    if (dk?.etagDoesNotMatch === '*' && cu) return Promise.resolve(null);
    if (dk?.etagMatches !== undefined && cu?.etag !== dk.etagMatches) return Promise.resolve(null);
    const etag = `e${String(++this.dem)}`;
    this.kho.set(khoa, { bin: gia.slice(), etag, cache: tuy.httpMetadata?.cacheControl });
    return Promise.resolve({ etag });
  }

  delete(khoa: string): Promise<void> {
    this.kho.delete(khoa);
    return Promise.resolve();
  }

  la(): R2Bucket {
    return this as unknown as R2Bucket;
  }
}
