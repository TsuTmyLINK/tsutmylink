// Trường "thông tin sổ" của văn bản: kiểm + chuẩn hoá từng trường (dong-bo.md mục 1). Trường giao việc/tiến độ thêm ở TT2/TT5 theo cùng khuôn.
import { chuoi, coDauHieuMat, laNgay } from './chuan-hoa';
import type { MaLoi } from './phan-hoi';

export type GiaTri = string | number | null;

export class LoiTruong extends Error {
  constructor(
    readonly ma: MaLoi,
    readonly truong: string,
  ) {
    super(`${ma}:${truong}`);
  }
}

type KiemTruong = (x: unknown) => GiaTri;

function chuoiCoTran(tran: number, batBuocCo = false): (ten: string) => KiemTruong {
  return (ten) => (x) => {
    const s = chuoi(x, tran);
    if (s === null || (batBuocCo && s === '')) throw new LoiTruong('du_lieu_sai', ten);
    return s;
  };
}

function ngayHoacRong(ten: string): KiemTruong {
  return (x) => {
    if (x === null) return null;
    if (!laNgay(x)) throw new LoiTruong('du_lieu_sai', ten);
    return x;
  };
}

export const TRUONG_SO: Readonly<Record<string, KiemTruong>> = {
  chieu: (x) => {
    if (x !== 'den' && x !== 'di') throw new LoiTruong('du_lieu_sai', 'chieu');
    return x;
  },
  so_ky_hieu: chuoiCoTran(100)('so_ky_hieu'),
  ngay_ban_hanh: ngayHoacRong('ngay_ban_hanh'),
  ngay_den: ngayHoacRong('ngay_den'),
  co_quan_ban_hanh: chuoiCoTran(300)('co_quan_ban_hanh'),
  trich_yeu: chuoiCoTran(2000, true)('trich_yeu'),
  do_khan: (x) => {
    if (x !== 0 && x !== 1 && x !== 2) throw new LoiTruong('du_lieu_sai', 'do_khan');
    return x;
  },
  ghi_chu_so: chuoiCoTran(4000)('ghi_chu_so'),
};

// Trường chữ tự do phải qua bộ lọc dấu hiệu độ mật (ADR-0022 mục 2.7). Giao việc thêm `y_kien_chi_dao` ở TT2.
export const TRUONG_LOC_MAT: readonly string[] = ['trich_yeu', 'ghi_chu_so', 'so_ky_hieu', 'co_quan_ban_hanh'];

// Kiểm `du_lieu` của lệnh: chỉ các trường `duocPhep`, mỗi trường đúng khuôn. Lỗi khuôn ⇒ `truong_la`/`du_lieu_sai`; dấu hiệu mật ⇒
// `nghi_van_ban_mat` (kiểm SAU quyền, theo thứ tự dong-bo.md mục 3 - nên trả riêng `mat` để bên gọi quyết thời điểm).
export function kiemTruongSo(duLieu: Record<string, unknown>, duocPhep: readonly string[]): { gt: Record<string, GiaTri>; mat: boolean } {
  const gt: Record<string, GiaTri> = {};
  let mat = false;
  for (const [k, x] of Object.entries(duLieu)) {
    const kiem = Object.hasOwn(TRUONG_SO, k) ? TRUONG_SO[k] : undefined;
    if (kiem === undefined || !duocPhep.includes(k)) throw new LoiTruong('truong_la', k.slice(0, 40));
    const v = kiem(x);
    if (typeof v === 'string' && TRUONG_LOC_MAT.includes(k) && coDauHieuMat(v)) mat = true;
    gt[k] = v;
  }
  return { gt, mat };
}
