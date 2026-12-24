// Khoá dữ liệu của đơn vị (ADR-0022 mục 2.3, TT6): mỗi đơn vị một DEK 32 byte ngẫu nhiên, chỉ lưu ở dạng BỌC bằng khoá chủ KEK (secret
// `KEK_TEP`) trong Durable Object của đơn vị và bản sao lưu. Lộ R2 hay bản sao lưu mà không có KEK thì không đọc được tệp. DEK trần chỉ tồn tại
// trong bộ nhớ của `DonVi` lúc sinh/bọc lại và của `XuLyTep` lúc xử lý tệp - không qua RPC, không ghi nhật ký.
//   KEK_TEP = "<số>:<base64 32 byte>[,<số>:<base64>...]"; khoá ĐẦU dùng để bọc, khoá sau chỉ để mở bản bọc cũ khi đang xoay.
//   bản bọc = base64(nonce 12 byte ‖ AES-256-GCM(KEK, DEK)), AAD "tmylink-dek-v1\n<don_vi>\n<số KEK>"

export interface BocDek {
  kek: number;
  boc: string;
}

interface Kek {
  so: number;
  tho: Uint8Array<ArrayBuffer>;
}

// Thông điệp lỗi KHÔNG chứa giá trị.
export class LoiKhoa extends Error {}

function tuB64(s: string): Uint8Array<ArrayBuffer> {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  } catch {
    throw new LoiKhoa('b64_sai');
  }
}

export function docKek(s: string | undefined): [Kek, ...Kek[]] {
  if (s === undefined || s === '') throw new LoiKhoa('thieu_kek');
  const ds = s.split(',').map((p): Kek => {
    const m = /^([1-9][0-9]{0,5}):([A-Za-z0-9+/]{43}=)$/.exec(p.trim());
    if (m === null) throw new LoiKhoa('kek_sai_khuon');
    return { so: Number(m[1]), tho: tuB64(m[2] ?? '') };
  });
  const [dau, ...sau] = ds;
  if (dau === undefined || ds.some((k) => k.tho.length !== 32) || new Set(ds.map((k) => k.so)).size !== ds.length) throw new LoiKhoa('kek_sai_khuon');
  return [dau, ...sau];
}

function thamSo(iv: Uint8Array<ArrayBuffer>, donVi: string, so: number): SubtleCryptoEncryptAlgorithm {
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`tmylink-dek-v1\n${donVi}\n${String(so)}`) };
}

export async function bocDek(kek: Kek, donVi: string, dek: Uint8Array<ArrayBuffer>): Promise<BocDek> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const khoa = await crypto.subtle.importKey('raw', kek.tho, 'AES-GCM', false, ['encrypt']);
  const ma = new Uint8Array(await crypto.subtle.encrypt(thamSo(iv, donVi, kek.so), khoa, dek));
  return { kek: kek.so, boc: btoa(String.fromCharCode(...iv, ...ma)) };
}

export async function moBocDek(ds: readonly Kek[], donVi: string, b: BocDek): Promise<Uint8Array<ArrayBuffer>> {
  const kek = ds.find((k) => k.so === b.kek);
  if (kek === undefined) throw new LoiKhoa('khong_co_kek');
  const tho = tuB64(b.boc);
  const khoa = await crypto.subtle.importKey('raw', kek.tho, 'AES-GCM', false, ['decrypt']);
  try {
    return new Uint8Array(await crypto.subtle.decrypt(thamSo(tho.slice(0, 12), donVi, kek.so), khoa, tho.slice(12)));
  } catch {
    throw new LoiKhoa('boc_sai');
  }
}

export async function taoDek(kek: Kek, donVi: string): Promise<BocDek> {
  return bocDek(kek, donVi, crypto.getRandomValues(new Uint8Array(32)));
}
