// Bộ kiểm quyền DUY NHẤT của máy chủ, đọc thẳng `docs/api/quyen.json` (ADR-0022 mục 2.4). Mặc định từ chối: hành động không có trong tệp,
// vai trò không có dòng cho phép, hoặc điều kiện bộ kiểm chưa biết ⇒ từ chối. TT1 dùng cho văn bản; TT2 mở rộng mọi đối tượng + bộ test tổ hợp.
import QUYEN_TEP from '../../docs/api/quyen.json';

export type VaiTro = 'quan_tri' | 'lanh_dao' | 'truong_bo_phan' | 'van_thu' | 'cong_chuc';
export const VAI_TRO: readonly VaiTro[] = ['quan_tri', 'lanh_dao', 'truong_bo_phan', 'van_thu', 'cong_chuc'];

export interface HanhDong {
  doi_tuong: string;
  truong?: string[];
  cho_phep: Partial<Record<VaiTro, string[]>>;
  kenh?: string;
}

interface Quyen {
  v: number;
  vai_tro: Record<VaiTro, { bac: number }>;
  xem: { van_ban: Record<VaiTro, string[]> };
  hanh_dong: Record<string, HanhDong>;
}

function laMangChuoi(x: unknown): x is string[] {
  return Array.isArray(x) && x.every((s) => typeof s === 'string');
}

// Kiểm khuôn tệp lúc nạp: tệp hỏng ⇒ Worker không chạy được (lỗi khi deploy/test), không bao giờ "cho phép mặc định".
function kiemKhuon(q: unknown): Quyen {
  const loiKhuon = (m: string): never => {
    throw new Error(`quyen.json sai khuôn: ${m}`);
  };
  if (typeof q !== 'object' || q === null) return loiKhuon('không phải đối tượng');
  const o = q as Record<string, unknown>;
  if (o['v'] !== 1) loiKhuon('v');
  const xem = o['xem'] as Record<string, unknown> | undefined;
  const xemVb = xem?.['van_ban'] as Record<string, unknown> | undefined;
  if (xemVb === undefined) return loiKhuon('xem.van_ban');
  for (const vt of VAI_TRO) if (!laMangChuoi(xemVb[vt])) loiKhuon(`xem.van_ban.${vt}`);
  const hd = o['hanh_dong'] as Record<string, unknown> | undefined;
  if (hd === undefined) return loiKhuon('hanh_dong');
  for (const [ten, h] of Object.entries(hd)) {
    const x = h as Record<string, unknown>;
    if (typeof x['doi_tuong'] !== 'string') loiKhuon(`${ten}.doi_tuong`);
    if (x['truong'] !== undefined && !laMangChuoi(x['truong'])) loiKhuon(`${ten}.truong`);
    const cp = x['cho_phep'] as Record<string, unknown> | undefined;
    if (cp === undefined) return loiKhuon(`${ten}.cho_phep`);
    for (const [vt, dk] of Object.entries(cp)) {
      if (!(VAI_TRO as readonly string[]).includes(vt) || !laMangChuoi(dk)) loiKhuon(`${ten}.cho_phep.${vt}`);
    }
  }
  return q as Quyen;
}

export const QUYEN: Quyen = kiemKhuon(QUYEN_TEP);

export interface Nguoi {
  id: string;
  vai_tro: VaiTro;
  bo_phan: string | null;
  phu_trach: readonly string[];
}

// Phần của văn bản mà điều kiện quyền đọc tới.
export interface VanBanQuyen {
  bo_phan_chu_tri: string | null;
  bo_phan_phoi_hop: readonly string[];
  nguoi_chu_tri: string | null;
  nguoi_phoi_hop: readonly string[];
  chia_se: readonly string[];
  lanh_dao_chi_dao: string | null;
}

// Điều kiện trên văn bản (quyen.json `dieu_kien`). `vb === null` (chưa có văn bản, vd. lệnh tạo) ⇒ chỉ `moi` đúng.
function dieuKien(dk: string, n: Nguoi, vb: VanBanQuyen | null): boolean {
  if (dk === 'moi') return true;
  if (vb === null) return false;
  switch (dk) {
    case 'lanh_dao_pham_vi':
      if (n.phu_trach.length === 0) return true;
      return (
        (vb.bo_phan_chu_tri !== null && n.phu_trach.includes(vb.bo_phan_chu_tri)) ||
        vb.bo_phan_phoi_hop.some((b) => n.phu_trach.includes(b)) ||
        vb.lanh_dao_chi_dao === n.id
      );
    case 'bo_phan':
      return n.bo_phan !== null && (vb.bo_phan_chu_tri === n.bo_phan || vb.bo_phan_phoi_hop.includes(n.bo_phan));
    case 'lien_quan':
      return vb.nguoi_chu_tri === n.id || vb.nguoi_phoi_hop.includes(n.id) || vb.chia_se.includes(n.id);
    case 'chu_tri':
      return vb.nguoi_chu_tri === n.id;
    default:
      return false;
  }
}

export function duocXemVanBan(n: Nguoi, vb: VanBanQuyen): boolean {
  return QUYEN.xem.van_ban[n.vai_tro].some((dk) => dieuKien(dk, n, vb));
}

export function hanhDong(ten: string): HanhDong | undefined {
  return Object.hasOwn(QUYEN.hanh_dong, ten) ? QUYEN.hanh_dong[ten] : undefined;
}

export function duocLam(ten: string, n: Nguoi, vb: VanBanQuyen | null): boolean {
  const h = hanhDong(ten);
  const dk = h?.cho_phep[n.vai_tro];
  return dk !== undefined && dk.some((d) => dieuKien(d, n, vb));
}
