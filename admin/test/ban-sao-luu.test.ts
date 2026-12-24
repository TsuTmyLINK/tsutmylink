import { describe, expect, it } from 'vitest';
import { docTomTat } from '../web/ban-sao-luu';

const nen = async (s: string): Promise<Blob> => new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
const DAU = `${JSON.stringify({ v: 2, dinh_dang: 'tsutmylink-don-vi', don_vi: 'dv-1', luc: 5, luoc_do: 7, seq: 1 })}\n`;
const CUOI = `${JSON.stringify({ het: true, bam: 'ab'.repeat(32) })}\n`;

describe('tóm tắt bản sao lưu ở trình duyệt', () => {
  it('đọc đúng đầu và cuối của tệp dài; giữa có ký tự nhiều byte', async () => {
    const giua = `${JSON.stringify(['Trích yếu tiếng Việt ợ ữ'])}\n`.repeat(50_000);
    expect(await docTomTat(await nen(DAU + giua + CUOI))).toEqual({ don_vi: 'dv-1', luc: 5, bam: 'ab'.repeat(32) });
  });

  it('tệp chưa giải mã, cụt, bản cũ, thiếu dòng kết ⇒ null', async () => {
    const du = await nen(DAU + CUOI);
    for (const b of [new Blob(['age-encryption.org/v1']), new Blob([]), du.slice(0, du.size - 12), await nen(DAU), await nen('{"v":1}'), await nen(DAU.replace('"v":2', '"v":1') + CUOI)]) expect(await docTomTat(b)).toBeNull();
  });
});
