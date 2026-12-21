// Trường của văn bản: kiểm + chuẩn hoá KHUÔN từng trường (dong-bo.md mục 1). Ràng buộc tham chiếu (người/bộ phận có thật, hoạt động, người
// chủ trì thuộc bộ phận chủ trì, hạn ≥ ngày nhận) kiểm trong Durable Object vì cần dữ liệu. Trường tiến độ thêm ở TT4/TT5 theo cùng khuôn.
import { chuoi, coDauHieuMat, laNgay, laUuidV7 } from './chuan-hoa';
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

function idHoacRong(ten: string): KiemTruong {
  return (x) => {
    if (x === null) return null;
    if (!laUuidV7(x)) throw new LoiTruong('du_lieu_sai', ten);
    return x;
  };
}

// Mảng mã định danh: không trùng, trong trần; lưu dạng JSON (giữ thứ tự người dùng chọn).
function mangId(ten: string, tran: number): KiemTruong {
  return (x) => {
    if (!Array.isArray(x) || x.length > tran || !x.every(laUuidV7) || new Set(x).size !== x.length) throw new LoiTruong('du_lieu_sai', ten);
    return JSON.stringify(x);
  };
}

// Trường giao việc (quyen.json `giao_viec`, `phan_phoi`, `chia_se`).
export const TRUONG_GIAO: Readonly<Record<string, KiemTruong>> = {
  bo_phan_chu_tri: idHoacRong('bo_phan_chu_tri'),
  nguoi_chu_tri: idHoacRong('nguoi_chu_tri'),
  bo_phan_phoi_hop: mangId('bo_phan_phoi_hop', 50),
  nguoi_phoi_hop: mangId('nguoi_phoi_hop', 100),
  lanh_dao_chi_dao: idHoacRong('lanh_dao_chi_dao'),
  y_kien_chi_dao: chuoiCoTran(4000)('y_kien_chi_dao'),
  han_xu_ly: ngayHoacRong('han_xu_ly'),
  ket_qua_du_kien: chuoiCoTran(2000)('ket_qua_du_kien'),
  chia_se: mangId('chia_se', 100),
};

const TRUONG_VB: Readonly<Record<string, KiemTruong>> = { ...TRUONG_SO, ...TRUONG_GIAO };

// Trường chữ tự do phải qua bộ lọc dấu hiệu độ mật (ADR-0022 mục 2.7).
export const TRUONG_LOC_MAT: readonly string[] = ['trich_yeu', 'ghi_chu_so', 'so_ky_hieu', 'co_quan_ban_hanh', 'y_kien_chi_dao', 'ket_qua_du_kien'];

// Kiểm `du_lieu` của lệnh: chỉ các trường `duocPhep`, mỗi trường đúng khuôn. Lỗi khuôn ⇒ `truong_la`/`du_lieu_sai`; dấu hiệu mật ⇒
// `nghi_van_ban_mat` (kiểm SAU quyền, theo thứ tự dong-bo.md mục 3 - nên trả riêng `mat` để bên gọi quyết thời điểm).
export function kiemTruongSo(duLieu: Record<string, unknown>, duocPhep: readonly string[]): { gt: Record<string, GiaTri>; mat: boolean } {
  const gt: Record<string, GiaTri> = {};
  let mat = false;
  for (const [k, x] of Object.entries(duLieu)) {
    const kiem = Object.hasOwn(TRUONG_VB, k) ? TRUONG_VB[k] : undefined;
    if (kiem === undefined || !duocPhep.includes(k)) throw new LoiTruong('truong_la', k.slice(0, 40));
    const v = kiem(x);
    if (typeof v === 'string' && TRUONG_LOC_MAT.includes(k) && coDauHieuMat(v)) mat = true;
    gt[k] = v;
  }
  return { gt, mat };
}
