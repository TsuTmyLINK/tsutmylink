import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHU_KY_BYTE, docSoDaKy, dungJson, ghep, kyBanPhat, LoiDinhDang, nhapKhoaKy, TRAN_JSON_BYTE, type NoiDungBanPhat } from '../ky/dinh-dang';

// Khoá THỬ, rõ ràng là giả (suy từ một chuỗi cố định, công khai trong repo): chỉ để vector ổn định. Không phải khoá thật.
const hatGiong = (nhan: string) => createHash('sha256').update(nhan).digest();
const PKCS8_TIEN_TO = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);
const pkcs8 = (nhan: string): Uint8Array<ArrayBuffer> => {
  const ra = new Uint8Array(48);
  ra.set(PKCS8_TIEN_TO, 0);
  ra.set(hatGiong(nhan), 16);
  return ra;
};
const congKhai = (nhan: string) => {
  const spki = createPublicKey(createPrivateKey({ key: pkcs8(nhan), format: 'der', type: 'pkcs8' })).export({ format: 'der', type: 'spki' });
  return new Uint8Array(spki.subarray(spki.length - 32));
};
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const NHAN_THU = 'tsutmylink-danh-ba-khoa-thu-khong-phai-bi-mat';
const NHAN_LA = 'tsutmylink-danh-ba-khoa-la-khong-phai-bi-mat';
const DUONG_VECTOR = new URL('../../crates/tmylink-core/tests/danh-ba-ky-vectors.json', import.meta.url);
const QUA_AN_TOAN = Number.MAX_SAFE_INTEGER + 1;

const ND: NoiDungBanPhat = {
  so: 7,
  phatLuc: '2026-12-17T03:00:00.000Z',
  nhom: [{ khoa: 'g1', ten: 'Cổng thông tin', bieu_tuong: 'globe', thu_tu: 1 }],
  muc: [{ khoa: 'm1', nhom: 'g1', ten: 'Cổng tỉnh', mo_ta: 'Trang chủ', url: 'https://example.gov.vn/', tu_khoa: ['cổng', 'tỉnh'], sso: false, thu_tu: 1 }],
};
const khoaThu = await nhapKhoaKy(b64(pkcs8(NHAN_THU)));
const khoaLa = await nhapKhoaKy(b64(pkcs8(NHAN_LA)));
const kyBytes = async (khoa: CryptoKey, json: Uint8Array<ArrayBuffer>) => ghep(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, khoa, json)), json);
const kyTho = (khoa: CryptoKey, o: unknown) => kyBytes(khoa, new TextEncoder().encode(JSON.stringify(o)));
const dungThu = { san_pham: 'tsutmylink', loai: 'danh-ba', dinh_dang: 1, so: 7, phat_luc: ND.phatLuc, nhom: ND.nhom, muc: ND.muc };
const kyBan = () => kyBanPhat(khoaThu, ND);

describe('định dạng bản phát danh bạ', () => {
  it('JSON chuẩn hoá: khoá sắp tăng dần, gọn, ổn định', () => {
    const a = new TextDecoder().decode(dungJson(ND));
    expect(a.startsWith('{"dinh_dang":1,"loai":"danh-ba","muc":[')).toBe(true);
    expect(a).not.toMatch(/\n/);
    expect(dungJson({ ...ND, muc: [{ url: 'https://example.gov.vn/', ten: 'x' }] })).toEqual(dungJson({ ...ND, muc: [{ ten: 'x', url: 'https://example.gov.vn/' }] }));
  });
  it('từ chối số, thời điểm, chuỗi, kiểu và kích thước sai', () => {
    for (const so of [0, -1, 1.5, Number.NaN, QUA_AN_TOAN]) expect(() => dungJson({ ...ND, so })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, phatLuc: '17/12/2026' })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ ten: '\ud800' }] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ so: 1.5 }] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ x: undefined }] })).toThrow(LoiDinhDang);
    // Khoá __proto__ (JSON.parse tạo khoá riêng), khoá chỉ số, hoa, và object không thuần phải bị từ chối chứ không bỏ im lặng.
    expect(() => dungJson({ ...ND, muc: [JSON.parse('{"__proto__":{"x":1},"a":2}') as Record<string, unknown>] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ '10': 1 }] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ Ten: 'x' }] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ d: new Date(0) }] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ d: new Map() }] })).toThrow(LoiDinhDang);
    expect(() => dungJson({ ...ND, muc: [{ ten: 'x'.repeat(TRAN_JSON_BYTE) }] })).toThrow(LoiDinhDang);
  });
  it('khoá ký hỏng ⇒ LoiDinhDang, không ném lỗi lạ', async () => {
    await expect(nhapKhoaKy('không phải base64!')).rejects.toThrow(LoiDinhDang);
    await expect(nhapKhoaKy(b64(new Uint8Array(20)))).rejects.toThrow(LoiDinhDang);
  });
  it('ký rồi đọc lại số bằng khoá công khai; khoá lạ hoặc byte sửa ⇒ null', async () => {
    const bin = await kyBan();
    const pub = await crypto.subtle.importKey('raw', congKhai(NHAN_THU), { name: 'Ed25519' }, false, ['verify']);
    const pubLa = await crypto.subtle.importKey('raw', congKhai(NHAN_LA), { name: 'Ed25519' }, false, ['verify']);
    expect(await docSoDaKy(bin, [pub])).toBe(7);
    expect(await docSoDaKy(bin, [pubLa, pub])).toBe(7);
    expect(await docSoDaKy(bin, [pubLa])).toBeNull();
    expect(await docSoDaKy(bin, [])).toBeNull();
    const sua = bin.slice();
    sua[CHU_KY_BYTE + 5] = (sua[CHU_KY_BYTE + 5] ?? 0) ^ 1;
    expect(await docSoDaKy(sua, [pub])).toBeNull();
    expect(await docSoDaKy(bin.subarray(0, 40), [pub])).toBeNull();
  });
  it('Ed25519 tất định: ký hai lần ra cùng byte', async () => {
    expect(await kyBan()).toEqual(await kyBan());
  });
});

describe('vector chung với lõi Rust (crates/tmylink-core/tests/danh-ba-ky-vectors.json)', () => {
  it('tệp vector khớp byte do Worker tạo (GHI_VECTOR=1 để ghi lại)', async () => {
    const hop = await kyBan();
    const sua = (bin: Uint8Array, i: number) => {
      const c = bin.slice();
      c[i] = (c[i] ?? 0) ^ 1;
      return c;
    };
    const ca: { ten: string; ket: string; so?: number; bin: Uint8Array }[] = [
      { ten: 'hop-le', ket: 'ok', so: 7, bin: hop },
      { ten: 'sua-mot-byte-json', ket: 'bad-signature', bin: sua(hop, CHU_KY_BYTE + 10) },
      { ten: 'sua-mot-byte-chu-ky', ket: 'bad-signature', bin: sua(hop, 3) },
      { ten: 'khoa-la', ket: 'bad-signature', bin: await kyBanPhat(khoaLa, ND) },
      { ten: 'cat-ngan-con-chu-ky', ket: 'malformed', bin: hop.subarray(0, CHU_KY_BYTE) },
      { ten: 'rong', ket: 'malformed', bin: new Uint8Array(0) },
      { ten: 'chu-ky-dung-json-hong', ket: 'invalid-json', bin: await kyBytes(khoaThu, new TextEncoder().encode('{"so":')) },
      { ten: 'sai-san-pham', ket: 'wrong-product', bin: await kyTho(khoaThu, { ...dungThu, san_pham: 'khac' }) },
      { ten: 'sai-loai', ket: 'wrong-kind', bin: await kyTho(khoaThu, { ...dungThu, loai: 'ban-ke' }) },
      { ten: 'dinh-dang-2', ket: 'unsupported-format', bin: await kyTho(khoaThu, { ...dungThu, dinh_dang: 2 }) },
      { ten: 'so-0', ket: 'bad-number', bin: await kyTho(khoaThu, { ...dungThu, so: 0 }) },
      { ten: 'so-qua-an-toan', ket: 'bad-number', bin: await kyTho(khoaThu, { ...dungThu, so: QUA_AN_TOAN }) },
      { ten: 'truong-la', ket: 'invalid-json', bin: await kyTho(khoaThu, { ...dungThu, bat_giam_sat: true }) },
      { ten: 'so-lon-nhat-an-toan', ket: 'ok', so: Number.MAX_SAFE_INTEGER, bin: await kyTho(khoaThu, { ...dungThu, so: Number.MAX_SAFE_INTEGER }) },
      { ten: 'so-am', ket: 'invalid-json', bin: await kyTho(khoaThu, { ...dungThu, so: -1 }) },
      { ten: 'so-thuc', ket: 'invalid-json', bin: await kyTho(khoaThu, { ...dungThu, so: 7.5 }) },
      { ten: 'dinh-dang-chuoi', ket: 'invalid-json', bin: await kyTho(khoaThu, { ...dungThu, dinh_dang: '1' }) },
      { ten: 'phat-luc-sai', ket: 'bad-issued-at', bin: await kyTho(khoaThu, { ...dungThu, phat_luc: '17/12/2026' }) },
      { ten: 'khoa-trung-cap-dinh', ket: 'invalid-json', bin: await kyBytes(khoaThu, new TextEncoder().encode(JSON.stringify(dungThu).replace('"so":7,', '"so":7,"so":8,'))) },
      { ten: 'thieu-muc', ket: 'invalid-json', bin: await kyTho(khoaThu, { ...dungThu, muc: undefined }) },
    ];
    const ra = {
      ghi_chu: 'Sinh bởi admin/test/ky.test.ts (GHI_VECTOR=1). Khoá thử suy từ chuỗi công khai, KHÔNG phải bí mật.',
      khoa_cong_khai: b64url(congKhai(NHAN_THU)),
      ca: ca.map((c) => ({ ...c, bin: b64(c.bin) })),
    };
    const chu = `${JSON.stringify(ra, null, 1)}\n`;
    if (process.env.GHI_VECTOR === '1') writeFileSync(DUONG_VECTOR, chu);
    expect(readFileSync(DUONG_VECTOR, 'utf8')).toBe(chu);
  });
});
