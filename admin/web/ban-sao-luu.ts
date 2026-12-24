// Đọc bản sao lưu đơn vị đã giải mã age (gzip của các dòng JSON - server/src/ban-sao-luu.ts) ngay trong trình duyệt: chỉ lấy dòng đầu và dòng
// cuối để biết đơn vị, ngày, băm trước khi gửi. Đọc theo luồng, không giữ cả tệp trong bộ nhớ; nội dung ở giữa không hiện ra đâu.

export interface TomTatBan {
  don_vi: string;
  luc: number;
  bam: string;
}

// Trần của máy chủ nhận yêu cầu (Cloudflare 100 MB); khớp worker/don-vi.ts `THAN_KHOI_PHUC_TOI_DA`.
export const BAN_TOI_DA = 95 * 1024 * 1024;

export async function docTomTat(tep: Blob): Promise<TomTatBan | null> {
  const doc = tep
    .stream()
    .pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
    .getReader();
  const giai = new TextDecoder();
  let dau = '';
  let cuoi = '';
  try {
    for (;;) {
      const { done, value } = await doc.read();
      const s = done ? giai.decode() : giai.decode(value, { stream: true });
      if (dau.length < 1024) dau += s.slice(0, 1024);
      // Dòng cuối là `{"het":true,"bam":"…"}` (chưa tới 200 ký tự).
      cuoi = (cuoi + s).slice(-256);
      if (done) break;
    }
    const a = JSON.parse(dau.split('\n', 1)[0] ?? '') as Record<string, unknown>;
    const z = JSON.parse(cuoi.trimEnd().split('\n').at(-1) ?? '') as Record<string, unknown>;
    if (a['v'] !== 2 || typeof a['don_vi'] !== 'string' || typeof a['luc'] !== 'number') return null;
    if (z['het'] !== true || typeof z['bam'] !== 'string' || !/^[0-9a-f]{64}$/.test(z['bam'])) return null;
    return { don_vi: a['don_vi'], luc: a['luc'], bam: z['bam'] };
  } catch {
    return null;
  }
}
