// Durable Object của MỘT đơn vị (ADR-0022 mục 2.2): người ghi duy nhất, lưu trữ SQLite, mọi lệnh áp tuần tự. Gọi qua RPC từ Worker; Worker
// đã kiểm khuôn lô lệnh và giới hạn tần suất, DO kiểm danh tính thiết bị, quyền, ràng buộc nghiệp vụ, xung đột, idempotency, kiểm toán.
import { DurableObject } from 'cloudflare:workers';
import { chuoi, coDauHieuMat, laUuidV7, sha256Hex } from './chuan-hoa';
import { type Env, boTranNgay } from './env';
import type { Lenh } from './lenh';
import { BANG_SAO_LUU, LUOC_DO, apLuocDo, dungLaiLuocDo, phienBanLuocDo, taoMeta } from './luoc-do';
import type { MaLoi } from './phan-hoi';
import { type BocDek, LoiKhoa, bocDek, docKek, moBocDek, taoDek } from './khoa-du-lieu';
import { BamBan, type DauBan, type O, docBan, dongBang, dongDau, dongHet, dongO } from './ban-sao-luu';
import { type KetQuaSaoLuu, lanSaoLuuKe, maHoaLuong, nenGzip, ngayVietNam, taiNhieuPhan } from './sao-luu';
import { CAU_HINH_NHAC_MAC_DINH, type MocNhac, congNgay, docCauHinhNhac, laNgayLamViec, lanNhacKe, lanNhacSauDoiGio, mocHomNay } from './nhac';
import { uuidV7 } from './khoa-thiet-bi';
import {
  type BanGhi,
  type Nguoi,
  type VaiTro,
  type VanBanQuyen,
  VAI_TRO,
  chieuTaiKhoan,
  chieuVanBan,
  duocLam,
  duocXemVanBan,
  duocXem,
  hanhDong,
  truongTaoVanBan,
} from './quyen';
import { type GiaTri, LoiTruong, TRUONG_SO, type TrangThaiVb, kiemDeNghiGiaHan, kiemDuyetGiaHan, kiemTruongSo } from './van-ban';
import { HAN_MA_MS, TOI_DA_SAI_MOI_MA, TOI_DA_THIET_BI, kiemChuKy, nhapKhoaCongKhai, taoMaKichHoat, bamMa } from './khoa-thiet-bi';
import { type LenhQuanTri, type TacNhan } from './quan-tri-kieu';
import {
  type ConTroAnh,
  DONG,
  type KetQuaAnh,
  type KetQuaKeo,
  type KetQuaThungRac,
  type DongThungRac,
  TRANG_THUNG_RAC,
  type DongLichSu,
  DOT_CAT_LICH_SU,
  GIU_LICH_SU,
  type KetQuaLichSu,
  TRANG_LICH_SU,
  KIEU_DONG_BO,
  type KieuDongBo,
  type PhanTu,
  TRANG_ANH,
  TRANG_ANH_KY_TU,
  TRANG_KEO,
  docGan,
  laKieuDongBo,
} from './dong-bo';
import { loi } from './phan-hoi';

// Bản ghi như trả cho app (giá trị cột, mảng đã giải JSON). Kiểu cụ thể để RPC giữ được kiểu.
export type BanGhiRa = BanGhi;

export interface KetQuaLenh {
  khoa: string;
  ket_qua: 'ap' | 'trung' | 'tu_choi';
  ma_loi?: MaLoi;
  seq?: number;
  ban_ghi?: BanGhiRa;
}

export type TraLo = { ok: true; ket_qua: KetQuaLenh[] } | { ok: false; loi: 'thu_hoi' | 'qua_nhieu' | 'tam_ngung'; cho_giay?: number };

export interface TrangThai {
  luoc_do: number;
  seq: number;
  so_thay_doi: number;
  so_nhat_ky: number;
  chuoi_toan_ven: boolean;
  bam_du_lieu: string;
}

export interface KhoiTaoThu {
  don_vi: { id: string; ten: string };
  bo_phan: { id: string; ten: string }[];
  tai_khoan: { id: string; ho_ten: string; chuc_vu: string; bo_phan: string | null; vai_tro: VaiTro; phu_trach: string[] }[];
}

export type KetQuaGiuCho =
  | { ok: false; ma: MaLoi; chi_tiet?: string }
  | { ok: true; trung: true; ban_ghi: BanGhi }
  | { ok: true; trung: false; don_vi: string; khoa_r2: string; boc: BocDek };

export type KetQuaChot = { ok: false; ma: MaLoi; chi_tiet?: string } | { ok: true; ban_ghi: BanGhi };

export type KetQuaMoTep =
  | { ok: false; ma: MaLoi }
  | { ok: true; don_vi: string; khoa_r2: string; sha256: string; co: number; boc: BocDek };

export type KetQuaKichHoat =
  | { ok: true; tai_khoan: { id: string; ho_ten: string; chuc_vu: string; vai_tro: VaiTro; bo_phan: string | null }; don_vi: { id: string; ten: string } }
  | { ok: false; loi: 'ma_khong_hop_le' | 'du_lieu_sai' | 'qua_nhieu_thiet_bi' | 'tam_ngung' };

export type KetQuaPhien = { ok: true; tai_khoan: string; vai_tro: VaiTro; seq_hien_tai: number } | { ok: false; loi: 'thu_hoi' | 'tam_ngung' | 'chu_ky_sai' };

// Kết quả lệnh quản trị + việc Worker phải làm tiếp ở D1 (định tuyến mã, đánh dấu thu hồi, huỷ phiên).
export type KetQuaQuanTri =
  | {
      ok: true;
      ban_ghi?: BanGhi;
      ma?: { ma: string; bam: string; het_han: number };
      thiet_bi_thu_hoi: string[];
      thiet_bi_huy_phien: string[];
      thiet_bi_mo_lai?: string[];
      ma_huy: string[];
    }
  | { ok: false; ma_loi: MaLoi };

export interface TongQuanDonVi {
  don_vi: { id: string; ten: string; cau_hinh_nhac: string; version: number };
  // Lúc ngừng sử dụng (null: đang dùng).
  ngung_luc: number | null;
  bo_phan: { id: string; ten: string; thu_tu: number; da_xoa: number }[];
  tai_khoan: { tai_khoan: BanGhi; thiet_bi: BanGhi[]; ma_cho: { het_han: number }[] }[];
  // Dung lượng tệp đính kèm tính vào trần đơn vị (gồm tệp đã xoá chưa dọn khỏi R2 và chỗ đang giữ, như `kiemTranTep`) và số tệp đang dùng.
  tep: { so: number; co: number; tran: number };
}

export { CAU_HINH_NHAC_MAC_DINH };

// Bản ghi `nhac` cũ hơn bấy nhiêu ngày bị xoá trong bảo trì (app cũng tự bỏ nhắc cũ theo `ngay` - dong-bo.md mục 5).
const GIU_NHAC_NGAY = 60;
// Giới hạn đôn đốc: 1 lần / văn bản / người nhận / 60 phút (quyen.json `don_doc.gioi_han`).
const DON_DOC_CACH_MS = 3600 * 1000;
const DON_DOC_TOI_DA_NGUOI = 20;
const TRAN_LOI_NHAN = 500;
// Thông điệp WebSocket `da_toi` (dong-bo.md mục 5): tối đa bấy nhiêu mã mỗi thông điệp, thân tối đa bấy nhiêu byte.
const DA_TOI_TOI_DA = 100;
const TRAN_WS_VAO = 8192;
// Tối đa bấy nhiêu thông điệp app gửi mỗi kết nối mỗi phút (WebSocket không qua giới hạn tần suất của Worker); vượt ⇒ đóng 4400.
const WS_VAO_MOI_PHUT = 30;

const GIU_LENH_MS = 7 * 24 * 3600 * 1000;
// `thay_doi` giữ đủ 30 ngày; cũ hơn chỉ giữ dòng mới nhất của mỗi bản ghi (dong-bo.md mục 1, 4).
const GIU_THAY_DOI_MS = 30 * 24 * 3600 * 1000;
// Thời hạn giữ theo docs/DATA_MAP.md mục 1.
const GIU_THIET_BI_THU_HOI_MS = 90 * 24 * 3600 * 1000;
const GIU_LUOT_SAO_LUU_MS = 366 * 24 * 3600 * 1000;
const DON_THIET_BI_MOI_NGAY = 100;
const TEN_DA_XOA = 'Tài khoản đã xoá';
const TEN_THIET_BI_DA_XOA = 'Thiết bị đã xoá';
// Trường tài khoản quyết định quyền xem của chính người đó: đổi ⇒ con trỏ cũ phải tải lại.
const COT_QUYEN_TK = ['vai_tro', 'bo_phan', 'phu_trach'] as const;
// Một lần đẩy WebSocket đọc tối đa ngần này trang; còn nữa ⇒ đóng 4408, app kéo qua HTTP rồi nối lại.
// 2 trang: nối với con trỏ thấp không bắt DO chung của cả đơn vị quét hàng chục nghìn dòng (rà độc lập PR #144) - phần còn lại kéo qua HTTP.
const TRANG_WS_TOI_DA = 2;
// Ảnh chụp: trần số dòng QUÉT mỗi trang (người thấy ít trong đơn vị lớn không quét cả bảng trong một yêu cầu).
const ANH_QUET_TOI_DA = 5000;
// Trường giao việc mà lãnh đạo phụ trách chỉ được đặt khi bộ phận chủ trì trong phạm vi.
const TRUONG_GIAO_PHAM_VI = ['bo_phan_chu_tri', 'nguoi_chu_tri', 'han_xu_ly', 'ket_qua_du_kien'];
// Số dòng mỗi khối khi xuất và nạp bản sao lưu; số lần xuất lại khi dữ liệu đổi giữa chừng.
// Trần theo SỐ LỆNH của mỗi thiết bị (giới hạn ở Worker đếm theo yêu cầu, mỗi yêu cầu tới 100 lệnh). Lệnh bị từ chối cũng ghi kiểm toán nên có
// trần riêng, thấp hơn; tệp bị từ chối tính chung vào đó. Trần NGÀY giữ hệ thống trong gói miễn phí (100.000 dòng ghi/ngày cho MỌI đơn vị, ADR-0026):
// một lệnh ghi khoảng 8 dòng (`do-ghi.test.ts`) ⇒ cả đơn vị nhiều nhất khoảng 40.000 dòng. Một máy (vd. đang đưa sổ cũ lên) không dùng hết phần của đơn vị.
export const TRAN_LENH = { phut: 1200, ngay: 3000, don_vi_ngay: 5000 };
const TRAN_TU_CHOI = { phut: 200, ngay: 2000 };
// Niêm phong tự hết sau chừng này: lần chuyển đơn vị đứt giữa chừng không làm đơn vị đứng mãi. Worker không chuyển nếu đã quá `HAN_CHUYEN_MS` (quan-tri.ts).
const HAN_NIEM_PHONG_MS = 5 * 60 * 1000;
// Vượt trần NGÀY: app thử lại thưa hơn (giây).
const CHO_TRAN_NGAY = 3600;
const KHOI_BAN = 500;
const KHOI_BAN_KY_TU = 2_000_000;
const LAN_SAO_LUU = 5;
// Nạp bản sao lưu: xả xuống SQLite khi đủ chừng này ký tự; quá hạn mà chưa chốt (DO khởi động lại giữa chừng) thì Alarm xoá phần dở.
const KHOI_NAP_KY_TU = 2_000_000;
// 3 ngày: đủ để người vận hành gửi lại tệp nạp tiếp ở ngày sau, và nếu hỏng vì hết hạn mức ghi thì tới lúc dọn hạn mức đã về.
const HAN_NAP_MS = 3 * 24 * 3600 * 1000;
// Kho không còn được định tuyến (nơi cũ sau khôi phục, nơi nạp thử) giữ chừng này để đối chiếu rồi tự xoá sạch (docs/DATA_MAP.md).
const GIU_KHO_BO_MS = 30 * 24 * 3600 * 1000;
// Mỗi ngày (UTC) một lần khôi phục ghi tối đa chừng này dòng rồi dừng, hôm sau gửi lại đúng tệp đó thì nạp tiếp (ADR-0026).
const TRAN_NAP_NGAY = 40_000;
// Dấu của lần nạp đang dở. `nap_ngay`, `nap_ghi` (số dòng đã ghi trong ngày) KHÔNG xoá cùng: hỏng rồi nạp lại trong ngày vẫn tính vào một trần.
// `nap_bam` + `nap_xong` (seq lúc chốt) ở lại sau khi nạp xong: bản đó còn nguyên thì lần sau dùng luôn, không nạp lại.
const META_NAP = "'nap_han', 'nap_vi_tri'";
// Lỗi của đường truyền hay hạ tầng, không phải của nội dung ⇒ giữ phần đã nạp để gửi lại nạp tiếp (băm toàn bộ dữ liệu vẫn được kiểm lúc chốt).
const loiTam = (e: unknown): boolean => !(e instanceof Error) || !e.message.startsWith('NAP:') || /^NAP: (bản sao lưu bị cụt|không giải nén được)/.test(e.message);
const NGAY_MS = 24 * 3600 * 1000;
// Đơn vị đã ngừng sử dụng: giữ bấy lâu để còn mở lại được, rồi xoá (thoả thuận xử lý dữ liệu, Điều 5).
export const GIU_DON_VI_NGUNG_MS = 90 * NGAY_MS;
// Mỗi lượt xoá tối đa bấy nhiêu trang tệp (1000 tệp mỗi trang); còn thì lượt sau làm tiếp.
const TRANG_XOA_TEP = 20;
// Khoảng nhảy của seq và version mỗi lần khôi phục (`apAnNinh`).
const BIEN_THE_HE = 1_000_000;
// Cột tài khoản đi qua đồng bộ (danh sách TRẮNG - cột thêm sau không tự lộ); cột chỉ quản trị còn bị chieuTaiKhoan bỏ với vai trò khác.
const COT_TK_DONG_BO = ['id', 'ho_ten', 'chuc_vu', 'bo_phan', 'vai_tro', 'phu_trach', 'trang_thai', 'version', 'seq'];
// Cột tài khoản chỉ quản trị thấy: lần đổi chỉ chạm các cột này không phát tới vai trò khác. Ảnh chụp vẫn mang `version`
// mới của tài khoản: so hai ảnh chụp thì biết tài khoản đó vừa đổi một điều không hiện ra (chấp nhận, THREAT_MODEL mục 4).
const COT_TK_CHI_QT = ['trang_thai', 'dang_nhap_luc', 'quyen_seq'];
const COT_MANG_VB = ['bo_phan_phoi_hop', 'nguoi_phoi_hop', 'chia_se'] as const;
// Lệnh sửa văn bản đi qua `suaVanBan` (trường được ghi lấy từ quyen.json của hành động).
const LENH_SUA_VB = ['sua_thong_tin_so', 'giao_viec', 'phan_phoi', 'chia_se', 'cap_nhat_tien_do', 'hoan_thanh', 'mo_lai', 'huy_viec', 'doi_han', 'phan_cong_trong_bo_phan'];
// Trạng thái còn đang làm (sửa tiến độ, đổi hạn, phân công, đề nghị gia hạn chỉ khi văn bản ở đây).
const DANG_LAM: readonly string[] = ['moi', 'dang_xu_ly'];
// Văn bản chỉ nhúng ngần này đề nghị gia hạn gần nhất (đề nghị cũ hơn vẫn trong bảng, kiểm toán, sao lưu).
const GIA_HAN_NHUNG = 10;
// Trần tệp (ADR-0017 mỗi văn bản; ADR-0022 mục 2.8 mỗi đơn vị).
const TEP_MOI_VAN_BAN = 20;
const CO_MOI_VAN_BAN = 100 * 1024 * 1024;
const CO_MOI_DON_VI = 5 * 1024 * 1024 * 1024;
// Tệp một người đã gửi rồi TỰ xoá mà còn ở R2 (người khác xoá thì không tính cho họ): có trần riêng để gửi - xoá lặp lại không chiếm hết trần của cả đơn vị.
const CO_DA_XOA_MOI_NGUOI = 500 * 1024 * 1024;
// Chỗ giữ quá hạn này không còn tính vào trần (lần tải lên dài nhất: chờ 2 phút + gửi 5 phút + ghi R2); sau một giờ thì dọn cả đối tượng R2.
const GIU_CHO_MS = 15 * 60 * 1000;
const DON_CHO_MS = 3600 * 1000;
// Tệp đã xoá còn ở R2 bằng thời gian giữ bản sao lưu (30 ngày) để khôi phục được.
const GIU_TEP_XOA_MS = 30 * 24 * 3600 * 1000;
// Thùng rác (ADR-0023): tự xoá hẳn sau 30 ngày; một người xoá hẳn tối đa ngần này văn bản trong 24 giờ (máy lãnh đạo bị chiếm không xoá sạch được sổ).
const GIU_THUNG_RAC_MS = 30 * 24 * 3600 * 1000;
const XOA_HAN_MOI_NGAY = 20;

class LoiLenh extends Error {
  constructor(
    readonly ma: MaLoi,
    readonly banGhi?: BanGhiRa,
  ) {
    super(ma);
  }
}

type Dong = Record<string, SqlStorageValue>;

function mangChuoi(s: SqlStorageValue | undefined): string[] {
  if (typeof s !== 'string') return [];
  const x: unknown = JSON.parse(s);
  return Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : [];
}

// Giá trị cột chữ (cột NOT NULL kiểu TEXT); khác chuỗi ⇒ '' (không bao giờ "[object ...]").
function sv(s: SqlStorageValue | undefined): string {
  return typeof s === 'string' ? s : typeof s === 'number' ? String(s) : '';
}

function chuoiHoacNull(s: SqlStorageValue | undefined): string | null {
  return typeof s === 'string' ? s : null;
}

// Bản ghi văn bản như trả cho app: cột mảng đã giải JSON. Chưa chiếu quyền - mọi đường ra app phải qua `chieuVanBan`.
function vanBanRa(d: Dong): BanGhiRa {
  const o: BanGhiRa = {};
  for (const [k, v] of Object.entries(d)) o[k] = v instanceof ArrayBuffer ? null : v;
  for (const c of COT_MANG_VB) o[c] = mangChuoi(d[c]);
  // Chỉ có giá trị khi văn bản ở thùng rác, mà văn bản đó không ra app theo đường này.
  delete o['nguoi_xoa'];
  return o;
}

// Cặp [cũ, mới] của các cột `cot` để ghi lịch sử.
function cuMoi(truoc: Dong, sau: Dong, cot: readonly string[]): Record<string, [GiaTri, GiaTri]> {
  const o = (v: SqlStorageValue | undefined): GiaTri => (typeof v === 'string' || typeof v === 'number' ? v : null);
  return Object.fromEntries(cot.map((c) => [c, [o(truoc[c]), o(sau[c])]]));
}

export interface SoLieu {
  van_ban: number;
  tai_khoan: number;
  tep: number;
  nhat_ky_cuoi: number;
  chuoi_toan_ven: boolean;
}

interface CoCon {
  gia_han: ReadonlySet<string>;
  tep: ReadonlySet<string>;
}

function vanBanQuyen(d: Dong): VanBanQuyen {
  return {
    bo_phan_chu_tri: chuoiHoacNull(d['bo_phan_chu_tri']),
    bo_phan_phoi_hop: mangChuoi(d['bo_phan_phoi_hop']),
    nguoi_chu_tri: chuoiHoacNull(d['nguoi_chu_tri']),
    nguoi_phoi_hop: mangChuoi(d['nguoi_phoi_hop']),
    chia_se: mangChuoi(d['chia_se']),
    lanh_dao_chi_dao: chuoiHoacNull(d['lanh_dao_chi_dao']),
  };
}

// Phần quyết định quyền xem SAU một lần đổi văn bản, ghi vào `thay_doi.pham_vi`.
function phamViVanBan(d: Dong): string {
  return JSON.stringify({ ...vanBanQuyen(d), xoa: d['xoa_luc'] !== null && d['xoa_luc'] !== undefined });
}

// `null` = dòng trước V4 hoặc hỏng ⇒ bên gọi coi như người kéo đã từng thấy (gửi thừa `thu_hoi` an toàn hơn để sót bản đệm).
function docPhamVi(s: string | null): (VanBanQuyen & { xoa: boolean }) | null {
  if (s === null) return null;
  let x: unknown;
  try {
    x = JSON.parse(s);
  } catch {
    return null;
  }
  if (typeof x !== 'object' || x === null) return null;
  const o = x as Record<string, unknown>;
  const id = (k: string): string | null => (typeof o[k] === 'string' ? o[k] : null);
  const ds = (k: string): string[] => (Array.isArray(o[k]) ? o[k].filter((v): v is string => typeof v === 'string') : []);
  return {
    bo_phan_chu_tri: id('bo_phan_chu_tri'),
    bo_phan_phoi_hop: ds('bo_phan_phoi_hop'),
    nguoi_chu_tri: id('nguoi_chu_tri'),
    nguoi_phoi_hop: ds('nguoi_phoi_hop'),
    chia_se: ds('chia_se'),
    lanh_dao_chi_dao: id('lanh_dao_chi_dao'),
    xoa: o['xoa'] === true,
  };
}

function dongWs(ws: WebSocket, ma: number, lyDo: string): void {
  try {
    ws.close(ma, lyDo);
  } catch {
    // Đã đóng.
  }
}

function dongRa(d: Dong): BanGhi {
  const o: BanGhi = {};
  for (const [k, v] of Object.entries(d)) o[k] = v instanceof ArrayBuffer ? null : v;
  return o;
}

// Lệnh đã áp được nhớ cho idempotency KHÔNG kèm bản ghi: lần gửi lại đọc bản ghi HIỆN TẠI và chiếu theo quyền HIỆN TẠI (rà độc lập PR #130).
interface LenhDaNho {
  khoa: string;
  seq?: number;
  kieu?: string;
  id?: string;
}

// Khôi phục dừng giữa chừng vì hết phần ghi của ngày: gửi lại đúng tệp đó từ `tiep_luc` (ms) thì nạp tiếp.
export interface NapDo {
  dang_do: true;
  da_nap: number;
  tiep_luc: number;
}

export class DonVi extends DurableObject<Env> {
  // Đang nạp bản sao lưu (`nhapSaoLuu`): chặn lần nạp thứ hai chen vào giữa.
  private dangNap = false;
  // Test hạ xuống để dừng giữa chừng với dữ liệu nhỏ.
  tranNapNgay = TRAN_NAP_NGAY;
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // App gửi "ping" mỗi 30 giây; DO trả "pong" mà không thức dậy (WebSocket Hibernation).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    void ctx.blockConcurrencyWhile(async () => {
      // Đang nạp dở bản sao lưu lược đồ cũ: giữ nguyên lược đồ đó tới lúc chốt (`chotNap`), nâng giữa chừng thì phần còn lại không khớp cột.
      ctx.storage.transactionSync(() => {
        taoMeta(this.sql);
        if (this.metaSo('nap_han') === null) apLuocDo(this.sql);
      });
      // DO đã bị bỏ (khôi phục sang DO khác, diễn tập) đánh dấu `thoi_sao_luu` ⇒ đánh thức lạnh không đặt lịch lại.
      if (this.idDonVi() !== null && this.tenDo() !== null && !this.daThoiSaoLuu()) await this.datLich();
    });
  }

  private idDonVi(): string | null {
    return this.sql.exec<{ id: string }>('SELECT id FROM don_vi').toArray()[0]?.id ?? null;
  }

  // Không tìm thấy thiết bị. DO trống (mất sạch dữ liệu, chưa khôi phục) ⇒ `tam_ngung`: `thu_hoi` làm app tự xoá bản đệm và việc chưa gửi, có thể
  // là bản duy nhất còn lại của việc trong ngày.
  private vangMat(): 'thu_hoi' | 'tam_ngung' {
    return this.idDonVi() === null ? 'tam_ngung' : 'thu_hoi';
  }

  private ganTen(doTen: string): void {
    this.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('do_ten', ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri", doTen);
  }

  private tenDo(): string | null {
    return this.sql.exec<{ gia_tri: string }>("SELECT gia_tri FROM _meta WHERE khoa = 'do_ten'").toArray()[0]?.gia_tri ?? null;
  }

  private daThoiSaoLuu(): boolean {
    return this.sql.exec("SELECT 1 FROM _meta WHERE khoa = 'thoi_sao_luu'").toArray().length > 0;
  }

  private metaChu(khoa: string): string | null {
    return this.sql.exec<{ gia_tri: string }>('SELECT gia_tri FROM _meta WHERE khoa = ?', khoa).toArray()[0]?.gia_tri ?? null;
  }

  private metaSo(khoa: string): number | null {
    const v = this.sql.exec<{ gia_tri: string }>('SELECT gia_tri FROM _meta WHERE khoa = ?', khoa).toArray()[0]?.gia_tri;
    const n = Number(v);
    return v !== undefined && Number.isSafeInteger(n) ? n : null;
  }

  private ghiMeta(khoa: string, giaTri: number): void {
    this.sql.exec('INSERT INTO _meta (khoa, gia_tri) VALUES (?, ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri', khoa, String(giaTri));
  }

  // Đang chuyển hoặc đã chuyển đơn vị sang DO khác (khôi phục): không nhận ghi, để không việc nào báo thành công rồi mất theo DO này.
  // `_meta.niem_phong` = `<lúc>,<lượt>,<1 khi đã chuyển>`; đang chuyển thì tự hết hạn, đã chuyển thì không.
  private docNiemPhong(): { luot: string; da_chuyen: boolean } | null {
    const v = this.sql.exec<{ gia_tri: string }>("SELECT gia_tri FROM _meta WHERE khoa = 'niem_phong'").toArray()[0]?.gia_tri;
    if (v === undefined) return null;
    const [luc = '0', luot = '', xong = ''] = v.split(',');
    if (xong !== '1' && Date.now() - Number(luc) >= HAN_NIEM_PHONG_MS) return null;
    return { luot, da_chuyen: xong === '1' };
  }

  private dangNiemPhong(): boolean {
    const np = this.docNiemPhong();
    // Người vận hành trỏ đơn vị về lại DO này bằng tay ⇒ D1 xác nhận thì tự mở.
    if (np?.da_chuyen === true) this.ctx.waitUntil(this.moLaiNeuDuocTro());
    return np !== null;
  }

  private async moLaiNeuDuocTro(): Promise<boolean> {
    const truoc = this.docNiemPhong();
    if (truoc?.da_chuyen !== true || (await this.dinhTuyen()) !== true) return false;
    // Trong lúc hỏi D1, một lượt chuyển mới có thể đã niêm phong (hoặc đã chuyển xong) ⇒ chỉ gỡ đúng dấu đã thấy.
    const nay = this.docNiemPhong();
    if (nay?.da_chuyen !== true || nay.luot !== truoc.luot) return false;
    this.sql.exec("DELETE FROM _meta WHERE khoa = 'niem_phong'");
    return true;
  }

  // Số lệnh thiết bị đã gửi trong phút và ngày này (cửa sổ cũ ⇒ 0). Một dòng `_meta` mỗi thiết bị, không vào sao lưu.
  private demLenh(thietBi: string): { phut: number; ngay: number; lenh_phut: number; lenh_ngay: number; tu_choi_phut: number; tu_choi_ngay: number } {
    const phut = Math.floor(Date.now() / 60_000);
    const ngay = Math.floor(phut / 1440);
    const dong = this.sql.exec<{ gia_tri: string }>('SELECT gia_tri FROM _meta WHERE khoa = ?', `dem_lenh:${thietBi}`).toArray()[0]?.gia_tri ?? '';
    const [p = 0, n = 0, lp = 0, ln = 0, tp = 0, tn = 0] = dong.split(',').map(Number);
    const cungPhut = p === phut;
    const cungNgay = n === ngay;
    return { phut, ngay, lenh_phut: cungPhut ? lp : 0, lenh_ngay: cungNgay ? ln : 0, tu_choi_phut: cungPhut ? tp : 0, tu_choi_ngay: cungNgay ? tn : 0 };
  }

  // Tổng số lệnh hôm nay của mọi máy trong đơn vị (cộng các bộ đếm ở trên, không ghi thêm dòng nào).
  private lenhDonViNgay(ngay: number): number {
    let tong = 0;
    for (const { gia_tri } of this.sql.exec<{ gia_tri: string }>("SELECT gia_tri FROM _meta WHERE khoa >= 'dem_lenh:' AND khoa < 'dem_lenh;'")) {
      const [, n = 0, , ln = 0] = gia_tri.split(',').map(Number);
      if (n === ngay) tong += ln;
    }
    return tong;
  }

  private ghiDemLenh(thietBi: string, d: ReturnType<DonVi['demLenh']>, lenh: number, tuChoi: number): void {
    this.sql.exec(
      'INSERT INTO _meta (khoa, gia_tri) VALUES (?, ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri',
      `dem_lenh:${thietBi}`,
      [d.phut, d.ngay, d.lenh_phut + lenh, d.lenh_ngay + lenh, d.tu_choi_phut + tuChoi, d.tu_choi_ngay + tuChoi].join(','),
    );
  }

  private quaTuChoi(d: ReturnType<DonVi['demLenh']>): boolean {
    return d.tu_choi_phut >= TRAN_TU_CHOI.phut || d.tu_choi_ngay >= TRAN_TU_CHOI.ngay;
  }

  // DO vừa được định tuyến (khôi phục xong): Alarm có thể đã nổ trước lúc chuyển và đánh dấu thôi lịch ⇒ bỏ dấu, đặt lại lịch.
  async batLich(): Promise<void> {
    this.sql.exec("DELETE FROM _meta WHERE khoa IN ('thoi_sao_luu', 'nap_xong', 'nap_luot', 'nap_goc')");
    await this.datLich(true);
  }

  // Lưới an toàn cho `batLich`: thiết bị còn gửi lệnh tới mà DO mang dấu thôi lịch ⇒ hỏi D1, đúng là đang được định tuyến thì bật lại.
  private async tuBatLich(): Promise<void> {
    if ((await this.dinhTuyen()) === true) await this.batLich();
  }

  private cauHinhNhac(): ReturnType<typeof docCauHinhNhac> {
    return docCauHinhNhac(this.sql.exec<{ c: string }>('SELECT cau_hinh_nhac AS c FROM don_vi').toArray()[0]?.c);
  }

  // MỘT Alarm cho hai lịch: sao lưu 02:30 và nhắc việc `gio` (07:30), giờ Việt Nam. Mốc kế của từng lịch lưu ở `_meta` (của bản DO, không vào
  // sao lưu); Alarm đặt vào mốc SỚM hơn. DO từ trước TT5 chỉ có Alarm sao lưu và chưa có mốc ⇒ mốc sao lưu = Alarm đang đặt; không thấy Alarm
  // (`getAlarm()` trả null trong lúc chính Alarm đang chạy - lần thức đầu sau deploy có thể là Alarm 02:30) ⇒ tới hạn NGAY: thừa nhiều nhất một
  // lượt sao lưu, không bao giờ bỏ lỡ (rà độc lập PR #159). Đơn vị MỚI (khởi tạo, nạp sao lưu) ⇒ `moi`: mốc là lần 02:30 kế tiếp.
  private async datLich(moi = false): Promise<void> {
    const bay = Date.now();
    const dangDat = await this.ctx.storage.getAlarm();
    let sl = this.metaSo('sao_luu_ke');
    if (sl === null) {
      sl = moi ? lanSaoLuuKe(bay) : (dangDat ?? bay);
      this.ghiMeta('sao_luu_ke', sl);
    }
    let nh = this.metaSo('nhac_ke');
    if (nh === null) {
      nh = lanNhacKe(bay, this.cauHinhNhac().gio);
      this.ghiMeta('nhac_ke', nh);
    }
    // Đã ngừng thì mốc nhắc đứng yên trong quá khứ: tính cả nó là Alarm nổ ngay mỗi lần kho thức dậy.
    const ke = this.metaSo('ngung_luc') === null ? Math.min(sl, nh) : sl;
    if (dangDat === null || dangDat > ke) await this.ctx.storage.setAlarm(ke);
  }

  // ---------- sao lưu hằng ngày (Alarm) ----------

  // DO này còn là DO được định tuyến cho đơn vị không (D1 `don_vi.do_ten`). Lỗi D1 ⇒ null (không kết luận; bên gọi vẫn chạy).
  private async dinhTuyen(): Promise<boolean | null> {
    const dv = this.idDonVi();
    if (dv === null) return false;
    try {
      const r = await this.env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv).first<{ do_ten: string }>();
      return r !== null && r.do_ten === this.tenDo();
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'dinh_tuyen_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
      return null;
    }
  }

  // Kho bị bỏ: giữ GIU_KHO_BO_MS từ lúc nhận ra (`thoi_sao_luu`), rồi xoá sạch, vì họ tên đã xoá ở kho mới vẫn còn ở đây. Chỉ xoá khi D1 nói rõ đơn vị
  // đang ở kho KHÁC và có bản sao lưu đạt trong 2 ngày gần nhất với `seq` không thấp hơn kho này. Mỗi lần chuyển nâng `seq` lên trên kho cũ, nên `seq`
  // thấp hơn nghĩa là đơn vị bị trỏ NGƯỢC (D1 quay lui, trỏ nhầm) và kho này mới là kho mới nhất. Không đủ điều kiện, D1 lỗi ⇒ giữ, mai hỏi lại.
  // Không đụng R2: tệp dùng chung khoá với kho mới.
  private async xuLyKhoBo(bay: number): Promise<void> {
    const tu = this.metaSo('thoi_sao_luu');
    const dv = this.idDonVi();
    if (tu === null || dv === null) return this.ctx.storage.deleteAlarm();
    let r: { do_ten: string; xoa_luc: number | null; co_ban: number } | null = null;
    try {
      r = await this.env.DB.prepare("SELECT do_ten, xoa_luc, EXISTS (SELECT 1 FROM sao_luu s WHERE s.don_vi = d.id AND s.ket_qua = 'dat' AND s.luc > ? AND s.seq >= ?) AS co_ban FROM don_vi d WHERE d.id = ?")
        .bind(Math.max(tu, bay - 2 * NGAY_MS), this.seqHienTai(), dv)
        .first<{ do_ten: string; xoa_luc: number | null; co_ban: number }>();
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'kho_bo_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
    const doTen = this.tenDo();
    // Trong lúc hỏi D1, lượt khôi phục có thể đã nhận lại kho này (`nhanLuot`, `batLich` gỡ dấu) ⇒ thôi.
    if (this.metaSo('thoi_sao_luu') !== tu) return this.datLich();
    // Người vận hành trỏ đơn vị về lại đây.
    if (r !== null && r.do_ten === doTen) return this.batLich();
    // Đơn vị đã xoá hẳn: không còn bản sao lưu mới nào để chờ, kho cũ cũng phải đi.
    const duHan = r !== null && (r.xoa_luc !== null || (r.co_ban === 1 && bay - tu >= GIU_KHO_BO_MS));
    if (doTen === null || !duHan) return this.ctx.storage.setAlarm(Math.max(tu + GIU_KHO_BO_MS, bay + NGAY_MS));
    await this.xoaKho();
    console.log(JSON.stringify({ su_kien: 'kho_bo_da_xoa', don_vi: dv }));
    // Dấu "bản này đã nạp ở đây" không còn đúng.
    await this.env.DB.prepare('DELETE FROM nap_do WHERE do_ten = ?')
      .bind(doTen)
      .run()
      .catch(() => null);
  }

  // ---------- ngừng sử dụng đơn vị ----------

  // Ngừng: thu hồi mọi máy (đường của app nào cũng kiểm máy còn hoạt động, và app tự xoá bản đệm khi bị thu hồi), huỷ mọi mã chờ. `lucD1`:
  // lúc ngừng D1 đang ghi. Chỉ giữ lúc cũ khi hai nơi khớp nhau; dấu cũ còn sót (mở lại dở, D1 lỗi hay quay lui) ⇒ tính lại từ đầu, không thì bấm Ngừng là
  // hết hạn giữ ngay trong đêm.
  ngung(nguoi: string, lucD1: number | null): { ok: true; luc: number } | { ok: false; loi: MaLoi } {
    const dv = this.idDonVi();
    if (dv === null || this.dangNiemPhong()) return { ok: false, loi: 'tam_ngung' };
    const cu = this.metaSo('ngung_luc');
    if (cu !== null && cu === lucD1) return { ok: true, luc: cu };
    const luc = Date.now();
    const may = this.ctx.storage.transactionSync(() => {
      this.ghiMeta('ngung_luc', luc);
      const ds = this.sql.exec<Dong>("SELECT * FROM thiet_bi WHERE trang_thai = 'hoat_dong'").toArray();
      for (const d of ds) this.suaBanGhi('thiet_bi', d, { trang_thai: 'thu_hoi' }, nguoi, 'ngung_don_vi');
      this.sql.exec('UPDATE ma_kich_hoat SET huy_luc = ? WHERE dung_luc IS NULL AND huy_luc IS NULL', luc);
      this.ghiNhatKy({ nguoi, thiet_bi: null, hanh_dong: 'ngung_don_vi', doi_tuong: `don_vi:${dv}`, ket_qua: 'ap', bam_truoc: null, bam_sau: null });
      return ds.map((d) => sv(d['id']));
    });
    this.dongKetNoi(may, 4401);
    return { ok: true, luc };
  }

  dangNgung(luc: number): boolean {
    return this.metaSo('ngung_luc') === luc;
  }

  // Mở lại, SAU khi D1 đã bỏ dấu ngừng (D1 là nơi phân xử với lượt xoá). Máy vẫn ở trạng thái thu hồi: mọi người kích hoạt lại.
  async moLai(nguoi: string): Promise<void> {
    const dv = this.idDonVi();
    const cu = this.metaSo('ngung_luc');
    if (dv === null || cu === null) return;
    // Người khác vừa bấm Ngừng xen giữa (D1 có dấu lại, hoặc dấu trong kho đã đổi lúc đang hỏi) ⇒ giữ nguyên là đã ngừng.
    const d1 = await this.env.DB.prepare('SELECT ngung_luc FROM don_vi WHERE id = ?').bind(dv).first<{ ngung_luc: number | null }>();
    if (d1 === null || d1.ngung_luc !== null || this.metaSo('ngung_luc') !== cu) throw new Error('đơn vị vừa bị ngừng lại');
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM _meta WHERE khoa = 'ngung_luc'");
      this.ghiNhatKy({ nguoi, thiet_bi: null, hanh_dong: 'mo_lai_don_vi', doi_tuong: `don_vi:${dv}`, ket_qua: 'ap', bam_truoc: null, bam_sau: null });
    });
    await this.datLich();
  }

  // Alarm của đơn vị đã ngừng: vẫn bảo trì và sao lưu hằng ngày, không nhắc; quá hạn giữ thì xoá. Chỉ làm ở mốc 02:30 (trang quản trị hứa như vậy, để kịp
  // Mở lại khi xác nhận trao nhầm); lượt xoá dở không dời mốc nên vẫn chạy tiếp.
  private async chayNgung(ngungLuc: number): Promise<void> {
    const bay = Date.now();
    const moc = this.metaSo('sao_luu_ke') ?? 0;
    if (moc > bay) {
      await this.ctx.storage.setAlarm(moc);
      return;
    }
    const ke = lanSaoLuuKe(bay);
    try {
      if (bay - ngungLuc >= GIU_DON_VI_NGUNG_MS) {
        const kq = await this.xoaDonVi(ngungLuc, bay);
        if (kq === 'xong') return;
        if (kq === 'con') {
          await this.ctx.storage.setAlarm(bay + 60 * 1000);
          return;
        }
      }
      this.ghiMeta('sao_luu_ke', ke);
      await this.baoTri(bay);
      // Không còn được định tuyến ⇒ đi đường kho bị bỏ.
      if ((await this.saoLuu(bay)).ket_qua === 'bo_qua') {
        await this.xuLyKhoBo(bay);
        return;
      }
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'ngung_loi', don_vi: this.idDonVi(), loi: e instanceof Error ? e.name : 'khac' }));
      // Mốc phải dời kể cả khi lỗi: để ở quá khứ thì lần kho thức dậy kế tiếp xoá giữa ngày. Kho đã xoá sạch thì không ghi lại gì.
      if (this.idDonVi() !== null) this.ghiMeta('sao_luu_ke', ke);
    }
    await this.ctx.storage.setAlarm(ke);
  }

  // Xoá hẳn: giành quyền ở D1 (từ đây không mở lại được) ⇒ tệp ⇒ D1 ⇒ dữ liệu trong kho SAU CÙNG, để lỗi ở bước nào cũng còn kho mà làm tiếp.
  // Chỉ khi D1 trỏ đúng kho này, cùng một lúc ngừng, và người vận hành đã xác nhận trao bản xuất; D1 nói khác ⇒ không xoá (`khong`).
  private async xoaDonVi(ngungLuc: number, bay: number): Promise<'xong' | 'con' | 'khong'> {
    const dv = this.idDonVi();
    const ten = this.tenDo();
    if (dv === null || ten === null) return 'khong';
    const r = await this.env.DB.prepare('UPDATE don_vi SET xoa_luc = coalesce(xoa_luc, ?) WHERE id = ? AND do_ten = ? AND ngung_luc = ? AND trao_luc IS NOT NULL').bind(bay, dv, ten, ngungLuc).run();
    if (r.meta.changes !== 1) return 'khong';
    // Liệt kê theo tiền tố đơn vị, không theo bảng `tep`: gồm cả đối tượng mồ côi.
    for (let i = 0; ; i++) {
      const trang = await this.env.TEP.list({ prefix: `${dv}/`, limit: 1000 });
      if (trang.objects.length > 0) await this.env.TEP.delete(trang.objects.map((o) => o.key));
      if (!trang.truncated) break;
      if (i + 1 >= TRANG_XOA_TEP) return 'con';
    }
    await this.env.DB.batch([
      this.env.DB.prepare('DELETE FROM phien WHERE thiet_bi IN (SELECT id FROM thiet_bi WHERE don_vi = ?)').bind(dv),
      this.env.DB.prepare('DELETE FROM thach_thuc WHERE thiet_bi IN (SELECT id FROM thiet_bi WHERE don_vi = ?)').bind(dv),
      this.env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 1 WHERE don_vi = ?').bind(dv),
      this.env.DB.prepare('DELETE FROM ma_kich_hoat WHERE don_vi = ?').bind(dv),
      this.env.DB.prepare('DELETE FROM sao_luu WHERE don_vi = ?').bind(dv),
      this.env.DB.prepare('DELETE FROM nap_do WHERE don_vi = ?').bind(dv),
      this.env.DB.prepare("UPDATE don_vi SET ten = '', xoa_xong_luc = coalesce(xoa_xong_luc, ?) WHERE id = ?").bind(bay, dv),
    ]);
    await this.xoaKho();
    console.log(JSON.stringify({ su_kien: 'don_vi_da_xoa', don_vi: dv }));
    return 'xong';
  }

  private async xoaKho(): Promise<void> {
    this.ctx.storage.transactionSync(() => {
      dungLaiLuocDo(this.sql, LUOC_DO.length);
      this.sql.exec('DELETE FROM _meta');
    });
    await this.ctx.storage.deleteAlarm();
  }

  // Chỉ DO đang được định tuyến cho đơn vị mới sao lưu (DO cũ sau khôi phục, DO diễn tập ⇒ bỏ qua và thôi đặt lịch).
  async saoLuu(luc: number): Promise<KetQuaSaoLuu> {
    const dv = this.idDonVi();
    if (dv === null) return { don_vi: '', khoa_r2: null, seq: null, bam: null, ket_qua: 'bo_qua' };
    const ngay = ngayVietNam(luc);
    // Mỗi lượt một dòng (khoá chính don_vi + luc): lượt lỗi không ghi đè lượt đạt cùng ngày.
    const ghi = this.env.DB.prepare('INSERT INTO sao_luu (don_vi, ngay, khoa_r2, seq, bam, ket_qua, luc) VALUES (?, ?, ?, ?, ?, ?, ?)');
    try {
      const dinhTuyen = await this.env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv).first<{ do_ten: string }>();
      if (dinhTuyen === null || dinhTuyen.do_ten !== this.tenDo()) {
        this.sql.exec("INSERT OR IGNORE INTO _meta (khoa, gia_tri) VALUES ('thoi_sao_luu', ?)", String(luc));
        return { don_vi: dv, khoa_r2: null, seq: null, bam: null, ket_qua: 'bo_qua' };
      }
      const khoa = `${dv}/${ngay}/${String(luc)}.ndjson.gz.age`;
      const ban = await this.ghiBan(khoa, dv);
      await ghi.bind(dv, ngay, khoa, ban.seq, ban.bam, 'dat', luc).run();
      return { don_vi: dv, khoa_r2: khoa, seq: ban.seq, bam: ban.bam, ket_qua: 'dat' };
    } catch (e) {
      // Không ghi thông điệp lỗi (có thể chứa dữ liệu), chỉ tên lỗi.
      console.error(JSON.stringify({ su_kien: 'sao_luu_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
      try {
        await ghi.bind(dv, ngay, null, null, null, 'loi', luc).run();
      } catch {
        // D1 cũng lỗi: vẫn trả `loi` để Alarm đặt lịch kế (log Worker giữ dấu vết).
      }
      return { don_vi: dv, khoa_r2: null, seq: null, bam: null, ket_qua: 'loi' };
    }
  }

  // Lịch nào tới hạn thì chạy lịch đó; đặt mốc kế + Alarm trong `finally`: lỗi bất ngờ không làm đơn vị mất sao lưu/nhắc vĩnh viễn. DO bị bỏ
  // (khôi phục sang DO khác, diễn tập) ⇒ không sao lưu, không nhắc (thiết bị không còn nối tới DO này), chỉ còn lịch tự xoá (`xuLyKhoBo`).
  override async alarm(): Promise<void> {
    if (this.metaSo('nap_han') !== null) {
      if (this.dangNap) await this.ctx.storage.setAlarm(Date.now() + HAN_NAP_MS);
      else await this.boNapDo();
      return;
    }
    if (this.daThoiSaoLuu()) return this.xuLyKhoBo(Date.now());
    const ngungLuc = this.metaSo('ngung_luc');
    if (ngungLuc !== null) return this.chayNgung(ngungLuc);
    let boQua = false;
    try {
      const bay = Date.now();
      // Thiếu mốc sao lưu (DO trước TT5, Alarm cũ vừa nổ) ⇒ coi như tới hạn.
      if ((this.metaSo('sao_luu_ke') ?? 0) <= bay) {
        this.ghiMeta('sao_luu_ke', lanSaoLuuKe(bay));
        await this.baoTri(bay);
        boQua = (await this.saoLuu(bay)).ket_qua === 'bo_qua';
      }
      const nh = this.metaSo('nhac_ke');
      if (!boQua && nh !== null && nh <= bay) {
        // DO không còn được định tuyến (khôi phục/diễn tập giữa 02:30 và giờ nhắc) ⇒ không nhắc, thôi đặt lịch (T63: DO cũ giữ nguyên).
        boQua = (await this.dinhTuyen()) === false;
        if (boQua) this.sql.exec("INSERT OR IGNORE INTO _meta (khoa, gia_tri) VALUES ('thoi_sao_luu', ?)", String(bay));
        else {
          // Chạy cho NGÀY của mốc (Alarm trễ qua nửa đêm không bỏ ngày đó); trễ quá một ngày ⇒ hôm nay.
          const lucChay = bay - nh < 24 * 3600 * 1000 ? nh : bay;
          const ke = lanNhacKe(bay, this.cauHinhNhac().gio);
          this.ghiMeta('nhac_ke', ke);
          try {
            this.chayNhac(lucChay);
          } catch (e) {
            console.error(JSON.stringify({ su_kien: 'nhac_loi', don_vi: this.idDonVi(), loi: e instanceof Error ? e.name : 'khac' }));
            // Thử lại sau 15 phút nếu vẫn cùng ngày của lượt (khoá duy nhất chống nhắc lặp phần đã tạo).
            const thu = bay + 15 * 60 * 1000;
            if (ngayVietNam(thu) === ngayVietNam(lucChay)) this.ghiMeta('nhac_ke', Math.min(thu, ke));
          }
        }
      }
    } finally {
      if (boQua) await this.xuLyKhoBo(Date.now());
      else {
        const bay = Date.now();
        const sl = this.metaSo('sao_luu_ke') ?? lanSaoLuuKe(bay);
        const nh = this.metaSo('nhac_ke') ?? lanNhacKe(bay, this.cauHinhNhac().gio);
        if (this.metaSo('nhac_ke') === null) this.ghiMeta('nhac_ke', nh);
        await this.ctx.storage.setAlarm(Math.min(sl, nh));
      }
    }
  }

  // Bảo trì hằng ngày, TRƯỚC sao lưu: xoá nhật ký > 12 tháng (tiến neo), neo băm cuối chuỗi ra D1, dọn mã kích hoạt + idempotency hết hạn.
  // Lỗi ở đây không chặn sao lưu.
  async baoTri(luc: number): Promise<void> {
    const dv = this.idDonVi();
    if (dv === null) return;
    try {
      this.donNhatKy(luc);
      this.ctx.storage.transactionSync(() => this.nenThayDoi(luc));
      this.sql.exec('DELETE FROM ma_kich_hoat WHERE het_han < ?', luc - 30 * 24 * 3600 * 1000);
      this.sql.exec('DELETE FROM lenh_da_ap WHERE luc < ?', luc - GIU_LENH_MS);
      this.donNhac(luc);
      // Kho nạp thử, kho cũ không được đè neo trong ngày của kho đơn vị đang dùng.
      if ((await this.dinhTuyen()) !== false) {
        const c = this.cuoiChuoi();
        await this.env.DB.prepare('INSERT OR REPLACE INTO neo_kiem_toan (don_vi, ngay, seq, bam_chuoi, luc) VALUES (?, ?, ?, ?, ?)')
          .bind(dv, ngayVietNam(luc), c.seq, c.bam_chuoi, luc)
          .run();
      }
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'bao_tri_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
    try {
      if ((await this.dinhTuyen()) === true) await this.donThietBi(luc);
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'don_thiet_bi_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
    try {
      await this.env.DB.batch([
        this.env.DB.prepare('DELETE FROM sao_luu WHERE don_vi = ? AND luc < ?').bind(dv, luc - GIU_LUOT_SAO_LUU_MS),
        this.env.DB.prepare('DELETE FROM ma_kich_hoat WHERE don_vi = ? AND het_han < ?').bind(dv, luc - 30 * NGAY_MS),
        // Bộ đếm có băm địa chỉ IP: `demCuaSo` chỉ dọn thưa theo lưu lượng, ở đây dọn chắc mỗi ngày. Cửa sổ dài nhất một giờ nên mọi dòng bị xoá đều đã hết cửa sổ.
        this.env.DB.prepare('DELETE FROM dem_tan_suat WHERE cua_so < ?').bind(luc - 3600 * 1000),
      ]);
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'don_d1_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
    // Trước dọn tệp: tệp của văn bản vừa xoá hẳn đi luôn trong lượt này.
    // Nơi cũ sau khi khôi phục sang DO khác giữ nguyên dữ liệu để đối chiếu: không xoá gì.
    try {
      if ((await this.dinhTuyen()) === true) this.donThungRac(luc);
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'don_thung_rac_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
    // Riêng, sau neo kiểm toán: R2 lỗi không được làm mất neo của ngày.
    try {
      await this.donTep(luc);
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'don_tep_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
  }

  // Xoá thiết bị đã thu hồi quá 90 ngày (tên máy, khoá công khai, lần vào cuối). Lúc thu hồi = dòng thay đổi cuối của thiết bị (nén vẫn giữ dòng cuối).
  // D1 giữ mã thiết bị kèm cờ thu hồi: máy thất lạc nối lại sau 90 ngày vẫn phải nhận lệnh xoá bản đệm (T56) ⇒ đặt cờ TRƯỚC khi xoá ở đây.
  private async donThietBi(luc: number): Promise<void> {
    const moc = luc - GIU_THIET_BI_THU_HOI_MS;
    const cu = this.sql
      .exec<{ id: string }>(
        `SELECT d.id FROM thiet_bi d WHERE d.trang_thai = 'thu_hoi' AND d.tao_luc < ?1
           AND NOT EXISTS (SELECT 1 FROM thay_doi t WHERE t.loai_ban_ghi = 'thiet_bi' AND t.id = d.id AND t.luc >= ?1) LIMIT ?2`,
        moc,
        DON_THIET_BI_MOI_NGAY,
      )
      .toArray();
    if (cu.length === 0) return;
    // Một câu cho cả lô: gói miễn phí giới hạn số truy vấn D1 mỗi lượt chạy.
    await this.env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 1 WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(cu.map((d) => d.id)))
      .run();
    this.ctx.storage.transactionSync(() => {
      for (const { id } of cu) {
        this.sql.exec("DELETE FROM thay_doi WHERE loai_ban_ghi = 'thiet_bi' AND id = ? AND seq < (SELECT max(seq) FROM thay_doi)", id);
        this.sql.exec("DELETE FROM thiet_bi WHERE id = ? AND trang_thai = 'thu_hoi'", id);
        this.ghiNhatKy({ nguoi: 'he_thong:bao_tri', thiet_bi: null, hanh_dong: 'don_thiet_bi', doi_tuong: `thiet_bi:${id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: null });
      }
    });
  }

  // ---------- nhắc việc (TT5, dong-bo.md mục 5) ----------

  // Xoá nhắc cũ hơn GIU_NHAC_NGAY ngày cùng dòng `thay_doi` của chúng (bản ghi đã mất thì dòng đó không còn gì để gửi). App tự bỏ nhắc cũ theo
  // `ngay`, nên không cần sự kiện `xoa` cho từng nhắc.
  donNhac(luc: number): number {
    const moc = congNgay(ngayVietNam(luc), -GIU_NHAC_NGAY);
    return this.ctx.storage.transactionSync(() => {
      // Giữ dòng `thay_doi` có seq lớn nhất của đơn vị: nạp sao lưu đòi bộ đếm seq = seq lớn nhất của nhật ký thay đổi (rà độc lập PR #159).
      this.sql.exec(
        "DELETE FROM thay_doi WHERE loai_ban_ghi = 'nhac' AND id IN (SELECT id FROM nhac WHERE ngay < ?) AND seq < (SELECT max(seq) FROM thay_doi)",
        moc,
      );
      // Đôn đốc đã bỏ chữ của văn bản xoá hẳn: máy người nhận có đủ thời gian nhận bản trống rồi thì bỏ luôn dòng.
      const donDoc = 'SELECT d.id FROM don_doc d WHERE d.gui_luc < ? AND NOT EXISTS (SELECT 1 FROM van_ban v WHERE v.id = d.van_ban)';
      const mocMs = luc - GIU_NHAC_NGAY * 24 * 3600 * 1000;
      // Chỉ khi MỌI dòng thay đổi của nó đều cũ: bỏ dòng đầu mà còn dòng mới thì máy đang giữ chữ cũ không nhận được `thu_hoi` (`phanTu` lấy dòng đầu làm
      // lúc đôn đốc ra đời - rà độc lập PR #185).
      this.sql.exec(
        `DELETE FROM thay_doi WHERE loai_ban_ghi = 'don_doc' AND id IN (${donDoc}) AND seq < (SELECT max(seq) FROM thay_doi)
           AND NOT EXISTS (SELECT 1 FROM thay_doi m WHERE m.loai_ban_ghi = 'don_doc' AND m.id = thay_doi.id AND m.luc >= ?)`,
        mocMs,
        mocMs,
      );
      this.sql.exec(`DELETE FROM don_doc WHERE id IN (${donDoc}) AND NOT EXISTS (SELECT 1 FROM thay_doi t WHERE t.loai_ban_ghi = 'don_doc' AND t.id = don_doc.id)`, mocMs);
      return this.sql.exec('DELETE FROM nhac WHERE ngay < ?', moc).rowsWritten;
    });
  }

  private taiKhoanHoatDong(): Map<string, Nguoi> {
    const m = new Map<string, Nguoi>();
    for (const r of this.sql.exec<Dong>("SELECT id, vai_tro, bo_phan, phu_trach FROM tai_khoan WHERE trang_thai = 'hoat_dong'").toArray()) {
      if (typeof r['id'] !== 'string' || !(VAI_TRO as readonly SqlStorageValue[]).includes(r['vai_tro'] ?? null)) continue;
      m.set(r['id'], { id: r['id'], vai_tro: r['vai_tro'] as VaiTro, bo_phan: chuoiHoacNull(r['bo_phan']), phu_trach: mangChuoi(r['phu_trach']) });
    }
    return m;
  }

  // Lượt nhắc của ngày `ngayVietNam(luc)`: máy chủ là nơi tính hạn duy nhất. Chỉ ngày làm việc; mỗi văn bản đang làm có hạn ⇒ tối đa một mốc
  // (`mocHomNay`). Người nhận: người chủ trì (mọi mốc; chưa có ⇒ trưởng bộ phận chủ trì thay, để phân công), người phối hợp (`dung_han`), trưởng
  // bộ phận chủ trì (`qua_han`); lãnh đạo nhận MỘT `tong_hop` (van_ban rỗng) khi có văn bản quá hạn trong phạm vi xem. Chỉ tài khoản hoạt động
  // và thấy được văn bản. Khoá duy nhất (van_ban, nguoi_nhan, moc, ngay) ⇒ chạy lại cùng ngày không nhắc lặp. Trả số nhắc mới.
  chayNhac(luc: number): number {
    if (this.idDonVi() === null) return 0;
    const ch = this.cauHinhNhac();
    const ngay = ngayVietNam(luc);
    if (!laNgayLamViec(ngay, ch)) return 0;
    const tk = this.taiKhoanHoatDong();
    const ds = Array.from(tk.values());
    const truongCua = (bp: string | null): string[] =>
      bp === null ? [] : ds.filter((n) => n.vai_tro === 'truong_bo_phan' && n.bo_phan === bp).map((n) => n.id);
    const vbs = this.sql
      .exec<Dong>("SELECT * FROM van_ban WHERE xoa_luc IS NULL AND trang_thai IN ('moi', 'dang_xu_ly') AND han_xu_ly IS NOT NULL")
      .toArray();
    const tao = this.ctx.storage.transactionSync(() => {
      let n = 0;
      const them = (vb: string, nguoi: string, moc: MocNhac | 'tong_hop'): void => {
        const co = this.sql.exec('SELECT 1 FROM nhac WHERE van_ban = ? AND nguoi_nhan = ? AND moc = ? AND ngay = ?', vb, nguoi, moc, ngay).toArray();
        if (co.length > 0) return;
        const id = uuidV7(luc);
        const seq = this.seqKe();
        this.sql.exec('INSERT INTO nhac (id, van_ban, nguoi_nhan, moc, ngay, version, seq) VALUES (?, ?, ?, ?, ?, 1, ?)', id, vb, nguoi, moc, ngay, seq);
        this.ghiThayDoi('nhac', id, 1, seq, 'he_thong:nhac', 'nhac', ['van_ban', 'nguoi_nhan', 'moc', 'ngay']);
        n++;
      };
      const quaHan: VanBanQuyen[] = [];
      for (const d of vbs) {
        const han = sv(d['han_xu_ly']);
        const q = vanBanQuyen(d);
        if (han < ngay) quaHan.push(q);
        const moc = mocHomNay(han, ngay, ch);
        if (moc === null) continue;
        const nhan = new Set<string>();
        if (q.nguoi_chu_tri !== null) nhan.add(q.nguoi_chu_tri);
        else for (const t of truongCua(q.bo_phan_chu_tri)) nhan.add(t);
        if (moc === 'dung_han') for (const p of q.nguoi_phoi_hop) nhan.add(p);
        if (moc === 'qua_han') for (const t of truongCua(q.bo_phan_chu_tri)) nhan.add(t);
        for (const id of nhan) {
          const ng = tk.get(id);
          if (ng !== undefined && duocXemVanBan(ng, q)) them(sv(d['id']), id, moc);
        }
      }
      if (ch.tong_hop_lanh_dao)
        for (const ng of ds) if (ng.vai_tro === 'lanh_dao' && quaHan.some((q) => duocXemVanBan(ng, q))) them('', ng.id, 'tong_hop');
      if (n > 0)
        this.ghiNhatKy({ nguoi: 'he_thong:nhac', thiet_bi: null, hanh_dong: 'chay_nhac', doi_tuong: `ngay:${ngay}`, ket_qua: `tao:${String(n)}`, bam_truoc: null, bam_sau: null });
      return n;
    });
    if (tao > 0) this.dayTatCa();
    return tao;
  }

  // ---------- đôn đốc (TT5, dong-bo.md mục 5) ----------

  // Lệnh `don_doc` {van_ban, nguoi_nhan[], loi_nhan?}: mỗi người nhận một bản ghi. Người nhận chỉ là người chủ trì/phối hợp của văn bản, tài
  // khoản hoạt động, không phải chính mình; trưởng bộ phận chỉ đôn đốc người trong bộ phận mình (quyen.json ghi chú `don_doc`). Đã đôn đốc
  // cùng văn bản + người nhận trong 60 phút ⇒ `qua_nhieu` (cả lệnh, không áp một phần).
  private donDoc(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    const d = l.du_lieu;
    if (Object.keys(d).some((k) => !['van_ban', 'nguoi_nhan', 'loi_nhan'].includes(k))) throw new LoiLenh('du_lieu_sai');
    const idVb = d['van_ban'];
    const ds = d['nguoi_nhan'];
    if (!laUuidV7(idVb) || !Array.isArray(ds) || ds.length === 0 || ds.length > DON_DOC_TOI_DA_NGUOI) throw new LoiLenh('du_lieu_sai');
    if (!ds.every(laUuidV7) || new Set(ds).size !== ds.length) throw new LoiLenh('du_lieu_sai');
    const loiNhan = d['loi_nhan'] === undefined ? '' : chuoi(d['loi_nhan'], TRAN_LOI_NHAN);
    if (loiNhan === null) throw new LoiLenh('du_lieu_sai');
    const vb = this.docVanBan(idVb);
    if (vb === null || chieuVanBan(nguoi, vanBanRa(vb), vanBanQuyen(vb)) === null) throw new LoiLenh('khong_tim_thay');
    const q = vanBanQuyen(vb);
    if (!duocLam('don_doc', nguoi, { van_ban: q })) throw new LoiLenh('khong_du_quyen');
    if (!DANG_LAM.includes(sv(vb['trang_thai']))) throw new LoiLenh('trang_thai_sai');
    if (coDauHieuMat(loiNhan)) throw new LoiLenh('nghi_van_ban_mat');
    const tk = this.taiKhoanHoatDong();
    const luc = Date.now();
    for (const id of ds) {
      const ng = tk.get(id);
      const xuLy = q.nguoi_chu_tri === id || q.nguoi_phoi_hop.includes(id);
      if (ng === undefined || id === nguoi.id || !xuLy) throw new LoiLenh('nguoi_khong_hop_le');
      if (nguoi.vai_tro === 'truong_bo_phan' && ng.bo_phan !== nguoi.bo_phan) throw new LoiLenh('nguoi_khong_hop_le');
    }
    // Tần suất xét SAU khi mọi người nhận hợp lệ (thứ tự mã lỗi như dong-bo.md mục 5).
    for (const id of ds) {
      const gan = this.sql.exec('SELECT 1 FROM don_doc WHERE van_ban = ? AND nguoi_nhan = ? AND gui_luc > ?', idVb, id, luc - DON_DOC_CACH_MS).toArray();
      if (gan.length > 0) throw new LoiLenh('qua_nhieu');
    }
    let seq = 0;
    for (const nhan of ds) {
      const id = uuidV7(luc);
      seq = this.seqKe();
      this.sql.exec(
        'INSERT INTO don_doc (id, van_ban, nguoi_gui, nguoi_nhan, loi_nhan, gui_luc, version, seq) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
        id,
        idVb,
        nguoi.id,
        nhan,
        loiNhan,
        luc,
        seq,
      );
      this.ghiThayDoi('don_doc', id, 1, seq, nguoi.id, 'don_doc', ['van_ban', 'nguoi_gui', 'nguoi_nhan', 'loi_nhan', 'gui_luc']);
      const sau = this.sql.exec<Dong>('SELECT * FROM don_doc WHERE id = ?', id).one();
      this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: 'don_doc', doi_tuong: `don_doc:${id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: sha256Hex(JSON.stringify(sau)) });
    }
    return { khoa: l.khoa, ket_qua: 'ap', seq };
  }

  // `xac_nhan_da_xem` (du_lieu rỗng) và `phan_hoi_don_doc` {phan_hoi}: chỉ người nhận; người khác ⇒ `khong_tim_thay` (không lộ tồn tại).
  // Xem/phản hồi kéo theo "đã tới" nếu thiết bị chưa kịp báo.
  private traLoiDonDoc(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    if (l.id === undefined) throw new LoiLenh('du_lieu_sai');
    const phanHoi = l.loai === 'phan_hoi_don_doc';
    if (Object.keys(l.du_lieu).some((k) => !(phanHoi && k === 'phan_hoi'))) throw new LoiLenh('du_lieu_sai');
    const truoc = this.sql.exec<Dong>('SELECT * FROM don_doc WHERE id = ?', l.id).toArray()[0];
    if (truoc === undefined || !duocLam(l.loai, nguoi, { nguoi_nhan: sv(truoc['nguoi_nhan']) })) throw new LoiLenh('khong_tim_thay');
    // Văn bản đã xoá hẳn: không nhận thêm chữ nào cho nó.
    if (phanHoi && this.docVanBan(sv(truoc['van_ban'])) === null) throw new LoiLenh('khong_tim_thay');
    const luc = Date.now();
    const doi: Record<string, SqlStorageValue> = { toi_luc: truoc['toi_luc'] ?? luc, xem_luc: truoc['xem_luc'] ?? luc };
    if (phanHoi) {
      const ph = chuoi(l.du_lieu['phan_hoi'], TRAN_LOI_NHAN);
      if (ph === null || ph.trim() === '') throw new LoiLenh('du_lieu_sai');
      if (coDauHieuMat(ph)) throw new LoiLenh('nghi_van_ban_mat');
      doi['phan_hoi'] = ph;
      doi['phan_hoi_luc'] = luc;
    }
    const sau = this.suaBanGhi('don_doc', truoc, doi, nguoi.id, l.loai, thietBi);
    return { khoa: l.khoa, ket_qua: 'ap', seq: Number(sau['seq']) };
  }

  // Thông điệp WebSocket `{v: 1, loai: "da_toi", id: [...]}` (dong-bo.md mục 5): thiết bị đã nhận nhắc/đôn đốc. Chỉ bản ghi người của kết nối
  // là người nhận và chưa có dấu "đã tới"; mã khác bị bỏ qua im lặng (không lộ tồn tại). Trả false khi thông điệp sai khuôn.
  private daToi(nguoi: Nguoi, tho: string | ArrayBuffer): boolean {
    if (typeof tho !== 'string' || tho.length > TRAN_WS_VAO || new TextEncoder().encode(tho).length > TRAN_WS_VAO) return false;
    let x: unknown;
    try {
      x = JSON.parse(tho);
    } catch {
      return false;
    }
    if (typeof x !== 'object' || x === null || Array.isArray(x)) return false;
    const o = x as Record<string, unknown>;
    const ids = o['id'];
    if (Object.keys(o).length !== 3 || o['v'] !== 1 || o['loai'] !== 'da_toi') return false;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > DA_TOI_TOI_DA || !ids.every(laUuidV7)) return false;
    const luc = Date.now();
    const doi = this.ctx.storage.transactionSync(() => {
      let co = false;
      for (const id of new Set(ids)) {
        for (const [bang, cot] of [['nhac', 'da_toi'], ['don_doc', 'toi_luc']] as const) {
          const d = this.sql.exec<Dong>(`SELECT * FROM ${bang} WHERE id = ? AND nguoi_nhan = ? AND ${cot} IS NULL`, id, nguoi.id).toArray()[0];
          if (d === undefined) continue;
          const seq = this.seqKe();
          const version = Number(d['version']) + 1;
          this.sql.exec(`UPDATE ${bang} SET ${cot} = ?, version = ?, seq = ? WHERE id = ?`, luc, version, seq, id);
          this.ghiThayDoi(bang, id, version, seq, nguoi.id, 'da_toi', [cot]);
          co = true;
        }
      }
      return co;
    });
    if (doi) this.dayTatCa();
    return true;
  }

  // ---------- tiện ích ghi ----------

  private seqKe(): number {
    const r = this.sql.exec<{ gia_tri: number }>("UPDATE bo_dem SET gia_tri = gia_tri + 1 WHERE ten = 'seq' RETURNING gia_tri").one();
    return r.gia_tri;
  }

  private seqHienTai(): number {
    return this.sql.exec<{ gia_tri: number }>("SELECT gia_tri FROM bo_dem WHERE ten = 'seq'").one().gia_tri;
  }

  private ghiThayDoi(
    loai: string,
    id: string,
    version: number,
    seq: number,
    nguoi: string,
    lenh: string,
    truong: readonly string[],
    phamVi: string | null = null,
  ): void {
    this.sql.exec(
      'INSERT INTO thay_doi (seq, loai_ban_ghi, id, version, luc, nguoi, lenh, truong, pham_vi) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      seq,
      loai,
      id,
      version,
      Date.now(),
      nguoi,
      lenh,
      JSON.stringify(truong),
      phamVi,
    );
  }

  // Lịch sử sửa (ADR-0024): gọi trong cùng giao dịch với lần đổi văn bản, mỗi `version` một dòng.
  private ghiLichSu(id: string, version: number, nguoi: string, lenh: string, doi: Record<string, [GiaTri, GiaTri]>): void {
    this.sql.exec('INSERT INTO lich_su (van_ban, version, luc, nguoi, lenh, doi) VALUES (?, ?, ?, ?, ?, ?)', id, version, Date.now(), nguoi, lenh, JSON.stringify(doi));
    // Cắt theo đợt: lệnh cắt phải đọc qua mọi dòng còn giữ, chạy ở mỗi lần sửa thì tốn hạn mức đọc.
    if (version % DOT_CAT_LICH_SU === 0) this.sql.exec('DELETE FROM lich_su WHERE van_ban = ?1 AND version <= (SELECT version FROM lich_su WHERE van_ban = ?1 ORDER BY version DESC LIMIT 1 OFFSET ?2)', id, GIU_LICH_SU);
  }

  // `GET /v1/lich-su`: mới nhất trước. Văn bản không thấy được (kể cả đang ở thùng rác) ⇒ như không tồn tại. Người CHỈ được chia sẻ để xem thì không đọc lịch sử:
  // giá trị cũ có thể là chữ đã được sửa bỏ trước khi chia sẻ.
  lichSu(thietBi: string, id: string, truoc: number | null): KetQuaLichSu {
    const nguoi = this.nguoiCuaThietBi(thietBi);
    if (nguoi === null) return { ok: false, loi: this.vangMat() };
    const d = this.docVanBan(id);
    if (d === null || chieuVanBan(nguoi, vanBanRa(d), vanBanQuyen(d)) === null) return { ok: false, loi: 'khong_tim_thay' };
    if (!duocXem('lich_su', nguoi, { van_ban: vanBanQuyen(d) })) return { ok: false, loi: 'khong_du_quyen' };
    const ds = this.sql
      .exec<Dong>('SELECT version, luc, nguoi, lenh, doi FROM lich_su WHERE van_ban = ? AND version < ? ORDER BY version DESC LIMIT ?', id, truoc ?? Number.MAX_SAFE_INTEGER, TRANG_LICH_SU + 1)
      .toArray();
    const muc = ds.slice(0, TRANG_LICH_SU).map((r): DongLichSu => {
      const doi = JSON.parse(sv(r['doi'])) as Record<string, [string | number | null, string | number | null]>;
      const ra: DongLichSu['doi'] = {};
      for (const [k, [cu, moi]] of Object.entries(doi)) ra[k] = (COT_MANG_VB as readonly string[]).includes(k) ? [mangChuoi(cu), mangChuoi(moi)] : [cu, moi];
      return { version: Number(r['version']), luc: Number(r['luc']), nguoi: sv(r['nguoi']), lenh: sv(r['lenh']), doi: ra };
    });
    return { ok: true, muc, con_nua: ds.length > TRANG_LICH_SU };
  }

  private neo(): { seq: number; bam_chuoi: string } {
    return this.sql.exec<{ seq: number; bam_chuoi: string }>('SELECT seq, bam_chuoi FROM neo_kiem_toan WHERE id = 1').one();
  }

  // Dòng cuối của chuỗi kiểm toán (hoặc neo khi mọi dòng đã được xoá sau 12 tháng).
  private cuoiChuoi(): { seq: number; bam_chuoi: string } {
    return this.sql.exec<{ seq: number; bam_chuoi: string }>('SELECT seq, bam_chuoi FROM nhat_ky ORDER BY seq DESC LIMIT 1').toArray()[0] ?? this.neo();
  }

  private ghiNhatKy(e: { nguoi: string; thiet_bi: string | null; hanh_dong: string; doi_tuong: string; ket_qua: string; bam_truoc: string | null; bam_sau: string | null }): void {
    const cuoi = this.cuoiChuoi();
    const truoc = cuoi.bam_chuoi;
    const seq = cuoi.seq + 1;
    const luc = Date.now();
    const bam = sha256Hex(`${truoc}\n${JSON.stringify([seq, luc, e.nguoi, e.thiet_bi, e.hanh_dong, e.doi_tuong, e.ket_qua, e.bam_truoc, e.bam_sau])}`);
    this.sql.exec(
      'INSERT INTO nhat_ky (seq, luc, nguoi, thiet_bi, hanh_dong, doi_tuong, ket_qua, bam_truoc, bam_sau, bam_chuoi) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      seq,
      luc,
      e.nguoi,
      e.thiet_bi,
      e.hanh_dong,
      e.doi_tuong,
      e.ket_qua,
      e.bam_truoc,
      e.bam_sau,
      bam,
    );
  }

  private docVanBan(id: string): Dong | null {
    return this.sql.exec<Dong>('SELECT * FROM van_ban WHERE id = ?', id).toArray()[0] ?? null;
  }

  // ---------- danh tính ----------

  // Thiết bị phải tồn tại và hoạt động, tài khoản của nó phải hoạt động. Không ⇒ `thu_hoi` (app xoá bản đệm).
  private nguoiCuaThietBi(thietBi: string): Nguoi | null {
    const r = this.sql
      .exec<Dong>(
        `SELECT t.id, t.vai_tro, t.bo_phan, t.phu_trach FROM thiet_bi d JOIN tai_khoan t ON t.id = d.tai_khoan
         WHERE d.id = ? AND d.trang_thai = 'hoat_dong' AND t.trang_thai = 'hoat_dong'`,
        thietBi,
      )
      .toArray()[0];
    if (r === undefined || typeof r['id'] !== 'string' || !(VAI_TRO as readonly SqlStorageValue[]).includes(r['vai_tro'] ?? null)) return null;
    return { id: r['id'], vai_tro: r['vai_tro'] as VaiTro, bo_phan: chuoiHoacNull(r['bo_phan']), phu_trach: mangChuoi(r['phu_trach']) };
  }

  // ---------- lệnh ----------

  apLenh(thietBi: string, lo: Lenh[]): TraLo {
    const nguoi = this.nguoiCuaThietBi(thietBi);
    if (nguoi === null) return { ok: false, loi: this.vangMat() };
    if (this.dangNiemPhong()) return { ok: false, loi: 'tam_ngung' };
    // Vượt trần ⇒ từ chối cả lô trước khi ghi bất cứ thứ gì (app giữ hàng đợi và thử lại).
    const d = this.demLenh(thietBi);
    const quaNgay = !boTranNgay(this.env) && (d.lenh_ngay + lo.length > TRAN_LENH.ngay || this.lenhDonViNgay(d.ngay) + lo.length > TRAN_LENH.don_vi_ngay);
    if (quaNgay || d.tu_choi_ngay >= TRAN_TU_CHOI.ngay) return { ok: false, loi: 'qua_nhieu', cho_giay: CHO_TRAN_NGAY };
    if (d.lenh_phut + lo.length > TRAN_LENH.phut || this.quaTuChoi(d)) return { ok: false, loi: 'qua_nhieu' };
    if (this.daThoiSaoLuu()) this.ctx.waitUntil(this.tuBatLich());
    const taoLoi = new Set<string>();
    const ketQua: KetQuaLenh[] = [];
    try {
      for (const l of lo) ketQua.push(this.motLenh(thietBi, nguoi, l, taoLoi));
    } finally {
      // Lỗi lạ giữa lô: các lệnh trước đã ghi nên vẫn phải đếm.
      this.ghiDemLenh(thietBi, d, lo.length, ketQua.filter((k) => k.ket_qua === 'tu_choi').length);
    }
    if (ketQua.some((k) => k.ket_qua === 'ap')) this.dayTatCa();
    // Tệp của văn bản xoá hẳn: xoá khỏi R2 ngay; lỗi thì lượt dọn hằng ngày làm lại.
    if (lo.some((l, i) => l.loai === 'xoa_han_van_ban' && ketQua[i]?.ket_qua === 'ap'))
      this.ctx.waitUntil(this.donTep(Date.now()).catch((e: unknown) => { console.error(JSON.stringify({ su_kien: 'don_tep_loi', don_vi: this.idDonVi(), loi: e instanceof Error ? e.name : 'khac' })); }));
    return { ok: true, ket_qua: ketQua };
  }

  private motLenh(thietBi: string, nguoi: Nguoi, l: Lenh, taoLoi: Set<string>): KetQuaLenh {
    const cu = this.sql.exec<{ ket_qua: string }>('SELECT ket_qua FROM lenh_da_ap WHERE thiet_bi = ? AND khoa = ?', thietBi, l.khoa).toArray()[0];
    if (cu !== undefined) return this.traTrung(nguoi, JSON.parse(cu.ket_qua) as LenhDaNho & { ban_ghi?: BanGhi });
    try {
      // Gia hạn trỏ tới văn bản qua `du_lieu.van_ban` (đề nghị) hoặc mã đề nghị (duyệt): văn bản/đề nghị vừa tạo lỗi trong lô ⇒ phụ thuộc lỗi.
      const vbLenh = l.loai === 'de_nghi_gia_han' && typeof l.du_lieu['van_ban'] === 'string' ? l.du_lieu['van_ban'] : undefined;
      if ((l.id !== undefined && taoLoi.has(l.id)) || (vbLenh !== undefined && taoLoi.has(vbLenh))) throw new LoiLenh('phu_thuoc_loi');
      return this.ctx.storage.transactionSync(() => {
        const kq = this.xuLy(thietBi, nguoi, l);
        const nho: LenhDaNho = { khoa: kq.khoa, kieu: 'van_ban' };
        if (kq.seq !== undefined) nho.seq = kq.seq;
        const idVb = this.vanBanCuaLenh(l);
        if (idVb !== undefined) nho.id = idVb;
        this.sql.exec('INSERT INTO lenh_da_ap (thiet_bi, khoa, ket_qua, luc) VALUES (?, ?, ?, ?)', thietBi, l.khoa, JSON.stringify(nho), Date.now());
        return kq;
      });
    } catch (e) {
      const ma: MaLoi | null = e instanceof LoiLenh || e instanceof LoiTruong ? e.ma : null;
      if (ma === null) throw e;
      if ((l.loai.startsWith('tao_') || l.loai === 'de_nghi_gia_han') && l.id !== undefined) taoLoi.add(l.id);
      this.ctx.storage.transactionSync(() => {
        this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `lenh:${l.khoa}`, ket_qua: `tu_choi:${ma}`, bam_truoc: null, bam_sau: null });
      });
      const kq: KetQuaLenh = { khoa: l.khoa, ket_qua: 'tu_choi', ma_loi: ma };
      if (e instanceof LoiLenh && e.banGhi !== undefined) kq.ban_ghi = e.banGhi;
      return kq;
    }
  }

  // Lệnh gửi lại: bản ghi đọc lại HIỆN TẠI, chiếu theo quyền HIỆN TẠI; không còn thấy ⇒ không kèm bản ghi. Dòng nhớ cũ (TT1) có `ban_ghi`
  // chụp sẵn ⇒ bỏ, chỉ lấy id.
  private traTrung(nguoi: Nguoi, nho: LenhDaNho & { ban_ghi?: BanGhi }): KetQuaLenh {
    const kq: KetQuaLenh = { khoa: nho.khoa, ket_qua: 'trung' };
    if (nho.seq !== undefined) kq.seq = nho.seq;
    const id = nho.id ?? (typeof nho.ban_ghi?.['id'] === 'string' ? nho.ban_ghi['id'] : undefined);
    if (id !== undefined) {
      const d = this.docVanBan(id);
      const ra = d === null ? null : chieuVanBan(nguoi, this.vanBanDu(d), vanBanQuyen(d));
      if (ra !== null) kq.ban_ghi = ra;
    }
    return kq;
  }

  // Bản ghi trả kèm kết quả `ap`/`xung_dot`: qua cùng hàm chiếu với `trung` (và TT3: thay-doi, ws).
  private chieu(nguoi: Nguoi, d: Dong): BanGhi | undefined {
    return chieuVanBan(nguoi, this.vanBanDu(d), vanBanQuyen(d)) ?? undefined;
  }

  private xuLy(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    const h = hanhDong(l.loai);
    // Hành động không có trong quyen.json, hành động chỉ làm ở trang quản trị, hoặc chưa có ở phiên bản máy chủ này ⇒ `lenh_la`.
    if (h === undefined || h.kenh !== undefined) throw new LoiLenh('lenh_la');
    switch (l.loai) {
      case 'tao_van_ban':
        return this.taoVanBan(thietBi, nguoi, l);
      case 'de_nghi_gia_han':
        return this.deNghiGiaHan(thietBi, nguoi, l);
      case 'duyet_gia_han':
        return this.duyetGiaHan(thietBi, nguoi, l);
      case 'don_doc':
        return this.donDoc(thietBi, nguoi, l);
      case 'xoa_tep':
        return this.xoaTep(thietBi, nguoi, l);
      case 'xac_nhan_da_xem':
      case 'phan_hoi_don_doc':
        return this.traLoiDonDoc(thietBi, nguoi, l);
      case 'xoa_van_ban':
      case 'khoi_phuc_van_ban':
      case 'xoa_han_van_ban':
        return this.thungRacLenh(thietBi, nguoi, l);
      default:
        if (LENH_SUA_VB.includes(l.loai)) return this.suaVanBan(thietBi, nguoi, l, h.truong ?? []);
        throw new LoiLenh('lenh_la');
    }
  }

  private taoVanBan(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    if (l.id === undefined || l.base_version !== undefined) throw new LoiLenh('du_lieu_sai');
    // Thứ tự dong-bo.md mục 3: lược đồ ⇒ (bản ghi mới, không có phạm vi xem) ⇒ quyền ⇒ ràng buộc nghiệp vụ.
    // Trường được ghi khi tạo: sổ + giao việc (lãnh đạo) / phân phối (văn thư) - quyen.json; vai trò không được tạo thì báo quyền trước.
    if (!duocLam('tao_van_ban', nguoi, null)) {
      kiemTruongSo(l.du_lieu, truongTaoVanBan({ ...nguoi, vai_tro: 'lanh_dao' }, Object.keys(TRUONG_SO)));
      throw new LoiLenh('khong_du_quyen');
    }
    const { gt, mat } = kiemTruongSo(l.du_lieu, truongTaoVanBan(nguoi, Object.keys(TRUONG_SO)));
    if (gt['chieu'] === undefined || gt['trich_yeu'] === undefined) throw new LoiLenh('du_lieu_sai');
    // Người tạo phải THẤY văn bản mình tạo (quyen.json ghi chú tao_van_ban): lãnh đạo phụ trách phải đặt bộ phận chủ trì/phối hợp trong phạm
    // vi, hoặc tự làm lãnh đạo chỉ đạo - nếu không văn bản vừa tạo nằm ngoài phạm vi xem của chính họ.
    const vbMoi: VanBanQuyen = {
      bo_phan_chu_tri: chuoiHoacNull(gt['bo_phan_chu_tri']),
      bo_phan_phoi_hop: mangChuoi(gt['bo_phan_phoi_hop']),
      nguoi_chu_tri: chuoiHoacNull(gt['nguoi_chu_tri']),
      nguoi_phoi_hop: mangChuoi(gt['nguoi_phoi_hop']),
      chia_se: [],
      lanh_dao_chi_dao: chuoiHoacNull(gt['lanh_dao_chi_dao']),
    };
    if (!duocXem('van_ban', nguoi, { van_ban: vbMoi })) throw new LoiLenh('khong_du_quyen');
    // quyen.json ghi chú tao_van_ban: lãnh đạo phụ trách giao bộ phận chủ trì thì bộ phận đó phải trong phạm vi (tự chỉ đạo không đủ để giao
    // việc cho bộ phận ngoài phạm vi - rà độc lập PR #137).
    if (nguoi.vai_tro === 'lanh_dao' && nguoi.phu_trach.length > 0 && vbMoi.bo_phan_chu_tri !== null && !nguoi.phu_trach.includes(vbMoi.bo_phan_chu_tri))
      throw new LoiLenh('khong_du_quyen');
    if (mat) throw new LoiLenh('nghi_van_ban_mat');
    this.kiemGiao(gt, null);
    // Mã của văn bản đã xoá hẳn không dùng lại: lệnh tạo cũ gửi lại muộn không được làm văn bản sống lại (nén luôn giữ dòng cuối của mỗi mã).
    if (this.docVanBan(l.id) !== null || this.sql.exec("SELECT 1 FROM thay_doi WHERE loai_ban_ghi = 'van_ban' AND id = ? LIMIT 1", l.id).toArray().length > 0) throw new LoiLenh('du_lieu_sai');
    const seq = this.seqKe();
    const cot = Object.keys(gt);
    this.sql.exec(
      `INSERT INTO van_ban (id, ${cot.join(', ')}, tao_luc, nguoi_tao, version, seq) VALUES (?, ${cot.map(() => '?').join(', ')}, ?, ?, 1, ?)`,
      l.id,
      ...cot.map((c) => gt[c] ?? null),
      Date.now(),
      nguoi.id,
      seq,
    );
    const sau = this.docVanBan(l.id);
    if (sau === null) throw new Error('van_ban vừa tạo không đọc lại được');
    this.ghiThayDoi('van_ban', l.id, 1, seq, nguoi.id, l.loai, cot, phamViVanBan(sau));
    this.ghiLichSu(l.id, 1, nguoi.id, l.loai, {});
    this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: sha256Hex(JSON.stringify(sau)) });
    return this.ketQuaAp(l.khoa, seq, nguoi, sau);
  }

  private ketQuaAp(khoa: string, seq: number, nguoi: Nguoi, d: Dong): KetQuaLenh {
    const kq: KetQuaLenh = { khoa, ket_qua: 'ap', seq };
    const bg = this.chieu(nguoi, d);
    if (bg !== undefined) kq.ban_ghi = bg;
    return kq;
  }

  // Ràng buộc tham chiếu của trường giao việc (dong-bo.md mục 1), xét trên giá trị SAU khi áp (`gt` đè lên `truoc`). Chỉ chạy khi lệnh có
  // trường giao việc.
  private kiemGiao(gt: Record<string, GiaTri>, truoc: Dong | null): void {
    const GIAO = ['bo_phan_chu_tri', 'nguoi_chu_tri', 'bo_phan_phoi_hop', 'nguoi_phoi_hop', 'lanh_dao_chi_dao', 'han_xu_ly', 'chia_se'];
    if (!GIAO.some((c) => Object.hasOwn(gt, c))) return;
    const sau = (c: string): SqlStorageValue => (Object.hasOwn(gt, c) ? (gt[c] ?? null) : (truoc?.[c] ?? null));
    const boPhanCo = (id: string): boolean => this.sql.exec('SELECT 1 FROM bo_phan WHERE id = ? AND da_xoa = 0', id).toArray().length > 0;
    const tk = (id: string): { vai_tro: string; bo_phan: string | null } | null => {
      const r = this.sql.exec<Dong>("SELECT vai_tro, bo_phan FROM tai_khoan WHERE id = ? AND trang_thai = 'hoat_dong'", id).toArray()[0];
      return r === undefined ? null : { vai_tro: sv(r['vai_tro']), bo_phan: chuoiHoacNull(r['bo_phan']) };
    };
    const bpChuTri = chuoiHoacNull(sau('bo_phan_chu_tri'));
    const bpPhoiHop = mangChuoi(sau('bo_phan_phoi_hop'));
    if (bpChuTri !== null && !boPhanCo(bpChuTri)) throw new LoiLenh('du_lieu_sai');
    if (bpPhoiHop.some((b) => !boPhanCo(b)) || (bpChuTri !== null && bpPhoiHop.includes(bpChuTri))) throw new LoiLenh('du_lieu_sai');
    const nguoiChuTri = chuoiHoacNull(sau('nguoi_chu_tri'));
    if (nguoiChuTri !== null) {
      const t = tk(nguoiChuTri);
      if (t === null || bpChuTri === null || t.bo_phan !== bpChuTri) throw new LoiLenh('nguoi_khong_hop_le');
    }
    const phoiHop = mangChuoi(sau('nguoi_phoi_hop'));
    if (phoiHop.some((p) => tk(p) === null) || (nguoiChuTri !== null && phoiHop.includes(nguoiChuTri))) throw new LoiLenh('nguoi_khong_hop_le');
    if (mangChuoi(sau('chia_se')).some((p) => tk(p) === null)) throw new LoiLenh('nguoi_khong_hop_le');
    const ld = chuoiHoacNull(sau('lanh_dao_chi_dao'));
    if (ld !== null && tk(ld)?.vai_tro !== 'lanh_dao') throw new LoiLenh('nguoi_khong_hop_le');
    const han = chuoiHoacNull(sau('han_xu_ly'));
    if (han !== null && Object.hasOwn(gt, 'han_xu_ly')) {
      const nhan = chuoiHoacNull(sau('ngay_den')) ?? ngayVietNam(Date.now());
      if (han < nhan) throw new LoiLenh('han_sai');
    }
  }

  // Sửa trường của văn bản đã có (sổ, giao việc, phân phối, chia sẻ): trường được ghi lấy từ `quyen.json` của hành động.
  private suaVanBan(thietBi: string, nguoi: Nguoi, l: Lenh, truongDuocSua: readonly string[]): KetQuaLenh {
    if (l.id === undefined || l.base_version === undefined) throw new LoiLenh('du_lieu_sai');
    const { gt, mat } = kiemTruongSo(l.du_lieu, truongDuocSua);
    const cot = Object.keys(gt);
    if (cot.length === 0) throw new LoiLenh('du_lieu_sai');
    const truoc = this.docVanBan(l.id);
    // Không tồn tại, trong thùng rác, hay không được thấy: cùng một câu trả lời (không lộ tồn tại).
    if (truoc === null || chieuVanBan(nguoi, vanBanRa(truoc), vanBanQuyen(truoc)) === null) throw new LoiLenh('khong_tim_thay');
    if (!duocLam(l.loai, nguoi, { van_ban: vanBanQuyen(truoc) })) throw new LoiLenh('khong_du_quyen');
    // Như khi tạo: lãnh đạo phụ trách chỉ giao việc cho bộ phận chủ trì trong phạm vi (quyen.json ghi chú tao_van_ban). Bộ phận chủ
    // trì trước VÀ sau lệnh đều phải trống hoặc trong phạm vi: không gỡ được việc của bộ phận khác, cũng không giành nó về bộ phận mình rồi huỷ hay
    // xoá hẳn (rà độc lập PR #144, #185).
    if (nguoi.vai_tro === 'lanh_dao' && nguoi.phu_trach.length > 0 && TRUONG_GIAO_PHAM_VI.some((c) => Object.hasOwn(gt, c))) {
      const cu = chuoiHoacNull(truoc['bo_phan_chu_tri']);
      const sau = Object.hasOwn(gt, 'bo_phan_chu_tri') ? chuoiHoacNull(gt['bo_phan_chu_tri'] ?? null) : cu;
      const ngoai = (b: string | null): boolean => b !== null && !nguoi.phu_trach.includes(b);
      if (ngoai(cu) || ngoai(sau)) throw new LoiLenh('khong_du_quyen');
    }
    this.kiemTienDo(l.loai, nguoi, truoc, gt);
    if (mat) throw new LoiLenh('nghi_van_ban_mat');
    this.kiemGiao(gt, truoc);
    const version = Number(truoc['version']);
    if (l.base_version > version) throw new LoiLenh('du_lieu_sai');
    if (l.base_version < version) {
      // Trộn theo trường: chỉ áp khi các trường lệnh này ghi KHÔNG bị đổi từ base_version. Thiếu dấu vết (đã nén) ⇒ coi là xung đột.
      const vet = this.sql
        .exec<{ truong: string }>("SELECT truong FROM thay_doi WHERE loai_ban_ghi = 'van_ban' AND id = ? AND version > ?", l.id, l.base_version)
        .toArray();
      const daDoi = new Set(vet.flatMap((v) => mangChuoi(v.truong)));
      if (vet.length !== version - l.base_version || cot.some((c) => daDoi.has(c))) throw new LoiLenh('xung_dot', this.chieu(nguoi, truoc));
    }
    const doi = cot.filter((c) => truoc[c] !== gt[c]);
    if (doi.length === 0) {
      this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap_khong_doi', bam_truoc: sha256Hex(JSON.stringify(truoc)), bam_sau: sha256Hex(JSON.stringify(truoc)) });
      return this.ketQuaAp(l.khoa, Number(truoc['seq']), nguoi, truoc);
    }
    const seq = this.seqKe();
    this.sql.exec(
      `UPDATE van_ban SET ${doi.map((c) => `${c} = ?`).join(', ')}, version = ?, seq = ? WHERE id = ?`,
      ...doi.map((c): GiaTri => gt[c] ?? null),
      version + 1,
      seq,
      l.id,
    );
    const sau = this.docVanBan(l.id);
    if (sau === null) throw new Error('van_ban vừa sửa không đọc lại được');
    this.ghiThayDoi('van_ban', l.id, version + 1, seq, nguoi.id, l.loai, doi, phamViVanBan(sau));
    this.ghiLichSu(l.id, version + 1, nguoi.id, l.loai, cuMoi(truoc, sau, doi));
    this.chamDonDoc(l.id, phamViVanBan(truoc), phamViVanBan(sau), nguoi.id, l.loai);
    this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap', bam_truoc: sha256Hex(JSON.stringify(truoc)), bam_sau: sha256Hex(JSON.stringify(sau)) });
    return this.ketQuaAp(l.khoa, seq, nguoi, sau);
  }

  // ---------- thùng rác (VB1, ADR-0023, dong-bo.md mục 3b) ----------

  // Xoá là việc của CẢ văn bản, như `huy_viec`: lãnh đạo chỉ phụ trách bộ phận phối hợp (hoặc chỉ là người chỉ đạo) không xoá được văn bản của bộ phận khác.
  private static duocThungRac(loai: string, nguoi: Nguoi, d: Dong): boolean {
    return duocLam(loai, nguoi, { van_ban: vanBanQuyen(d) }) && DonVi.chuTriCaVanBan(nguoi, d);
  }

  // Ba lệnh chỉ bật/tắt dấu xoá hoặc xoá hẳn, không ghi trường nội dung ⇒ `base_version` cũ vẫn áp, không có `xung_dot`. Văn bản trong thùng rác
  // mà người gửi không khôi phục được ⇒ `khong_tim_thay`, như không tồn tại.
  private thungRacLenh(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    if (l.id === undefined || l.base_version === undefined || Object.keys(l.du_lieu).length > 0) throw new LoiLenh('du_lieu_sai');
    const truoc = this.docVanBan(l.id);
    if (truoc === null) throw new LoiLenh('khong_tim_thay');
    const q = vanBanQuyen(truoc);
    const trongRac = truoc['xoa_luc'] !== null;
    if (trongRac ? l.loai === 'xoa_van_ban' || !DonVi.duocThungRac('khoi_phuc_van_ban', nguoi, truoc) : !duocXemVanBan(nguoi, q)) throw new LoiLenh('khong_tim_thay');
    if (!DonVi.duocThungRac(l.loai, nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
    if (l.base_version > Number(truoc['version'])) throw new LoiLenh('du_lieu_sai');
    if (l.loai === 'xoa_han_van_ban') {
      if (!trongRac) throw new LoiLenh('trang_thai_sai');
      const n = this.sql.exec<{ n: number }>("SELECT count(*) AS n FROM thay_doi WHERE lenh = 'xoa_han_van_ban' AND loai_ban_ghi = 'van_ban' AND nguoi = ? AND luc > ?", nguoi.id, Date.now() - 24 * 3600 * 1000).one().n;
      if (n >= XOA_HAN_MOI_NGAY) throw new LoiLenh('qua_nhieu');
      return { khoa: l.khoa, ket_qua: 'ap', seq: this.xoaHan(truoc, nguoi.id, thietBi) };
    }
    if (l.loai === 'khoi_phuc_van_ban' && !trongRac) {
      const bam = sha256Hex(JSON.stringify(truoc));
      this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap_khong_doi', bam_truoc: bam, bam_sau: bam });
      return this.ketQuaAp(l.khoa, Number(truoc['seq']), nguoi, truoc);
    }
    const xoa = l.loai === 'xoa_van_ban';
    const seq = this.seqKe();
    const version = Number(truoc['version']) + 1;
    this.sql.exec('UPDATE van_ban SET xoa_luc = ?, nguoi_xoa = ?, version = ?, seq = ? WHERE id = ?', xoa ? Date.now() : null, xoa ? nguoi.id : null, version, seq, l.id);
    const sau = this.docVanBan(l.id);
    if (sau === null) throw new Error('van_ban vừa đổi không đọc lại được');
    this.ghiThayDoi('van_ban', l.id, version, seq, nguoi.id, l.loai, ['xoa_luc'], phamViVanBan(sau));
    this.ghiLichSu(l.id, version, nguoi.id, l.loai, {});
    this.chamDonDoc(l.id, phamViVanBan(truoc), phamViVanBan(sau), nguoi.id, l.loai);
    this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap', bam_truoc: sha256Hex(JSON.stringify(truoc)), bam_sau: sha256Hex(JSON.stringify(sau)) });
    return this.ketQuaAp(l.khoa, seq, nguoi, sau);
  }

  // Xoá nội dung một văn bản đang trong thùng rác. Gọi trong giao dịch. Đôn đốc giữ dòng đã bỏ chữ: máy người nhận phải nhận được bản trống. Tệp
  // giữ dòng trống tới khi `donTep` xoá xong đối tượng R2.
  private xoaHan(truoc: Dong, nguoi: string, thietBi: string | null): number {
    const id = sv(truoc['id']);
    const lenh = 'xoa_han_van_ban';
    for (const d of this.sql.exec<{ id: string; version: number }>('SELECT id, version FROM don_doc WHERE van_ban = ?', id).toArray()) {
      const s = this.seqKe();
      this.sql.exec("UPDATE don_doc SET loi_nhan = '', phan_hoi = NULL, version = ?, seq = ? WHERE id = ?", d.version + 1, s, d.id);
      this.ghiThayDoi('don_doc', d.id, d.version + 1, s, nguoi, lenh, ['loi_nhan', 'phan_hoi']);
    }
    this.sql.exec("DELETE FROM thay_doi WHERE loai_ban_ghi = 'nhac' AND id IN (SELECT id FROM nhac WHERE van_ban = ?) AND seq < (SELECT max(seq) FROM thay_doi)", id);
    this.sql.exec('DELETE FROM nhac WHERE van_ban = ?', id);
    this.sql.exec('DELETE FROM gia_han WHERE van_ban = ?', id);
    this.sql.exec('DELETE FROM lich_su WHERE van_ban = ?', id);
    this.sql.exec('DELETE FROM tep WHERE van_ban = ? AND khoa_r2 IS NULL', id);
    this.sql.exec("UPDATE tep SET ten = '', mime = '', sha256 = '', da_xoa = 1, xoa_luc = 0, nguoi_xoa = ? WHERE van_ban = ?", nguoi, id);
    this.sql.exec('DELETE FROM van_ban WHERE id = ?', id);
    const seq = this.seqKe();
    this.ghiThayDoi('van_ban', id, Number(truoc['version']) + 1, seq, nguoi, lenh, ['xoa_luc'], phamViVanBan(truoc));
    this.ghiNhatKy({ nguoi, thiet_bi: thietBi, hanh_dong: lenh, doi_tuong: `van_ban:${id}`, ket_qua: 'ap', bam_truoc: sha256Hex(JSON.stringify(truoc)), bam_sau: null });
    return seq;
  }

  // Lượt tự dọn hằng ngày. Tối đa 1000 văn bản mỗi lượt, phần còn lại để ngày sau.
  donThungRac(luc: number): number {
    const ds = this.sql.exec<Dong>('SELECT * FROM van_ban WHERE xoa_luc IS NOT NULL AND xoa_luc < ? ORDER BY xoa_luc LIMIT 1000', luc - GIU_THUNG_RAC_MS).toArray();
    for (const d of ds) this.ctx.storage.transactionSync(() => this.xoaHan(d, 'he_thong', null));
    return ds.length;
  }

  // `GET /v1/thung-rac`: chỉ văn bản người hỏi khôi phục được, mới xoá trước.
  thungRac(thietBi: string): KetQuaThungRac {
    const nguoi = this.nguoiCuaThietBi(thietBi);
    if (nguoi === null) return { ok: false, loi: this.vangMat() };
    const ra: DongThungRac[] = [];
    for (const d of this.sql.exec<Dong>('SELECT * FROM van_ban WHERE xoa_luc IS NOT NULL ORDER BY xoa_luc DESC, id DESC')) {
      if (!DonVi.duocThungRac('khoi_phuc_van_ban', nguoi, d)) continue;
      if (ra.length === TRANG_THUNG_RAC) return { ok: true, van_ban: ra, con_nua: true };
      ra.push({
        id: sv(d['id']),
        version: Number(d['version']),
        chieu: sv(d['chieu']),
        so_ky_hieu: sv(d['so_ky_hieu']),
        ngay_ban_hanh: chuoiHoacNull(d['ngay_ban_hanh']),
        co_quan_ban_hanh: sv(d['co_quan_ban_hanh']),
        trich_yeu: sv(d['trich_yeu']),
        xoa_luc: Number(d['xoa_luc']),
        nguoi_xoa: chuoiHoacNull(d['nguoi_xoa']),
        xoa_han: DonVi.duocThungRac('xoa_han_van_ban', nguoi, d),
      });
    }
    return { ok: true, van_ban: ra, con_nua: false };
  }

  // Văn bản như trả cho app: cột + tệp đính kèm + đề nghị gia hạn gần nhất nhúng vào (tệp và gia hạn thấy theo văn bản - quyen.json `xem.gia_han`; nhúng thì thu hồi,
  // chiếu, nén đi cùng văn bản, không cần loại bản ghi đồng bộ riêng). Chưa chiếu quyền - mọi đường ra app phải qua `chieuVanBan`.
  // `co`: văn bản nào trong khối đang đọc có gia hạn/tệp (`coCon`) - bỏ hai truy vấn con cho phần lớn văn bản; bỏ trống ⇒ luôn hỏi.
  private vanBanDu(d: Dong, co?: CoCon): BanGhiRa {
    const o = vanBanRa(d);
    const id = sv(d['id']);
    o['gia_han'] = co !== undefined && !co.gia_han.has(id) ? [] : this.sql
      .exec<Dong>(
        'SELECT id, nguoi_de_nghi, han_de_nghi, ly_do, trang_thai, nguoi_duyet, version FROM gia_han WHERE van_ban = ? ORDER BY seq DESC, id DESC LIMIT ?',
        id,
        GIA_HAN_NHUNG,
      )
      .toArray()
      .map((g) => ({
        id: sv(g['id']),
        nguoi_de_nghi: sv(g['nguoi_de_nghi']),
        han_de_nghi: sv(g['han_de_nghi']),
        ly_do: sv(g['ly_do']),
        trang_thai: sv(g['trang_thai']),
        nguoi_duyet: chuoiHoacNull(g['nguoi_duyet']),
        version: Number(g['version']),
      }));
    o['tep'] = co !== undefined && !co.tep.has(id) ? [] : this.sql
      .exec<Dong>('SELECT id, ten, mime, co, sha256, nguoi_tai_len, tai_len_luc FROM tep WHERE van_ban = ? AND da_xoa = 0 ORDER BY id', id)
      .toArray()
      .map((t) => ({
        id: sv(t['id']),
        ten: sv(t['ten']),
        mime: sv(t['mime']),
        co: Number(t['co']),
        sha256: sv(t['sha256']),
        nguoi_tai_len: sv(t['nguoi_tai_len']),
        tai_len_luc: Number(t['tai_len_luc']),
      }));
    return o;
  }

  // Văn bản mà lệnh chạm (nhớ cho lệnh gửi lại `trung`): gia hạn ⇒ văn bản chứa đề nghị.
  private vanBanCuaLenh(l: Lenh): string | undefined {
    if (l.loai === 'de_nghi_gia_han' || l.loai === 'don_doc') return typeof l.du_lieu['van_ban'] === 'string' ? l.du_lieu['van_ban'] : undefined;
    if (l.loai === 'xac_nhan_da_xem' || l.loai === 'phan_hoi_don_doc') return undefined;
    if (l.loai === 'xoa_tep' && l.id !== undefined) return chuoiHoacNull(this.docTepBang(l.id)?.['van_ban']) ?? undefined;
    if (l.loai === 'duyet_gia_han' && l.id !== undefined)
      return chuoiHoacNull(this.sql.exec<Dong>('SELECT van_ban FROM gia_han WHERE id = ?', l.id).toArray()[0]?.['van_ban']) ?? undefined;
    return l.id;
  }

  // Việc của CẢ văn bản (hoàn thành, mở lại, huỷ, đổi hạn, đề nghị/duyệt gia hạn): trưởng bộ phận chỉ khi bộ phận mình CHỦ TRÌ; lãnh đạo có
  // danh sách phụ trách chỉ khi bộ phận chủ trì trong danh sách (như giao việc - TRUONG_GIAO_PHAM_VI). Bộ phận phối hợp (và lãnh đạo phụ trách
  // nó) chỉ cập nhật tiến độ, phân công người của mình (quyen.json ghi chú `hoan_thanh`).
  private static chuTriCaVanBan(nguoi: Nguoi, truoc: Dong): boolean {
    const bpChuTri = chuoiHoacNull(truoc['bo_phan_chu_tri']);
    if (nguoi.vai_tro === 'truong_bo_phan') return nguoi.bo_phan !== null && bpChuTri === nguoi.bo_phan;
    if (nguoi.vai_tro === 'lanh_dao' && nguoi.phu_trach.length > 0) return bpChuTri !== null && nguoi.phu_trach.includes(bpChuTri);
    return true;
  }

  // Người của bộ phận `bp` có trong danh sách thay đổi (thêm hoặc bớt) không - mọi người đổi phải thuộc `bp`.
  private chiNguoiCuaBoPhan(truoc: readonly string[], sau: readonly string[], bp: string): boolean {
    const doi = sau.filter((x) => !truoc.includes(x)).concat(truoc.filter((x) => !sau.includes(x)));
    return doi.every((x) => this.sql.exec('SELECT 1 FROM tai_khoan WHERE id = ? AND bo_phan = ?', x, bp).toArray().length > 0);
  }

  // Ràng buộc nghiệp vụ của lệnh tiến độ, đổi hạn, phân công (dong-bo.md mục 3a), xét SAU quyền theo quyen.json. Trạng thái chuyển:
  // moi ⇒ dang_xu_ly (cap_nhat_tien_do) ⇒ hoan_thanh (hoan_thanh) | huy (huy_viec); hoan_thanh ⇒ dang_xu_ly (mo_lai); huy ⇒ dang_xu_ly
  // (mo_lai, chỉ lãnh đạo - người huỷ).
  private kiemTienDo(loai: string, nguoi: Nguoi, truoc: Dong, gt: Record<string, GiaTri>): void {
    const cu = sv(truoc['trang_thai']) as TrangThaiVb;
    const co = (c: string): boolean => Object.hasOwn(gt, c);
    switch (loai) {
      case 'cap_nhat_tien_do':
        if (!DANG_LAM.includes(cu)) throw new LoiLenh('trang_thai_sai');
        if (co('trang_thai') && gt['trang_thai'] !== 'dang_xu_ly') throw new LoiLenh('trang_thai_sai');
        return;
      case 'hoan_thanh': {
        if (!DonVi.chuTriCaVanBan(nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
        if (!DANG_LAM.includes(cu) || gt['trang_thai'] !== 'hoan_thanh') throw new LoiLenh('trang_thai_sai');
        const ngay = gt['ngay_hoan_thanh'];
        if (typeof ngay !== 'string') throw new LoiLenh('du_lieu_sai');
        // Không ghi ngày hoàn thành ở tương lai (giờ Việt Nam) - bảng đôn đốc tính trễ hạn theo ngày này.
        if (ngay > ngayVietNam(Date.now())) throw new LoiLenh('han_sai');
        return;
      }
      case 'mo_lai':
        if (!DonVi.chuTriCaVanBan(nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
        if (gt['trang_thai'] !== 'dang_xu_ly' || !co('ngay_hoan_thanh') || gt['ngay_hoan_thanh'] !== null) throw new LoiLenh('trang_thai_sai');
        if (!(cu === 'hoan_thanh' || (cu === 'huy' && nguoi.vai_tro === 'lanh_dao'))) throw new LoiLenh('trang_thai_sai');
        return;
      case 'huy_viec':
        if (!DonVi.chuTriCaVanBan(nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
        if (!DANG_LAM.includes(cu) || gt['trang_thai'] !== 'huy') throw new LoiLenh('trang_thai_sai');
        return;
      case 'doi_han':
        if (!DonVi.chuTriCaVanBan(nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
        if (!DANG_LAM.includes(cu)) throw new LoiLenh('trang_thai_sai');
        if (gt['han_xu_ly'] === null) throw new LoiLenh('han_sai');
        return;
      case 'phan_cong_trong_bo_phan': {
        if (!DANG_LAM.includes(cu)) throw new LoiLenh('trang_thai_sai');
        const bp = nguoi.bo_phan;
        if (bp === null) throw new LoiLenh('khong_du_quyen');
        // Người chủ trì chỉ đổi khi bộ phận mình chủ trì (người mới phải thuộc bộ phận chủ trì - kiemGiao).
        if (co('nguoi_chu_tri') && gt['nguoi_chu_tri'] !== truoc['nguoi_chu_tri'] && chuoiHoacNull(truoc['bo_phan_chu_tri']) !== bp)
          throw new LoiLenh('khong_du_quyen');
        // Người phối hợp: chỉ thêm/bớt người của bộ phận mình; người bộ phận khác giữ nguyên.
        if (co('nguoi_phoi_hop') && !this.chiNguoiCuaBoPhan(mangChuoi(truoc['nguoi_phoi_hop']), mangChuoi(gt['nguoi_phoi_hop'] ?? null), bp))
          throw new LoiLenh('khong_du_quyen');
        return;
      }
      default:
        return;
    }
  }

  // Đề nghị gia hạn: `id` = mã đề nghị mới, `du_lieu` {van_ban, han_de_nghi, ly_do?}. Văn bản tăng `version` (trường `gia_han`) để đề nghị
  // tới mọi người đang thấy văn bản qua đúng đường đồng bộ của văn bản.
  private deNghiGiaHan(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    if (l.id === undefined || l.base_version !== undefined) throw new LoiLenh('du_lieu_sai');
    const d = kiemDeNghiGiaHan(l.du_lieu);
    const truoc = this.docVanBan(d.van_ban);
    if (truoc === null || chieuVanBan(nguoi, vanBanRa(truoc), vanBanQuyen(truoc)) === null) throw new LoiLenh('khong_tim_thay');
    if (!duocLam('de_nghi_gia_han', nguoi, { van_ban: vanBanQuyen(truoc) })) throw new LoiLenh('khong_du_quyen');
    if (!DonVi.chuTriCaVanBan(nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
    if (!DANG_LAM.includes(sv(truoc['trang_thai']))) throw new LoiLenh('trang_thai_sai');
    const han = chuoiHoacNull(truoc['han_xu_ly']);
    if (han === null) throw new LoiLenh('trang_thai_sai');
    if (d.han_de_nghi <= han) throw new LoiLenh('han_sai');
    if (d.mat) throw new LoiLenh('nghi_van_ban_mat');
    if (this.sql.exec("SELECT 1 FROM gia_han WHERE van_ban = ? AND trang_thai = 'cho'", d.van_ban).toArray().length > 0) throw new LoiLenh('trang_thai_sai');
    if (this.sql.exec('SELECT 1 FROM gia_han WHERE id = ?', l.id).toArray().length > 0) throw new LoiLenh('du_lieu_sai');
    const seq = this.seqKe();
    this.sql.exec(
      "INSERT INTO gia_han (id, van_ban, nguoi_de_nghi, han_de_nghi, ly_do, trang_thai, nguoi_duyet, version, seq) VALUES (?, ?, ?, ?, ?, 'cho', NULL, 1, ?)",
      l.id,
      d.van_ban,
      nguoi.id,
      d.han_de_nghi,
      d.ly_do,
      seq,
    );
    return this.vanBanDoiVi(thietBi, nguoi, l, truoc, seq, {});
  }

  // Duyệt gia hạn: `id` = mã đề nghị, `base_version` = phiên bản đề nghị (trong `gia_han` của văn bản), `du_lieu` {dong_y}. Đồng ý ⇒ đổi
  // `han_xu_ly` trong cùng giao dịch; từ chối ⇒ giữ hạn.
  private duyetGiaHan(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    if (l.id === undefined || l.base_version === undefined) throw new LoiLenh('du_lieu_sai');
    const { dong_y } = kiemDuyetGiaHan(l.du_lieu);
    const g = this.sql.exec<Dong>('SELECT * FROM gia_han WHERE id = ?', l.id).toArray()[0];
    const truoc = g === undefined ? null : this.docVanBan(sv(g['van_ban']));
    // Đề nghị không có, hay văn bản chứa nó không được thấy: cùng một câu trả lời.
    if (g === undefined || truoc === null || chieuVanBan(nguoi, vanBanRa(truoc), vanBanQuyen(truoc)) === null) throw new LoiLenh('khong_tim_thay');
    if (!duocLam('duyet_gia_han', nguoi, { van_ban: vanBanQuyen(truoc) })) throw new LoiLenh('khong_du_quyen');
    if (!DonVi.chuTriCaVanBan(nguoi, truoc)) throw new LoiLenh('khong_du_quyen');
    const ver = Number(g['version']);
    if (l.base_version > ver) throw new LoiLenh('du_lieu_sai');
    // Người khác đã duyệt trước (đề nghị đổi phiên bản) ⇒ xung_dot kèm văn bản mới nhất để app làm tươi (rà độc lập PR #147).
    if (l.base_version < ver) throw new LoiLenh('xung_dot', this.chieu(nguoi, truoc));
    if (sv(g['trang_thai']) !== 'cho') throw new LoiLenh('trang_thai_sai', this.chieu(nguoi, truoc));
    const doiHan: Record<string, GiaTri> = {};
    if (dong_y) {
      if (!DANG_LAM.includes(sv(truoc['trang_thai']))) throw new LoiLenh('trang_thai_sai', this.chieu(nguoi, truoc));
      // Hạn đã đổi sau khi đề nghị (doi_han, giao_viec) tới bằng/sau hạn đề nghị ⇒ đồng ý sẽ RÚT hạn về - từ chối, lãnh đạo xem lại.
      const hanNay = chuoiHoacNull(truoc['han_xu_ly']);
      if (hanNay !== null && sv(g['han_de_nghi']) <= hanNay) throw new LoiLenh('han_sai', this.chieu(nguoi, truoc));
      // Hạn mới vẫn phải ≥ ngày nhận (ngay_den có thể đã đổi sau khi đề nghị). CHỈ kiểm điều này - không kiểm lại người/bộ phận đã giao
      // (một người phối hợp bị khoá sau đó không chặn việc gia hạn - rà lại PR #147).
      const nhan = chuoiHoacNull(truoc['ngay_den']) ?? ngayVietNam(Date.now());
      if (sv(g['han_de_nghi']) < nhan) throw new LoiLenh('han_sai', this.chieu(nguoi, truoc));
      doiHan['han_xu_ly'] = sv(g['han_de_nghi']);
    }
    const seq = this.seqKe();
    this.sql.exec('UPDATE gia_han SET trang_thai = ?, nguoi_duyet = ?, version = ?, seq = ? WHERE id = ?', dong_y ? 'dong_y' : 'tu_choi', nguoi.id, ver + 1, seq, l.id);
    return this.vanBanDoiVi(thietBi, nguoi, l, truoc, seq, doiHan);
  }

  // Văn bản đổi vì đề nghị gia hạn `l.id`: tăng version, ghi `thay_doi` (trường `gia_han` + cột đổi), kiểm toán, trả bản ghi đã chiếu.
  private vanBanDoiVi(thietBi: string, nguoi: Nguoi, l: Lenh, truoc: Dong, seq: number, doi: Record<string, GiaTri>): KetQuaLenh {
    const id = sv(truoc['id']);
    const giaHan = l.id ?? '';
    const version = Number(truoc['version']) + 1;
    const cot = Object.keys(doi).filter((c) => truoc[c] !== doi[c]);
    this.sql.exec(
      `UPDATE van_ban SET ${cot.map((c) => `${c} = ?, `).join('')}version = ?, seq = ? WHERE id = ?`,
      ...cot.map((c): GiaTri => doi[c] ?? null),
      version,
      seq,
      id,
    );
    const sau = this.docVanBan(id);
    if (sau === null) throw new Error('van_ban vừa đổi không đọc lại được');
    this.ghiThayDoi('van_ban', id, version, seq, nguoi.id, l.loai, ['gia_han', ...cot], phamViVanBan(sau));
    this.chamDonDoc(id, phamViVanBan(truoc), phamViVanBan(sau), nguoi.id, l.loai);
    const g = this.sql.exec<Dong>('SELECT * FROM gia_han WHERE id = ?', giaHan).one();
    const deNghi = l.loai === 'de_nghi_gia_han';
    this.ghiLichSu(id, version, nguoi.id, l.loai, {
      ...cuMoi(truoc, sau, cot),
      gia_han: [deNghi ? null : 'cho', sv(g['trang_thai'])],
      ...(deNghi ? { han_de_nghi: [null, sv(g['han_de_nghi'])], ly_do: [null, sv(g['ly_do'])] } : {}),
    });
    this.ghiNhatKy({
      nguoi: nguoi.id,
      thiet_bi: thietBi,
      hanh_dong: l.loai,
      doi_tuong: `gia_han:${giaHan}`,
      ket_qua: 'ap',
      bam_truoc: sha256Hex(JSON.stringify(truoc)),
      bam_sau: sha256Hex(JSON.stringify([sau, g])),
    });
    return this.ketQuaAp(l.khoa, seq, nguoi, sau);
  }

  // ---------- tệp đính kèm (TT6, dong-bo.md mục 6) ----------
  // Danh sách tệp NHÚNG trong văn bản (như gia hạn): thêm/xoá tệp ⇒ văn bản tăng version với trường `tep`, thu hồi - nén - ảnh chụp đi cùng.

  private docTepBang(id: string): Dong | null {
    return this.sql.exec<Dong>('SELECT * FROM tep WHERE id = ?', id).toArray()[0] ?? null;
  }

  private tuChoiTep(nguoi: Nguoi, thietBi: string, hanhDong: string, id: string, ma: string): void {
    // Lỗi khoá tệp là của máy chủ (`khoa_tep_loi` đã vào log): tính vào trần thì máy còn tệp chờ gửi mất luôn quyền gửi lệnh văn bản.
    if (ma === 'tam_ngung') return;
    this.ctx.storage.transactionSync(() => {
      this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: hanhDong, doi_tuong: `tep:${id}`, ket_qua: `tu_choi:${ma}`, bam_truoc: null, bam_sau: null });
      this.ghiDemLenh(thietBi, this.demLenh(thietBi), 0, 1);
    });
  }

  // Văn bản đích của việc thêm tệp: thấy được và có quyền. Kiểm khi giữ chỗ VÀ khi chốt (quyền có thể đổi trong lúc gửi).
  private vanBanNhanTep(nguoi: Nguoi, id: string): Dong {
    const vb = this.docVanBan(id);
    if (vb === null || chieuVanBan(nguoi, vanBanRa(vb), vanBanQuyen(vb)) === null) throw new LoiLenh('khong_tim_thay');
    if (!duocLam('them_tep', nguoi, { van_ban: vanBanQuyen(vb) })) throw new LoiLenh('khong_du_quyen');
    return vb;
  }

  private kiemTranTep(vanBan: string, nguoi: string, co: number): MaLoi | null {
    const moc = String(Date.now() - GIU_CHO_MS);
    const tong = (dieuKienTep: string, dieuKienCho: string, ...ts: SqlStorageValue[]): { n: number; co: number } =>
      this.sql
        .exec<{ n: number; co: number }>(
          `SELECT count(*) AS n, coalesce(sum(co), 0) AS co FROM (SELECT co FROM tep WHERE ${dieuKienTep}
             UNION ALL SELECT co FROM tep_cho WHERE ${dieuKienCho})`,
          ...ts,
        )
        .one();
    const vb = tong('van_ban = ?1 AND da_xoa = 0', `van_ban = ?1 AND bo = 0 AND luc > ${moc}`, vanBan);
    if (vb.n >= TEP_MOI_VAN_BAN || vb.co + co > CO_MOI_VAN_BAN) return 'vuot_tran_tep';
    if (tong('nguoi_tai_len = ?1 AND nguoi_xoa = ?1 AND da_xoa = 1 AND khoa_r2 IS NOT NULL', '0', nguoi).co > CO_DA_XOA_MOI_NGUOI) return 'vuot_tran_tep';
    // Mọi thứ có thể còn nằm ở R2 đều tính vào trần đơn vị: tệp đã xoá chưa dọn, chỗ giữ dở dang.
    return tong('khoa_r2 IS NOT NULL', '1').co + co > CO_MOI_DON_VI ? 'vuot_tran_tep' : null;
  }

  // DEK đã bọc của đơn vị: sinh ở tệp đầu tiên; KEK đổi ⇒ bọc lại (không mã hoá lại tệp).
  private async layBocDek(donVi: string): Promise<BocDek> {
    const ds = docKek(this.env.KEK_TEP);
    const doc = (): BocDek | undefined => this.sql.exec<{ kek: number; boc: string }>('SELECT kek, boc FROM khoa_du_lieu WHERE id = 1').toArray()[0];
    const cu = doc();
    if (cu === undefined) {
      const moi = await taoDek(ds[0], donVi);
      // Hai lần gọi đan nhau: bản ghi TRƯỚC thắng, mọi người dùng chung nó.
      this.sql.exec('INSERT OR IGNORE INTO khoa_du_lieu (id, kek, boc, tao_luc) VALUES (1, ?, ?, ?)', moi.kek, moi.boc, Date.now());
    } else if (cu.kek !== ds[0].so) {
      const moi = await bocDek(ds[0], donVi, await moBocDek(ds, donVi, cu));
      this.sql.exec('UPDATE khoa_du_lieu SET kek = ?, boc = ? WHERE id = 1 AND kek = ?', moi.kek, moi.boc, cu.kek);
    }
    const kq = doc();
    if (kq === undefined) throw new LoiKhoa('mat_dek');
    return kq;
  }

  // Lỗi có chủ đích ⇒ mã; thiếu/sai KEK ⇒ `tam_ngung` (chỉ ghi tên lỗi); lỗi khác ném tiếp.
  private maLoiTep(e: unknown): MaLoi {
    if (e instanceof LoiLenh) return e.ma;
    if (!(e instanceof LoiKhoa)) throw e;
    console.error(JSON.stringify({ su_kien: 'khoa_tep_loi', don_vi: this.idDonVi(), loi: e.message }));
    return 'tam_ngung';
  }

  // Bỏ một chỗ giữ: xoá đối tượng R2 nhưng GIỮ dòng (`bo` = 1, `co` = 0) để `donTep` xoá lại sau một giờ - lần ghi R2 cũ có thể hoàn tất muộn.
  private async xoaCho(khoaR2: string): Promise<void> {
    this.sql.exec('UPDATE tep_cho SET bo = 1 WHERE khoa_r2 = ?', khoaR2);
    await this.env.TEP.delete(khoaR2);
    this.sql.exec('UPDATE tep_cho SET co = 0 WHERE khoa_r2 = ?', khoaR2);
  }

  // Dọn R2 của các chỗ ĐÃ bỏ (`bo` = 1) của thiết bị. Không bao giờ đọc chỗ còn sống: chỗ đó có thể được chốt trong lúc chờ R2.
  private async donChoDaBo(thietBi: string): Promise<void> {
    for (const r of this.sql.exec<{ k: string }>('SELECT khoa_r2 AS k FROM tep_cho WHERE thiet_bi = ? AND bo = 1 AND co > 0', thietBi).toArray()) {
      try {
        await this.xoaCho(r.k);
      } catch (e) {
        // `donTep` dọn lại sau; không chặn lần gửi mới.
        console.error(JSON.stringify({ su_kien: 'don_cho_loi', loi: e instanceof Error ? e.name : 'khac' }));
      }
    }
  }

  // Bước 1 của tải lên: quyền, trần, chống gửi trùng, giữ chỗ. Lần gửi mới của cùng thiết bị thay lần đang chạy (mỗi thiết bị một tệp một lúc).
  async giuChoTep(thietBi: string, t: { id: string; van_ban: string; ten: string; co: number; sha256: string }): Promise<KetQuaGiuCho> {
    const nguoiDau = this.nguoiCuaThietBi(thietBi);
    const donVi = this.idDonVi();
    if (nguoiDau === null || donVi === null) return { ok: false, ma: this.vangMat() };
    if (this.quaTuChoi(this.demLenh(thietBi))) return { ok: false, ma: 'qua_nhieu' };
    try {
      // `await` duy nhất trước khi giữ chỗ; danh tính đọc LẠI sau đó, rồi chạy liền một mạch tới hết giao dịch.
      const boc = await this.layBocDek(donVi);
      const nguoi = this.nguoiCuaThietBi(thietBi);
      if (nguoi === null) return { ok: false, ma: 'thu_hoi' };
      if (this.dangNiemPhong()) return { ok: false, ma: 'tam_ngung' };
      const vb = this.vanBanNhanTep(nguoi, t.van_ban);
      const cu = this.docTepBang(t.id);
      if (cu !== null) {
        // Gửi lại sau khi mất phản hồi: đúng tệp đó ⇒ trả kết quả cũ. Mã đã dùng cho thứ khác ⇒ từ chối.
        const ra = this.chieu(nguoi, vb);
        if (cu['van_ban'] === t.van_ban && cu['sha256'] === t.sha256 && cu['nguoi_tai_len'] === nguoi.id && cu['da_xoa'] === 0 && ra !== undefined)
          return { ok: true, trung: true, ban_ghi: ra };
        throw new LoiLenh('du_lieu_sai');
      }
      if (coDauHieuMat(t.ten)) throw new LoiLenh('nghi_van_ban_mat');
      const khoaR2 = `${donVi}/${t.id}/${uuidV7(Date.now())}`;
      this.ctx.storage.transactionSync(() => {
        // Mỗi thiết bị nhiều nhất MỘT chỗ sống: bỏ chỗ cũ trong cùng giao dịch với chỗ mới.
        for (const c of this.sql.exec<Dong>('SELECT id, tai_khoan FROM tep_cho WHERE thiet_bi = ? AND bo = 0', thietBi).toArray())
          this.ghiNhatKy({ nguoi: sv(c['tai_khoan']), thiet_bi: thietBi, hanh_dong: 'them_tep', doi_tuong: `tep:${sv(c['id'])}`, ket_qua: 'tu_choi:thay_the', bam_truoc: null, bam_sau: null });
        this.sql.exec('UPDATE tep_cho SET bo = 1 WHERE thiet_bi = ?', thietBi);
        const tran = this.kiemTranTep(t.van_ban, nguoi.id, t.co);
        if (tran !== null) throw new LoiLenh(tran);
        this.sql.exec('INSERT INTO tep_cho (khoa_r2, id, tai_khoan, thiet_bi, van_ban, co, sha256, luc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', khoaR2, t.id, nguoi.id, thietBi, t.van_ban, t.co, t.sha256, Date.now());
      });
      // Không chờ: R2 treo không được chặn lần gửi mới.
      this.ctx.waitUntil(this.donChoDaBo(thietBi));
      return { ok: true, trung: false, don_vi: donVi, khoa_r2: khoaR2, boc };
    } catch (e) {
      const ma = this.maLoiTep(e);
      this.tuChoiTep(nguoiDau, thietBi, 'them_tep', t.id, ma);
      return { ok: false, ma };
    }
  }

  // Bước 3: R2 đã ghi xong ⇒ tạo bản ghi. Quyền kiểm LẠI; chỗ giữ đã bị lần gửi mới thay thì thôi.
  chotTep(thietBi: string, khoaR2: string, t: { ten: string; mime: string }): KetQuaChot {
    const nguoi = this.nguoiCuaThietBi(thietBi);
    if (nguoi === null) return { ok: false, ma: 'thu_hoi' };
    if (this.dangNiemPhong()) return { ok: false, ma: 'tam_ngung' };
    const cho = this.sql.exec<Dong>('SELECT * FROM tep_cho WHERE khoa_r2 = ? AND thiet_bi = ? AND bo = 0', khoaR2, thietBi).toArray()[0];
    if (cho === undefined) return { ok: false, ma: 'qua_nhieu', chi_tiet: 'Có lần tải lên mới hơn từ cùng thiết bị.' };
    const id = sv(cho['id']);
    try {
      const sau = this.ctx.storage.transactionSync(() => {
        const vb = this.vanBanNhanTep(nguoi, sv(cho['van_ban']));
        if (this.docTepBang(id) !== null) throw new LoiLenh('du_lieu_sai');
        this.sql.exec('DELETE FROM tep_cho WHERE khoa_r2 = ?', khoaR2);
        const seq = this.seqKe();
        this.sql.exec(
          'INSERT INTO tep (id, van_ban, ten, mime, co, sha256, nguoi_tai_len, tai_len_luc, da_xoa, version, seq, khoa_r2) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)',
          id,
          sv(vb['id']),
          t.ten,
          t.mime,
          Number(cho['co']),
          sv(cho['sha256']),
          nguoi.id,
          Date.now(),
          seq,
          khoaR2,
        );
        return this.vanBanDoiTep(thietBi, nguoi, vb, 'them_tep', null, id, seq);
      });
      this.dayTatCa();
      const ra = this.chieu(nguoi, sau);
      return ra === undefined ? { ok: false, ma: 'khong_tim_thay' } : { ok: true, ban_ghi: ra };
    } catch (e) {
      const ma = this.maLoiTep(e);
      return { ok: false, ma };
    }
  }

  // Tải lên hỏng ở bước 2 hoặc 3: ghi kiểm toán, xoá đối tượng R2 nếu đã có, bỏ chỗ giữ. Đã chốt rồi (mất phản hồi giữa chừng) ⇒ KHÔNG đụng.
  async huyChoTep(thietBi: string, khoaR2: string, ma: string): Promise<void> {
    const cho = this.sql.exec<Dong>('SELECT * FROM tep_cho WHERE khoa_r2 = ?', khoaR2).toArray()[0];
    if (cho === undefined) return;
    // Đặt cờ TRƯỚC mọi `await`: chốt và huỷ loại trừ nhau.
    this.sql.exec('UPDATE tep_cho SET bo = 1 WHERE khoa_r2 = ?', khoaR2);
    // Đã bị lần gửi mới thay ⇒ dòng kiểm toán `thay_the` ghi lúc đó rồi.
    if (cho['bo'] === 0) this.ctx.storage.transactionSync(() => {
      this.ghiNhatKy({ nguoi: sv(cho['tai_khoan']), thiet_bi: thietBi, hanh_dong: 'them_tep', doi_tuong: `tep:${sv(cho['id'])}`, ket_qua: `tu_choi:${ma}`, bam_truoc: null, bam_sau: null });
    });
    await this.xoaCho(khoaR2);
  }

  // Tải xuống: thấy văn bản ⇒ tải được tệp (quyen.json `xem.tep`). Ghi kiểm toán mọi lần.
  async moTep(thietBi: string, id: string): Promise<KetQuaMoTep> {
    const nguoiDau = this.nguoiCuaThietBi(thietBi);
    const donVi = this.idDonVi();
    if (nguoiDau === null || donVi === null) return { ok: false, ma: this.vangMat() };
    if (this.quaTuChoi(this.demLenh(thietBi))) return { ok: false, ma: 'qua_nhieu' };
    try {
      const boc = await this.layBocDek(donVi);
      const nguoi = this.nguoiCuaThietBi(thietBi);
      if (nguoi === null) return { ok: false, ma: 'thu_hoi' };
      const t = this.docTepBang(id);
      const vb = t === null || t['da_xoa'] !== 0 ? null : this.docVanBan(sv(t['van_ban']));
      const khoaR2 = chuoiHoacNull(t?.['khoa_r2']);
      if (t === null || vb === null || khoaR2 === null || chieuVanBan(nguoi, vanBanRa(vb), vanBanQuyen(vb)) === null || !duocXem('tep', nguoi, { van_ban: vanBanQuyen(vb) }))
        throw new LoiLenh('khong_tim_thay');
      this.ctx.storage.transactionSync(() => {
        this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: 'tai_tep', doi_tuong: `tep:${id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: null });
      });
      return { ok: true, don_vi: donVi, khoa_r2: khoaR2, sha256: sv(t['sha256']), co: Number(t['co']), boc };
    } catch (e) {
      const ma = this.maLoiTep(e);
      this.tuChoiTep(nguoiDau, thietBi, 'tai_tep', id, ma);
      return { ok: false, ma };
    }
  }

  // Lệnh `xoa_tep`: `id` = mã tệp, `du_lieu` rỗng. Tệp biến khỏi văn bản ngay; đối tượng R2 dọn sau GIU_TEP_XOA_MS.
  private xoaTep(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    if (l.id === undefined || l.base_version !== undefined || Object.keys(l.du_lieu).length > 0) throw new LoiLenh('du_lieu_sai');
    const t = this.docTepBang(l.id);
    const vb = t === null || t['da_xoa'] !== 0 ? null : this.docVanBan(sv(t['van_ban']));
    if (t === null || vb === null || chieuVanBan(nguoi, vanBanRa(vb), vanBanQuyen(vb)) === null) throw new LoiLenh('khong_tim_thay');
    if (!duocLam('xoa_tep', nguoi, { van_ban: vanBanQuyen(vb), tep: { nguoi_tai_len: sv(t['nguoi_tai_len']), tai_len_luc: Number(t['tai_len_luc']) } }))
      throw new LoiLenh('khong_du_quyen');
    const seq = this.seqKe();
    this.sql.exec('UPDATE tep SET da_xoa = 1, xoa_luc = ?, nguoi_xoa = ?, version = version + 1, seq = ? WHERE id = ?', Date.now(), nguoi.id, seq, l.id);
    return this.ketQuaAp(l.khoa, seq, nguoi, this.vanBanDoiTep(thietBi, nguoi, vb, 'xoa_tep', t, l.id, seq));
  }

  // Văn bản đổi vì tệp `id`: tăng version, ghi `thay_doi` (trường `tep`), kiểm toán. Gọi trong giao dịch, sau khi đã ghi bảng `tep`.
  private vanBanDoiTep(thietBi: string, nguoi: Nguoi, vb: Dong, lenh: string, tepTruoc: Dong | null, id: string, seq: number): Dong {
    const idVb = sv(vb['id']);
    const version = Number(vb['version']) + 1;
    this.sql.exec('UPDATE van_ban SET version = ?, seq = ? WHERE id = ?', version, seq, idVb);
    const sau = this.docVanBan(idVb);
    if (sau === null) throw new Error('van_ban vừa đổi không đọc lại được');
    this.ghiThayDoi('van_ban', idVb, version, seq, nguoi.id, lenh, ['tep'], phamViVanBan(sau));
    const ten = sv(this.docTepBang(id)?.['ten']);
    this.ghiLichSu(idVb, version, nguoi.id, lenh, { tep: tepTruoc === null ? [null, ten] : [ten, null] });
    this.ghiNhatKy({
      nguoi: nguoi.id,
      thiet_bi: thietBi,
      hanh_dong: lenh,
      doi_tuong: `tep:${id}`,
      ket_qua: 'ap',
      bam_truoc: tepTruoc === null ? null : sha256Hex(JSON.stringify(tepTruoc)),
      bam_sau: sha256Hex(JSON.stringify(this.docTepBang(id))),
    });
    return sau;
  }

  // Dọn R2 hằng ngày: chỗ giữ bỏ dở (Worker chết giữa chừng) và tệp đã xoá quá hạn giữ. CHỈ DO đang được định tuyến: DO cũ sau khôi phục dùng
  // chung đối tượng R2 với DO mới, không được xoá.
  async donTep(luc: number): Promise<number> {
    if ((await this.dinhTuyen()) !== true) return 0;
    let tong = 0;
    // R2 xoá tối đa 1000 khoá mỗi lần; tối đa 10 lô mỗi ngày.
    for (let lo = 0; lo < 10; lo++) {
      const cho = this.sql.exec<Dong>('SELECT khoa_r2, id, tai_khoan, thiet_bi FROM tep_cho WHERE luc < ? LIMIT 500', luc - DON_CHO_MS).toArray();
      const xoa = this.sql.exec<{ k: string }>('SELECT khoa_r2 AS k FROM tep WHERE da_xoa = 1 AND khoa_r2 IS NOT NULL AND xoa_luc < ? LIMIT 500', luc - GIU_TEP_XOA_MS).toArray().map((r) => r.k);
      if (cho.length + xoa.length === 0) break;
      await this.env.TEP.delete([...cho.map((c) => sv(c['khoa_r2'])), ...xoa]);
      this.ctx.storage.transactionSync(() => {
        for (const c of cho) {
          // Đọc `bo` lúc XOÁ, không dùng bản đọc trước `await`: trong lúc chờ R2, lần gửi mới có thể đã thay và ghi kiểm toán dòng này.
          const bo = this.sql.exec<{ bo: number }>('DELETE FROM tep_cho WHERE khoa_r2 = ? RETURNING bo', sv(c['khoa_r2'])).toArray()[0]?.bo;
          // Worker chết giữa chừng (chưa ai huỷ hay chốt) ⇒ lần gửi này chưa có dòng kiểm toán nào.
          if (bo === 0)
            this.ghiNhatKy({ nguoi: sv(c['tai_khoan']), thiet_bi: sv(c['thiet_bi']), hanh_dong: 'them_tep', doi_tuong: `tep:${sv(c['id'])}`, ket_qua: 'tu_choi:bo_do', bam_truoc: null, bam_sau: null });
        }
        for (const k of xoa) this.sql.exec('UPDATE tep SET khoa_r2 = NULL WHERE khoa_r2 = ?', k);
        // Dòng trống của văn bản đã xoá hẳn (`xoaHan`) hết việc.
        this.sql.exec('DELETE FROM tep WHERE xoa_luc = 0 AND da_xoa = 1 AND khoa_r2 IS NULL');
      });
      tong += cho.length + xoa.length;
    }
    return tong;
  }

  // ---------- ghi bản ghi chung (quản trị, kích hoạt) ----------

  private themBanGhi(loai: string, id: string, cot: Record<string, SqlStorageValue>, nguoi: string, thietBi: string | null, lenh: string): Dong {
    const seq = this.seqKe();
    const ten = Object.keys(cot);
    this.sql.exec(`INSERT INTO ${loai} (id, ${ten.join(', ')}, version, seq) VALUES (?, ${ten.map(() => '?').join(', ')}, 1, ?)`, id, ...Object.values(cot), seq);
    this.ghiThayDoi(loai, id, 1, seq, nguoi, lenh, ten);
    const sau = this.sql.exec<Dong>(`SELECT * FROM ${loai} WHERE id = ?`, id).one();
    this.ghiNhatKy({ nguoi, thiet_bi: thietBi, hanh_dong: lenh, doi_tuong: `${loai}:${id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: sha256Hex(JSON.stringify(sau)) });
    return sau;
  }

  // Sửa các cột ĐỔI giá trị; không cột nào đổi ⇒ chỉ ghi kiểm toán `ap_khong_doi`.
  private suaBanGhi(loai: string, truoc: Dong, doi: Record<string, SqlStorageValue>, nguoi: string, lenh: string, thietBi: string | null = null): Dong {
    const id = sv(truoc['id']);
    const cot = Object.keys(doi).filter((c) => truoc[c] !== doi[c]);
    const bamTruoc = sha256Hex(JSON.stringify(truoc));
    if (cot.length === 0) {
      this.ghiNhatKy({ nguoi, thiet_bi: thietBi, hanh_dong: lenh, doi_tuong: `${loai}:${id}`, ket_qua: 'ap_khong_doi', bam_truoc: bamTruoc, bam_sau: bamTruoc });
      return truoc;
    }
    const seq = this.seqKe();
    const version = Number(truoc['version']) + 1;
    this.sql.exec(`UPDATE ${loai} SET ${cot.map((c) => `${c} = ?`).join(', ')}, version = ?, seq = ? WHERE id = ?`, ...cot.map((c) => doi[c] ?? null), version, seq, id);
    // Quyền xem của chính tài khoản đổi ⇒ con trỏ cũ hơn seq này phải tải lại ảnh chụp (dong-bo.md mục 4).
    if (loai === 'tai_khoan' && cot.some((c) => (COT_QUYEN_TK as readonly string[]).includes(c))) this.sql.exec('UPDATE tai_khoan SET quyen_seq = ? WHERE id = ?', seq, id);
    this.ghiThayDoi(loai, id, version, seq, nguoi, lenh, cot);
    const sau = this.sql.exec<Dong>(`SELECT * FROM ${loai} WHERE id = ?`, id).one();
    this.ghiNhatKy({ nguoi, thiet_bi: thietBi, hanh_dong: lenh, doi_tuong: `${loai}:${id}`, ket_qua: 'ap', bam_truoc: bamTruoc, bam_sau: sha256Hex(JSON.stringify(sau)) });
    return sau;
  }

  private docDong(bang: 'tai_khoan' | 'thiet_bi' | 'bo_phan', id: string): Dong | null {
    return this.sql.exec<Dong>(`SELECT * FROM ${bang} WHERE id = ?`, id).toArray()[0] ?? null;
  }

  private thietBiHoatDong(taiKhoan: string): string[] {
    return this.sql.exec<{ id: string }>("SELECT id FROM thiet_bi WHERE tai_khoan = ? AND trang_thai = 'hoat_dong' ORDER BY tao_luc", taiKhoan).toArray().map((r) => r.id);
  }

  // Đóng mọi WebSocket gắn nhãn thiết bị (TT3 gắn nhãn khi chấp nhận kết nối). 4401 = thu hồi/khoá; 4409 = quyền đổi, tải lại.
  private dongKetNoi(thietBi: readonly string[], ma: 4401 | 4409): void {
    for (const tb of thietBi) {
      for (const ws of this.ctx.getWebSockets(tb)) {
        try {
          ws.close(ma, ma === 4401 ? 'thu_hoi' : 'can_tai_lai');
        } catch {
          // Kết nối đã đóng.
        }
      }
    }
  }

  // ---------- đồng bộ (TT3, dong-bo.md mục 4) ----------

  private diemNen(): number {
    return this.sql.exec<{ gia_tri: number }>("SELECT gia_tri FROM bo_dem WHERE ten = 'diem_nen'").one().gia_tri;
  }

  private quyenSeq(taiKhoan: string): number {
    return this.sql.exec<{ quyen_seq: number }>('SELECT quyen_seq FROM tai_khoan WHERE id = ?', taiKhoan).toArray()[0]?.quyen_seq ?? 0;
  }

  // Chiếu MỘT bản ghi cho người xem - cùng hàm cho kéo thay đổi, ảnh chụp và WebSocket (văn bản dùng chung `chieuVanBan` với ap/xung_dot/trung).
  // `null` = không được thấy.
  private chieuBanGhi(nguoi: Nguoi, kieu: KieuDongBo, d: Dong, co?: CoCon): BanGhi | null {
    switch (kieu) {
      case 'van_ban': {
        // Kiểm quyền trên các cột đã có trước khi truy vấn gia hạn, tệp.
        const q = vanBanQuyen(d);
        return d['xoa_luc'] !== null || !duocXemVanBan(nguoi, q) ? null : chieuVanBan(nguoi, this.vanBanDu(d, co), q);
      }
      case 'tai_khoan': {
        const goc = dongRa(d);
        const tk: BanGhi = Object.fromEntries(COT_TK_DONG_BO.filter((c) => Object.hasOwn(goc, c)).map((c) => [c, goc[c] ?? null]));
        tk['phu_trach'] = mangChuoi(d['phu_trach']);
        return chieuTaiKhoan(nguoi, tk);
      }
      case 'bo_phan':
      case 'don_vi':
        return duocXem(kieu, nguoi, {}) ? dongRa(d) : null;
      // Nhắc: chỉ người nhận (không bao giờ đổi ⇒ không có thu hồi).
      case 'nhac':
        return duocXem('nhac', nguoi, { nguoi_nhan: sv(d['nguoi_nhan']) }) ? dongRa(d) : null;
      // Đôn đốc: người nhận, hoặc lãnh đạo/trưởng bộ phận theo phạm vi HIỆN TẠI của văn bản (văn bản trong thùng rác ⇒ chỉ người nhận).
      case 'don_doc': {
        const vb = this.docVanBan(sv(d['van_ban']));
        const q = vb === null || (vb['xoa_luc'] !== null && vb['xoa_luc'] !== undefined) ? null : vanBanQuyen(vb);
        return duocXem('don_doc', nguoi, { van_ban: q, nguoi_nhan: sv(d['nguoi_nhan']) }) ? dongRa(d) : null;
      }
    }
  }

  // Văn bản đổi phạm vi xem (giao lại bộ phận, thùng rác...) ⇒ "chạm" các đôn đốc của nó (một dòng `thay_doi` mới, không đổi version) để người
  // mới vào phạm vi nhận được chúng và người ra khỏi phạm vi nhận `thu_hoi` - đôn đốc không tự đổi khi văn bản đổi.
  private chamDonDoc(idVb: string, pvTruoc: string, pvSau: string, nguoi: string, lenh: string): void {
    if (pvTruoc === pvSau) return;
    for (const r of this.sql.exec<{ id: string; version: number }>('SELECT id, version FROM don_doc WHERE van_ban = ?', idVb).toArray())
      this.ghiThayDoi('don_doc', r.id, r.version, this.seqKe(), nguoi, lenh, []);
  }

  // Người kéo có từng được thấy văn bản trong khoảng từ con trỏ `tu` tới nay không: trạng thái tại `tu` (dòng `thay_doi` cuối <= tu) hoặc
  // bất kỳ trạng thái nào sau đó. Nén giữ dòng cuối của mỗi bản ghi tới điểm nén và `tu` >= điểm nén ⇒ dòng tại `tu` luôn còn.
  private tungThay(nguoi: Nguoi, id: string, tu: number, thay: (pv: VanBanQuyen) => boolean = (pv) => duocXemVanBan(nguoi, pv)): boolean {
    return this.sql
      .exec<{ pham_vi: string | null }>(
        `SELECT pham_vi FROM thay_doi WHERE loai_ban_ghi = 'van_ban' AND id = ?
           AND seq >= coalesce((SELECT max(seq) FROM thay_doi WHERE loai_ban_ghi = 'van_ban' AND id = ? AND seq <= ?), 0)`,
        id,
        id,
        tu,
      )
      .toArray()
      .some((r) => {
        const pv = docPhamVi(r.pham_vi);
        return pv === null || (!pv.xoa && thay(pv));
      });
  }

  // Một bản ghi đã đổi ⇒ phần tử cho người kéo: trạng thái HIỆN TẠI đã chiếu; không còn thấy mà từng thấy ⇒ `thu_hoi`/`xoa`; chưa từng thấy ⇒
  // không gửi gì (không lộ có thay đổi).
  private phanTu(nguoi: Nguoi, kieu: KieuDongBo, id: string, seqDoi: number, tu: number): PhanTu | null {
    const d = this.sql.exec<Dong>(`SELECT * FROM ${kieu} WHERE id = ?`, id).toArray()[0];
    if (d !== undefined) {
      const bg = this.chieuBanGhi(nguoi, kieu, d);
      if (bg !== null) return { loai: 'ban_ghi', kieu, id, version: Number(d['version']), seq: Number(d['seq']), du_lieu: bg };
    }
    // Chỉ văn bản và đôn đốc (theo phạm vi của văn bản chứa nó) có thể ra khỏi phạm vi xem; loại khác ai cũng thấy (`moi`), theo người nhận
    // cố định (nhắc), hoặc không đồng bộ.
    if (kieu === 'van_ban' && this.tungThay(nguoi, id, tu)) return { loai: d === undefined ? 'xoa' : 'thu_hoi', kieu, id, seq: seqDoi };
    // Đôn đốc: chỉ xét các trạng thái phạm vi của văn bản KỂ TỪ khi đôn đốc được tạo (dòng thay đổi đầu tiên của nó; đã nén ⇒ cũ hơn điểm nén
    // nên <= tu) - người mất phạm vi trước khi đôn đốc ra đời không nhận `thu_hoi` (không lộ tồn tại, rà độc lập PR #159).
    if (kieu === 'don_doc' && d !== undefined) {
      const tao = this.sql.exec<{ s: number | null }>("SELECT min(seq) AS s FROM thay_doi WHERE loai_ban_ghi = 'don_doc' AND id = ?", id).one().s ?? 0;
      if (this.tungThay(nguoi, sv(d['van_ban']), Math.max(tu, tao), (pv) => duocXem('don_doc', nguoi, { van_ban: pv }))) return { loai: 'thu_hoi', kieu, id, seq: seqDoi };
    }
    return null;
  }

  private keo(nguoi: Nguoi, tu: number, gioiHan: number): KetQuaKeo {
    const hien = this.seqHienTai();
    // Con trỏ vượt seq hiện tại: hỏng, hoặc đơn vị vừa khôi phục từ sao lưu cũ hơn ⇒ tải lại (không `400` - app không tự thoát được).
    if (tu > hien) return { ok: false, loi: 'can_tai_lai' };
    if (tu < this.diemNen() || this.quyenSeq(nguoi.id) > tu) return { ok: false, loi: 'can_tai_lai' };
    const dong = this.sql
      .exec<{ seq: number; loai_ban_ghi: string; id: string; truong: string }>(
        'SELECT seq, loai_ban_ghi, id, truong FROM thay_doi WHERE seq > ? ORDER BY seq LIMIT ?',
        tu,
        gioiHan + 1,
      )
      .toArray();
    const conNua = dong.length > gioiHan;
    const trang = conNua ? dong.slice(0, gioiHan) : dong;
    // `den` tiến qua cả thay đổi người kéo không được thấy (seq nhảy cóc là bình thường).
    const den = conNua ? (trang[trang.length - 1]?.seq ?? tu) : hien;
    // Mỗi bản ghi một phần tử, theo thứ tự lần đổi CUỐI trong trang.
    const cuoi = new Map<string, { kieu: KieuDongBo; id: string; seq: number; truong: Set<string> }>();
    for (const r of trang) {
      if (!laKieuDongBo(r.loai_ban_ghi)) continue;
      const k = `${r.loai_ban_ghi}:${r.id}`;
      const truong = cuoi.get(k)?.truong ?? new Set<string>();
      for (const t of mangChuoi(r.truong)) truong.add(t);
      cuoi.delete(k);
      cuoi.set(k, { kieu: r.loai_ban_ghi, id: r.id, seq: r.seq, truong });
    }
    const ra: PhanTu[] = [];
    for (const x of cuoi.values()) {
      // Tài khoản chỉ đổi cột chỉ quản trị (khoá/mở khoá, lần đăng nhập) ⇒ vai trò khác không nhận gì.
      if (x.kieu === 'tai_khoan' && nguoi.vai_tro !== 'quan_tri' && x.truong.size > 0 && Array.from(x.truong).every((t) => COT_TK_CHI_QT.includes(t))) continue;
      const p = this.phanTu(nguoi, x.kieu, x.id, x.seq, tu);
      if (p !== null) ra.push(p);
    }
    return { ok: true, thay_doi: ra, den, con_nua: conNua };
  }

  keoThayDoi(thietBi: string, tu: number, gioiHan: number): KetQuaKeo {
    const nguoi = this.nguoiCuaThietBi(thietBi);
    if (nguoi === null) return { ok: false, loi: this.vangMat() };
    return this.keo(nguoi, tu, Math.min(Math.max(gioiHan, 1), TRANG_KEO));
  }

  private coCon(tu: string, den: string): CoCon {
    const hoi = (bang: 'gia_han' | 'tep'): Set<string> =>
      new Set(this.sql.exec<{ van_ban: string }>(`SELECT DISTINCT van_ban FROM ${bang} WHERE van_ban BETWEEN ? AND ?`, tu, den).toArray().map((r) => r.van_ban));
    return { gia_han: hoi('gia_han'), tep: hoi('tep') };
  }

  // Ảnh chụp theo trang: mọi bản ghi người hỏi thấy, theo loại rồi id. `seq` cố định từ trang đầu; bản ghi đổi giữa các trang có thể mới hơn
  // `seq` - vô hại vì app kéo `thay-doi` từ `seq` sau đó (áp theo `version`).
  anhChup(thietBi: string, conTro: ConTroAnh | null, gioiHan: number, tranKyTu = TRANG_ANH_KY_TU): KetQuaAnh {
    const nguoi = this.nguoiCuaThietBi(thietBi);
    if (nguoi === null) return { ok: false, loi: this.vangMat() };
    const seq = conTro?.s ?? this.seqHienTai();
    if (seq > this.seqHienTai()) return { ok: false, loi: 'du_lieu_sai' };
    // Quyền của chính người hỏi đổi giữa các trang ⇒ làm lại từ đầu.
    if (this.quyenSeq(nguoi.id) > seq) return { ok: false, loi: 'can_tai_lai' };
    const tran = Math.min(Math.max(gioiHan, 1), TRANG_ANH);
    let kyTu = 0;
    let k = conTro?.k ?? 0;
    let sau = conTro?.i ?? '';
    const ra: Extract<PhanTu, { loai: 'ban_ghi' }>[] = [];
    let quet = 0;
    while (k < KIEU_DONG_BO.length && ra.length < tran && quet < ANH_QUET_TOI_DA && kyTu < tranKyTu) {
      const kieu = KIEU_DONG_BO[k] ?? 'van_ban';
      const dong = this.sql.exec<Dong>(`SELECT * FROM ${kieu} WHERE id > ? ORDER BY id LIMIT 200`, sau).toArray();
      if (dong.length === 0) {
        k++;
        sau = '';
        continue;
      }
      const co = kieu === 'van_ban' ? this.coCon(sv(dong[0]?.['id']), sv(dong.at(-1)?.['id'])) : undefined;
      for (const d of dong) {
        sau = sv(d['id']);
        quet++;
        const bg = this.chieuBanGhi(nguoi, kieu, d, co);
        if (bg !== null) {
          ra.push({ loai: 'ban_ghi', kieu, id: sau, version: Number(d['version']), seq: Number(d['seq']), du_lieu: bg });
          kyTu += JSON.stringify(bg).length;
        }
        if (ra.length >= tran || quet >= ANH_QUET_TOI_DA || kyTu >= tranKyTu) break;
      }
    }
    return { ok: true, ban_ghi: ra, seq, tiep: k < KIEU_DONG_BO.length ? { s: seq, k, i: sau } : null };
  }

  // Nén `thay_doi`: dòng cũ hơn 30 ngày bị bỏ nếu bản ghi đó còn dòng mới hơn (cũng <= điểm nén); dòng cuối của mỗi bản ghi luôn giữ. Con
  // trỏ < điểm nén ⇒ `410 can_tai_lai`; trộn theo trường thiếu dấu vết ⇒ xung đột (đã có ở suaVanBan). Trả số dòng đã xoá.
  nenThayDoi(luc: number): number {
    const moc = this.sql.exec<{ s: number | null }>('SELECT max(seq) AS s FROM thay_doi WHERE luc < ?', luc - GIU_THAY_DOI_MS).one().s;
    if (moc === null || moc <= this.diemNen()) return 0;
    const n = this.sql.exec(
      `DELETE FROM thay_doi WHERE seq <= ?1 AND EXISTS (SELECT 1 FROM thay_doi m
         WHERE m.loai_ban_ghi = thay_doi.loai_ban_ghi AND m.id = thay_doi.id AND m.seq > thay_doi.seq AND m.seq <= ?1)`,
      moc,
    ).rowsWritten;
    this.sql.exec("UPDATE bo_dem SET gia_tri = ? WHERE ten = 'diem_nen'", moc);
    return n;
  }

  // WebSocket `GET /v1/ws`: Worker đã kiểm phiên (D1) và chuyển tới đây kèm thiết bị + hạn phiên. DO kiểm lại thiết bị/tài khoản, giữ tối đa
  // 2 kết nối mỗi thiết bị (đóng kết nối cũ nhất), gắn nhãn thiết bị để thu hồi đóng được ngay, rồi đẩy phần còn thiếu từ `tu`.
  override fetch(req: Request): Response {
    const url = new URL(req.url);
    if (url.pathname !== '/v1/ws' || req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return loi('khong_tim_thay');
    const tb = req.headers.get('x-thiet-bi') ?? '';
    const het = Number(req.headers.get('x-het-han'));
    const tu = Number(url.searchParams.get('tu'));
    if (!Number.isSafeInteger(het) || !Number.isSafeInteger(tu) || tu < 0) return loi('du_lieu_sai');
    if (this.nguoiCuaThietBi(tb) === null) return loi(this.vangMat());
    if (this.dangNiemPhong()) return loi('tam_ngung', undefined, { 'retry-after': '30' });
    const cu = this.ctx
      .getWebSockets(tb)
      .map((ws) => ({ ws, mo: docGan(ws.deserializeAttachment())?.mo ?? 0 }))
      .sort((a, b) => a.mo - b.mo);
    while (cu.length >= 2) {
      const x = cu.shift();
      if (x !== undefined) dongWs(x.ws, DONG.thayThe, 'thay_the');
    }
    const cap = new WebSocketPair();
    const [app, may] = [cap[0], cap[1]];
    this.ctx.acceptWebSocket(may, [tb]);
    may.serializeAttachment({ tb, het, seq: tu, mo: Date.now() });
    this.dayMot(may);
    return new Response(null, { status: 101, webSocket: app });
  }

  // App gửi "ping" (DO tự trả, không tới đây) và `da_toi` (TT5). Thông điệp khác ⇒ đóng 4400. Phiên hết hạn / thiết bị bị thu hồi ⇒ 4401.
  override webSocketMessage(ws: WebSocket, tho: string | ArrayBuffer): void {
    const a = docGan(ws.deserializeAttachment());
    if (a === null || a.het < Date.now()) { dongWs(ws, DONG.thuHoi, 'phien_het_han'); return; }
    const nguoi = this.nguoiCuaThietBi(a.tb);
    if (nguoi === null) { dongWs(ws, DONG.thuHoi, 'thu_hoi'); return; }
    const bay = Date.now();
    const moiCua = a.cs === undefined || bay - a.cs >= 60_000;
    const n = moiCua ? 1 : (a.n ?? 0) + 1;
    if (n > WS_VAO_MOI_PHUT) { dongWs(ws, DONG.thongDiepLa, 'qua_nhieu'); return; }
    ws.serializeAttachment({ ...a, n, cs: moiCua ? bay : a.cs });
    if (!this.daToi(nguoi, tho)) dongWs(ws, DONG.thongDiepLa, 'thong_diep_la');
  }

  // Đẩy tới MỘT kết nối mọi thay đổi từ con trỏ của nó, cùng hàm `keo` với HTTP (chiếu quyền theo người của TỪNG kết nối). Không có gì người
  // đó được thấy ⇒ không gửi gì (không lộ nhịp thay đổi của bản ghi khác).
  private dayMot(ws: WebSocket): void {
    const a = docGan(ws.deserializeAttachment());
    if (a === null) { dongWs(ws, DONG.thongDiepLa, 'gan_hong'); return; }
    if (a.het < Date.now()) { dongWs(ws, DONG.thuHoi, 'phien_het_han'); return; }
    const nguoi = this.nguoiCuaThietBi(a.tb);
    if (nguoi === null) { dongWs(ws, DONG.thuHoi, 'thu_hoi'); return; }
    let tu = a.seq;
    try {
      for (let i = 0; i < TRANG_WS_TOI_DA; i++) {
        const kq = this.keo(nguoi, tu, TRANG_KEO);
        if (!kq.ok) { dongWs(ws, kq.loi === 'can_tai_lai' ? DONG.taiLai : DONG.thongDiepLa, kq.loi); return; }
        if (kq.thay_doi.length > 0) ws.send(JSON.stringify({ v: 1, loai: 'thay_doi', thay_doi: kq.thay_doi, den: kq.den }));
        tu = kq.den;
        if (!kq.con_nua) {
          ws.serializeAttachment({ ...a, seq: tu });
          return;
        }
      }
      ws.serializeAttachment({ ...a, seq: tu });
      dongWs(ws, DONG.keoHttp, 'keo_http');
    } catch (e) {
      // Kết nối đã đóng giữa chừng, hoặc lỗi lập trình: ghi tên lỗi (không ghi thông điệp - có thể chứa dữ liệu), đóng kết nối, app nối lại.
      console.error(JSON.stringify({ su_kien: 'ws_day_loi', ten: e instanceof Error ? e.name : 'khac' }));
      dongWs(ws, DONG.thongDiepLa, 'loi_gui');
    }
  }

  private dayTatCa(): void {
    // Lỗi đẩy KHÔNG được làm lệnh đã áp trông như lỗi (rà độc lập PR #144): chỉ ghi tên lỗi.
    for (const ws of this.ctx.getWebSockets()) {
      try {
        this.dayMot(ws);
      } catch (e) {
        console.error(JSON.stringify({ su_kien: 'ws_day_loi', ten: e instanceof Error ? e.name : 'khac' }));
      }
    }
  }

  // ---------- quản trị đơn vị (kênh quan_tri_web) ----------

  // Người làm ⇒ mã ghi kiểm toán + người để xét quyền (`null` = chủ hệ thống: được mọi hành động kênh quản trị, ghi chú bậc trong quyen.json).
  // Tài khoản quản trị của đơn vị phải còn hoạt động, đúng vai trò quan_tri.
  private nguoiLam(tn: TacNhan): { ma: string; nguoi: Nguoi | null } | null {
    if (tn.loai === 'he_thong') return { ma: `he_thong:${tn.id}`, nguoi: null };
    const r = this.sql.exec<Dong>("SELECT id, vai_tro, bo_phan, phu_trach FROM tai_khoan WHERE id = ? AND trang_thai = 'hoat_dong'", tn.tai_khoan).toArray()[0];
    if (r?.['vai_tro'] !== 'quan_tri') return null;
    return { ma: tn.tai_khoan, nguoi: { id: tn.tai_khoan, vai_tro: 'quan_tri', bo_phan: chuoiHoacNull(r['bo_phan']), phu_trach: mangChuoi(r['phu_trach']) } };
  }

  private choPhepQT(ten: string, nl: { nguoi: Nguoi | null }, c: Parameters<typeof duocLam>[2]): void {
    if (hanhDong(ten)?.kenh !== 'quan_tri_web') throw new LoiLenh('lenh_la');
    if (nl.nguoi !== null && !duocLam(ten, nl.nguoi, c)) throw new LoiLenh('khong_du_quyen');
  }

  async quanTri(tn: TacNhan, l: LenhQuanTri): Promise<KetQuaQuanTri> {
    const nl = this.nguoiLam(tn);
    if (nl === null) return { ok: false, ma_loi: 'khong_du_quyen' };
    if (this.idDonVi() === null) return { ok: false, ma_loi: 'khong_tim_thay' };
    if (this.dangNiemPhong()) return { ok: false, ma_loi: 'tam_ngung' };
    if (this.metaSo('ngung_luc') !== null) return { ok: false, ma_loi: 'da_ngung' };
    try {
      const kq = this.ctx.storage.transactionSync(() => this.xuLyQuanTri(nl, l));
      this.dayTatCa();
      if (l.loai === 'cau_hinh_nhac' && !this.daThoiSaoLuu()) {
        // Cấu hình và mốc kế đã lưu: đặt Alarm lỗi thì lần khởi động hoặc Alarm sau tự đặt lại, không báo người bấm là hỏng.
        try {
          await this.datLich();
        } catch (e) {
          console.error(JSON.stringify({ su_kien: 'dat_lich_loi', don_vi: this.idDonVi(), loi: e instanceof Error ? e.name : 'khac' }));
        }
      }
      return kq;
    } catch (e) {
      const ma: MaLoi | null = e instanceof LoiLenh || e instanceof LoiTruong ? e.ma : null;
      if (ma === null) throw e;
      this.ctx.storage.transactionSync(() => {
        this.ghiNhatKy({ nguoi: nl.ma, thiet_bi: null, hanh_dong: l.loai, doi_tuong: `quan_tri:${l.id}`, ket_qua: `tu_choi:${ma}`, bam_truoc: null, bam_sau: null });
      });
      return { ok: false, ma_loi: ma };
    }
  }

  // Ràng buộc thông tin tài khoản: bộ phận có thật; trưởng bộ phận + công chức phải có bộ phận; chỉ lãnh đạo có phụ trách.
  private kiemThongTin(t: { bo_phan: string | null; vai_tro: VaiTro; phu_trach: readonly string[] }): void {
    const boPhanCo = (id: string): boolean => this.sql.exec('SELECT 1 FROM bo_phan WHERE id = ? AND da_xoa = 0', id).toArray().length > 0;
    if (t.bo_phan !== null && !boPhanCo(t.bo_phan)) throw new LoiLenh('du_lieu_sai');
    if ((t.vai_tro === 'truong_bo_phan' || t.vai_tro === 'cong_chuc') && t.bo_phan === null) throw new LoiLenh('du_lieu_sai');
    if (t.phu_trach.length > 0 && t.vai_tro !== 'lanh_dao') throw new LoiLenh('du_lieu_sai');
    if (t.phu_trach.some((p) => !boPhanCo(p))) throw new LoiLenh('du_lieu_sai');
  }

  private xuLyQuanTri(nl: { ma: string; nguoi: Nguoi | null }, l: LenhQuanTri): KetQuaQuanTri {
    const ok = (them: Partial<Extract<KetQuaQuanTri, { ok: true }>> = {}): KetQuaQuanTri => ({ ok: true, thiet_bi_thu_hoi: [], thiet_bi_huy_phien: [], ma_huy: [], ...them });
    switch (l.loai) {
      case 'sua_co_cau': {
        this.choPhepQT('sua_co_cau', nl, {});
        const truoc = this.docDong('bo_phan', l.id);
        if (l.thao_tac === 'them') {
          if (truoc !== null) throw new LoiLenh('du_lieu_sai');
          const thuTu = this.sql.exec<{ m: number | null }>('SELECT max(thu_tu) AS m FROM bo_phan').one().m ?? -1;
          return ok({ ban_ghi: dongRa(this.themBanGhi('bo_phan', l.id, { ten: l.ten, thu_tu: thuTu + 1, da_xoa: 0 }, nl.ma, null, 'sua_co_cau')) });
        }
        if (truoc === null || truoc['da_xoa'] !== 0) throw new LoiLenh('khong_tim_thay');
        if (l.thao_tac === 'doi_ten') return ok({ ban_ghi: dongRa(this.suaBanGhi('bo_phan', truoc, { ten: l.ten }, nl.ma, 'sua_co_cau')) });
        // Xoá bộ phận còn người (hoạt động hay khoá, không tính tài khoản đã xoá) hoặc còn lãnh đạo phụ trách ⇒ phải chuyển người trước.
        const conNguoi = this.sql
          .exec('SELECT 1 FROM tai_khoan WHERE xoa_luc IS NULL AND (bo_phan = ? OR EXISTS (SELECT 1 FROM json_each(phu_trach) WHERE value = ?)) LIMIT 1', l.id, l.id)
          .toArray().length;
        if (conNguoi > 0) throw new LoiLenh('trang_thai_sai');
        return ok({ ban_ghi: dongRa(this.suaBanGhi('bo_phan', truoc, { da_xoa: 1 }, nl.ma, 'sua_co_cau')) });
      }
      case 'cau_hinh_nhac': {
        this.choPhepQT('cau_hinh_nhac', nl, {});
        const truoc = this.sql.exec<Dong>('SELECT * FROM don_vi').one();
        if (truoc['id'] !== l.id) throw new LoiLenh('khong_tim_thay');
        // Hai người cùng sửa: người lưu sau không được âm thầm xoá ngày lễ người trước vừa nhập.
        if (truoc['version'] !== l.version) throw new LoiLenh('xung_dot');
        const sau = this.suaBanGhi('don_vi', truoc, { cau_hinh_nhac: JSON.stringify(l.cau_hinh) }, nl.ma, 'cau_hinh_nhac');
        this.ghiMeta('nhac_ke', lanNhacSauDoiGio(Date.now(), this.metaSo('nhac_ke'), l.cau_hinh.gio));
        return ok({ ban_ghi: dongRa(sau) });
      }
      case 'tao_tai_khoan': {
        this.choPhepQT('tao_tai_khoan', nl, { dich: { id: l.id, vai_tro: l.vai_tro } });
        if (this.docDong('tai_khoan', l.id) !== null) throw new LoiLenh('du_lieu_sai');
        this.kiemThongTin(l);
        const sau = this.themBanGhi(
          'tai_khoan',
          l.id,
          { ho_ten: l.ho_ten, chuc_vu: l.chuc_vu, bo_phan: l.bo_phan, vai_tro: l.vai_tro, phu_trach: JSON.stringify(l.phu_trach), trang_thai: 'hoat_dong' },
          nl.ma,
          null,
          'tao_tai_khoan',
        );
        return ok({ ban_ghi: dongRa(sau) });
      }
      case 'sua_tai_khoan': {
        const truoc = this.docDong('tai_khoan', l.id);
        if (truoc === null) throw new LoiLenh('khong_tim_thay');
        const vaiTro = truoc['vai_tro'] as VaiTro;
        const c: Parameters<typeof duocLam>[2] = { dich: { id: l.id, vai_tro: vaiTro } };
        if (l.thay.vai_tro !== undefined) c.vai_tro_moi = l.thay.vai_tro;
        this.choPhepQT('sua_tai_khoan', nl, c);
        if (truoc['xoa_luc'] !== null) throw new LoiLenh('trang_thai_sai');
        const moi = {
          bo_phan: l.thay.bo_phan !== undefined ? l.thay.bo_phan : chuoiHoacNull(truoc['bo_phan']),
          vai_tro: l.thay.vai_tro ?? vaiTro,
          phu_trach: l.thay.phu_trach ?? mangChuoi(truoc['phu_trach']),
        };
        this.kiemThongTin(moi);
        const doi: Record<string, SqlStorageValue> = {};
        for (const [k, v] of Object.entries(l.thay)) doi[k] = Array.isArray(v) ? JSON.stringify(v) : v;
        const sau = this.suaBanGhi('tai_khoan', truoc, doi, nl.ma, 'sua_tai_khoan');
        // Quyền của chính người đó đổi ⇒ đóng WebSocket 4409, app tải lại theo quyền mới (dong-bo.md mục 4).
        if (['vai_tro', 'bo_phan', 'phu_trach'].some((k) => truoc[k] !== sau[k])) this.dongKetNoi(this.thietBiHoatDong(l.id), 4409);
        return ok({ ban_ghi: dongRa(sau) });
      }
      case 'khoa_tai_khoan': {
        const truoc = this.docDong('tai_khoan', l.id);
        if (truoc === null) throw new LoiLenh('khong_tim_thay');
        this.choPhepQT('khoa_tai_khoan', nl, { dich: { id: l.id, vai_tro: truoc['vai_tro'] as VaiTro } });
        if (truoc['xoa_luc'] !== null) throw new LoiLenh('trang_thai_sai');
        const sau = this.suaBanGhi('tai_khoan', truoc, { trang_thai: l.khoa ? 'khoa' : 'hoat_dong' }, nl.ma, 'khoa_tai_khoan');
        const tb = this.thietBiHoatDong(l.id);
        // Mở khoá ⇒ thiết bị còn hoạt động của tài khoản dùng lại được (D1 bỏ cờ thu hồi). Khoá ⇒ D1 đánh dấu thu hồi các thiết bị nhưng GIỮ
        // phiên: yêu cầu kế trả `401 thu_hoi` + `xoa_ban_dem` (dong-bo.md mục 2.6), giống thu hồi thiết bị (rà độc lập PR #137).
        if (!l.khoa) return ok({ ban_ghi: dongRa(sau), thiet_bi_mo_lai: tb });
        this.dongKetNoi(tb, 4401);
        return ok({ ban_ghi: dongRa(sau), thiet_bi_thu_hoi: tb, ma_huy: this.huyMaCho(l.id) });
      }
      // Bỏ họ tên, chức vụ, tên máy của người đã nghỉ; không hoàn tác được. Đòi khoá trước: khoá là bước đã xoá bản đệm trên máy và cho thời gian giao lại việc.
      // Dòng giữ lại (văn bản, đôn đốc, nhật ký trỏ tới mã tài khoản), vẫn `khoa` nên app cũ hiểu được và không giao việc cho người này.
      case 'xoa_tai_khoan': {
        const truoc = this.docDong('tai_khoan', l.id);
        if (truoc === null) throw new LoiLenh('khong_tim_thay');
        this.choPhepQT('xoa_tai_khoan', nl, { dich: { id: l.id, vai_tro: truoc['vai_tro'] as VaiTro } });
        if (truoc['trang_thai'] !== 'khoa' || truoc['xoa_luc'] !== null) throw new LoiLenh('trang_thai_sai');
        const tb = this.thietBiHoatDong(l.id);
        // Máy đã thu hồi từ trước: chỉ bỏ tên, không ghi `thay_doi` (dòng mới sẽ lùi mốc 90 ngày của `donThietBi`).
        this.sql.exec("UPDATE thiet_bi SET ten = ?, danh_thuc = NULL WHERE tai_khoan = ? AND trang_thai = 'thu_hoi'", TEN_THIET_BI_DA_XOA, l.id);
        for (const d of this.sql.exec<Dong>("SELECT * FROM thiet_bi WHERE tai_khoan = ? AND trang_thai <> 'thu_hoi'", l.id).toArray())
          this.suaBanGhi('thiet_bi', d, { ten: TEN_THIET_BI_DA_XOA, danh_thuc: null, trang_thai: 'thu_hoi' }, nl.ma, 'xoa_tai_khoan');
        const sau = this.suaBanGhi('tai_khoan', truoc, { ho_ten: TEN_DA_XOA, chuc_vu: '', xoa_luc: Date.now() }, nl.ma, 'xoa_tai_khoan');
        this.dongKetNoi(tb, 4401);
        return ok({ ban_ghi: dongRa(sau), thiet_bi_thu_hoi: tb, ma_huy: this.huyMaCho(l.id) });
      }
      case 'cap_ma_kich_hoat': {
        const truoc = this.docDong('tai_khoan', l.id);
        if (truoc === null) throw new LoiLenh('khong_tim_thay');
        this.choPhepQT('cap_ma_kich_hoat', nl, { dich: { id: l.id, vai_tro: truoc['vai_tro'] as VaiTro } });
        if (truoc['trang_thai'] !== 'hoat_dong') throw new LoiLenh('trang_thai_sai');
        // Mỗi tài khoản một mã còn hiệu lực: cấp mới huỷ mã cũ chưa dùng.
        const maHuy = this.huyMaCho(l.id);
        const ma = taoMaKichHoat();
        const bam = bamMa(ma);
        const luc = Date.now();
        this.sql.exec('INSERT INTO ma_kich_hoat (bam, tai_khoan, het_han, tao_luc, tao_boi) VALUES (?, ?, ?, ?, ?)', bam, l.id, luc + HAN_MA_MS, luc, nl.ma);
        // Kiểm toán ghi băm mã (không ghi mã rõ).
        this.ghiNhatKy({ nguoi: nl.ma, thiet_bi: null, hanh_dong: 'cap_ma_kich_hoat', doi_tuong: `tai_khoan:${l.id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: bam });
        return ok({ ma: { ma, bam, het_han: luc + HAN_MA_MS }, ma_huy: maHuy });
      }
      case 'thu_hoi_thiet_bi': {
        const truoc = this.docDong('thiet_bi', l.id);
        if (truoc === null) throw new LoiLenh('khong_tim_thay');
        const chu = this.docDong('tai_khoan', sv(truoc['tai_khoan']));
        if (chu === null) throw new LoiLenh('khong_tim_thay');
        this.choPhepQT('thu_hoi_thiet_bi', nl, { dich: { id: sv(chu['id']), vai_tro: chu['vai_tro'] as VaiTro } });
        if (truoc['trang_thai'] !== 'hoat_dong') throw new LoiLenh('trang_thai_sai');
        const sau = this.suaBanGhi('thiet_bi', truoc, { trang_thai: 'thu_hoi' }, nl.ma, 'thu_hoi_thiet_bi');
        this.dongKetNoi([l.id], 4401);
        return ok({ ban_ghi: dongRa(sau), thiet_bi_thu_hoi: [l.id] });
      }
    }
  }

  // Huỷ mọi mã kích hoạt chưa dùng của tài khoản; trả băm để Worker xoá định tuyến ở D1.
  private huyMaCho(taiKhoan: string): string[] {
    return this.sql
      .exec<{ bam: string }>('UPDATE ma_kich_hoat SET huy_luc = ? WHERE tai_khoan = ? AND dung_luc IS NULL AND huy_luc IS NULL RETURNING bam', Date.now(), taiKhoan)
      .toArray()
      .map((r) => r.bam);
  }

  // Màn đơn vị của trang quản trị: cơ cấu, tài khoản (kèm trường chỉ quản trị: thiết bị, trạng thái, lần đăng nhập cuối), mã chờ (chỉ hạn).
  tongQuan(tn: TacNhan): TongQuanDonVi | null {
    if (this.nguoiLam(tn) === null) return null;
    const dv = this.sql.exec<{ id: string; ten: string; cau_hinh_nhac: string; version: number }>('SELECT id, ten, cau_hinh_nhac, version FROM don_vi').toArray()[0];
    if (dv === undefined) return null;
    const luc = Date.now();
    const tep = this.sql.exec<{ so: number; co: number }>('SELECT coalesce(sum(da_xoa = 0), 0) AS so, coalesce(sum(co), 0) + (SELECT coalesce(sum(co), 0) FROM tep_cho) AS co FROM tep WHERE khoa_r2 IS NOT NULL').one();
    return {
      // Cấu hình ĐANG CÓ HIỆU LỰC (trường hỏng đã thay bằng mặc định), để trang quản trị hiện đúng cái máy chủ dùng.
      don_vi: { ...dv, cau_hinh_nhac: JSON.stringify(docCauHinhNhac(dv.cau_hinh_nhac)) },
      ngung_luc: this.metaSo('ngung_luc'),
      tep: { ...tep, tran: CO_MOI_DON_VI },
      bo_phan: this.sql.exec<{ id: string; ten: string; thu_tu: number; da_xoa: number }>('SELECT id, ten, thu_tu, da_xoa FROM bo_phan ORDER BY thu_tu, ten').toArray(),
      tai_khoan: this.sql
        .exec<Dong>('SELECT * FROM tai_khoan ORDER BY ho_ten')
        .toArray()
        .map((t) => ({
          tai_khoan: { ...dongRa(t), phu_trach: mangChuoi(t['phu_trach']) },
          thiet_bi: this.sql
            .exec<Dong>('SELECT id, ten, nen_tang, khoa_phan_cung, trang_thai, tao_luc, dang_nhap_luc FROM thiet_bi WHERE tai_khoan = ? ORDER BY tao_luc', t['id'])
            .toArray()
            .map(dongRa),
          ma_cho: this.sql
            .exec<{ het_han: number }>('SELECT het_han FROM ma_kich_hoat WHERE tai_khoan = ? AND dung_luc IS NULL AND huy_luc IS NULL AND het_han > ?', t['id'], luc)
            .toArray(),
        })),
    };
  }

  // Nhật ký kiểm toán cho trang quản trị (quyen.json xem.nhat_ky: quản trị thấy mọi dòng).
  nhatKyQuanTri(tn: TacNhan, tu: number, gioiHan: number): Dong[] | null {
    const nl = this.nguoiLam(tn);
    if (nl === null || (nl.nguoi !== null && !duocXem('nhat_ky', nl.nguoi, {}))) return null;
    return this.docTho('nhat_ky', tu, gioiHan);
  }

  // Dòng MỚI NHẤT trước, lùi dần bằng `truoc` (0 = từ cuối), lọc theo người làm (rỗng = mọi người): đủ để tra sự cố ở đơn vị chạy lâu.
  nhatKyMoi(tn: TacNhan, truoc: number, nguoi: string, gioiHan: number): Dong[] | null {
    const nl = this.nguoiLam(tn);
    if (nl === null || (nl.nguoi !== null && !duocXem('nhat_ky', nl.nguoi, {}))) return null;
    return this.sql
      .exec<Dong>(
        "SELECT * FROM nhat_ky WHERE (?1 = 0 OR seq < ?1) AND (?2 = '' OR nguoi = ?2) ORDER BY seq DESC LIMIT ?3",
        truoc,
        nguoi,
        Math.min(Math.max(gioiHan, 1), 500),
      )
      .toArray();
  }

  // Số đếm để người vận hành so bản vừa nạp với đơn vị đang chạy trước khi chuyển.
  soLieu(): SoLieu {
    const dem = (cau: string): number => this.sql.exec<{ n: number }>(cau).one().n;
    return {
      van_ban: dem('SELECT count(*) AS n FROM van_ban WHERE xoa_luc IS NULL'),
      tai_khoan: dem('SELECT count(*) AS n FROM tai_khoan'),
      tep: dem('SELECT count(*) AS n FROM tep WHERE da_xoa = 0'),
      nhat_ky_cuoi: this.sql.exec<{ l: number | null }>('SELECT max(luc) AS l FROM nhat_ky').one().l ?? 0,
      chuoi_toan_ven: this.chuoiToanVen(),
    };
  }

  // ---------- kích hoạt thiết bị + phiên ----------

  async kichHoat(bam: string, thietBi: string, khoaCongKhai: string, ten: string, nenTang: 'windows' | 'android', phanCung: boolean | null): Promise<KetQuaKichHoat> {
    // Nhập khoá trước (bất đồng bộ), mọi bước đọc/ghi sau nằm trong MỘT giao dịch đồng bộ.
    const khoa = await nhapKhoaCongKhai(khoaCongKhai);
    const luc = Date.now();
    return this.ctx.storage.transactionSync((): KetQuaKichHoat => {
      if (this.dangNiemPhong()) return { ok: false, loi: 'tam_ngung' };
      if (this.metaSo('ngung_luc') !== null) return { ok: false, loi: 'ma_khong_hop_le' };
      const ma = this.sql
        .exec<Dong>('SELECT * FROM ma_kich_hoat WHERE bam = ? AND dung_luc IS NULL AND huy_luc IS NULL AND het_han > ?', bam, luc)
        .toArray()[0];
      const tk = ma === undefined ? undefined : this.sql.exec<Dong>("SELECT * FROM tai_khoan WHERE id = ? AND trang_thai = 'hoat_dong'", ma['tai_khoan']).toArray()[0];
      const dv = this.sql.exec<{ id: string; ten: string }>('SELECT id, ten FROM don_vi').toArray()[0];
      if (ma === undefined || tk === undefined || dv === undefined) {
        this.ghiNhatKy({ nguoi: 'an_danh', thiet_bi: null, hanh_dong: 'kich_hoat', doi_tuong: 'ma', ket_qua: 'tu_choi:ma_khong_hop_le', bam_truoc: null, bam_sau: null });
        return { ok: false, loi: 'ma_khong_hop_le' };
      }
      const idTk = sv(tk['id']);
      if (khoa === null) {
        // Mã đúng nhưng khoá công khai hỏng: đếm lần sai của mã này, đủ 5 ⇒ huỷ mã (dong-bo.md mục 2 điểm 3).
        const soSai = Number(ma['so_sai']) + 1;
        this.sql.exec('UPDATE ma_kich_hoat SET so_sai = ?, huy_luc = ? WHERE bam = ?', soSai, soSai >= TOI_DA_SAI_MOI_MA ? luc : null, bam);
        this.ghiNhatKy({ nguoi: idTk, thiet_bi: null, hanh_dong: 'kich_hoat', doi_tuong: `tai_khoan:${idTk}`, ket_qua: 'tu_choi:du_lieu_sai', bam_truoc: null, bam_sau: null });
        return { ok: false, loi: 'du_lieu_sai' };
      }
      if (this.thietBiHoatDong(idTk).length >= TOI_DA_THIET_BI) {
        this.ghiNhatKy({ nguoi: idTk, thiet_bi: null, hanh_dong: 'kich_hoat', doi_tuong: `tai_khoan:${idTk}`, ket_qua: 'tu_choi:qua_nhieu_thiet_bi', bam_truoc: null, bam_sau: null });
        return { ok: false, loi: 'qua_nhieu_thiet_bi' };
      }
      this.sql.exec('UPDATE ma_kich_hoat SET dung_luc = ? WHERE bam = ?', luc, bam);
      this.themBanGhi('thiet_bi', thietBi, { tai_khoan: idTk, ten, nen_tang: nenTang, khoa_cong_khai: khoaCongKhai, khoa_phan_cung: phanCung === null ? null : Number(phanCung), trang_thai: 'hoat_dong', tao_luc: luc }, idTk, thietBi, 'kich_hoat');
      return {
        ok: true,
        tai_khoan: { id: idTk, ho_ten: sv(tk['ho_ten']), chuc_vu: sv(tk['chuc_vu']), vai_tro: tk['vai_tro'] as VaiTro, bo_phan: chuoiHoacNull(tk['bo_phan']) },
        don_vi: dv,
      };
    });
  }

  // Huỷ thiết bị vừa kích hoạt khi Worker không ghi được định tuyến D1 (giữ DO và D1 nhất quán).
  // Mã được trả lại (bỏ `dung_luc`) để người dùng thử lại mà không phải xin mã mới (rà độc lập PR #137).
  huyKichHoat(thietBi: string, bam: string): void {
    this.ctx.storage.transactionSync(() => {
      const truoc = this.docDong('thiet_bi', thietBi);
      if (truoc?.['trang_thai'] === 'hoat_dong') this.suaBanGhi('thiet_bi', truoc, { trang_thai: 'thu_hoi' }, 'he_thong', 'huy_kich_hoat');
      this.sql.exec('UPDATE ma_kich_hoat SET dung_luc = NULL WHERE bam = ? AND huy_luc IS NULL', bam);
    });
  }

  // ---------- khôi phục: giữ trạng thái an ninh HIỆN TẠI (rà độc lập PR #137) ----------

  // Trước khi đọc `anNinh`: ngừng nhận ghi và đóng mọi kết nối, để lệnh hạ quyền hay văn bản gửi vào lúc đang chuyển không mất theo DO này. App nối
  // lại, gặp `503` thì chờ, rồi vào DO mới và nhận `410`. `luot`: mã riêng của lượt chuyển. `false` ⇒ lượt khác đang chuyển hoặc đã chuyển xong.
  async niemPhong(luot: string): Promise<boolean> {
    await this.moLaiNeuDuocTro();
    const np = this.docNiemPhong();
    if (np !== null && np.luot !== luot) return false;
    // Đã ngừng sử dụng: chuyển sang kho khôi phục là mất dấu ngừng.
    if (this.metaSo('ngung_luc') !== null) return false;
    this.ghiNiemPhong(luot, false);
    for (const ws of this.ctx.getWebSockets()) dongWs(ws, DONG.thuHoi, 'phien_het_han');
    return true;
  }

  private ghiNiemPhong(luot: string, daChuyen: boolean): void {
    this.sql.exec(
      "INSERT INTO _meta (khoa, gia_tri) VALUES ('niem_phong', ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri",
      `${String(Date.now())},${luot},${daChuyen ? '1' : ''}`,
    );
  }

  // Đơn vị đã sang DO khác: niêm phong không hết hạn. Yêu cầu bắt đầu trước lúc chuyển (gửi tệp lớn) còn giữ địa chỉ DO này.
  daChuyenDi(luot: string): void {
    this.ghiNiemPhong(luot, true);
  }

  boNiemPhong(luot: string): void {
    if (this.docNiemPhong()?.luot === luot) this.sql.exec("DELETE FROM _meta WHERE khoa = 'niem_phong'");
  }

  // Trạng thái tài khoản + thiết bị của DO đang chạy, để DO khôi phục áp lại: bản sao lưu cũ không được mở khoá lại tài khoản đã khoá, nâng
  // lại quyền đã hạ, hay hồi sinh thiết bị đã thu hồi sau mốc sao lưu.
  // `rong`: DO không còn đơn vị nào (mất dữ liệu) ⇒ không biết quyền nào đã bị thu sau mốc sao lưu.
  anNinh(): { rong: boolean; seq: number; tai_khoan: Record<string, SqlStorageValue>[]; thiet_bi_hoat_dong: string[]; thiet_bi_thu_hoi: string[] } {
    return {
      rong: this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM don_vi').one().n === 0,
      seq: this.seqHienTai(),
      tai_khoan: this.sql.exec<Dong>('SELECT id, ho_ten, chuc_vu, bo_phan, vai_tro, phu_trach, trang_thai, xoa_luc FROM tai_khoan').toArray(),
      thiet_bi_hoat_dong: this.sql.exec<{ id: string }>("SELECT id FROM thiet_bi WHERE trang_thai = 'hoat_dong'").toArray().map((r) => r.id),
      thiet_bi_thu_hoi: this.sql.exec<{ id: string }>("SELECT id FROM thiet_bi WHERE trang_thai = 'thu_hoi'").toArray().map((r) => r.id),
    };
  }

  // Lượt chuyển nhận bản khôi phục này TRƯỚC khi đọc quyền ở DO cũ. Lời gọi `apAnNinh` tới muộn của lượt trước mang ảnh quyền cũ ⇒ bị từ chối.
  async nhanLuot(luot: string): Promise<void> {
    this.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('nap_luot', ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri", luot);
    // Kho nạp thử từ trước đang chờ tự xoá: sắp được dùng thật ⇒ thôi (chuyển không thành thì Alarm kế đánh dấu lại từ đầu).
    this.sql.exec("DELETE FROM _meta WHERE khoa = 'thoi_sao_luu'");
    // Gỡ dấu thì `tuBatLich` không còn cứu được khi `batLich` hỏng ⇒ có lịch thường ngay từ đây.
    await this.datLich();
  }

  // Áp trạng thái an ninh của DO cũ vào DO vừa nạp. Tài khoản chỉ có ở DO cũ (tạo sau mốc sao lưu) ⇒ trả về để người vận hành tạo lại.
  // Thiết bị nào DO cũ không ghi là đang hoạt động thì thu hồi: gồm máy đã thu hồi, và máy DO cũ không biết (DO cũ rỗng, mất một phần, hoặc chính
  // nó là bản khôi phục cũ hơn). Không biết ⇒ đóng: việc hạ quyền sau mốc sao lưu có thể đã mất dấu, quản trị xem lại từng người khi cấp mã mới.
  apAnNinh(cu: ReturnType<DonVi['anNinh']>, luot: string): { tai_khoan_thieu: string[]; thu_hoi_het: boolean; so_may_can_ma: number } {
    return this.ctx.storage.transactionSync(() => {
      // Chỉ áp vào bản vừa nạp còn nguyên: lời gọi tới muộn, khi lượt khác đã chuyển đơn vị sang đây, không được đè quyền và việc mới.
      if (this.metaChu('nap_luot') !== luot || this.metaSo('nap_xong') !== this.seqHienTai()) throw new Error('bản khôi phục đã có thay đổi');
      // Thế hệ mới: nâng bộ đếm seq VÀ điểm nén lên trên mọi con trỏ thiết bị đang giữ ⇒ con trỏ cũ nhận `410` và tải lại ảnh chụp. Nếu đếm tiếp
      // từ mốc sao lưu, seq mới đuổi kịp con trỏ cũ rồi thiết bị lặng lẽ bỏ sót thay đổi. Biên phủ thay đổi lọt vào DO cũ ngay trước khi chuyển.
      const moc = Math.max(this.seqHienTai(), cu.seq) + BIEN_THE_HE;
      this.sql.exec("UPDATE bo_dem SET gia_tri = ? WHERE ten IN ('seq', 'diem_nen')", moc);
      // Version cũng nhảy: lệnh soạn trước khôi phục (`base_version` cũ) thiếu dấu vết ⇒ `xung_dot`, không lặng lẽ đè thay đổi mới có cùng số.
      for (const bang of ['van_ban', 'gia_han']) this.sql.exec(`UPDATE ${bang} SET version = version + ?`, BIEN_THE_HE);
      // `bam_truoc` của lần sửa kế khác `bam_sau` lần trước vì version nhảy: để lại một dòng giải thích cho người đối chiếu nhật ký.
      this.ghiNhatKy({ nguoi: 'he_thong:khoi_phuc', thiet_bi: null, hanh_dong: 'khoi_phuc_the_he', doi_tuong: 'don_vi', ket_qua: `nhay:${String(BIEN_THE_HE)}`, bam_truoc: null, bam_sau: null });
      const thieu: string[] = [];
      for (const t of cu.tai_khoan) {
        const truoc = this.docDong('tai_khoan', sv(t['id']));
        if (truoc === null) {
          if ((t['xoa_luc'] ?? null) === null) thieu.push(sv(t['id']));
          continue;
        }
        // Đã xoá là một chiều: DO cũ có thể là bản khôi phục cũ hơn, còn họ tên và trạng thái hoạt động.
        if (truoc['xoa_luc'] !== null) continue;
        const doi = Object.fromEntries(Object.entries(t).filter(([k, v]) => k !== 'id' && truoc[k] !== v));
        if (Object.keys(doi).length > 0) this.suaBanGhi('tai_khoan', truoc, doi, 'he_thong:khoi_phuc', 'khoi_phuc_an_ninh');
      }
      // Bản sao lưu cũ còn tên máy của người đã xoá tài khoản.
      this.sql.exec('UPDATE thiet_bi SET ten = ?, danh_thuc = NULL WHERE tai_khoan IN (SELECT id FROM tai_khoan WHERE xoa_luc IS NOT NULL)', TEN_THIET_BI_DA_XOA);
      const conDung = new Set(cu.thiet_bi_hoat_dong);
      const daThuHoi = new Set(cu.thiet_bi_thu_hoi);
      // Máy cần mã kích hoạt mới: đang hoạt động ở DO cũ mà bản sao lưu không có (kích hoạt sau mốc), hoặc bị thu hồi lúc này mà DO cũ không biết.
      // Máy đã thu hồi từ trước không tính.
      let soMay = cu.thiet_bi_hoat_dong.filter((id) => this.docDong('thiet_bi', id) === null).length;
      for (const truoc of this.sql.exec<Dong>("SELECT * FROM thiet_bi WHERE trang_thai = 'hoat_dong'").toArray()) {
        if (conDung.has(sv(truoc['id']))) continue;
        this.suaBanGhi('thiet_bi', truoc, { trang_thai: 'thu_hoi' }, 'he_thong:khoi_phuc', 'khoi_phuc_an_ninh');
      }
      // Đếm từ nhật ký thay đổi chứ không đếm trong vòng trên: lần chuyển trước hỏng giữa chừng thì máy đã bị thu hồi từ lần đó.
      // Chỉ tính sau lúc nạp (`nap_goc`): bản sao lưu mang theo dòng của những lần khôi phục trước.
      for (const { id } of this.sql.exec<{ id: string }>("SELECT DISTINCT id FROM thay_doi WHERE loai_ban_ghi = 'thiet_bi' AND lenh = 'khoi_phuc_an_ninh' AND seq > ?", this.metaSo('nap_goc') ?? 0)) if (!daThuHoi.has(id)) soMay++;
      // Chuyển hỏng sau bước này thì lần sau vẫn dùng lại được bản đã nạp (áp lại trạng thái an ninh lúc đó).
      this.ghiMeta('nap_xong', this.seqHienTai());
      return { tai_khoan_thieu: thieu, thu_hoi_het: cu.rong, so_may_can_ma: soMay };
    });
  }

  // Kiểm chữ ký thách thức bằng khoá công khai đã đăng ký. Thiết bị thu hồi hoặc tài khoản khoá ⇒ `thu_hoi` (app xoá bản đệm).
  async xacMinhPhien(thietBi: string, duLieu: string, chuKy: string): Promise<KetQuaPhien> {
    const r = this.sql
      .exec<Dong>(
        `SELECT d.khoa_cong_khai, t.id, t.vai_tro FROM thiet_bi d JOIN tai_khoan t ON t.id = d.tai_khoan
         WHERE d.id = ? AND d.trang_thai = 'hoat_dong' AND t.trang_thai = 'hoat_dong'`,
        thietBi,
      )
      .toArray()[0];
    if (r === undefined) return { ok: false, loi: this.vangMat() };
    const khoa = await nhapKhoaCongKhai(r['khoa_cong_khai']);
    const dung = khoa !== null && (await kiemChuKy(khoa, duLieu, chuKy));
    const idTk = sv(r['id']);
    // Kiểm lại sau await (thu hồi có thể xen vào giữa) và ghi trong một giao dịch.
    return this.ctx.storage.transactionSync((): KetQuaPhien => {
      if (this.nguoiCuaThietBi(thietBi) === null) return { ok: false, loi: 'thu_hoi' };
      if (!dung) {
        this.ghiNhatKy({ nguoi: idTk, thiet_bi: thietBi, hanh_dong: 'dang_nhap', doi_tuong: `thiet_bi:${thietBi}`, ket_qua: 'tu_choi:chu_ky_sai', bam_truoc: null, bam_sau: null });
        return { ok: false, loi: 'chu_ky_sai' };
      }
      // Lần đăng nhập cuối: trường chỉ quản trị thấy, không phải dữ liệu đồng bộ ⇒ không tăng version/seq.
      this.sql.exec('UPDATE thiet_bi SET dang_nhap_luc = ? WHERE id = ?', Date.now(), thietBi);
      this.ghiNhatKy({ nguoi: idTk, thiet_bi: thietBi, hanh_dong: 'dang_nhap', doi_tuong: `thiet_bi:${thietBi}`, ket_qua: 'ap', bam_truoc: null, bam_sau: null });
      return { ok: true, tai_khoan: idTk, vai_tro: r['vai_tro'] as VaiTro, seq_hien_tai: this.seqHienTai() };
    });
  }

  // Băm cuối chuỗi kiểm toán để Worker neo ra D1 hằng ngày.
  dauChuoi(): { seq: number; bam_chuoi: string } {
    return this.cuoiChuoi();
  }

  // ---------- khởi tạo đơn vị (trang quản trị; staging thêm dữ liệu giả) ----------

  async khoiTao(k: KhoiTaoThu, doTen: string, nguoi: string): Promise<TrangThai> {
    this.ctx.storage.transactionSync(() => {
      if (this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM don_vi').one().n > 0) throw new Error('đơn vị đã khởi tạo');
      this.ganTen(doTen);
      this.themBanGhi('don_vi', k.don_vi.id, { ten: k.don_vi.ten, cau_hinh_nhac: JSON.stringify(CAU_HINH_NHAC_MAC_DINH) }, nguoi, null, 'khoi_tao');
      k.bo_phan.forEach((b, i) => {
        this.themBanGhi('bo_phan', b.id, { ten: b.ten, thu_tu: i }, nguoi, null, 'khoi_tao');
      });
      for (const t of k.tai_khoan) {
        this.kiemThongTin(t);
        this.themBanGhi(
          'tai_khoan',
          t.id,
          { ho_ten: t.ho_ten, chuc_vu: t.chuc_vu, bo_phan: t.bo_phan, vai_tro: t.vai_tro, phu_trach: JSON.stringify(t.phu_trach), trang_thai: 'hoat_dong' },
          nguoi,
          null,
          'khoi_tao',
        );
      }
    });
    await this.datLich(true);
    return this.trangThai();
  }

  // ---------- trạng thái, đọc thô (staging), sao lưu, khôi phục ----------

  // Kiểm từ neo: seq liền nhau từ neo.seq + 1, mỗi băm nối đúng băm trước.
  private chuoiToanVen(): boolean {
    const neo = this.neo();
    let truoc = neo.bam_chuoi;
    let seqTruoc = neo.seq;
    // Dòng nằm dưới neo: neo đã tiến qua mà dòng còn, hoặc bị chèn.
    if (this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM nhat_ky WHERE seq <= ?', neo.seq).one().n > 0) return false;
    // Từng khối, không giữ con trỏ SQL mở: thoát sớm giữa một con trỏ làm bảng bị khoá với bước dọn của `nhapSaoLuu`.
    for (;;) {
      const khoi = this.sql.exec<Dong>('SELECT * FROM nhat_ky WHERE seq > ? ORDER BY seq LIMIT ?', seqTruoc, KHOI_BAN).toArray();
      if (khoi.length === 0) break;
      for (const d of khoi) {
        if (d['seq'] !== seqTruoc + 1) return false;
        const bam = sha256Hex(`${truoc}\n${JSON.stringify([d['seq'], d['luc'], d['nguoi'], d['thiet_bi'], d['hanh_dong'], d['doi_tuong'], d['ket_qua'], d['bam_truoc'], d['bam_sau']])}`);
        if (bam !== d['bam_chuoi']) return false;
        truoc = bam;
        seqTruoc = d['seq'];
      }
    }
    return true;
  }

  // Xoá dòng nhật ký quá 12 tháng (ADR-0022 mục 2.9), tiến neo tới dòng cuối bị xoá TRONG CÙNG giao dịch. Trigger vẫn chặn xoá dòng trẻ hơn
  // 366 ngày: lệch đồng hồ ⇒ cả giao dịch huỷ, thử lại hôm sau. Trả số dòng đã xoá.
  donNhatKy(luc: number): number {
    const moc = luc - 366 * 24 * 3600 * 1000;
    return this.ctx.storage.transactionSync(() => {
      const cuoi = this.sql.exec<{ seq: number; bam_chuoi: string }>('SELECT seq, bam_chuoi FROM nhat_ky WHERE luc < ? ORDER BY seq DESC LIMIT 1', moc).toArray()[0];
      if (cuoi === undefined) return 0;
      const n = this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM nhat_ky WHERE seq <= ?', cuoi.seq).one().n;
      this.sql.exec('DELETE FROM nhat_ky WHERE seq <= ?', cuoi.seq);
      this.sql.exec('UPDATE neo_kiem_toan SET seq = ?, bam_chuoi = ?, luc = ? WHERE id = 1', cuoi.seq, cuoi.bam_chuoi, luc);
      return n;
    });
  }

  // Mọi dòng của bản sao lưu (trừ đầu và cuối), từng khối theo khoá chính: không giữ cả đơn vị trong bộ nhớ, và mỗi khối là một truy vấn trọn vẹn
  // nên dừng giữa hai khối được (con trỏ SQL không sống qua `await`).
  private *khoiBan(): Generator<string, void> {
    const co = this.bangCo();
    for (const [ten, thuTu] of BANG_SAO_LUU) {
      if (!co.has(ten)) continue;
      const cot = this.sql.exec(`SELECT * FROM ${ten} LIMIT 0`).columnNames;
      yield dongBang(ten, cot);
      const khoa = thuTu.split(', ');
      const viTri = khoa.map((k) => cot.indexOf(k));
      let sau: SqlStorageValue[] = [];
      for (;;) {
        const loc = sau.length === 0 ? '' : `WHERE (${khoa.join(', ')}) > (${khoa.map(() => '?').join(', ')})`;
        // Một dòng văn bản hay lịch sử có thể tới vài chục KB ⇒ khối dừng theo cỡ chữ, không chỉ theo số dòng.
        const khoi: string[] = [];
        let coChu = 0;
        let cuoi: SqlStorageValue[] | undefined;
        for (const d of this.sql.exec(`SELECT * FROM ${ten} ${loc} ORDER BY ${thuTu} LIMIT ${String(KHOI_BAN)}`, ...sau).raw()) {
          const chu = dongO(d);
          khoi.push(chu);
          coChu += chu.length;
          cuoi = d;
          if (coChu >= KHOI_BAN_KY_TU) break;
        }
        if (cuoi === undefined) break;
        yield khoi.join('');
        if (khoi.length < KHOI_BAN && coChu < KHOI_BAN_KY_TU) break;
        sau = viTri.map((v) => cuoi[v] ?? null);
      }
    }
  }

  // Bảng của lược đồ đang chạy: khác danh sách sao lưu khi đang nạp bản của lược đồ cũ (`nhapSaoLuu`).
  private bangCo(): Set<string> {
    return new Set(this.sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => r.name));
  }

  private bamDuLieu(luocDo: number): string {
    const b = new BamBan(luocDo);
    for (const k of this.khoiBan()) b.them(k);
    return b.xong();
  }

  // Bản rõ của bản sao lưu theo luồng, còn chưa nén. `xong` chạy khi khối cuối đã ra, nhận băm của nội dung.
  luongBan(dv: string, xong: (bam: string) => void): ReadableStream<Uint8Array> {
    const luocDo = phienBanLuocDo(this.sql);
    const dau: DauBan = { v: 2, dinh_dang: 'tsutmylink-don-vi', don_vi: dv, luc: Date.now(), luoc_do: luocDo, seq: this.seqHienTai() };
    const bam = new BamBan(luocDo);
    const khoi = this.khoiBan();
    const ma = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      start: (c) => {
        c.enqueue(ma.encode(dongDau(dau)));
      },
      pull: (c) => {
        const k = khoi.next();
        if (k.done !== true) {
          bam.them(k.value);
          c.enqueue(ma.encode(k.value));
          return;
        }
        const h = bam.xong();
        xong(h);
        c.enqueue(ma.encode(dongHet(h)));
        c.close();
      },
    });
  }

  // Xuất ⇒ gzip ⇒ age ⇒ R2 nhiều phần. Giữa hai khối, lệnh khác có thể xen vào ⇒ băm lại dữ liệu sau khi xuất, lệch thì bỏ lượt tải và làm lại.
  private async ghiBan(khoa: string, dv: string): Promise<{ seq: number; bam: string }> {
    for (let lan = 1; lan <= LAN_SAO_LUU; lan++) {
      const luocDo = phienBanLuocDo(this.sql);
      const seq = this.seqHienTai();
      let bam = '';
      const ma = await maHoaLuong(
        this.env.SAO_LUU_NGUOI_NHAN,
        nenGzip(
          this.luongBan(dv, (h) => {
            bam = h;
          }),
        ),
      );
      const meta = { seq: String(seq), luoc_do: String(luocDo) };
      if (await taiNhieuPhan(this.env.SAO_LUU, khoa, meta, ma, () => this.bamDuLieu(luocDo) === bam)) return { seq, bam };
    }
    throw new Error('dữ liệu đổi liên tục trong lúc sao lưu');
  }

  trangThai(): TrangThai {
    const luocDo = phienBanLuocDo(this.sql);
    return {
      luoc_do: luocDo,
      seq: this.seqHienTai(),
      so_thay_doi: this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM thay_doi').one().n,
      so_nhat_ky: this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM nhat_ky').one().n,
      chuoi_toan_ven: this.chuoiToanVen(),
      bam_du_lieu: this.bamDuLieu(luocDo),
    };
  }

  docTho(bang: 'thay_doi' | 'nhat_ky', tu: number, gioiHan: number): Dong[] {
    const t = bang === 'thay_doi' ? 'thay_doi' : 'nhat_ky';
    return this.sql.exec<Dong>(`SELECT * FROM ${t} WHERE seq > ? ORDER BY seq LIMIT ?`, tu, Math.min(Math.max(gioiHan, 1), 500)).toArray();
  }

  // Mảng 0 hoặc 1 phần tử (RPC giữ kiểu rõ hơn `| null`).
  docVanBanTho(id: string): BanGhiRa[] {
    const d = this.docVanBan(id);
    return d === null ? [] : [this.vanBanDu(d)];
  }

  // Nạp bản sao lưu (đã giải mã age, còn nén gzip) vào DO RỖNG - không bao giờ ghi đè dữ liệu đang có. Đọc theo luồng nên không gói được trong
  // một giao dịch: DO đích là tên mới, chưa được định tuyến; nội dung sai ⇒ xoá phần đã nạp, trở về DO rỗng;
  // lỗi đường truyền, hạ tầng ⇒ giữ để nạp tiếp, Alarm dọn nếu bỏ quên.
  // Hết phần ghi của ngày ⇒ dừng, giữ phần đã nạp và trả `NapDo`; gọi lại với ĐÚNG bản đó (cùng băm) thì đọc lại từ đầu, bỏ qua phần đã có, nạp tiếp.
  async nhapSaoLuu(luong: ReadableStream<Uint8Array>, bamKhai: string, donVi: string, doTen: string): Promise<TrangThai | NapDo> {
    if (this.dangNap) throw new Error('NAP: đang nạp bản này, chờ lượt kia xong');
    const cungBan = this.metaChu('nap_bam') === bamKhai && this.tenDo() === doTen;
    const daXong = this.metaSo('nap_xong');
    if (cungBan && daXong === this.seqHienTai()) {
      await this.kiemTep(luong, bamKhai, donVi);
      // Trong lúc đọc tệp, lượt khác có thể đã áp quyền hoặc chuyển đơn vị sang chính nơi này ⇒ số liệu không còn là của bản sao lưu.
      if (this.metaSo('nap_xong') !== daXong || this.seqHienTai() !== daXong) throw new Error('NAP: bản này vừa được dùng ở lượt khác, gửi lại');
      return this.trangThai();
    }
    const tiep = this.metaSo('nap_han') !== null && this.metaChu('nap_bam') === bamKhai;
    // Đang dở bản khác: kiểm trước, vì bộ đếm seq có thể chưa được nạp.
    if (!tiep && (this.metaSo('nap_vi_tri') !== null || this.seqHienTai() !== 0 || this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM don_vi').one().n > 0)) throw new Error('NAP: DO đích không rỗng');
    this.dangNap = true;
    try {
      this.ghiMeta('nap_han', Date.now() + HAN_NAP_MS);
      await this.ctx.storage.setAlarm(Date.now() + HAN_NAP_MS);
      const dau = await this.napDong(luong, bamKhai, donVi, tiep);
      if (dau === null) return { dang_do: true, da_nap: this.metaSo('nap_vi_tri') ?? 0, tiep_luc: (Math.floor(Date.now() / NGAY_MS) + 1) * NGAY_MS };
      this.ctx.storage.transactionSync(() => {
        this.chotNap(dau, bamKhai, doTen);
        this.sql.exec(`DELETE FROM _meta WHERE khoa IN (${META_NAP})`);
        this.ghiMeta('nap_xong', this.seqHienTai());
        this.ghiMeta('nap_goc', this.seqHienTai());
      });
    } catch (e) {
      if (loiTam(e)) throw e;
      // Dọn hỏng (vd. hết hạn mức ghi) ⇒ vẫn trả lỗi GỐC; Alarm đã đặt sẽ dọn lại.
      try {
        await this.boNapDo();
      } catch (d) {
        console.error(JSON.stringify({ su_kien: 'don_nap_loi', don_vi: donVi, loi: d instanceof Error ? d.name : 'khac' }));
      }
      throw e;
    } finally {
      this.dangNap = false;
    }
    await this.datLich(true);
    return this.trangThai();
  }

  // Xoá mọi thứ một lần nạp dở để lại, trở về DO rỗng không còn lịch. Chỉ làm khi có `nap_han` (đặt lúc bắt đầu nạp vào DO rỗng, gỡ lúc chốt).
  private async boNapDo(): Promise<void> {
    if (this.metaSo('nap_han') === null) return;
    this.ctx.storage.transactionSync(() => {
      dungLaiLuocDo(this.sql, LUOC_DO.length);
      this.sql.exec(`DELETE FROM _meta WHERE khoa IN (${META_NAP}, 'nap_bam', 'sao_luu_ke', 'nhac_ke')`);
    });
    await this.ctx.storage.deleteAlarm();
  }

  // Bản này đã nạp xong từ trước: không ghi lại, nhưng tệp gửi lên vẫn phải đúng là bản đó (tệp bị sửa, cụt ⇒ từ chối như lần nạp đầu).
  private async kiemTep(luong: ReadableStream<Uint8Array>, bamKhai: string, donVi: string): Promise<void> {
    let bam: BamBan | null = null;
    let het = false;
    for await (const d of docBan(luong)) {
      if (het) throw new Error('NAP: còn dữ liệu sau dòng kết thúc');
      if (d.loai === 'dau') {
        if (bam !== null) throw new Error('NAP: bản sao lưu sai định dạng');
        if (d.dau.don_vi !== donVi) throw new Error('NAP: bản sao lưu không thuộc đơn vị này');
        bam = new BamBan(d.dau.luoc_do);
      } else if (bam === null) throw new Error('NAP: bản sao lưu sai định dạng');
      else if (d.loai === 'bang') bam.them(dongBang(d.ten, d.cot));
      else if (d.loai === 'dong') bam.them(dongO(d.o));
      else {
        if (bam.xong() !== d.bam || d.bam !== bamKhai) throw new Error('NAP: băm bản sao lưu không khớp nội dung');
        het = true;
      }
    }
    if (!het) throw new Error('NAP: bản sao lưu bị cụt');
  }

  // Trả null khi dừng giữa chừng vì hết phần ghi của ngày.
  private async napDong(luong: ReadableStream<Uint8Array>, bamKhai: string, donVi: string, tiep: boolean): Promise<DauBan | null> {
    const ngay = Math.floor(Date.now() / NGAY_MS);
    // Số dòng dữ liệu đã nằm trong DO từ lượt trước, số dòng đã đọc ở lượt này, số dòng ghi hôm nay.
    const daCo = tiep ? (this.metaSo('nap_vi_tri') ?? 0) : 0;
    let daDoc = 0;
    let daGhi = this.metaSo('nap_ngay') === ngay ? (this.metaSo('nap_ghi') ?? 0) : 0;
    let dau: DauBan | null = null;
    let bam = new BamBan(0);
    let het = false;
    let conLai: string[] = [];
    let ten = '';
    let cot: string[] = [];
    let cho: O[][] = [];
    let kyTu = 0;
    const xa = (): void => {
      if (cho.length === 0) return;
      const cau = `INSERT INTO ${ten} (${cot.join(', ')}) VALUES (${cot.map(() => '?').join(', ')})`;
      const lo = cho;
      cho = [];
      kyTu = 0;
      const moi = lo.slice(Math.max(0, daCo - daDoc));
      daDoc += lo.length;
      if (moi.length > 0) {
        this.ctx.storage.transactionSync(() => {
          let n = daGhi;
          for (const o of moi) n += this.sql.exec(cau, ...o).rowsWritten;
          // Vị trí ghi CÙNG giao dịch với dữ liệu: DO khởi động lại giữa chừng thì nạp tiếp không thiếu, không trùng.
          this.ghiMeta('nap_vi_tri', daDoc);
          this.ghiMeta('nap_ngay', ngay);
          this.ghiMeta('nap_ghi', n);
          daGhi = n;
        });
      }
      bam.them(lo.map(dongO).join(''));
    };
    const hetPhan = (): boolean => daDoc >= daCo && daGhi >= this.tranNapNgay;
    for await (const d of docBan(luong)) {
      if (het) throw new Error('NAP: còn dữ liệu sau dòng kết thúc');
      if (dau === null) {
        if (d.loai !== 'dau') throw new Error('NAP: bản sao lưu sai định dạng');
        dau = d.dau;
        const ld = dau.luoc_do;
        if (dau.don_vi !== donVi) throw new Error('NAP: bản sao lưu không thuộc đơn vị này');
        if (!Number.isInteger(ld) || ld < 1 || ld > LUOC_DO.length) throw new Error(`NAP: bản sao lưu lược đồ ${String(ld)}, máy chủ lược đồ ${String(LUOC_DO.length)}`);
        this.ctx.storage.transactionSync(() => {
          if (tiep) {
            const co = this.bangCo();
            conLai = BANG_SAO_LUU.map(([t]) => t).filter((t) => co.has(t));
            return;
          }
          this.sql.exec("INSERT INTO _meta (khoa, gia_tri) VALUES ('nap_bam', ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = excluded.gia_tri", bamKhai);
          // Bản sao lưu lược đồ cũ: nạp vào đúng lược đồ đó rồi mới nâng (`chotNap`).
          if (ld < LUOC_DO.length) dungLaiLuocDo(this.sql, ld);
          const co = this.bangCo();
          conLai = BANG_SAO_LUU.map(([t]) => t).filter((t) => co.has(t));
          // Dòng do lược đồ gieo sẵn (bộ đếm, neo) được thay bằng dòng của bản sao lưu.
          for (const t of ['bo_dem', 'neo_kiem_toan']) if (co.has(t)) this.sql.exec(`DELETE FROM ${t}`);
        });
        bam = new BamBan(ld);
      } else if (d.loai === 'bang') {
        xa();
        if (d.ten !== conLai.shift()) throw new Error(`NAP: bảng ${d.ten.slice(0, 40)} thừa hoặc sai thứ tự`);
        // Từ đây `ten` và `cot` là tên bảng, tên cột có thật trong lược đồ ⇒ ghép vào câu SQL được.
        const cotDich = this.sql.exec(`SELECT * FROM ${d.ten} LIMIT 0`).columnNames;
        if (JSON.stringify(cotDich) !== JSON.stringify(d.cot)) throw new Error(`NAP: cột bảng ${d.ten} lệch`);
        ten = d.ten;
        cot = d.cot;
        bam.them(dongBang(ten, cot));
      } else if (d.loai === 'dong') {
        if (ten === '' || d.o.length !== cot.length) throw new Error(`NAP: dòng bảng ${ten} sai số cột`);
        cho.push(d.o);
        for (const x of d.o) if (typeof x === 'string') kyTu += x.length;
        if (cho.length >= KHOI_BAN || kyTu >= KHOI_NAP_KY_TU) {
          if (hetPhan()) return null;
          xa();
        }
      } else if (d.loai === 'het') {
        xa();
        if (conLai.length > 0) throw new Error(`NAP: thiếu bảng ${conLai[0] ?? ''}`);
        if (bam.xong() !== d.bam || d.bam !== bamKhai) throw new Error('NAP: băm bản sao lưu không khớp nội dung');
        het = true;
      } else {
        throw new Error('NAP: bản sao lưu sai định dạng');
      }
    }
    if (dau === null || !het) throw new Error('NAP: bản sao lưu bị cụt');
    return dau;
  }

  // Bước cuối của lần nạp, trong MỘT giao dịch: dữ liệu trong DO đúng băm, nâng lược đồ, kiểm nhất quán.
  private chotNap(b: DauBan, bam: string, doTen: string): void {
    if (this.bamDuLieu(b.luoc_do) !== bam) throw new Error('NAP: dữ liệu sau khi nạp lệch băm');
    apLuocDo(this.sql);
    // Băm chỉ chống hỏng ngẫu nhiên (ai sửa bản rõ cũng tính lại được); nguồn gốc kiểm ở Worker (băm phải khớp một lượt sao lưu ĐẠT trong D1).
    // Ở đây kiểm nhất quán nội tại để bản nạp không làm hỏng DO: đúng một đơn vị đúng mã, bộ đếm seq khớp, chuỗi kiểm toán toàn vẹn.
    const dvs = this.sql.exec<{ id: string }>('SELECT id FROM don_vi').toArray();
    if (dvs.length !== 1 || dvs[0]?.id !== b.don_vi) throw new Error('NAP: bảng don_vi phải có đúng một dòng của đơn vị này');
    const seqDem = this.sql.exec<{ gia_tri: number }>("SELECT gia_tri FROM bo_dem WHERE ten = 'seq'").toArray()[0]?.gia_tri;
    const seqMax = this.sql.exec<{ m: number | null }>('SELECT max(seq) AS m FROM thay_doi').one().m ?? 0;
    const nen = this.sql.exec<{ gia_tri: number }>("SELECT gia_tri FROM bo_dem WHERE ten = 'diem_nen'").toArray()[0]?.gia_tri;
    // Đơn vị từng khôi phục mà chưa có thay đổi mới: bộ đếm đứng ở điểm nén, trên dòng cuối của nhật ký (`apAnNinh`).
    if (seqDem !== b.seq || seqDem !== Math.max(seqMax, nen ?? 0)) throw new Error('NAP: bộ đếm seq lệch nhật ký thay đổi');
    if (this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM bo_dem').one().n !== 2 || nen === undefined || nen < 0 || nen > seqDem)
      throw new Error('NAP: điểm nén lệch bộ đếm seq');
    if (!this.chuoiToanVen()) throw new Error('NAP: chuỗi băm kiểm toán không toàn vẹn');
    this.ganTen(doTen);
  }
}

// Kiểm khuôn yêu cầu khởi tạo thử (Worker gọi trước khi chuyển vào DO).
export function kiemKhoiTaoThu(x: Record<string, unknown>): KhoiTaoThu {
  const sai = (m: string): never => {
    throw new LoiTruong('du_lieu_sai', m);
  };
  const dv = x['don_vi'] as Record<string, unknown> | undefined;
  const tenDv = chuoi(dv?.['ten'], 200);
  if (!laUuidV7(dv?.['id']) || tenDv === null || !tenDv.startsWith('THỬ ')) return sai('don_vi (ten phải bắt đầu bằng "THỬ ")');
  const mang = (k: string): Record<string, unknown>[] => {
    const a = x[k];
    if (!Array.isArray(a) || a.length > 200 || !a.every((e) => typeof e === 'object' && e !== null)) return sai(k);
    return a as Record<string, unknown>[];
  };
  const boPhan = mang('bo_phan').map((b) => {
    const ten = chuoi(b['ten'], 200);
    if (!laUuidV7(b['id']) || ten === null || ten === '') return sai('bo_phan');
    return { id: b['id'], ten };
  });
  const idBp = new Set(boPhan.map((b) => b.id));
  const taiKhoan = mang('tai_khoan').map((t) => {
    const hoTen = chuoi(t['ho_ten'], 200);
    const chucVu = chuoi(t['chuc_vu'] ?? '', 200);
    const bp = t['bo_phan'] ?? null;
    const pt = t['phu_trach'] ?? [];
    if (!laUuidV7(t['id']) || hoTen === null || hoTen === '' || chucVu === null) return sai('tai_khoan');
    if (!(VAI_TRO as readonly unknown[]).includes(t['vai_tro'])) return sai('tai_khoan.vai_tro');
    if (bp !== null && (typeof bp !== 'string' || !idBp.has(bp))) return sai('tai_khoan.bo_phan');
    if (!Array.isArray(pt) || !pt.every((p) => typeof p === 'string' && idBp.has(p))) return sai('tai_khoan.phu_trach');
    return { id: t['id'], ho_ten: hoTen, chuc_vu: chucVu, bo_phan: bp, vai_tro: t['vai_tro'] as VaiTro, phu_trach: pt as string[] };
  });
  const idDv = dv['id'];
  const tatCa = [idDv, ...boPhan.map((b) => b.id), ...taiKhoan.map((t) => t.id)];
  if (new Set(tatCa).size !== tatCa.length) sai('id trùng');
  return { don_vi: { id: idDv, ten: tenDv }, bo_phan: boPhan, tai_khoan: taiKhoan };
}
