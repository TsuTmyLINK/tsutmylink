// Cổng `QuanTriApi` giả cho test trang quản trị: ghi lại MỌI lượt gọi (hàm + tác nhân + đối số) để kiểm ánh xạ tác nhân, và trả kết quả
// cấu hình được (`tra`). Khuôn khớp server/src/quan-tri.ts; máy chủ thật được test riêng ở server/.
import type { CongQuanTri, TacNhan, TongQuanDonVi, TraVe } from '../worker/env';

export const DV_THU = '0193f000-0000-7000-8000-000000000d01';
export const DV_KHAC = '0193f000-0000-7000-8000-000000000d02';
export const TKDV_QT = '0193f000-0000-7000-8000-00000000a001';
export const TKDV_CC = '0193f000-0000-7000-8000-00000000a003';

export interface LuotGoi {
  ham: keyof CongQuanTri;
  tn: TacNhan;
  doi: unknown[];
}

export function tongQuanThu(dv = DV_THU): TongQuanDonVi {
  return {
    don_vi: { id: dv, ten: 'UBND xã Thử', cau_hinh_nhac: '{}', version: 4 },
    tep: { so: 3, co: 1536 * 1024 * 1024, tran: 5 * 1024 * 1024 * 1024 },
    bo_phan: [{ id: '0193f000-0000-7000-8000-00000000b001', ten: 'Văn phòng', thu_tu: 0, da_xoa: 0 }],
    tai_khoan: [
      {
        tai_khoan: { id: TKDV_QT, ho_ten: 'Quản trị xã', vai_tro: 'quan_tri', trang_thai: 'hoat_dong' },
        thiet_bi: [{ id: 't1', ten: 'Máy A', nen_tang: 'windows', khoa_phan_cung: 0, trang_thai: 'hoat_dong', tao_luc: 1, dang_nhap_luc: 2, khoa_cong_khai: 'BÍ-MẬT-KHÔNG-HIỆN', danh_thuc: 'fcm-khong-hien' }],
        ma_cho: [],
      },
      { tai_khoan: { id: TKDV_CC, ho_ten: 'Công chức', vai_tro: 'cong_chuc', trang_thai: 'hoat_dong' }, thiet_bi: [], ma_cho: [] },
    ],
  };
}

export function apiGia() {
  const luot: LuotGoi[] = [];
  // Ghi đè kết quả theo tên hàm (mặc định: thành công với dữ liệu thử).
  const tra: Partial<Record<keyof CongQuanTri, TraVe<unknown> | (() => Promise<never>)>> = {};
  const traVe = <T>(ham: keyof CongQuanTri, macDinh: T): Promise<TraVe<T>> => {
    const r = tra[ham];
    if (typeof r === 'function') return r();
    return Promise.resolve((r as TraVe<T> | undefined) ?? { ok: true, gia_tri: macDinh });
  };
  const cong: CongQuanTri = {
    danhSachDonVi: (tn) => {
      luot.push({ ham: 'danhSachDonVi', tn, doi: [] });
      return traVe('danhSachDonVi', [{ id: DV_THU, ten: 'UBND xã Thử', thu: 1, tao_luc: 1, ngung_luc: null, xoa_tu: null, trao_luc: null, xoa_luc: null, xoa_xong_luc: null }]);
    },
    ngungDonVi: (tn, dv) => {
      luot.push({ ham: 'ngungDonVi', tn, doi: [dv] });
      return traVe('ngungDonVi', { ngung_luc: 5, xoa_tu: 95 });
    },
    moLaiDonVi: (tn, dv) => {
      luot.push({ ham: 'moLaiDonVi', tn, doi: [dv] });
      return traVe('moLaiDonVi', null);
    },
    xacNhanTrao: (tn, dv, luc) => {
      luot.push({ ham: 'xacNhanTrao', tn, doi: [dv, luc] });
      return traVe('xacNhanTrao', { trao_luc: 7 });
    },
    taoDonVi: (tn, duLieu) => {
      luot.push({ ham: 'taoDonVi', tn, doi: [duLieu] });
      return traVe('taoDonVi', {});
    },
    tongQuan: (tn, dv) => {
      luot.push({ ham: 'tongQuan', tn, doi: [dv] });
      return traVe('tongQuan', tongQuanThu(dv));
    },
    lenh: (tn, dv, l) => {
      luot.push({ ham: 'lenh', tn, doi: [dv, l] });
      const loai = (l as { loai?: string }).loai;
      return traVe('lenh', loai === 'cap_ma_kich_hoat' ? { ma: { ma: 'ABCD-EFGH-JKLM', het_han: 99, lien_ket: 'https://tmylink.tsumind.com/kich-hoat#ABCD-EFGH-JKLM' } } : { ban_ghi: { id: 'x' } });
    },
    nhatKy: (tn, dv, tu, gh) => {
      luot.push({ ham: 'nhatKy', tn, doi: [dv, tu, gh] });
      return traVe('nhatKy', [{ seq: 1, hanh_dong: 'kich_hoat' }]);
    },
    nhatKyMoi: (tn, dv, truoc, nguoi, gh) => {
      luot.push({ ham: 'nhatKyMoi', tn, doi: [dv, truoc, nguoi, gh] });
      return traVe('nhatKyMoi', [{ seq: 9, hanh_dong: 'khoa_tai_khoan' }]);
    },
    khoiPhuc: async (tn, dv, bam, luong, chuyen) => {
      const co = (await new Response(luong).arrayBuffer()).byteLength;
      luot.push({ ham: 'khoiPhuc', tn, doi: [dv, bam, co, chuyen] });
      return traVe('khoiPhuc', { do_ten: `${dv}~kp-1`, da_chuyen: chuyen, trang_thai: {}, tai_khoan_thieu: [], thu_hoi_het: false, so_may_can_ma: 0, so_lieu: { van_ban: 3, tai_khoan: 2, tep: 0, nhat_ky_cuoi: 1, chuoi_toan_ven: true } });
    },
  };
  return { cong, luot, tra };
}
