// Luật phát hành Danh bạ dùng CHUNG cho Worker quản trị và Worker ký (ADR-0019 mục 2.3-2.4). Worker ký tự chạy lại mọi luật ở đây
// từ D1 thay vì tin kết luận của Worker quản trị. Không binding, chỉ nhận D1Database + bộ kiểm URL.
import { dungJson, LoiDinhDang } from './dinh-dang';

// Người phát hành = vai trò phát hành + đang hoạt động + chưa xoá (ADR-0020 mục 2.5; trước QT2b còn đòi ≥ 2 passkey). Tăng tập này khi
// luật hai người có hiệu lực cần người phát hành khác duyệt (worker/api.ts `canDuyet`). Không tham chiếu bảng passkey (migration 0005 gỡ).
export const SQL_NGUOI_PHAT_HANH = `SELECT t.id FROM tai_khoan t WHERE t.vai_tro IN ('chu', 'quan_tri') AND t.trang_thai = 'hoat_dong'
  AND t.xoa_luc IS NULL`;

// Luật hai người có hiệu lực: cờ đang bật, HOẶC chưa từng có dòng cờ mà đã đủ hai người (lô tự bật cờ chưa kịp ghi).
export const SQL_HAI_NGUOI = `IFNULL((SELECT gia_tri = '1' FROM co_he_thong WHERE khoa = 'hai_nguoi'), (SELECT COUNT(*) >= 2 FROM (${SQL_NGUOI_PHAT_HANH})))`;
export const SQL_DONG_BANG = `IFNULL((SELECT gia_tri = '1' FROM co_he_thong WHERE khoa = 'dong_bang'), 0)`;
export const SQL_NHAP_CHUA_DUYET = `IFNULL((SELECT gia_tri = '1' FROM co_he_thong WHERE khoa = 'nhap_chua_duyet'), 0)`;

export async function canHaiNguoi(db: D1Database): Promise<boolean> {
  return (await db.prepare(`SELECT (${SQL_HAI_NGUOI}) AS v`).first<{ v: number }>())?.v === 1;
}

export async function dangDongBang(db: D1Database): Promise<boolean> {
  return (await db.prepare(`SELECT (${SQL_DONG_BANG}) AS v`).first<{ v: number }>())?.v === 1;
}

// ---------- Trần tần suất toàn hệ (ADR-0019 mục 2.3) ----------
// Đếm yêu cầu đã sẵn sàng ký (kể cả lượt bị huỷ: dồn lượt hỏng cũng tốn trần). Khôi phục có bộ đếm RIÊNG.
export const TRAN_PHAT = [
  { giay: 3600, tran: 6 },
  { giay: 86400, tran: 30 },
] as const;
export const TRAN_KHOI_PHUC = [{ giay: 3600, tran: 12 }] as const;

export function tranCua(loai: 'phat_hanh' | 'khoi_phuc') {
  return loai === 'phat_hanh' ? TRAN_PHAT : TRAN_KHOI_PHUC;
}

// Điều kiện SQL "còn dưới trần" (tham số ?1 = loai, ?2.. = mốc thời gian ISO); `daTinh` = lượt đang xét đã nằm trong bảng hay chưa.
export function dkDuoiTran(loai: 'phat_hanh' | 'khoi_phuc', bayMs: number, daTinh: boolean): { sql: string; ts: unknown[] } {
  const ds = tranCua(loai);
  const sql = ds
    .map((t, i) => `(SELECT COUNT(*) FROM yeu_cau_phat WHERE loai = ?1 AND san_luc IS NOT NULL AND san_luc > ?${String(i + 2)}) ${daTinh ? '<=' : '<'} ${String(t.tran)}`)
    .join(' AND ');
  return { sql, ts: [loai, ...ds.map((t) => new Date(bayMs - t.giay * 1000).toISOString())] };
}

// ---------- Nội dung bản phát ----------

export interface NhomPhat {
  khoa: string;
  ten: string;
  bieu_tuong: string;
  thu_tu: number;
}

export interface MucPhat {
  khoa: string;
  nhom: string | null;
  ten: string;
  mo_ta: string;
  url: string;
  tu_khoa: string[];
  sso: boolean;
  thu_tu: number;
}

export interface NoiDung {
  nhom: NhomPhat[];
  muc: MucPhat[];
}

export interface LoiMuc {
  khoa: string;
  loi: string;
}

// Khớp trần của lõi (crates/tmylink-core/src/pack.rs) và của API soạn nháp.
export const NHOM_TOI_DA = 200;
export const MUC_TOI_DA = 2000;
const KHOA = /^[a-z0-9-]{1,64}$/;
// Ký tự điều khiển, nửa cặp thay thế, và ký tự định hướng/vô hình (giả mạo hiển thị: đảo chiều chữ, tên trống, hai tên trông giống hệt nhau).
// Khớp `is_hidden` trong crates/tmylink-core/src/directory/content.rs; đổi một bên phải đổi cả hai.
const KY_TU_CAM =
  // eslint-disable-next-line no-misleading-character-class
  /[\p{Cc}\p{Cs}\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0E\uFEFF\uFFA0\uFFF0-\uFFFB\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/u;

// Liên kết: ngoài bộ kiểm của app, phải ở dạng NFC (app lưu dạng NFC, kiểm chuỗi khác chuỗi sẽ mở là lỗ hổng) và không chứa ký tự vô hình.
export const chuLienKetHopLe = (s: string): boolean => s === s.normalize('NFC') && !KY_TU_CAM.test(s);

// Chuỗi hiển thị đã chuẩn hoá: NFC, đã cắt khoảng trắng hai đầu, độ dài theo ký tự, không ký tự cấm.
export function chuHienThiHopLe(s: string, toiThieu: number, toiDa: number): boolean {
  const dai = Array.from(s).length;
  return s === s.normalize('NFC') && s === s.trim() && dai >= toiThieu && dai <= toiDa && !KY_TU_CAM.test(s);
}

const laChuoi = (v: unknown, a: number, b: number): v is string => typeof v === 'string' && chuHienThiHopLe(v, a, b);
const dungKhoa = (o: Record<string, unknown>, ds: readonly string[]) => {
  const k = Object.keys(o).sort();
  return k.length === ds.length && [...ds].sort().every((x, i) => x === k[i]);
};

// Kiểm TOÀN BỘ nội dung trước khi ký: hình dạng chặt (không trường lạ: bản phát không bật được giám sát, không khai IP riêng - mục 2.4
// điểm 5), chuỗi, khoá duy nhất, nhóm tồn tại, URL qua chính bộ kiểm của app. Trả danh sách lỗi (rỗng = đạt). Không in URL vào lỗi.
export function kiemNoiDung(nd: { nhom: unknown; muc: unknown }, kiemUrl: (url: string) => string): LoiMuc[] {
  const loiDs: LoiMuc[] = [];
  if (!Array.isArray(nd.nhom) || !Array.isArray(nd.muc)) return [{ khoa: '', loi: 'hinh-dang' }];
  if (nd.nhom.length > NHOM_TOI_DA || nd.muc.length > MUC_TOI_DA) return [{ khoa: '', loi: 'qua-nhieu-muc' }];
  const nhom = new Set<string>();
  for (const [i, x] of (nd.nhom as unknown[]).entries()) {
    const g = x as Record<string, unknown>;
    const khoa = typeof g['khoa'] === 'string' ? g['khoa'] : '';
    if (typeof x !== 'object' || x === null || Array.isArray(x) || !dungKhoa(g, ['khoa', 'ten', 'bieu_tuong', 'thu_tu'])) loiDs.push({ khoa, loi: 'hinh-dang' });
    else if (!KHOA.test(khoa) || nhom.has(khoa)) loiDs.push({ khoa, loi: 'khoa' });
    else if (!laChuoi(g['ten'], 1, 200)) loiDs.push({ khoa, loi: 'ten' });
    else if (typeof g['bieu_tuong'] !== 'string' || !/^[a-z0-9_]{0,100}$/.test(g['bieu_tuong'])) loiDs.push({ khoa, loi: 'bieu-tuong' });
    else if (g['thu_tu'] !== i) loiDs.push({ khoa, loi: 'thu-tu' });
    nhom.add(khoa);
  }
  const muc = new Set<string>();
  const thuTu = new Map<string | null, number>();
  for (const x of nd.muc as unknown[]) {
    const m = x as Record<string, unknown>;
    const khoa = typeof m['khoa'] === 'string' ? m['khoa'] : '';
    const tk = m['tu_khoa'];
    const cha = m['nhom'];
    if (typeof x !== 'object' || x === null || Array.isArray(x) || !dungKhoa(m, ['khoa', 'nhom', 'ten', 'mo_ta', 'url', 'tu_khoa', 'sso', 'thu_tu'])) {
      loiDs.push({ khoa, loi: 'hinh-dang' });
      continue;
    }
    if (!KHOA.test(khoa) || muc.has(khoa)) loiDs.push({ khoa, loi: 'khoa' });
    else if (cha !== null && (typeof cha !== 'string' || !nhom.has(cha))) loiDs.push({ khoa, loi: 'nhom-khong-co' });
    else if (!laChuoi(m['ten'], 1, 200)) loiDs.push({ khoa, loi: 'ten' });
    else if (!laChuoi(m['mo_ta'], 0, 4000)) loiDs.push({ khoa, loi: 'mo-ta' });
    else if (!Array.isArray(tk) || tk.length > 20 || !tk.every((t) => laChuoi(t, 1, 60)) || new Set(tk).size !== tk.length) loiDs.push({ khoa, loi: 'tu-khoa' });
    else if (typeof m['sso'] !== 'boolean') loiDs.push({ khoa, loi: 'du-lieu' });
    else if (m['thu_tu'] !== (thuTu.get(cha) ?? 0)) loiDs.push({ khoa, loi: 'thu-tu' });
    else {
      const ket = typeof m['url'] === 'string' && m['url'].length <= 2048 && chuLienKetHopLe(m['url']) ? kiemUrl(m['url']) : 'cu-phap';
      if (ket !== 'dat') loiDs.push({ khoa, loi: `url-${ket}` });
    }
    muc.add(khoa);
    thuTu.set(cha as string | null, (thuTu.get(cha as string | null) ?? 0) + 1);
  }
  return loiDs;
}

interface DongNhomNhap {
  id: string;
  khoa: string;
  ten: string;
  bieu_tuong: string;
}

interface DongMucNhap {
  khoa: string;
  nhom_id: string | null;
  ten: string;
  mo_ta: string;
  url: string;
  tu_khoa: string;
  sso: number;
}

// Vân tay nháp: mọi lượt sửa tăng `phien_ban` của một dòng hoặc thêm dòng ⇒ tổng + số dòng chỉ tăng; kèm tập người đã sửa.
export const VAN_TAY_NHAP = `(SELECT IFNULL(SUM(phien_ban), 0) || ':' || COUNT(*) FROM dm_nhom) || '|' || (SELECT IFNULL(SUM(phien_ban), 0) || ':' || COUNT(*) FROM dm_muc)
  || '|' || (SELECT IFNULL(group_concat(tai_khoan_id || '@' || sua_luc), '') FROM (SELECT tai_khoan_id, sua_luc FROM dm_nguoi_sua ORDER BY tai_khoan_id))`;

// Dựng nội dung bản phát từ nháp hiện tại ở D1: dòng chưa xoá, mục ẩn KHÔNG vào bản phát, thứ tự đánh lại 0..n theo nhóm.
// Hai truy vấn đọc trong MỘT lô (cùng ảnh chụp) để nhóm và mục không lệch nhau.
export async function docNhap(db: D1Database): Promise<{ nd: NoiDung; vanTay: string }> {
  const [n, m, v] = await db.batch([
    db.prepare('SELECT id, khoa, ten, bieu_tuong FROM dm_nhom WHERE xoa_luc IS NULL ORDER BY thu_tu, id'),
    db.prepare('SELECT khoa, nhom_id, ten, mo_ta, url, tu_khoa, sso FROM dm_muc WHERE xoa_luc IS NULL AND an = 0 ORDER BY thu_tu, id'),
    db.prepare(`SELECT (${VAN_TAY_NHAP}) AS v`),
  ]);
  const dsNhom = (n?.results ?? []) as DongNhomNhap[];
  const khoaNhom = new Map(dsNhom.map((g) => [g.id, g.khoa]));
  const nhom = dsNhom.map((g, i) => ({ khoa: g.khoa, ten: g.ten, bieu_tuong: g.bieu_tuong, thu_tu: i }));
  // Mục thuộc nhóm đã xoá (không thể qua API, nhưng không tin) ⇒ giữ id lạ để kiemNoiDung báo `nhom-khong-co`.
  const dem = new Map<string | null, number>();
  const muc = ((m?.results ?? []) as DongMucNhap[]).map((x) => {
    const cha = x.nhom_id === null ? null : (khoaNhom.get(x.nhom_id) ?? `?${x.nhom_id}`);
    const tt = dem.get(cha) ?? 0;
    dem.set(cha, tt + 1);
    return { khoa: x.khoa, nhom: cha, ten: x.ten, mo_ta: x.mo_ta, url: x.url, tu_khoa: JSON.parse(x.tu_khoa) as string[], sso: x.sso === 1, thu_tu: tt };
  });
  // Xếp mục theo nhóm (thứ tự nhóm) rồi thứ tự trong nhóm: hai bên đọc cùng một thứ tự mảng ổn định.
  const viTri = new Map<string | null, number>([[null, -1], ...nhom.map((g, i) => [g.khoa, i] as [string, number])]);
  muc.sort((a, b) => (viTri.get(a.nhom) ?? 1e9) - (viTri.get(b.nhom) ?? 1e9) || a.thu_tu - b.thu_tu);
  return { nd: { nhom, muc }, vanTay: ((v?.results ?? [])[0] as { v: string } | undefined)?.v ?? '' };
}

// Băm nội dung (không gồm số phát hành/lúc phát): dùng JSON chuẩn hoá của định dạng ký với số/lúc cố định.
export async function bamNoiDung(nd: NoiDung | { nhom: readonly Record<string, unknown>[]; muc: readonly Record<string, unknown>[] }): Promise<string> {
  let byte: Uint8Array<ArrayBuffer>;
  try {
    byte = dungJson({ so: 1, phatLuc: '2000-01-01T00:00:00Z', nhom: nd.nhom as unknown as Record<string, unknown>[], muc: nd.muc as unknown as Record<string, unknown>[] });
  } catch (e) {
    if (e instanceof LoiDinhDang) return `loi:${e.message}`;
    throw e;
  }
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', byte));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// Bản đã phát gần nhất và bản liền trước nó (ADR-0019 mục 2.3: khôi phục ĐÚNG bản liền trước được làm một mình).
export interface BanDaPhat {
  so: number;
  bam: string;
  phat_boi: string;
  duyet_boi: string | null;
  tu_duyet: number;
}

export async function haiBanCuoi(db: D1Database): Promise<{ hienHanh: BanDaPhat | null; lienTruoc: BanDaPhat | null }> {
  const r = await db.prepare("SELECT so, bam, phat_boi, duyet_boi, tu_duyet FROM ban_phat WHERE trang_thai = 'da_phat' ORDER BY so DESC LIMIT 2").all<BanDaPhat>();
  return { hienHanh: r.results[0] ?? null, lienTruoc: r.results[1] ?? null };
}

// Khôi phục MỘT MÌNH khi luật hai người có hiệu lực (?1 = số bản gốc, ?2 = người khôi phục): bản đang phục vụ là bản PHÁT HÀNH (không phải
// bản khôi phục - nếu không, bản xấu vừa rút lại thành "liền trước" và đưa lên lại được), bản gốc ĐÚNG là bản liền trước, nội dung chưa từng bị đánh dấu hỏng (xét theo băm, kể cả ở số khác), do người KHÁC duyệt.
export const SQL_KHOI_PHUC_MOT_MINH = `EXISTS (SELECT 1 FROM ban_phat h JOIN ban_phat t ON t.so = ?1
  WHERE h.so = (SELECT MAX(so) FROM ban_phat WHERE trang_thai = 'da_phat') AND h.loai = 'phat_hanh'
  AND t.so = (SELECT MAX(so) FROM ban_phat WHERE trang_thai = 'da_phat' AND so < h.so)
  AND NOT EXISTS (SELECT 1 FROM ban_phat x WHERE x.hong = 1 AND x.bam = t.bam) AND t.tu_duyet = 0 AND t.duyet_boi IS NOT NULL AND t.duyet_boi <> ?2)`;
