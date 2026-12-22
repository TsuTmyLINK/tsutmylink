// Durable Object của MỘT đơn vị (ADR-0022 mục 2.2): người ghi duy nhất, lưu trữ SQLite, mọi lệnh áp tuần tự. Gọi qua RPC từ Worker; Worker
// đã kiểm khuôn lô lệnh và giới hạn tần suất, DO kiểm danh tính thiết bị, quyền, ràng buộc nghiệp vụ, xung đột, idempotency, kiểm toán.
import { DurableObject } from 'cloudflare:workers';
import { chuoi, laUuidV7, sha256Hex } from './chuan-hoa';
import type { Env } from './env';
import type { Lenh } from './lenh';
import { BANG_SAO_LUU, LUOC_DO, apLuocDo, phienBanLuocDo } from './luoc-do';
import type { MaLoi } from './phan-hoi';
import { type KetQuaSaoLuu, lanSaoLuuKe, maHoa, ngayVietNam } from './sao-luu';
import {
  type BanGhi,
  type Nguoi,
  type VaiTro,
  type VanBanQuyen,
  VAI_TRO,
  chieuVanBan,
  duocLam,
  duocXem,
  hanhDong,
  truongTaoVanBan,
} from './quyen';
import { type GiaTri, LoiTruong, TRUONG_SO, kiemTruongSo } from './van-ban';
import { HAN_MA_MS, TOI_DA_SAI_MOI_MA, TOI_DA_THIET_BI, kiemChuKy, nhapKhoaCongKhai, taoMaKichHoat, bamMa } from './khoa-thiet-bi';
import { type LenhQuanTri, type TacNhan } from './quan-tri-kieu';

// Bản ghi như trả cho app (giá trị cột, mảng đã giải JSON). Kiểu cụ thể để RPC giữ được kiểu.
export type BanGhiRa = BanGhi;

export interface KetQuaLenh {
  khoa: string;
  ket_qua: 'ap' | 'trung' | 'tu_choi';
  ma_loi?: MaLoi;
  seq?: number;
  ban_ghi?: BanGhiRa;
}

export type TraLo = { ok: true; ket_qua: KetQuaLenh[] } | { ok: false; loi: 'thu_hoi' };

export interface TrangThai {
  luoc_do: number;
  seq: number;
  so_thay_doi: number;
  so_nhat_ky: number;
  chuoi_toan_ven: boolean;
  bam_du_lieu: string;
}

export interface BanSaoLuu {
  v: 1;
  dinh_dang: 'tsutmylink-don-vi';
  don_vi: string | null;
  luc: number;
  luoc_do: number;
  seq: number;
  bang: Record<string, { cot: string[]; dong: SqlStorageValue[][] }>;
  bam: string;
}

export interface KhoiTaoThu {
  don_vi: { id: string; ten: string };
  bo_phan: { id: string; ten: string }[];
  tai_khoan: { id: string; ho_ten: string; chuc_vu: string; bo_phan: string | null; vai_tro: VaiTro; phu_trach: string[] }[];
}

export type KetQuaKichHoat =
  | { ok: true; tai_khoan: { id: string; ho_ten: string; chuc_vu: string; vai_tro: VaiTro; bo_phan: string | null }; don_vi: { id: string; ten: string } }
  | { ok: false; loi: 'ma_khong_hop_le' | 'du_lieu_sai' | 'qua_nhieu_thiet_bi' };

export type KetQuaPhien = { ok: true; tai_khoan: string; vai_tro: VaiTro; seq_hien_tai: number } | { ok: false; loi: 'thu_hoi' | 'chu_ky_sai' };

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
  don_vi: { id: string; ten: string; cau_hinh_nhac: string };
  bo_phan: { id: string; ten: string; thu_tu: number; da_xoa: number }[];
  tai_khoan: { tai_khoan: BanGhi; thiet_bi: BanGhi[]; ma_cho: { het_han: number }[] }[];
}

export const CAU_HINH_NHAC_MAC_DINH = {
  truoc_ngay: [3, 1],
  gio: '07:30',
  qua_han: 'moi_ngay_lam_viec',
  ngay_nghi: [6, 7],
  tong_hop_lanh_dao: true,
};

const GIU_LENH_MS = 7 * 24 * 3600 * 1000;
const COT_MANG_VB = ['bo_phan_phoi_hop', 'nguoi_phoi_hop', 'chia_se'] as const;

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
  return o;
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

export class DonVi extends DurableObject<Env> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    void ctx.blockConcurrencyWhile(async () => {
      ctx.storage.transactionSync(() => apLuocDo(this.sql));
      // DO đã bị bỏ (khôi phục sang DO khác, diễn tập) đánh dấu `thoi_sao_luu` ⇒ đánh thức lạnh không đặt lịch lại.
      if (this.idDonVi() !== null && this.tenDo() !== null && !this.daThoiSaoLuu()) await this.datLichSaoLuu();
    });
  }

  private idDonVi(): string | null {
    return this.sql.exec<{ id: string }>('SELECT id FROM don_vi').toArray()[0]?.id ?? null;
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

  private async datLichSaoLuu(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(lanSaoLuuKe(Date.now()));
  }

  // ---------- sao lưu hằng ngày (Alarm) ----------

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
      const ban = this.xuatSaoLuu();
      const bi = await maHoa(this.env.SAO_LUU_NGUOI_NHAN, JSON.stringify(ban));
      const khoa = `${dv}/${ngay}/${String(luc)}.json.age`;
      await this.env.SAO_LUU.put(khoa, bi, { customMetadata: { seq: String(ban.seq), bam: ban.bam, luoc_do: String(ban.luoc_do) } });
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

  // Đặt lịch kế trong `finally`: lỗi bất ngờ không làm đơn vị mất sao lưu vĩnh viễn. DO bị bỏ ⇒ xoá hẳn Alarm (kể cả Alarm constructor vừa đặt).
  override async alarm(): Promise<void> {
    let boQua = false;
    try {
      if (!this.daThoiSaoLuu()) await this.baoTri(Date.now());
      boQua = (await this.saoLuu(Date.now())).ket_qua === 'bo_qua';
    } finally {
      if (boQua) await this.ctx.storage.deleteAlarm();
      else await this.ctx.storage.setAlarm(lanSaoLuuKe(Date.now()));
    }
  }

  // Bảo trì hằng ngày, TRƯỚC sao lưu: xoá nhật ký > 12 tháng (tiến neo), neo băm cuối chuỗi ra D1, dọn mã kích hoạt + idempotency hết hạn.
  // Lỗi ở đây không chặn sao lưu.
  async baoTri(luc: number): Promise<void> {
    const dv = this.idDonVi();
    if (dv === null) return;
    try {
      this.donNhatKy(luc);
      this.sql.exec('DELETE FROM ma_kich_hoat WHERE het_han < ?', luc - 30 * 24 * 3600 * 1000);
      this.sql.exec('DELETE FROM lenh_da_ap WHERE luc < ?', luc - GIU_LENH_MS);
      const c = this.cuoiChuoi();
      await this.env.DB.prepare('INSERT OR REPLACE INTO neo_kiem_toan (don_vi, ngay, seq, bam_chuoi, luc) VALUES (?, ?, ?, ?, ?)')
        .bind(dv, ngayVietNam(luc), c.seq, c.bam_chuoi, luc)
        .run();
    } catch (e) {
      console.error(JSON.stringify({ su_kien: 'bao_tri_loi', don_vi: dv, loi: e instanceof Error ? e.name : 'khac' }));
    }
  }

  // ---------- tiện ích ghi ----------

  private seqKe(): number {
    const r = this.sql.exec<{ gia_tri: number }>("UPDATE bo_dem SET gia_tri = gia_tri + 1 WHERE ten = 'seq' RETURNING gia_tri").one();
    return r.gia_tri;
  }

  private seqHienTai(): number {
    return this.sql.exec<{ gia_tri: number }>("SELECT gia_tri FROM bo_dem WHERE ten = 'seq'").one().gia_tri;
  }

  private ghiThayDoi(loai: string, id: string, version: number, seq: number, nguoi: string, lenh: string, truong: readonly string[]): void {
    this.sql.exec(
      'INSERT INTO thay_doi (seq, loai_ban_ghi, id, version, luc, nguoi, lenh, truong) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      seq,
      loai,
      id,
      version,
      Date.now(),
      nguoi,
      lenh,
      JSON.stringify(truong),
    );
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
    if (nguoi === null) return { ok: false, loi: 'thu_hoi' };
    this.sql.exec('DELETE FROM lenh_da_ap WHERE luc < ?', Date.now() - GIU_LENH_MS);
    const taoLoi = new Set<string>();
    return { ok: true, ket_qua: lo.map((l) => this.motLenh(thietBi, nguoi, l, taoLoi)) };
  }

  private motLenh(thietBi: string, nguoi: Nguoi, l: Lenh, taoLoi: Set<string>): KetQuaLenh {
    const cu = this.sql.exec<{ ket_qua: string }>('SELECT ket_qua FROM lenh_da_ap WHERE thiet_bi = ? AND khoa = ?', thietBi, l.khoa).toArray()[0];
    if (cu !== undefined) return this.traTrung(nguoi, JSON.parse(cu.ket_qua) as LenhDaNho & { ban_ghi?: BanGhi });
    try {
      if (l.id !== undefined && taoLoi.has(l.id)) throw new LoiLenh('phu_thuoc_loi');
      return this.ctx.storage.transactionSync(() => {
        const kq = this.xuLy(thietBi, nguoi, l);
        const nho: LenhDaNho = { khoa: kq.khoa, kieu: 'van_ban' };
        if (kq.seq !== undefined) nho.seq = kq.seq;
        if (l.id !== undefined) nho.id = l.id;
        this.sql.exec('INSERT INTO lenh_da_ap (thiet_bi, khoa, ket_qua, luc) VALUES (?, ?, ?, ?)', thietBi, l.khoa, JSON.stringify(nho), Date.now());
        return kq;
      });
    } catch (e) {
      const ma: MaLoi | null = e instanceof LoiLenh || e instanceof LoiTruong ? e.ma : null;
      if (ma === null) throw e;
      if (l.loai.startsWith('tao_') && l.id !== undefined) taoLoi.add(l.id);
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
      const ra = d === null ? null : chieuVanBan(nguoi, vanBanRa(d), vanBanQuyen(d));
      if (ra !== null) kq.ban_ghi = ra;
    }
    return kq;
  }

  // Bản ghi trả kèm kết quả `ap`/`xung_dot`: qua cùng hàm chiếu với `trung` (và TT3: thay-doi, ws).
  private chieu(nguoi: Nguoi, d: Dong): BanGhi | undefined {
    return chieuVanBan(nguoi, vanBanRa(d), vanBanQuyen(d)) ?? undefined;
  }

  private xuLy(thietBi: string, nguoi: Nguoi, l: Lenh): KetQuaLenh {
    const h = hanhDong(l.loai);
    // Hành động không có trong quyen.json, hành động chỉ làm ở trang quản trị, hoặc chưa có ở phiên bản máy chủ này ⇒ `lenh_la`.
    if (h === undefined || h.kenh !== undefined) throw new LoiLenh('lenh_la');
    switch (l.loai) {
      case 'tao_van_ban':
        return this.taoVanBan(thietBi, nguoi, l);
      case 'sua_thong_tin_so':
        return this.suaThongTinSo(thietBi, nguoi, l, h.truong ?? []);
      default:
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
    if (this.docVanBan(l.id) !== null) throw new LoiLenh('du_lieu_sai');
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
    this.ghiThayDoi('van_ban', l.id, 1, seq, nguoi.id, l.loai, cot);
    const sau = this.docVanBan(l.id);
    if (sau === null) throw new Error('van_ban vừa tạo không đọc lại được');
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

  private suaThongTinSo(thietBi: string, nguoi: Nguoi, l: Lenh, truongDuocSua: readonly string[]): KetQuaLenh {
    if (l.id === undefined || l.base_version === undefined) throw new LoiLenh('du_lieu_sai');
    const { gt, mat } = kiemTruongSo(l.du_lieu, truongDuocSua);
    const cot = Object.keys(gt);
    if (cot.length === 0) throw new LoiLenh('du_lieu_sai');
    const truoc = this.docVanBan(l.id);
    // Không tồn tại, trong thùng rác, hay không được thấy: cùng một câu trả lời (không lộ tồn tại).
    if (truoc === null || chieuVanBan(nguoi, vanBanRa(truoc), vanBanQuyen(truoc)) === null) throw new LoiLenh('khong_tim_thay');
    if (!duocLam(l.loai, nguoi, { van_ban: vanBanQuyen(truoc) })) throw new LoiLenh('khong_du_quyen');
    if (mat) throw new LoiLenh('nghi_van_ban_mat');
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
    this.ghiThayDoi('van_ban', l.id, version + 1, seq, nguoi.id, l.loai, doi);
    const sau = this.docVanBan(l.id);
    if (sau === null) throw new Error('van_ban vừa sửa không đọc lại được');
    this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap', bam_truoc: sha256Hex(JSON.stringify(truoc)), bam_sau: sha256Hex(JSON.stringify(sau)) });
    return this.ketQuaAp(l.khoa, seq, nguoi, sau);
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
  private suaBanGhi(loai: string, truoc: Dong, doi: Record<string, SqlStorageValue>, nguoi: string, lenh: string): Dong {
    const id = sv(truoc['id']);
    const cot = Object.keys(doi).filter((c) => truoc[c] !== doi[c]);
    const bamTruoc = sha256Hex(JSON.stringify(truoc));
    if (cot.length === 0) {
      this.ghiNhatKy({ nguoi, thiet_bi: null, hanh_dong: lenh, doi_tuong: `${loai}:${id}`, ket_qua: 'ap_khong_doi', bam_truoc: bamTruoc, bam_sau: bamTruoc });
      return truoc;
    }
    const seq = this.seqKe();
    const version = Number(truoc['version']) + 1;
    this.sql.exec(`UPDATE ${loai} SET ${cot.map((c) => `${c} = ?`).join(', ')}, version = ?, seq = ? WHERE id = ?`, ...cot.map((c) => doi[c] ?? null), version, seq, id);
    this.ghiThayDoi(loai, id, version, seq, nguoi, lenh, cot);
    const sau = this.sql.exec<Dong>(`SELECT * FROM ${loai} WHERE id = ?`, id).one();
    this.ghiNhatKy({ nguoi, thiet_bi: null, hanh_dong: lenh, doi_tuong: `${loai}:${id}`, ket_qua: 'ap', bam_truoc: bamTruoc, bam_sau: sha256Hex(JSON.stringify(sau)) });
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

  quanTri(tn: TacNhan, l: LenhQuanTri): KetQuaQuanTri {
    const nl = this.nguoiLam(tn);
    if (nl === null) return { ok: false, ma_loi: 'khong_du_quyen' };
    if (this.idDonVi() === null) return { ok: false, ma_loi: 'khong_tim_thay' };
    try {
      return this.ctx.storage.transactionSync(() => this.xuLyQuanTri(nl, l));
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
        // Xoá bộ phận còn người (hoạt động hay khoá) hoặc còn lãnh đạo phụ trách ⇒ phải chuyển người trước.
        const conNguoi = this.sql
          .exec('SELECT 1 FROM tai_khoan WHERE bo_phan = ? OR EXISTS (SELECT 1 FROM json_each(phu_trach) WHERE value = ?) LIMIT 1', l.id, l.id)
          .toArray().length;
        if (conNguoi > 0) throw new LoiLenh('trang_thai_sai');
        return ok({ ban_ghi: dongRa(this.suaBanGhi('bo_phan', truoc, { da_xoa: 1 }, nl.ma, 'sua_co_cau')) });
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
        const sau = this.suaBanGhi('tai_khoan', truoc, { trang_thai: l.khoa ? 'khoa' : 'hoat_dong' }, nl.ma, 'khoa_tai_khoan');
        const tb = this.thietBiHoatDong(l.id);
        // Mở khoá ⇒ thiết bị còn hoạt động của tài khoản dùng lại được (D1 bỏ cờ thu hồi). Khoá ⇒ D1 đánh dấu thu hồi các thiết bị nhưng GIỮ
        // phiên: yêu cầu kế trả `401 thu_hoi` + `xoa_ban_dem` (dong-bo.md mục 2.6), giống thu hồi thiết bị (rà độc lập PR #137).
        if (!l.khoa) return ok({ ban_ghi: dongRa(sau), thiet_bi_mo_lai: tb });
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
    const dv = this.sql.exec<{ id: string; ten: string; cau_hinh_nhac: string }>('SELECT id, ten, cau_hinh_nhac FROM don_vi').toArray()[0];
    if (dv === undefined) return null;
    const luc = Date.now();
    return {
      don_vi: dv,
      bo_phan: this.sql.exec<{ id: string; ten: string; thu_tu: number; da_xoa: number }>('SELECT id, ten, thu_tu, da_xoa FROM bo_phan ORDER BY thu_tu, ten').toArray(),
      tai_khoan: this.sql
        .exec<Dong>('SELECT * FROM tai_khoan ORDER BY ho_ten')
        .toArray()
        .map((t) => ({
          tai_khoan: { ...dongRa(t), phu_trach: mangChuoi(t['phu_trach']) },
          thiet_bi: this.sql
            .exec<Dong>('SELECT id, ten, nen_tang, trang_thai, tao_luc, dang_nhap_luc FROM thiet_bi WHERE tai_khoan = ? ORDER BY tao_luc', t['id'])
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

  // ---------- kích hoạt thiết bị + phiên ----------

  async kichHoat(bam: string, thietBi: string, khoaCongKhai: string, ten: string, nenTang: 'windows' | 'android'): Promise<KetQuaKichHoat> {
    // Nhập khoá trước (bất đồng bộ), mọi bước đọc/ghi sau nằm trong MỘT giao dịch đồng bộ.
    const khoa = await nhapKhoaCongKhai(khoaCongKhai);
    const luc = Date.now();
    return this.ctx.storage.transactionSync((): KetQuaKichHoat => {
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
      this.themBanGhi('thiet_bi', thietBi, { tai_khoan: idTk, ten, nen_tang: nenTang, khoa_cong_khai: khoaCongKhai, trang_thai: 'hoat_dong', tao_luc: luc }, idTk, thietBi, 'kich_hoat');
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

  // Trạng thái tài khoản + thiết bị của DO đang chạy, để DO khôi phục áp lại: bản sao lưu cũ không được mở khoá lại tài khoản đã khoá, nâng
  // lại quyền đã hạ, hay hồi sinh thiết bị đã thu hồi sau mốc sao lưu.
  anNinh(): { tai_khoan: Record<string, SqlStorageValue>[]; thiet_bi_thu_hoi: string[] } {
    return {
      tai_khoan: this.sql.exec<Dong>('SELECT id, ho_ten, chuc_vu, bo_phan, vai_tro, phu_trach, trang_thai FROM tai_khoan').toArray(),
      thiet_bi_thu_hoi: this.sql.exec<{ id: string }>("SELECT id FROM thiet_bi WHERE trang_thai = 'thu_hoi'").toArray().map((r) => r.id),
    };
  }

  // Áp trạng thái an ninh của DO cũ vào DO vừa nạp. Tài khoản chỉ có ở DO cũ (tạo sau mốc sao lưu) ⇒ trả về để người vận hành tạo lại.
  apAnNinh(cu: ReturnType<DonVi['anNinh']>): { tai_khoan_thieu: string[] } {
    return this.ctx.storage.transactionSync(() => {
      const thieu: string[] = [];
      for (const t of cu.tai_khoan) {
        const truoc = this.docDong('tai_khoan', sv(t['id']));
        if (truoc === null) {
          thieu.push(sv(t['id']));
          continue;
        }
        const doi = Object.fromEntries(Object.entries(t).filter(([k, v]) => k !== 'id' && truoc[k] !== v));
        if (Object.keys(doi).length > 0) this.suaBanGhi('tai_khoan', truoc, doi, 'he_thong:khoi_phuc', 'khoi_phuc_an_ninh');
      }
      for (const id of cu.thiet_bi_thu_hoi) {
        const truoc = this.docDong('thiet_bi', id);
        if (truoc?.['trang_thai'] === 'hoat_dong') this.suaBanGhi('thiet_bi', truoc, { trang_thai: 'thu_hoi' }, 'he_thong:khoi_phuc', 'khoi_phuc_an_ninh');
      }
      return { tai_khoan_thieu: thieu };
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
    if (r === undefined) return { ok: false, loi: 'thu_hoi' };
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
    await this.datLichSaoLuu();
    return this.trangThai();
  }

  // ---------- trạng thái, đọc thô (staging), sao lưu, khôi phục ----------

  // Kiểm từ neo: seq liền nhau từ neo.seq + 1, mỗi băm nối đúng băm trước.
  private chuoiToanVen(): boolean {
    const neo = this.neo();
    let truoc = neo.bam_chuoi;
    let seqTruoc = neo.seq;
    for (const d of this.sql.exec<Dong>('SELECT * FROM nhat_ky ORDER BY seq')) {
      if (d['seq'] !== seqTruoc + 1) return false;
      const bam = sha256Hex(`${truoc}\n${JSON.stringify([d['seq'], d['luc'], d['nguoi'], d['thiet_bi'], d['hanh_dong'], d['doi_tuong'], d['ket_qua'], d['bam_truoc'], d['bam_sau']])}`);
      if (bam !== d['bam_chuoi']) return false;
      truoc = bam;
      seqTruoc = d['seq'];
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

  private xuatBang(): BanSaoLuu['bang'] {
    const bang: BanSaoLuu['bang'] = {};
    for (const [ten, thuTu] of BANG_SAO_LUU) {
      const c = this.sql.exec(`SELECT * FROM ${ten} ORDER BY ${thuTu}`);
      const dong = [...c.raw()];
      bang[ten] = { cot: c.columnNames, dong };
    }
    return bang;
  }

  private bamDuLieu(luocDo: number, bang: BanSaoLuu['bang']): string {
    return sha256Hex(JSON.stringify({ luoc_do: luocDo, bang }));
  }

  trangThai(): TrangThai {
    const luocDo = phienBanLuocDo(this.sql);
    return {
      luoc_do: luocDo,
      seq: this.seqHienTai(),
      so_thay_doi: this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM thay_doi').one().n,
      so_nhat_ky: this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM nhat_ky').one().n,
      chuoi_toan_ven: this.chuoiToanVen(),
      bam_du_lieu: this.bamDuLieu(luocDo, this.xuatBang()),
    };
  }

  docTho(bang: 'thay_doi' | 'nhat_ky', tu: number, gioiHan: number): Dong[] {
    const t = bang === 'thay_doi' ? 'thay_doi' : 'nhat_ky';
    return this.sql.exec<Dong>(`SELECT * FROM ${t} WHERE seq > ? ORDER BY seq LIMIT ?`, tu, Math.min(Math.max(gioiHan, 1), 500)).toArray();
  }

  // Mảng 0 hoặc 1 phần tử (RPC giữ kiểu rõ hơn `| null`).
  docVanBanTho(id: string): BanGhiRa[] {
    const d = this.docVanBan(id);
    return d === null ? [] : [vanBanRa(d)];
  }

  xuatSaoLuu(): BanSaoLuu {
    const luocDo = phienBanLuocDo(this.sql);
    const bang = this.xuatBang();
    const dv = this.idDonVi();
    return { v: 1, dinh_dang: 'tsutmylink-don-vi', don_vi: dv, luc: Date.now(), luoc_do: luocDo, seq: this.seqHienTai(), bang, bam: this.bamDuLieu(luocDo, bang) };
  }

  // Nạp bản sao lưu vào DO RỖNG (không bao giờ ghi đè dữ liệu đang có). Kiểm băm trước và sau khi nạp; lệch ⇒ huỷ cả giao dịch.
  async nhapSaoLuu(tho: Record<string, unknown>, doTen: string): Promise<TrangThai> {
    const b = kiemBanSaoLuu(tho);
    if (b.luoc_do !== LUOC_DO.length) throw new Error(`NAP: bản sao lưu lược đồ ${String(b.luoc_do)}, máy chủ lược đồ ${String(LUOC_DO.length)}`);
    if (this.bamDuLieu(b.luoc_do, b.bang) !== b.bam) throw new Error('NAP: băm bản sao lưu không khớp nội dung');
    this.ctx.storage.transactionSync(() => {
      if (this.seqHienTai() !== 0 || this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM don_vi').one().n > 0) throw new Error('NAP: DO đích không rỗng');
      // Dòng do lược đồ gieo sẵn (bộ đếm, neo) được thay bằng dòng của bản sao lưu.
      this.sql.exec('DELETE FROM bo_dem');
      this.sql.exec('DELETE FROM neo_kiem_toan');
      for (const [ten] of BANG_SAO_LUU) {
        const phan = b.bang[ten];
        if (phan === undefined) throw new Error(`NAP: thiếu bảng ${ten}`);
        const cotDich = this.sql.exec(`SELECT * FROM ${ten} LIMIT 0`).columnNames;
        if (JSON.stringify(cotDich) !== JSON.stringify(phan.cot)) throw new Error(`NAP: cột bảng ${ten} lệch`);
        const cau = `INSERT INTO ${ten} (${phan.cot.join(', ')}) VALUES (${phan.cot.map(() => '?').join(', ')})`;
        for (const d of phan.dong) {
          if (d.length !== phan.cot.length) throw new Error(`NAP: dòng bảng ${ten} sai số cột`);
          this.sql.exec(cau, ...d);
        }
      }
      if (this.bamDuLieu(LUOC_DO.length, this.xuatBang()) !== b.bam) throw new Error('NAP: dữ liệu sau khi nạp lệch băm');
      // Băm chỉ chống hỏng ngẫu nhiên (ai sửa bản rõ cũng tính lại được); nguồn gốc kiểm ở Worker (băm phải khớp một lượt sao lưu ĐẠT trong D1).
      // Ở đây kiểm nhất quán nội tại để bản nạp không làm hỏng DO: đúng một đơn vị đúng mã, bộ đếm seq khớp, chuỗi kiểm toán toàn vẹn.
      const dvs = this.sql.exec<{ id: string }>('SELECT id FROM don_vi').toArray();
      if (dvs.length !== 1 || dvs[0]?.id !== b.don_vi) throw new Error('NAP: bảng don_vi phải có đúng một dòng của đơn vị này');
      const seqDem = this.sql.exec<{ gia_tri: number }>("SELECT gia_tri FROM bo_dem WHERE ten = 'seq'").toArray()[0]?.gia_tri;
      const seqMax = this.sql.exec<{ m: number | null }>('SELECT max(seq) AS m FROM thay_doi').one().m ?? 0;
      if (seqDem !== b.seq || seqDem !== seqMax) throw new Error('NAP: bộ đếm seq lệch nhật ký thay đổi');
      if (!this.chuoiToanVen()) throw new Error('NAP: chuỗi băm kiểm toán không toàn vẹn');
      this.ganTen(doTen);
    });
    await this.datLichSaoLuu();
    return this.trangThai();
  }
}

// Bản sao lưu đến từ ngoài (đã giải mã ở máy người vận hành): kiểm khuôn trước khi tin. Giá trị ô chỉ nhận số, chuỗi, null.
function kiemBanSaoLuu(x: Record<string, unknown>): BanSaoLuu {
  if (x['v'] !== 1 || x['dinh_dang'] !== 'tsutmylink-don-vi') throw new Error('NAP: bản sao lưu sai định dạng');
  const { luoc_do: luocDo, seq, bam, bang, don_vi: dv, luc } = x;
  if (typeof luocDo !== 'number' || typeof seq !== 'number' || typeof bam !== 'string' || typeof luc !== 'number') throw new Error('NAP: bản sao lưu thiếu trường');
  if (dv !== null && typeof dv !== 'string') throw new Error('NAP: bản sao lưu sai don_vi');
  if (typeof bang !== 'object' || bang === null) throw new Error('NAP: bản sao lưu thiếu bảng');
  const ra: BanSaoLuu['bang'] = {};
  for (const [ten, phan] of Object.entries(bang as Record<string, unknown>)) {
    const p = phan as { cot?: unknown; dong?: unknown };
    if (!Array.isArray(p.cot) || !p.cot.every((c) => typeof c === 'string' && /^[a-z_0-9]+$/.test(c))) throw new Error(`NAP: bảng ${ten}: cột sai`);
    if (!Array.isArray(p.dong) || !p.dong.every((d) => Array.isArray(d) && d.every((o) => o === null || typeof o === 'string' || typeof o === 'number')))
      throw new Error(`NAP: bảng ${ten}: dòng sai`);
    ra[ten] = { cot: p.cot as string[], dong: p.dong as SqlStorageValue[][] };
  }
  return { v: 1, dinh_dang: 'tsutmylink-don-vi', don_vi: dv, luc, luoc_do: luocDo, seq, bang: ra, bam };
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
