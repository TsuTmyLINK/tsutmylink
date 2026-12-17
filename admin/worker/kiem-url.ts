// Bộ kiểm liên kết danh bạ: CHÍNH mã của app (crates/tmylink-url) biên dịch sang WASM, không viết lại bằng TypeScript.
export type KetKiemUrl = 'dat' | 'cu-phap' | 'noi-bo' | 'bi-mat';

const KET: readonly KetKiemUrl[] = ['dat', 'cu-phap', 'noi-bo', 'bi-mat'];
const CO_DEM = 8192; // khớp CO_DEM trong crates/tmylink-url-wasm

interface Xuat {
  memory: WebAssembly.Memory;
  vung_dem: () => number;
  kiem: (dai: number) => number;
}

export function taoBoKiemUrl(module: WebAssembly.Module): (url: string) => KetKiemUrl {
  const w = new WebAssembly.Instance(module, {}).exports as unknown as Xuat;
  return (url) => {
    const byte = new TextEncoder().encode(url);
    // Chuỗi có nửa cặp thay thế sẽ bị mã hoá thành U+FFFD (khác chuỗi được lưu) ⇒ từ chối.
    if (byte.length > CO_DEM || /\p{Cs}/u.test(url)) return 'cu-phap';
    new Uint8Array(w.memory.buffer, w.vung_dem(), byte.length).set(byte);
    // Mã lạ ⇒ đóng khi lỗi.
    return KET[w.kiem(byte.length)] ?? 'cu-phap';
  };
}
