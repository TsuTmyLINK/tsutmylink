import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { taoBoKiemUrl } from '../worker/kiem-url';

const kiem = taoBoKiemUrl(new WebAssembly.Module(readFileSync(new URL('../worker/gen/kiem-url.wasm', import.meta.url))));
const vector = JSON.parse(readFileSync(new URL('../../crates/tmylink-url/tests/vectors.json', import.meta.url), 'utf8')) as { url: string; ket: string }[];

describe('bộ kiểm liên kết (WASM)', () => {
  it('khớp test vector của lõi', () => {
    expect(vector.length).toBeGreaterThan(50);
    for (const v of vector) expect(kiem(v.url), v.url).toBe(v.ket);
  });
  it('từ chối chuỗi quá dài và nửa cặp thay thế', () => {
    expect(kiem(`https://a.gov.vn/${'x'.repeat(9000)}`)).toBe('cu-phap');
    expect(kiem('https://a.gov.vn/\ud800')).toBe('cu-phap');
  });
});
