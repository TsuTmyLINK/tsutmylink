// Định dạng tệp bản phát Danh bạ (ADR-0019 mục 2.4): MỘT tệp = 64 byte chữ ký Ed25519 + JSON được ký.
// Chữ ký phủ TOÀN BỘ byte JSON. Phần được ký mang tên sản phẩm, loại dữ liệu, phiên bản định dạng, số phát hành, lúc phát.
// JSON chuẩn hoá (khoá snake_case ASCII sắp tăng dần, gọn, số nguyên) để cùng đầu vào luôn ra cùng byte; app kiểm theo byte nhận, không dựng lại.
// Mô-đun thuần (không I/O, không binding) để test vector dùng chung với lõi Rust.

export const SAN_PHAM = 'tsutmylink';
export const LOAI = 'danh-ba';
export const DINH_DANG = 1;
export const CHU_KY_BYTE = 64;
// Trần phần JSON được ký (ADR-0019 mục 2.4: 512 KiB).
export const TRAN_JSON_BYTE = 512 * 1024;
// Số phát hành phải là số nguyên an toàn của JavaScript (app đọc bằng u64 nhưng Worker làm việc bằng number).
export const SO_TOI_DA = Number.MAX_SAFE_INTEGER;

export interface NoiDungBanPhat {
  so: number;
  phatLuc: string;
  nhom: readonly Record<string, unknown>[];
  muc: readonly Record<string, unknown>[];
}

export class LoiDinhDang extends Error {}

// Khoá object chỉ là snake_case ASCII: không `__proto__`, không khoá dạng chỉ số (JSON.stringify xếp khác thứ tự), sắp theo byte = theo UTF-16.
const KHOA_HOP_LE = /^[a-z][a-z0-9_]*$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function chuanHoa(v: unknown, sau = 0): unknown {
  if (sau > 8) throw new LoiDinhDang('qua-sau');
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new LoiDinhDang('so-khong-nguyen');
    return v;
  }
  if (typeof v === 'string') {
    // Nửa cặp thay thế không mã hoá được sang UTF-8 nguyên vẹn ⇒ bản phát sai lệch giữa các bên đọc.
    if (/\p{Cs}/u.test(v)) throw new LoiDinhDang('chuoi-hong');
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => chuanHoa(x, sau + 1));
  if (typeof v === 'object') {
    // Chỉ object thuần: Date/Map/Set/Uint8Array... sẽ bị chuẩn hoá thành {} và mất nội dung im lặng.
    const goc = Object.getPrototypeOf(v) as unknown;
    if (goc !== Object.prototype && goc !== null) throw new LoiDinhDang('kieu-la');
    const kq: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      if (!KHOA_HOP_LE.test(k)) throw new LoiDinhDang('khoa-la');
      const x = (v as Record<string, unknown>)[k];
      if (x === undefined) throw new LoiDinhDang('gia-tri-undefined');
      kq[k] = chuanHoa(x, sau + 1);
    }
    return kq;
  }
  throw new LoiDinhDang('kieu-la');
}

// Dựng byte JSON được ký. Ném LoiDinhDang khi vi phạm lược đồ cơ bản hoặc vượt trần.
export function dungJson(nd: NoiDungBanPhat): Uint8Array<ArrayBuffer> {
  if (!Number.isSafeInteger(nd.so) || nd.so < 1) throw new LoiDinhDang('so');
  if (!ISO_UTC.test(nd.phatLuc)) throw new LoiDinhDang('phat-luc');
  const goc = { san_pham: SAN_PHAM, loai: LOAI, dinh_dang: DINH_DANG, so: nd.so, phat_luc: nd.phatLuc, nhom: nd.nhom, muc: nd.muc };
  const byte = new TextEncoder().encode(JSON.stringify(chuanHoa(goc)));
  if (byte.length > TRAN_JSON_BYTE) throw new LoiDinhDang('qua-lon');
  return byte;
}

export function ghep(chuKy: Uint8Array, json: Uint8Array): Uint8Array<ArrayBuffer> {
  if (chuKy.length !== CHU_KY_BYTE) throw new LoiDinhDang('chu-ky');
  const ra = new Uint8Array(CHU_KY_BYTE + json.length);
  ra.set(chuKy, 0);
  ra.set(json, CHU_KY_BYTE);
  return ra;
}

// Khoá ký: PKCS8 Ed25519 (secret của Worker ký, base64 chuẩn). Import không-xuất-được, chỉ dùng `sign`.
export async function nhapKhoaKy(pkcs8B64: string): Promise<CryptoKey> {
  let der: Uint8Array<ArrayBuffer>;
  try {
    der = Uint8Array.from(atob(pkcs8B64.trim()), (c) => c.charCodeAt(0));
  } catch {
    throw new LoiDinhDang('khoa-hong');
  }
  try {
    return await crypto.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
  } catch {
    throw new LoiDinhDang('khoa-hong');
  }
}

export async function kyBanPhat(khoa: CryptoKey, nd: NoiDungBanPhat): Promise<Uint8Array<ArrayBuffer>> {
  const json = dungJson(nd);
  const chuKy = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, khoa, json));
  return ghep(chuKy, json);
}

// Số phát hành đọc từ tệp ĐÃ CÓ trên R2 (để lấy max). Thử từng khoá công khai (đang dùng + dự phòng, sau khi xoay khoá bản cũ do khoá kia ký).
// `null` = CÓ tệp nhưng không kiểm được: người gọi PHẢI huỷ lượt phát (đóng khi lỗi), TUYỆT ĐỐI không coi là "chưa có bản"/số 0 -
// làm vậy sẽ cho số lùi (ADR-0019 mục 2.4). Chưa có tệp là trường hợp người gọi tự phân biệt trước khi gọi hàm này.
export async function docSoDaKy(bin: Uint8Array<ArrayBuffer>, khoaCongKhai: readonly CryptoKey[]): Promise<number | null> {
  if (bin.length <= CHU_KY_BYTE || bin.length > CHU_KY_BYTE + TRAN_JSON_BYTE) return null;
  const json = bin.subarray(CHU_KY_BYTE);
  const chuKy = bin.subarray(0, CHU_KY_BYTE);
  let hopLe = false;
  for (const k of khoaCongKhai) {
    if (await crypto.subtle.verify({ name: 'Ed25519' }, k, chuKy, json)) {
      hopLe = true;
      break;
    }
  }
  if (!hopLe) return null;
  try {
    const o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)) as { san_pham?: unknown; loai?: unknown; dinh_dang?: unknown; so?: unknown };
    if (o.san_pham !== SAN_PHAM || o.loai !== LOAI || o.dinh_dang !== DINH_DANG) return null;
    return typeof o.so === 'number' && Number.isSafeInteger(o.so) && o.so >= 1 ? o.so : null;
  } catch {
    return null;
  }
}
