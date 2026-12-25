// Bộ kiểm quyền DUY NHẤT của máy chủ, đọc thẳng `docs/api/quyen.json` (ADR-0022 mục 2.4). Mặc định từ chối: hành động không có trong tệp,
// vai trò không có dòng cho phép, điều kiện bộ kiểm chưa biết, hoặc thiếu ngữ cảnh điều kiện cần ⇒ từ chối. Tệp dùng điều kiện lạ ⇒ lỗi
// lúc nạp (deploy/test đỏ), không bao giờ "cho phép mặc định".
import QUYEN_TEP from '../../docs/api/quyen.json';

export type VaiTro = 'quan_tri' | 'lanh_dao' | 'truong_bo_phan' | 'van_thu' | 'cong_chuc';
export const VAI_TRO: readonly VaiTro[] = ['quan_tri', 'lanh_dao', 'truong_bo_phan', 'van_thu', 'cong_chuc'];

export const DOI_TUONG = ['van_ban', 'gia_han', 'don_doc', 'nhac', 'tep', 'tai_khoan', 'thiet_bi', 'bo_phan', 'don_vi', 'nhat_ky', 'lich_su'] as const;
export type DoiTuong = (typeof DOI_TUONG)[number];

// Điều kiện bộ kiểm biết. Thêm điều kiện mới vào quyen.json mà không thêm ở đây ⇒ nạp lỗi.
export const DIEU_KIEN = ['moi', 'lanh_dao_pham_vi', 'bo_phan', 'lien_quan', 'chu_tri', 'xu_ly', 'nguoi_nhan', 'nguoi_tai_len', 'thap_hon', 'ban_than'] as const;
type DieuKien = (typeof DIEU_KIEN)[number];

// Đối tượng có quyền xem "theo văn bản" (quyen.json `xem.<đối tượng>` là câu mô tả): thấy văn bản ⇒ thấy bản ghi này.
const XEM_THEO_VAN_BAN = ['tep', 'tien_do', 'gia_han'] as const;
// Đối tượng có bảng xem theo vai trò.
const XEM_BANG = ['van_ban', 'nhac', 'don_doc', 'tai_khoan', 'nhat_ky', 'bo_phan', 'don_vi', 'lich_su'] as const;
type XemBang = (typeof XEM_BANG)[number];

export interface HanhDong {
  doi_tuong: DoiTuong;
  truong?: string[];
  cho_phep: Partial<Record<VaiTro, DieuKien[]>>;
  kenh?: 'quan_tri_web';
}

interface Quyen {
  v: 1;
  vai_tro: Record<VaiTro, { bac: number }>;
  xem: Record<XemBang, Record<VaiTro, DieuKien[]>> & { tai_khoan: { truong_chi_quan_tri: string[] } };
  hanh_dong: Record<string, HanhDong>;
}

function laMangChuoi(x: unknown): x is string[] {
  return Array.isArray(x) && x.every((s) => typeof s === 'string');
}

// Kiểm khuôn tệp lúc nạp (xuất ra để test kiểm được cả trường hợp tệp hỏng).
export function kiemKhuon(q: unknown): Quyen {
  const loiKhuon = (m: string): never => {
    throw new Error(`quyen.json sai khuôn: ${m}`);
  };
  if (typeof q !== 'object' || q === null) return loiKhuon('không phải đối tượng');
  const o = q as Record<string, unknown>;
  if (o['v'] !== 1) loiKhuon('v');
  const dkTep = o['dieu_kien'] as Record<string, unknown> | undefined;
  if (dkTep === undefined) return loiKhuon('dieu_kien');
  // Điều kiện phải được MÔ TẢ trong tệp và được bộ kiểm BIẾT - lệch một bên là lỗi.
  for (const k of Object.keys(dkTep)) if (!(DIEU_KIEN as readonly string[]).includes(k)) loiKhuon(`dieu_kien.${k} bộ kiểm chưa biết`);
  for (const k of DIEU_KIEN) if (typeof dkTep[k] !== 'string') loiKhuon(`dieu_kien.${k} thiếu mô tả`);
  const kiemDk = (ten: string, x: unknown): void => {
    if (!laMangChuoi(x)) loiKhuon(ten);
    for (const d of x as string[]) if (!(DIEU_KIEN as readonly string[]).includes(d)) loiKhuon(`${ten}: điều kiện lạ ${d}`);
  };
  const vt = o['vai_tro'] as Record<string, unknown> | undefined;
  if (vt === undefined) return loiKhuon('vai_tro');
  if (Object.keys(vt).length !== VAI_TRO.length) loiKhuon('vai_tro thừa/thiếu');
  for (const v of VAI_TRO) {
    const bac = (vt[v] as { bac?: unknown } | undefined)?.bac;
    if (typeof bac !== 'number' || !Number.isInteger(bac)) loiKhuon(`vai_tro.${v}.bac`);
  }
  const xem = o['xem'] as Record<string, unknown> | undefined;
  if (xem === undefined) return loiKhuon('xem');
  for (const doiTuong of XEM_BANG) {
    const bang = xem[doiTuong] as Record<string, unknown> | undefined;
    if (bang === undefined) return loiKhuon(`xem.${doiTuong}`);
    for (const k of Object.keys(bang)) {
      if (doiTuong === 'tai_khoan' && k === 'truong_chi_quan_tri') continue;
      if (!(VAI_TRO as readonly string[]).includes(k)) loiKhuon(`xem.${doiTuong}.${k}`);
    }
    for (const v of VAI_TRO) kiemDk(`xem.${doiTuong}.${v}`, bang[v]);
  }
  if (!laMangChuoi((xem['tai_khoan'] as Record<string, unknown>)['truong_chi_quan_tri'])) loiKhuon('xem.tai_khoan.truong_chi_quan_tri');
  for (const doiTuong of XEM_THEO_VAN_BAN) if (typeof xem[doiTuong] !== 'string') loiKhuon(`xem.${doiTuong}`);
  const hd = o['hanh_dong'] as Record<string, unknown> | undefined;
  if (hd === undefined) return loiKhuon('hanh_dong');
  for (const [ten, h] of Object.entries(hd)) {
    if (!/^[a-z_]{1,64}$/.test(ten)) loiKhuon(`hanh_dong.${ten}`);
    const x = h as Record<string, unknown>;
    if (!(DOI_TUONG as readonly unknown[]).includes(x['doi_tuong'])) loiKhuon(`${ten}.doi_tuong`);
    if (x['truong'] !== undefined && !laMangChuoi(x['truong'])) loiKhuon(`${ten}.truong`);
    if (x['kenh'] !== undefined && x['kenh'] !== 'quan_tri_web') loiKhuon(`${ten}.kenh`);
    const cp = x['cho_phep'] as Record<string, unknown> | undefined;
    if (cp === undefined) return loiKhuon(`${ten}.cho_phep`);
    for (const [v, dk] of Object.entries(cp)) {
      if (!(VAI_TRO as readonly string[]).includes(v)) loiKhuon(`${ten}.cho_phep.${v}`);
      kiemDk(`${ten}.cho_phep.${v}`, dk);
    }
  }
  return q as Quyen;
}

export const QUYEN: Quyen = kiemKhuon(QUYEN_TEP);

export function bac(v: VaiTro): number {
  return QUYEN.vai_tro[v].bac;
}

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

// Ngữ cảnh của bản ghi đích. Điều kiện cần một phần ngữ cảnh mà phần đó vắng ⇒ SAI (mặc định từ chối).
export interface NguCanh {
  // Văn bản (đích, hoặc văn bản chứa gia hạn/đôn đốc/tệp). `null`/vắng: chưa có văn bản (vd. lệnh tạo) ⇒ chỉ `moi` đúng.
  van_ban?: VanBanQuyen | null;
  nguoi_nhan?: string;
  tep?: { nguoi_tai_len: string; tai_len_luc: number };
  // Tài khoản đích (`thap_hon`); với lệnh tạo là tài khoản sắp tạo.
  dich?: { id: string; vai_tro: VaiTro };
  vai_tro_moi?: VaiTro;
  // Chủ bản ghi (`ban_than`): thiết bị ⇒ tài khoản của nó; nhật ký ⇒ người làm.
  chu?: string;
  // Thời điểm xét (mili-giây); mặc định Date.now().
  luc?: number;
}

const TEP_MOI_MS = 24 * 3600 * 1000;

function dieuKien(dk: DieuKien, n: Nguoi, c: NguCanh): boolean {
  const vb = c.van_ban ?? null;
  switch (dk) {
    case 'moi':
      return true;
    case 'lanh_dao_pham_vi':
      if (vb === null || n.vai_tro !== 'lanh_dao') return false;
      if (n.phu_trach.length === 0) return true;
      return (
        (vb.bo_phan_chu_tri !== null && n.phu_trach.includes(vb.bo_phan_chu_tri)) ||
        vb.bo_phan_phoi_hop.some((b) => n.phu_trach.includes(b)) ||
        vb.lanh_dao_chi_dao === n.id
      );
    case 'bo_phan':
      return vb !== null && n.bo_phan !== null && (vb.bo_phan_chu_tri === n.bo_phan || vb.bo_phan_phoi_hop.includes(n.bo_phan));
    case 'lien_quan':
      return vb !== null && (vb.nguoi_chu_tri === n.id || vb.nguoi_phoi_hop.includes(n.id) || vb.chia_se.includes(n.id));
    case 'chu_tri':
      return vb !== null && vb.nguoi_chu_tri === n.id;
    case 'xu_ly':
      return vb !== null && (vb.nguoi_chu_tri === n.id || vb.nguoi_phoi_hop.includes(n.id));
    case 'nguoi_nhan':
      return c.nguoi_nhan !== undefined && c.nguoi_nhan === n.id;
    case 'nguoi_tai_len': {
      if (c.tep === undefined || c.tep.nguoi_tai_len !== n.id) return false;
      const tuoi = (c.luc ?? Date.now()) - c.tep.tai_len_luc;
      return tuoi >= 0 && tuoi <= TEP_MOI_MS;
    }
    case 'thap_hon':
      return (
        c.dich !== undefined &&
        c.dich.id !== n.id &&
        bac(c.dich.vai_tro) < bac(n.vai_tro) &&
        (c.vai_tro_moi === undefined || bac(c.vai_tro_moi) < bac(n.vai_tro))
      );
    case 'ban_than':
      return c.chu !== undefined && c.chu === n.id;
  }
}

function mot(ds: readonly DieuKien[] | undefined, n: Nguoi, c: NguCanh): boolean {
  return ds !== undefined && ds.some((d) => dieuKien(d, n, c));
}

// Quyền XEM một bản ghi của đối tượng. Đối tượng "theo văn bản" ⇒ xét văn bản chứa nó. Đối tượng không có dòng xem ⇒ từ chối.
export function duocXem(doiTuong: DoiTuong | 'tien_do', n: Nguoi, c: NguCanh): boolean {
  if ((XEM_THEO_VAN_BAN as readonly string[]).includes(doiTuong)) return mot(QUYEN.xem.van_ban[n.vai_tro], n, c);
  if (!(XEM_BANG as readonly string[]).includes(doiTuong)) return false;
  return mot(QUYEN.xem[doiTuong as XemBang][n.vai_tro], n, c);
}

export function duocXemVanBan(n: Nguoi, vb: VanBanQuyen): boolean {
  return duocXem('van_ban', n, { van_ban: vb });
}

export function hanhDong(ten: string): HanhDong | undefined {
  return Object.hasOwn(QUYEN.hanh_dong, ten) ? QUYEN.hanh_dong[ten] : undefined;
}

export function duocLam(ten: string, n: Nguoi, c: NguCanh | VanBanQuyen | null): boolean {
  const h = hanhDong(ten);
  // Tương thích lời gọi cũ: truyền thẳng văn bản (hoặc null).
  const nc: NguCanh = c === null ? {} : 'bo_phan_chu_tri' in c ? { van_ban: c } : c;
  return mot(h?.cho_phep[n.vai_tro], n, nc);
}

// Trường người dùng được ghi khi TẠO văn bản: trường sổ + trường của hành động giao việc mà vai trò có dòng cho phép (giao_viec cho lãnh đạo,
// phan_phoi cho văn thư). Điều kiện phạm vi xét SAU trên văn bản sắp tạo (người tạo phải thấy được văn bản mình tạo).
export function truongTaoVanBan(n: Nguoi, truongSo: readonly string[]): string[] {
  const ra = new Set(truongSo);
  for (const ten of ['giao_viec', 'phan_phoi']) {
    const h = hanhDong(ten);
    if (h?.cho_phep[n.vai_tro] !== undefined) for (const t of h.truong ?? []) ra.add(t);
  }
  return [...ra];
}

// ---------- chiếu trường theo quyền (MỘT hàm cho mọi đường trả bản ghi: ap, xung_dot, trung; TT3 dùng cho thay-doi, ws, ảnh chụp) ----------

// `gia_han` của văn bản là mảng đối tượng (đề nghị gia hạn nhúng trong văn bản - dong-bo.md mục 4).
export type BanGhi = Record<string, string | number | null | string[] | Record<string, string | number | null>[]>;

// Văn bản: thấy ⇒ mọi trường; không thấy hoặc trong thùng rác ⇒ null (bên gọi coi như không tồn tại).
export function chieuVanBan(n: Nguoi, vb: BanGhi, quyen: VanBanQuyen): BanGhi | null {
  if (vb['xoa_luc'] !== null && vb['xoa_luc'] !== undefined) return null;
  return duocXemVanBan(n, quyen) ? { ...vb } : null;
}

// Tài khoản: mọi vai trò thấy danh bạ nội bộ (`moi`) nhưng các trường chỉ quản trị (thiết bị, trạng thái khoá, lần đăng nhập cuối) bị bỏ.
const COT_CHI_QUAN_TRI: Readonly<Record<string, readonly string[]>> = {
  thiet_bi: ['thiet_bi'],
  trang_thai_khoa: ['trang_thai'],
  lan_dang_nhap_cuoi: ['dang_nhap_luc'],
};

export function chieuTaiKhoan(n: Nguoi, tk: BanGhi): BanGhi | null {
  if (!duocXem('tai_khoan', n, {})) return null;
  if (n.vai_tro === 'quan_tri') return { ...tk };
  const an = new Set(QUYEN.xem.tai_khoan.truong_chi_quan_tri.flatMap((t) => COT_CHI_QUAN_TRI[t] ?? [t]));
  return Object.fromEntries(Object.entries(tk).filter(([k]) => !an.has(k)));
}
