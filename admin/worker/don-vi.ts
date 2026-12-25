// Đường quản trị đơn vị (TT2 mốc B, ADR-0022, phiếu BG-0024): trang quản trị gọi cổng `QuanTriApi` của máy chủ đơn vị qua service binding `API`.
// Thứ tự ở mỗi đường (sau CSRF/Access/tài khoản/tần suất của api.ts): quyền từ CSDL (quyen.ts) ⇒ ánh xạ tác nhân (`chu` ⇒ hệ thống; `quan_tri`
// ⇒ tài khoản quản trị của đơn vị qua `gan_don_vi`) ⇒ binding có chưa ⇒ đầu vào + băm hành động (đường nhạy) ⇒ RPC ⇒ dòng kiểm toán.
// Durable Object kiểm quyền LẦN NỮA theo quyen.json của máy chủ (vd. `quan_tri` đơn vị không cấp được vai trò `quan_tri`).
import { LoiApi, chu, docThan, ghi, loi, raoChan, type DuongPhien, type KetQua, type NguPhien } from './chung';
import type { CongQuanTri, DongDonVi, TacNhan, TraVe } from './env';
import { ghiLo, tomTat } from './kiem-toan';
import { LENH_NHAY, MAU_UUID_V7, laLenhNhay, laUuidV7, noiDungKhoiPhuc, noiDungLenh, noiDungTao, uuidV7, type KhoiTaoGui } from './lenh-don-vi';
import { json } from './phan-hoi';
import { duoc, type HanhDong } from './quyen';
import { ghiLog } from './log';
import { isoLuc } from './tien-ich';
// Vòng import có chủ đích: api.ts gắn DUONG_DON_VI vào bảng định tuyến; các hàm dưới chỉ dùng lúc chạy.
import { kiemHanhDong, lyDo } from './api';

// Bản sao lưu đã nén; Cloudflare chặn thân yêu cầu ở 100 MB.
export const THAN_KHOI_PHUC_TOI_DA = 95 * 1024 * 1024;
export const KIEU_BAN = 'application/gzip';
const NHAT_KY_MAC_DINH = 100;
const NHAT_KY_TRAN = 500;

// ---------- Tác nhân + binding ----------

// Không đủ quyền và "đơn vị không gắn với bạn" trả CÙNG một câu: không dò được đơn vị nào tồn tại.
const khongDuQuyen = (): never => loi(403, 'khong-du-quyen');

function cong(n: NguPhien): CongQuanTri {
  return n.env.API ?? loi(503, 'chua-noi-api');
}

async function tacNhan(n: NguPhien, dv: string, hd: HanhDong): Promise<TacNhan> {
  if (!duoc(n.tk.vai_tro, hd)) return khongDuQuyen();
  if (n.tk.vai_tro === 'chu') return { loai: 'he_thong', id: n.tk.tai_khoan_id };
  if (n.tk.vai_tro !== 'quan_tri') return khongDuQuyen();
  const r = await n.db
    .prepare('SELECT tai_khoan_don_vi FROM gan_don_vi WHERE tai_khoan = ? AND don_vi = ?')
    .bind(n.tk.tai_khoan_id, dv)
    .first<{ tai_khoan_don_vi: string }>();
  return r === null ? khongDuQuyen() : { loai: 'quan_tri', tai_khoan: r.tai_khoan_don_vi };
}

function chiChu(n: NguPhien, hd: HanhDong): TacNhan {
  if (!duoc(n.tk.vai_tro, hd) || n.tk.vai_tro !== 'chu') return khongDuQuyen();
  return { loai: 'he_thong', id: n.tk.tai_khoan_id };
}

// Mã lỗi máy chủ đơn vị ⇒ HTTP (phiếu BG-0024 mục 2.7); mã trả ra đổi `_` thành `-`, chi tiết cắt 200 ký tự.
const HTTP_LOI: Readonly<Record<string, number>> = {
  khong_du_quyen: 403,
  khong_tim_thay: 404,
  xung_dot: 409,
  trang_thai_sai: 409,
  qua_nhieu: 429,
  tam_ngung: 503,
  chuyen_chua_ro: 503,
  da_chuyen_luot_khac: 409,
  da_ngung: 409,
  loi_may_chu: 502,
};

export function maHttpRpc(ma: string): number {
  return Object.hasOwn(HTTP_LOI, ma) ? (HTTP_LOI[ma] ?? 400) : 400;
}

async function rpc<T>(f: () => Promise<TraVe<T>>): Promise<T> {
  let r: TraVe<T>;
  try {
    r = await f();
  } catch {
    // Lỗi hạ tầng của chính binding (không phải lỗi giá trị): không lộ thông điệp.
    return loi(502, 'loi-may-chu');
  }
  if (r.ok) return r.gia_tri;
  const ma = /^[a-z_]{1,40}$/.test(r.loi) ? r.loi : 'loi_may_chu';
  const ct = typeof r.chi_tiet === 'string' ? r.chi_tiet.slice(0, 200) : undefined;
  return loi(maHttpRpc(ma), ma.replace(/_/g, '-'), ct);
}

// Dòng kiểm toán SAU khi RPC đã làm xong (thay đổi nằm ở Durable Object, không ở D1). KHÔNG đặt rào `TK_CON` ở đây (lệch phiếu BG-0024 mục
// 2.8, có chủ đích): rào chỉ có nghĩa khi chặn được chính thay đổi; ở đây nó chỉ làm MẤT dấu vết của một thao tác đã xảy ra nếu tài khoản vừa
// bị khoá giữa chừng. Quyền đã xét trên dữ liệu đọc ở đầu yêu cầu, và Durable Object tự ghi nhật ký của nó.
// Ghi lỗi (D1 tạm hỏng) KHÔNG biến thành 500: thay đổi đã xảy ra, bấm lại sẽ tạo trùng / mất mã. Trả `false` để phản hồi mang `kiem_toan: false`
// (giao diện báo), log lỗi không kèm dữ liệu.
async function ghiSauRpc(n: NguPhien, hanhDong: string, doiTuong: string, p: { lyDo?: string | null; sau?: Record<string, unknown> | null }, kem: readonly D1PreparedStatement[] = []): Promise<boolean> {
  try {
    await ghiLo(n.db, kem, { luc: isoLuc(n.bay), ai: n.ai, hanh_dong: hanhDong, doi_tuong: doiTuong, ly_do: p.lyDo ?? null, truoc: null, sau: tomTat(p.sau ?? null) });
    return true;
  } catch {
    ghiLog('error', { su_kien: 'kiem_toan_sau_rpc_loi', hanh_dong: hanhDong, moi_truong: n.env.MOI_TRUONG });
    return false;
  }
}

const ok = (than: unknown, status = 200): KetQua => ({ res: json(than, status), ma: 'ok' });

// ---------- Đọc ----------

async function dsDonVi(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'don_vi.xem')) return khongDuQuyen();
  const api = cong(n);
  if (n.tk.vai_tro === 'chu') {
    const ds = await rpc(() => api.danhSachDonVi({ loai: 'he_thong', id: n.tk.tai_khoan_id }));
    return ok({ don_vi: ds.map((d) => ({ id: d.id, ten: d.ten, tao_luc: d.tao_luc, ...vongDoi(d) })) });
  }
  if (n.tk.vai_tro !== 'quan_tri') return khongDuQuyen();
  const gan = await n.db
    .prepare('SELECT don_vi, tai_khoan_don_vi FROM gan_don_vi WHERE tai_khoan = ? ORDER BY tao_luc')
    .bind(n.tk.tai_khoan_id)
    .all<{ don_vi: string; tai_khoan_don_vi: string }>();
  const ra: { id: string; ten: string | null }[] = [];
  for (const g of gan.results) {
    // Tên lấy bằng chính tư cách quản trị của đơn vị: tài khoản đơn vị đã khoá/xoá ⇒ không đọc được ⇒ tên rỗng (vẫn hiện đơn vị đã gắn).
    const r = await api.tongQuan({ loai: 'quan_tri', tai_khoan: g.tai_khoan_don_vi }, g.don_vi).catch(() => null);
    ra.push({ id: g.don_vi, ten: r?.ok ? r.gia_tri.don_vi.ten : null });
  }
  return ok({ don_vi: ra });
}

const vongDoi = (d: DongDonVi) => ({ ngung_luc: d.ngung_luc, xoa_tu: d.xoa_tu, trao_luc: d.trao_luc, xoa_luc: d.xoa_luc, xoa_xong_luc: d.xoa_xong_luc });

// Thiết bị: chỉ các cột trang cần (không khoá công khai, không mã đánh thức dù máy chủ có lỡ trả).
const COT_THIET_BI = ['id', 'ten', 'nen_tang', 'khoa_phan_cung', 'trang_thai', 'tao_luc', 'dang_nhap_luc'] as const;

async function chiTietDonVi(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = await tacNhan(n, dv, 'don_vi.xem');
  const api = cong(n);
  const tq = await rpc(() => api.tongQuan(tn, dv));
  const than: Record<string, unknown> = {
    don_vi: { id: tq.don_vi.id, ten: tq.don_vi.ten, cau_hinh_nhac: tq.don_vi.cau_hinh_nhac, version: tq.don_vi.version },
    ...(tq.tep ? { tep: { so: tq.tep.so, co: tq.tep.co, tran: tq.tep.tran } } : {}),
    bo_phan: tq.bo_phan,
    tai_khoan: tq.tai_khoan.map((t) => ({
      tai_khoan: t.tai_khoan,
      thiet_bi: t.thiet_bi.map((b) => Object.fromEntries(COT_THIET_BI.map((k) => [k, b[k] ?? null]))),
      ma_cho: t.ma_cho,
    })),
  };
  if (tn.loai === 'he_thong') {
    const gan = await n.db
      .prepare('SELECT g.tai_khoan, g.tai_khoan_don_vi, g.tao_luc, t.ten, t.email FROM gan_don_vi g JOIN tai_khoan t ON t.id = g.tai_khoan WHERE g.don_vi = ? ORDER BY g.tao_luc')
      .bind(dv)
      .all();
    than['gan'] = gan.results;
    // Dấu ngừng ở kho và ở danh sách có thể lệch khi một lượt ngừng/mở lại bị dở ⇒ trả cả hai, giao diện nhắc bấm lại.
    const d = (await rpc(() => api.danhSachDonVi(tn))).find((x) => x.id === dv);
    than['vong_doi'] = { kho_ngung_luc: tq.ngung_luc ?? null, ...(d ? vongDoi(d) : {}) };
  }
  return ok(than);
}

function soNguyen(v: string | null, macDinh: number, toiDa: number): number {
  if (v === null || v === '') return macDinh;
  if (!/^\d{1,15}$/.test(v)) return loi(400, 'tham-so');
  const x = Number(v);
  return x > toiDa ? loi(400, 'tham-so') : x;
}

async function nhatKy(n: NguPhien, dv: string, url: URL): Promise<KetQua> {
  const tn = await tacNhan(n, dv, 'don_vi.xem');
  const tu = soNguyen(url.searchParams.get('tu'), 0, Number.MAX_SAFE_INTEGER);
  const gh = soNguyen(url.searchParams.get('gioi_han'), NHAT_KY_MAC_DINH, NHAT_KY_TRAN);
  const api = cong(n);
  // `truoc` (0 = từ dòng cuối): dòng mới nhất trước, lọc được theo người làm. Không có `truoc` ⇒ đọc xuôi từ `tu`.
  if (url.searchParams.has('truoc')) {
    const truoc = soNguyen(url.searchParams.get('truoc'), 0, Number.MAX_SAFE_INTEGER);
    const nguoi = url.searchParams.get('nguoi') ?? '';
    if (!/^[\w:.@-]{0,200}$/.test(nguoi)) return loi(400, 'tham-so');
    return ok({ nhat_ky: await rpc(() => api.nhatKyMoi(tn, dv, truoc, nguoi, Math.max(gh, 1))) });
  }
  if (url.searchParams.has('nguoi')) return loi(400, 'tham-so');
  return ok({ nhat_ky: await rpc(() => api.nhatKy(tn, dv, tu, Math.max(gh, 1))) });
}

// ---------- Ghi ----------

const tenNgan = (v: unknown, ma: string) => chu(v, 1, 200, ma);

async function taoDonVi(n: NguPhien): Promise<KetQua> {
  const tn = chiChu(n, 'don_vi.tao');
  const api = cong(n);
  const t = docThan(n);
  const bp = t['bo_phan'];
  // Trần thực tế còn bị chặn bởi thân 16 KiB (413 qua-lon); 100 mục là mức khai báo khớp với thông báo giao diện.
  if (!Array.isArray(bp) || bp.length > 100) return loi(400, 'bo-phan');
  const qt = t['quan_tri'];
  if (typeof qt !== 'object' || qt === null || Array.isArray(qt)) return loi(400, 'quan-tri');
  const q = qt as Record<string, unknown>;
  const k: KhoiTaoGui = {
    ten: tenNgan(t['ten'], 'ten'),
    bo_phan: bp.map((x) => tenNgan(x, 'bo-phan')),
    quan_tri: { ho_ten: tenNgan(q['ho_ten'], 'ho-ten'), chuc_vu: chu(q['chuc_vu'] ?? '', 0, 200, 'chuc-vu') },
  };
  if (new Set(k.bo_phan).size !== k.bo_phan.length) return loi(400, 'bo-phan');
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.tao', 'moi', noiDungTao(k));
  const id = uuidV7(n.bay);
  const idQt = uuidV7(n.bay);
  await rpc(() =>
    api.taoDonVi(tn, { id, ten: k.ten, bo_phan: k.bo_phan.map((ten) => ({ id: uuidV7(n.bay), ten })), quan_tri: { id: idQt, ...k.quan_tri } }),
  );
  const kt = await ghiSauRpc(n, 'don_vi.tao', `don_vi:${id}`, { lyDo: ly, sau: { ten: k.ten, so_bo_phan: k.bo_phan.length, quan_tri: idQt } });
  return ok({ id, quan_tri: idQt, kiem_toan: kt }, 201);
}

async function suaCoCau(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = await tacNhan(n, dv, 'don_vi.sua');
  const api = cong(n);
  const t = docThan(n);
  const tt = t['thao_tac'];
  let lenh: Record<string, unknown>;
  if (tt === 'them') lenh = { loai: 'sua_co_cau', thao_tac: 'them', id: uuidV7(n.bay), ten: tenNgan(t['ten'], 'ten') };
  else if (tt === 'doi_ten' || tt === 'xoa') {
    if (!laUuidV7(t['id'])) return loi(400, 'id');
    lenh = tt === 'xoa' ? { loai: 'sua_co_cau', thao_tac: 'xoa', id: t['id'] } : { loai: 'sua_co_cau', thao_tac: 'doi_ten', id: t['id'], ten: tenNgan(t['ten'], 'ten') };
  } else return loi(400, 'thao-tac');
  const kq = await rpc(() => api.lenh(tn, dv, lenh));
  const kt = await ghiSauRpc(n, 'don_vi.co_cau', `don_vi:${dv}`, { sau: lenh });
  return ok({ id: lenh['id'], ban_ghi: kq.ban_ghi ?? null, kiem_toan: kt });
}

// Lịch nhắc việc: gửi trọn cấu hình kèm phiên bản đã thấy, máy chủ đơn vị kiểm chặt từng trường. Kiểm toán ghi số ngày lễ thay vì cả danh sách.
async function suaNhac(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = await tacNhan(n, dv, 'don_vi.sua');
  const api = cong(n);
  const { version, ...cau_hinh } = docThan(n);
  const kq = await rpc(() => api.lenh(tn, dv, { loai: 'cau_hinh_nhac', id: dv, version, cau_hinh }));
  const { ngay_le, ...con } = cau_hinh;
  const kt = await ghiSauRpc(n, 'don_vi.nhac', `don_vi:${dv}`, { sau: { ...con, so_ngay_le: Array.isArray(ngay_le) ? ngay_le.length : 0 } });
  return ok({ ban_ghi: kq.ban_ghi ?? null, kiem_toan: kt });
}

// Trường được ghi vào kiểm toán cho từng lệnh (không bao giờ mã kích hoạt, liên kết hay khoá). Kiểm toán không sửa, không xoá được ⇒ họ tên, chức vụ
// chỉ ghi là ĐÃ ĐỔI, không ghi giá trị: xoá tài khoản đơn vị phải bỏ được chúng khỏi mọi nơi đang dùng.
const TRUONG_CA_NHAN = ['ho_ten', 'chuc_vu'];

function locTruong(o: Record<string, unknown>, giu: string[]): Record<string, unknown> {
  const ca = TRUONG_CA_NHAN.filter((k) => k in o);
  return { ...Object.fromEntries(Object.entries(o).filter(([k]) => giu.includes(k))), ...(ca.length > 0 ? { truong_ca_nhan: ca } : {}) };
}

function tomTatLenh(lenh: Record<string, unknown>): Record<string, unknown> {
  const co = ['bo_phan', 'vai_tro', 'phu_trach'];
  const { thay, ...con } = lenh;
  const ra = locTruong(con, ['loai', 'id', 'khoa', ...co]);
  if (typeof thay === 'object' && thay !== null) ra['thay'] = locTruong(thay as Record<string, unknown>, co);
  return ra;
}

async function lenhNhay(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = await tacNhan(n, dv, 'don_vi.sua');
  const api = cong(n);
  const t = docThan(n);
  const l = t['lenh'];
  if (typeof l !== 'object' || l === null || Array.isArray(l)) return loi(400, 'lenh');
  const goc = l as Record<string, unknown>;
  const loai = goc['loai'];
  // Chỉ năm lệnh nhạy; `sua_co_cau` đi đường thường (không đi vòng qua đây để né trường hợp nào).
  if (!laLenhNhay(loai)) return loi(400, 'lenh');
  if (loai === 'tao_tai_khoan' && 'id' in goc) return loi(400, 'lenh');
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.lenh', dv, noiDungLenh(goc));
  const lenh = loai === 'tao_tai_khoan' ? { ...goc, id: uuidV7(n.bay) } : goc;
  const kq = await rpc(() => api.lenh(tn, dv, lenh));
  const sau: Record<string, unknown> = tomTatLenh(lenh);
  if (kq.ma) sau['het_han'] = kq.ma.het_han;
  const kt = await ghiSauRpc(n, LENH_NHAY[loai], `don_vi:${dv}`, { lyDo: ly, sau });
  // Mã rõ + liên kết CHỈ trong phản hồi cho người bấm (một lần); không vào kiểm toán, không vào log.
  return ok({ id: lenh['id'], ban_ghi: kq.ban_ghi ?? null, kiem_toan: kt, ...(kq.ma ? { ma: kq.ma } : {}) });
}

// Tham số đi bằng tiêu đề `x-khoi-phuc` (base64url của JSON) vì thân là chính tệp; không để ở URL (lý do sẽ lọt vào nhật ký truy cập).
function thamSoKhoiPhuc(req: Request): Record<string, unknown> {
  const h = req.headers.get('x-khoi-phuc') ?? '';
  if (!/^[A-Za-z0-9_-]{1,8192}$/.test(h)) return loi(400, 'than-khong-hop-le');
  try {
    const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(h.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))));
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* rơi xuống lỗi chung */
  }
  return loi(400, 'than-khong-hop-le');
}

// Mất liên lạc với máy chủ đơn vị giữa lúc chuyển ⇒ cũng là "chưa rõ", không phải lỗi thường.
function goiKhoiPhuc(api: CongQuanTri, tn: TacNhan, dv: string, bam: string, luong: ReadableStream<Uint8Array>, chuyen: boolean) {
  return rpc(async () => {
    try {
      return await api.khoiPhuc(tn, dv, bam, luong, chuyen);
    } catch (e) {
      if (!chuyen) throw e;
      return { ok: false as const, loi: 'chuyen_chua_ro' };
    }
  });
}

async function khoiPhuc(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = chiChu(n, 'don_vi.khoi_phuc');
  const api = cong(n);
  if (n.req.headers.get('content-type') !== KIEU_BAN) return loi(415, 'kieu-noi-dung');
  const luong = n.req.body as ReadableStream<Uint8Array> | null;
  const dai = n.req.headers.get('content-length') ?? '';
  if (luong === null || !/^[1-9]\d*$/.test(dai)) return loi(400, 'ban');
  if (Number(dai) > THAN_KHOI_PHUC_TOI_DA) return loi(413, 'qua-lon');
  const t = thamSoKhoiPhuc(n.req);
  const bam = t['bam'];
  if (typeof bam !== 'string' || !/^[0-9a-f]{64}$/.test(bam)) return loi(400, 'ban');
  if (typeof t['chuyen'] !== 'boolean') return loi(400, 'chuyen');
  const chuyen = t['chuyen'];
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.khoi_phuc', dv, noiDungKhoiPhuc(bam, chuyen));
  let kq: Awaited<ReturnType<typeof goiKhoiPhuc>>;
  try {
    kq = await goiKhoiPhuc(api, tn, dv, bam, luong, chuyen);
  } catch (e) {
    // Đơn vị có thể đã sang bản khôi phục ⇒ vẫn phải để lại dấu vết.
    if (e instanceof LoiApi && e.ma === 'chuyen-chua-ro') await ghiSauRpc(n, 'don_vi.khoi_phuc', `don_vi:${dv}`, { lyDo: ly, sau: { bam, chuyen, ket_qua: 'chua_ro' } });
    throw e;
  }
  // Hết phần ghi của ngày (gói miễn phí): phần đã nạp nằm riêng, đơn vị chưa bị động tới. Gửi lại đúng tệp đó thì nạp tiếp.
  if (kq.dang_do === true) {
    const kt = await ghiSauRpc(n, 'don_vi.khoi_phuc', `don_vi:${dv}`, { lyDo: ly, sau: { bam, chuyen, do_ten: kq.do_ten, ket_qua: 'dang_do', da_nap: kq.da_nap } });
    return ok({ dang_do: true, do_ten: kq.do_ten, da_nap: kq.da_nap, tiep_luc: kq.tiep_luc, kiem_toan: kt });
  }
  const kt = await ghiSauRpc(n, 'don_vi.khoi_phuc', `don_vi:${dv}`, {
    lyDo: ly,
    sau: { bam, chuyen, do_ten: kq.do_ten, da_chuyen: kq.da_chuyen, so_tai_khoan_thieu: kq.tai_khoan_thieu.length, thu_hoi_het: kq.thu_hoi_het === true, so_may_can_ma: kq.so_may_can_ma ?? 0 },
  });
  return ok({ do_ten: kq.do_ten, da_chuyen: kq.da_chuyen, tai_khoan_thieu: kq.tai_khoan_thieu, thu_hoi_het: kq.thu_hoi_het === true, so_may_can_ma: kq.so_may_can_ma ?? 0, so_lieu: kq.so_lieu ?? null, kiem_toan: kt });
}

// ---------- Gắn tài khoản trang ⇒ quản trị đơn vị (chỉ `chu`) ----------

const ID_TRANG = /^[A-Za-z0-9_-]{16}$/;
// Tài khoản trang được gắn: vai trò quan_tri, đang hoạt động, chưa xoá (rào chắn lúc ghi).
const TK_QT_CON = `EXISTS (SELECT 1 FROM tai_khoan WHERE id = ? AND vai_tro = 'quan_tri' AND trang_thai = 'hoat_dong' AND xoa_luc IS NULL)`;

async function dsGan(n: NguPhien): Promise<KetQua> {
  chiChu(n, 'don_vi.gan');
  const r = await n.db
    .prepare('SELECT g.tai_khoan, g.don_vi, g.tai_khoan_don_vi, g.tao_luc, t.ten, t.email FROM gan_don_vi g JOIN tai_khoan t ON t.id = g.tai_khoan ORDER BY g.tao_luc')
    .all();
  return ok({ gan: r.results });
}

async function ganDonVi(n: NguPhien): Promise<KetQua> {
  const tn = chiChu(n, 'don_vi.gan');
  const api = cong(n);
  const t = docThan(n);
  const tk = t['tai_khoan'];
  const dv = t['don_vi'];
  const tkdv = t['tai_khoan_don_vi'];
  if (typeof tk !== 'string' || !ID_TRANG.test(tk)) return loi(400, 'tai-khoan');
  if (!laUuidV7(dv)) return loi(400, 'don-vi');
  if (!laUuidV7(tkdv)) return loi(400, 'tai-khoan-don-vi');
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.gan', dv, { tai_khoan: tk, tai_khoan_don_vi: tkdv });
  const dich = await n.db
    .prepare("SELECT 1 AS co FROM tai_khoan WHERE id = ? AND vai_tro = 'quan_tri' AND trang_thai = 'hoat_dong' AND xoa_luc IS NULL")
    .bind(tk)
    .first();
  if (dich === null) return loi(400, 'tai-khoan');
  const tq = await rpc(() => api.tongQuan(tn, dv));
  const tkd = tq.tai_khoan.find((x) => x.tai_khoan['id'] === tkdv)?.tai_khoan;
  if (tkd?.['vai_tro'] !== 'quan_tri' || tkd['trang_thai'] !== 'hoat_dong') return loi(400, 'tai-khoan-don-vi');
  const da = await n.db.prepare('SELECT 1 AS co FROM gan_don_vi WHERE (tai_khoan = ? AND don_vi = ?) OR (don_vi = ? AND tai_khoan_don_vi = ?)').bind(tk, dv, dv, tkdv).first();
  if (da !== null) return loi(409, 'da-gan');
  await ghi(
    n,
    n.ai,
    'don_vi.gan',
    `tk:${tk}`,
    [
      ...raoChan(n.db, TK_QT_CON, tk),
      n.db.prepare('INSERT INTO gan_don_vi (tai_khoan, don_vi, tai_khoan_don_vi, tao_luc, tao_boi) VALUES (?, ?, ?, ?, ?)').bind(tk, dv, tkdv, isoLuc(n.bay), n.ai),
    ],
    { lyDo: ly, sau: { don_vi: dv, tai_khoan_don_vi: tkdv } },
  );
  return ok({ ok: true }, 201);
}

async function goGan(n: NguPhien): Promise<KetQua> {
  chiChu(n, 'don_vi.gan');
  const t = docThan(n);
  const tk = t['tai_khoan'];
  const dv = t['don_vi'];
  if (typeof tk !== 'string' || !ID_TRANG.test(tk)) return loi(400, 'tai-khoan');
  if (!laUuidV7(dv)) return loi(400, 'don-vi');
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.go_gan', dv, { tai_khoan: tk });
  const cu = await n.db.prepare('SELECT tai_khoan_don_vi FROM gan_don_vi WHERE tai_khoan = ? AND don_vi = ?').bind(tk, dv).first<{ tai_khoan_don_vi: string }>();
  if (cu === null) return loi(404, 'khong-co');
  await ghi(
    n,
    n.ai,
    'don_vi.go_gan',
    `tk:${tk}`,
    [...raoChan(n.db, 'EXISTS (SELECT 1 FROM gan_don_vi WHERE tai_khoan = ? AND don_vi = ?)', tk, dv), n.db.prepare('DELETE FROM gan_don_vi WHERE tai_khoan = ? AND don_vi = ?').bind(tk, dv)],
    { lyDo: ly, truoc: { don_vi: dv, tai_khoan_don_vi: cu.tai_khoan_don_vi } },
  );
  return ok({ ok: true });
}

// ---------- Ngừng sử dụng ----------

// Phải gõ lại đúng tên đơn vị: ngừng làm MỌI máy của đơn vị xoá dữ liệu trên máy, kể cả việc chưa gửi. Gỡ luôn mọi quản trị viên đã gắn.
async function ngung(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = chiChu(n, 'don_vi.ngung');
  const api = cong(n);
  const t = docThan(n);
  const ten = tenNgan(t['ten'], 'ten');
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.ngung', dv, { ten });
  const d = (await rpc(() => api.danhSachDonVi(tn))).find((x) => x.id === dv);
  if (d === undefined) return loi(404, 'khong-tim-thay');
  if (d.ten.trim() !== ten) return loi(400, 'ten-khong-khop');
  const kq = await rpc(() => api.ngungDonVi(tn, dv));
  const kt = await ghiSauRpc(n, 'don_vi.ngung', `don_vi:${dv}`, { lyDo: ly, sau: { ngung_luc: kq.ngung_luc, xoa_tu: kq.xoa_tu } }, [
    n.db.prepare('DELETE FROM gan_don_vi WHERE don_vi = ?').bind(dv),
  ]);
  return ok({ ...kq, kiem_toan: kt });
}

async function moLai(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = chiChu(n, 'don_vi.ngung');
  const api = cong(n);
  const t = docThan(n);
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.mo_lai', dv, {});
  await rpc(() => api.moLaiDonVi(tn, dv));
  return ok({ ok: true, kiem_toan: await ghiSauRpc(n, 'don_vi.mo_lai', `don_vi:${dv}`, { lyDo: ly }) });
}

async function trao(n: NguPhien, dv: string): Promise<KetQua> {
  const tn = chiChu(n, 'don_vi.ngung');
  const api = cong(n);
  const t = docThan(n);
  const luc = t['ngung_luc'];
  if (typeof luc !== 'string' || !/^\d{1,15}$/.test(luc)) return loi(400, 'tham-so');
  const ly = lyDo(t['ly_do']);
  await kiemHanhDong(n, t['bam_hanh_dong'], 'don_vi.trao', dv, { ngung_luc: luc });
  const kq = await rpc(() => api.xacNhanTrao(tn, dv, Number(luc)));
  return ok({ ...kq, kiem_toan: await ghiSauRpc(n, 'don_vi.trao', `don_vi:${dv}`, { lyDo: ly, sau: { trao_luc: kq.trao_luc } }) });
}

// ---------- Bảng đường ----------

const DV = `(${MAU_UUID_V7})`;
export const RE_KHOI_PHUC = new RegExp(`^/api/don-vi/${DV}/khoi-phuc$`);

export const DUONG_DON_VI: readonly DuongPhien[] = [
  ['GET', /^\/api\/don-vi$/, (n) => dsDonVi(n)],
  ['POST', /^\/api\/don-vi$/, (n) => taoDonVi(n), 'nhay'],
  ['GET', new RegExp(`^/api/don-vi/${DV}$`), (n, m) => chiTietDonVi(n, m[1] ?? '')],
  ['GET', new RegExp(`^/api/don-vi/${DV}/nhat-ky$`), (n, m, url) => nhatKy(n, m[1] ?? '', url)],
  ['POST', new RegExp(`^/api/don-vi/${DV}/co-cau$`), (n, m) => suaCoCau(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/don-vi/${DV}/nhac$`), (n, m) => suaNhac(n, m[1] ?? '')],
  ['POST', new RegExp(`^/api/don-vi/${DV}/lenh$`), (n, m) => lenhNhay(n, m[1] ?? ''), 'nhay'],
  ['POST', RE_KHOI_PHUC, (n, m) => khoiPhuc(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/don-vi/${DV}/ngung$`), (n, m) => ngung(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/don-vi/${DV}/mo-lai$`), (n, m) => moLai(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/don-vi/${DV}/trao$`), (n, m) => trao(n, m[1] ?? ''), 'nhay'],
  ['GET', /^\/api\/gan-don-vi$/, (n) => dsGan(n)],
  ['POST', /^\/api\/gan-don-vi$/, (n) => ganDonVi(n), 'nhay'],
  ['POST', /^\/api\/gan-don-vi\/go$/, (n) => goGan(n), 'nhay'],
];
