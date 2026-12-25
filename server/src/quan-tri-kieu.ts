// Lệnh quản trị đơn vị (quyen.json hành động có `kenh: quan_tri_web`): chỉ tới từ trang quản trị qua service binding (cổng `QuanTriApi`),
// không bao giờ qua `POST /v1/lenh`. Kiểm khuôn chặt ở cổng TRƯỚC khi chuyển vào Durable Object.
import { chuoi, laUuidV7 } from './chuan-hoa';
import { type CauHinhNhac, kiemCauHinhNhac } from './nhac';
import { type VaiTro, VAI_TRO } from './quyen';
import { LoiTruong } from './van-ban';

// Người làm: chủ hệ thống (tài khoản `chu` của trang quản trị, ADR-0019) hoặc tài khoản `quan_tri` của chính đơn vị.
export type TacNhan = { loai: 'he_thong'; id: string } | { loai: 'quan_tri'; tai_khoan: string };

export interface ThongTinTaiKhoan {
  ho_ten: string;
  chuc_vu: string;
  bo_phan: string | null;
  vai_tro: VaiTro;
  phu_trach: string[];
}

export type LenhQuanTri =
  | { loai: 'sua_co_cau'; thao_tac: 'them' | 'doi_ten'; id: string; ten: string }
  | { loai: 'sua_co_cau'; thao_tac: 'xoa'; id: string }
  | ({ loai: 'tao_tai_khoan'; id: string } & ThongTinTaiKhoan)
  | { loai: 'sua_tai_khoan'; id: string; thay: Partial<ThongTinTaiKhoan> }
  | { loai: 'khoa_tai_khoan'; id: string; khoa: boolean }
  | { loai: 'xoa_tai_khoan'; id: string }
  | { loai: 'cap_ma_kich_hoat'; id: string }
  | { loai: 'thu_hoi_thiet_bi'; id: string }
  // `id` = mã đơn vị; thay TOÀN BỘ cấu hình, nên đòi đúng phiên bản người sửa đã thấy.
  | { loai: 'cau_hinh_nhac'; id: string; version: number; cau_hinh: CauHinhNhac };

const sai = (m: string): never => {
  throw new LoiTruong('du_lieu_sai', m);
};

function chiCo(o: Record<string, unknown>, cho: readonly string[]): void {
  for (const k of Object.keys(o)) if (!cho.includes(k)) throw new LoiTruong('truong_la', k.slice(0, 40));
}

export function kiemTacNhan(x: unknown): TacNhan {
  if (typeof x !== 'object' || x === null) return sai('tac_nhan');
  const o = x as Record<string, unknown>;
  if (o['loai'] === 'he_thong' && typeof o['id'] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(o['id']) && Object.keys(o).length === 2) return { loai: 'he_thong', id: o['id'] };
  if (o['loai'] === 'quan_tri' && laUuidV7(o['tai_khoan']) && Object.keys(o).length === 2) return { loai: 'quan_tri', tai_khoan: o['tai_khoan'] };
  return sai('tac_nhan');
}

function ten(x: unknown, tran: number, m: string, choRong = false): string {
  const s = chuoi(x, tran);
  if (s === null || (!choRong && s === '')) return sai(m);
  return s;
}

function thongTin(o: Record<string, unknown>, batBuoc: boolean): Partial<ThongTinTaiKhoan> {
  const ra: Partial<ThongTinTaiKhoan> = {};
  if (batBuoc || 'ho_ten' in o) ra.ho_ten = ten(o['ho_ten'], 200, 'ho_ten');
  if (batBuoc || 'chuc_vu' in o) ra.chuc_vu = ten(o['chuc_vu'] ?? '', 200, 'chuc_vu', true);
  if (batBuoc || 'bo_phan' in o) {
    const bp = o['bo_phan'] ?? null;
    if (bp !== null && !laUuidV7(bp)) sai('bo_phan');
    ra.bo_phan = bp as string | null;
  }
  if (batBuoc || 'vai_tro' in o) {
    if (!(VAI_TRO as readonly unknown[]).includes(o['vai_tro'])) sai('vai_tro');
    ra.vai_tro = o['vai_tro'] as VaiTro;
  }
  if (batBuoc || 'phu_trach' in o) {
    const pt = o['phu_trach'] ?? [];
    if (!Array.isArray(pt) || pt.length > 50 || !pt.every(laUuidV7) || new Set(pt).size !== pt.length) sai('phu_trach');
    ra.phu_trach = pt as string[];
  }
  return ra;
}

const COT_NHAC = ['truoc_ngay', 'gio', 'qua_han', 'ngay_nghi', 'ngay_le', 'tong_hop_lanh_dao'] as const;
const COT_TT = ['ho_ten', 'chuc_vu', 'bo_phan', 'vai_tro', 'phu_trach'] as const;

export function kiemLenhQuanTri(x: unknown): LenhQuanTri {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return sai('lenh');
  const o = x as Record<string, unknown>;
  const id = o['id'];
  if (!laUuidV7(id)) return sai('id');
  switch (o['loai']) {
    case 'sua_co_cau': {
      const tt = o['thao_tac'];
      if (tt === 'xoa') {
        chiCo(o, ['loai', 'thao_tac', 'id']);
        return { loai: 'sua_co_cau', thao_tac: 'xoa', id };
      }
      if (tt !== 'them' && tt !== 'doi_ten') return sai('thao_tac');
      chiCo(o, ['loai', 'thao_tac', 'id', 'ten']);
      return { loai: 'sua_co_cau', thao_tac: tt, id, ten: ten(o['ten'], 200, 'ten') };
    }
    case 'tao_tai_khoan':
      chiCo(o, ['loai', 'id', ...COT_TT]);
      return { loai: 'tao_tai_khoan', id, ...(thongTin(o, true) as ThongTinTaiKhoan) };
    case 'sua_tai_khoan': {
      chiCo(o, ['loai', 'id', 'thay']);
      const thay = o['thay'];
      if (typeof thay !== 'object' || thay === null || Array.isArray(thay)) return sai('thay');
      chiCo(thay as Record<string, unknown>, COT_TT);
      const t = thongTin(thay as Record<string, unknown>, false);
      if (Object.keys(t).length === 0) return sai('thay');
      return { loai: 'sua_tai_khoan', id, thay: t };
    }
    case 'khoa_tai_khoan':
      chiCo(o, ['loai', 'id', 'khoa']);
      if (typeof o['khoa'] !== 'boolean') return sai('khoa');
      return { loai: 'khoa_tai_khoan', id, khoa: o['khoa'] };
    case 'cau_hinh_nhac': {
      chiCo(o, ['loai', 'id', 'version', 'cau_hinh']);
      const version = o['version'];
      if (typeof version !== 'number' || !Number.isSafeInteger(version)) return sai('version');
      const ch = o['cau_hinh'];
      if (typeof ch !== 'object' || ch === null || Array.isArray(ch)) return sai('cau_hinh');
      chiCo(ch as Record<string, unknown>, COT_NHAC);
      return { loai: 'cau_hinh_nhac', id, version, cau_hinh: kiemCauHinhNhac(ch as Record<string, unknown>) ?? sai('cau_hinh') };
    }
    case 'xoa_tai_khoan':
    case 'cap_ma_kich_hoat':
    case 'thu_hoi_thiet_bi':
      chiCo(o, ['loai', 'id']);
      return { loai: o['loai'], id };
    default:
      return sai('loai');
  }
}
