// Mã hoá tệp theo khối (dong-bo.md mục 6): mỗi tệp một khoá AES-256-GCM riêng dẫn xuất từ DEK đơn vị, khối 1 MiB để giải mã theo luồng mà mọi
// byte trả ra đều đã xác thực. Khuôn (cấu trúc STREAM):
//   "TMT1" ‖ muối 16 byte ‖ khối 0 ‖ khối 1 ‖ …   (khối = bản mã ‖ thẻ 16 byte)
//   khoá tệp = HKDF-SHA256(DEK, muối, "tmylink-tep-v1\n<don_vi>\n<id>")
//   nonce   = 7 byte 0 ‖ số khối (u32 BE) ‖ cờ khối cuối (0/1)   - không lặp vì khoá chỉ dùng cho một tệp
//   AAD     = "<sha256 bản rõ>\n<cỡ bản rõ>"
// Cắt bớt, đảo, lặp khối, hay tráo tệp giữa hai mã/đơn vị ⇒ thẻ sai. Tệp rỗng không tồn tại (bộ kiểm từ chối).

import { TRAN_TEP } from './kiem-tep';

export const KHOI = 1024 * 1024;
const THE = 16;
const MUOI = 16;
const DAU = new TextEncoder().encode('TMT1');
export const DAU_TEP = DAU.length + MUOI;

export interface NhanTep {
  don_vi: string;
  id: string;
  sha256: string;
  co: number;
}

export class LoiGiaiMa extends Error {}

// Cỡ bản rõ hợp lệ: số nguyên dương (tệp rỗng không tồn tại), trong trần. Siêu dữ liệu sai ⇒ dừng, không "giải mã" ra tệp rỗng chưa xác thực.
function kiemCo(co: number): void {
  if (!Number.isSafeInteger(co) || co < 1 || co > TRAN_TEP) throw new LoiGiaiMa('co_sai');
}

export function coBanMa(co: number): number {
  return DAU_TEP + co + Math.ceil(co / KHOI) * THE;
}

async function khoaTep(dek: CryptoKey, muoi: Uint8Array<ArrayBuffer>, n: NhanTep, viec: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const info = new TextEncoder().encode(`tmylink-tep-v1\n${n.don_vi}\n${n.id}`);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: muoi, info }, dek, { name: 'AES-GCM', length: 256 }, false, [viec]);
}

function thamSo(n: NhanTep, so: number, cuoi: boolean): SubtleCryptoEncryptAlgorithm {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setUint32(7, so);
  iv[11] = cuoi ? 1 : 0;
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${n.sha256}\n${String(n.co)}`) };
}

// `dek`: khoá HKDF (importKey 'raw' 32 byte, 'HKDF', ['deriveKey']). `roRang` trả khung nhìn MỚI mỗi lần gọi (xem BoKiemTep.noiDung).
export async function* maHoaTep(dek: CryptoKey, n: NhanTep, roRang: () => Uint8Array<ArrayBuffer>): AsyncGenerator<Uint8Array<ArrayBuffer>, void> {
  kiemCo(n.co);
  const muoi = crypto.getRandomValues(new Uint8Array(MUOI));
  const khoa = await khoaTep(dek, muoi, n, 'encrypt');
  const dau = new Uint8Array(DAU_TEP);
  dau.set(DAU);
  dau.set(muoi, DAU.length);
  yield dau;
  const soKhoi = Math.ceil(n.co / KHOI);
  for (let i = 0; i < soKhoi; i++) {
    const khoi = roRang().subarray(i * KHOI, Math.min((i + 1) * KHOI, n.co));
    yield new Uint8Array(await crypto.subtle.encrypt(thamSo(n, i, i === soKhoi - 1), khoa, khoi));
  }
}

// Giải mã theo luồng: mỗi khối ra đã xác thực. Thiếu/thừa byte hoặc thẻ sai ⇒ `LoiGiaiMa` (luồng trả về app bị cắt, app thấy sai cỡ và băm).
export async function* giaiMaTep(dek: CryptoKey, n: NhanTep, luong: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array<ArrayBuffer>, void> {
  const doc = luong.getReader();
  const khoiMa = KHOI + THE;
  let dem = new Uint8Array(khoiMa);
  let co = 0;
  let du: Uint8Array | null = null;
  // Đọc đúng `can` byte vào `dem`.
  const docDu = async (can: number): Promise<void> => {
    co = 0;
    while (co < can) {
      if (du === null || du.length === 0) {
        const { done, value } = await doc.read();
        if (done) throw new LoiGiaiMa('thieu_byte');
        du = value;
      }
      const lay = Math.min(can - co, du.length);
      dem.set(du.subarray(0, lay), co);
      du = du.subarray(lay);
      co += lay;
    }
  };
  try {
    kiemCo(n.co);
    await docDu(DAU_TEP);
    if (DAU.some((b, i) => dem[i] !== b)) throw new LoiGiaiMa('sai_khuon');
    const khoa = await khoaTep(dek, dem.slice(DAU.length, DAU_TEP), n, 'decrypt');
    const soKhoi = Math.ceil(n.co / KHOI);
    for (let i = 0; i < soKhoi; i++) {
      const cuoi = i === soKhoi - 1;
      const dai = (cuoi ? n.co - i * KHOI : KHOI) + THE;
      await docDu(dai);
      let ra: ArrayBuffer;
      try {
        ra = await crypto.subtle.decrypt(thamSo(n, i, cuoi), khoa, dem.subarray(0, dai));
      } catch {
        throw new LoiGiaiMa('sai_the');
      }
      yield new Uint8Array(ra);
    }
    // Mọi byte đã trả đều đã xác thực; thừa byte vẫn là lỗi ⇒ bên gọi phải làm ĐỨT phản hồi, không kết thúc bình thường.
    let con: Uint8Array | null = du;
    for (;;) {
      if (con !== null && con.length > 0) throw new LoiGiaiMa('thua_byte');
      const r = await doc.read();
      if (r.done) break;
      con = r.value;
    }
  } finally {
    dem = new Uint8Array(0);
    await doc.cancel().catch(() => undefined);
  }
}
