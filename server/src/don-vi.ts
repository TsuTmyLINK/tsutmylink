// Durable Object của MỘT đơn vị (ADR-0022 mục 2.2): người ghi duy nhất, lưu trữ SQLite, mọi lệnh áp tuần tự. Gọi qua RPC từ Worker; Worker
// đã kiểm khuôn lô lệnh và giới hạn tần suất, DO kiểm danh tính thiết bị, quyền, ràng buộc nghiệp vụ, xung đột, idempotency, kiểm toán.
import { DurableObject } from 'cloudflare:workers';
import { chuoi, laUuidV7, sha256Hex } from './chuan-hoa';
import type { Env } from './env';
import type { Lenh } from './lenh';
import { BANG_SAO_LUU, LUOC_DO, apLuocDo, phienBanLuocDo } from './luoc-do';
import type { MaLoi } from './phan-hoi';
import { type KetQuaSaoLuu, lanSaoLuuKe, maHoa, ngayVietNam } from './sao-luu';
import { type Nguoi, type VaiTro, VAI_TRO, duocLam, duocXemVanBan, hanhDong } from './quyen';
import { type GiaTri, LoiTruong, TRUONG_SO, kiemTruongSo } from './van-ban';

// Bản ghi như trả cho app (giá trị cột, mảng đã giải JSON). Kiểu cụ thể để RPC giữ được kiểu.
export type BanGhiRa = Record<string, string | number | null | string[]>;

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
  thiet_bi: { id: string; tai_khoan: string; ten: string; nen_tang: 'windows' | 'android' }[];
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

function chuoiHoacNull(s: SqlStorageValue | undefined): string | null {
  return typeof s === 'string' ? s : null;
}

// Bản ghi văn bản như trả cho app: cột mảng đã giải JSON.
function vanBanRa(d: Dong): BanGhiRa {
  const o: BanGhiRa = {};
  for (const [k, v] of Object.entries(d)) o[k] = v instanceof ArrayBuffer ? null : v;
  for (const c of COT_MANG_VB) o[c] = mangChuoi(d[c]);
  return o;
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
      boQua = (await this.saoLuu(Date.now())).ket_qua === 'bo_qua';
    } finally {
      if (boQua) await this.ctx.storage.deleteAlarm();
      else await this.ctx.storage.setAlarm(lanSaoLuuKe(Date.now()));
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

  private ghiNhatKy(e: { nguoi: string; thiet_bi: string | null; hanh_dong: string; doi_tuong: string; ket_qua: string; bam_truoc: string | null; bam_sau: string | null }): void {
    const truoc = this.sql.exec<{ bam_chuoi: string }>('SELECT bam_chuoi FROM nhat_ky ORDER BY seq DESC LIMIT 1').toArray()[0]?.bam_chuoi ?? '';
    const seq = (this.sql.exec<{ m: number | null }>('SELECT max(seq) AS m FROM nhat_ky').one().m ?? 0) + 1;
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
    if (cu !== undefined) return { ...(JSON.parse(cu.ket_qua) as KetQuaLenh), ket_qua: 'trung' };
    try {
      if (l.id !== undefined && taoLoi.has(l.id)) throw new LoiLenh('phu_thuoc_loi');
      return this.ctx.storage.transactionSync(() => {
        const kq = this.xuLy(thietBi, nguoi, l);
        this.sql.exec('INSERT INTO lenh_da_ap (thiet_bi, khoa, ket_qua, luc) VALUES (?, ?, ?, ?)', thietBi, l.khoa, JSON.stringify(kq), Date.now());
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
    const { gt, mat } = kiemTruongSo(l.du_lieu, Object.keys(TRUONG_SO));
    if (gt['chieu'] === undefined || gt['trich_yeu'] === undefined) throw new LoiLenh('du_lieu_sai');
    if (!duocLam('tao_van_ban', nguoi, null)) throw new LoiLenh('khong_du_quyen');
    // quyen.json: lãnh đạo phụ trách tạo văn bản thì bộ phận chủ trì phải trong phạm vi. TT1 chưa nhận trường giao việc ⇒ văn bản sẽ nằm
    // ngoài phạm vi xem của chính họ ⇒ tạm từ chối tới TT2 (mở kèm bo_phan_chu_tri được kiểm).
    if (nguoi.vai_tro === 'lanh_dao' && nguoi.phu_trach.length > 0) throw new LoiLenh('khong_du_quyen');
    if (mat) throw new LoiLenh('nghi_van_ban_mat');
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
    return { khoa: l.khoa, ket_qua: 'ap', seq, ban_ghi: vanBanRa(sau) };
  }

  private suaThongTinSo(thietBi: string, nguoi: Nguoi, l: Lenh, truongDuocSua: readonly string[]): KetQuaLenh {
    if (l.id === undefined || l.base_version === undefined) throw new LoiLenh('du_lieu_sai');
    const { gt, mat } = kiemTruongSo(l.du_lieu, truongDuocSua);
    const cot = Object.keys(gt);
    if (cot.length === 0) throw new LoiLenh('du_lieu_sai');
    const truoc = this.docVanBan(l.id);
    // Không tồn tại, trong thùng rác, hay không được thấy: cùng một câu trả lời (không lộ tồn tại).
    if (truoc === null || truoc['xoa_luc'] !== null || !duocXemVanBan(nguoi, this.vanBanQuyen(truoc))) throw new LoiLenh('khong_tim_thay');
    if (!duocLam(l.loai, nguoi, this.vanBanQuyen(truoc))) throw new LoiLenh('khong_du_quyen');
    if (mat) throw new LoiLenh('nghi_van_ban_mat');
    const version = Number(truoc['version']);
    if (l.base_version > version) throw new LoiLenh('du_lieu_sai');
    if (l.base_version < version) {
      // Trộn theo trường: chỉ áp khi các trường lệnh này ghi KHÔNG bị đổi từ base_version. Thiếu dấu vết (đã nén) ⇒ coi là xung đột.
      const vet = this.sql
        .exec<{ truong: string }>("SELECT truong FROM thay_doi WHERE loai_ban_ghi = 'van_ban' AND id = ? AND version > ?", l.id, l.base_version)
        .toArray();
      const daDoi = new Set(vet.flatMap((v) => mangChuoi(v.truong)));
      if (vet.length !== version - l.base_version || cot.some((c) => daDoi.has(c))) throw new LoiLenh('xung_dot', vanBanRa(truoc));
    }
    const doi = cot.filter((c) => truoc[c] !== gt[c]);
    if (doi.length === 0) {
      this.ghiNhatKy({ nguoi: nguoi.id, thiet_bi: thietBi, hanh_dong: l.loai, doi_tuong: `van_ban:${l.id}`, ket_qua: 'ap_khong_doi', bam_truoc: sha256Hex(JSON.stringify(truoc)), bam_sau: sha256Hex(JSON.stringify(truoc)) });
      return { khoa: l.khoa, ket_qua: 'ap', seq: Number(truoc['seq']), ban_ghi: vanBanRa(truoc) };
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
    return { khoa: l.khoa, ket_qua: 'ap', seq, ban_ghi: vanBanRa(sau) };
  }

  private vanBanQuyen(d: Dong): { bo_phan_chu_tri: string | null; bo_phan_phoi_hop: string[]; nguoi_chu_tri: string | null; nguoi_phoi_hop: string[]; chia_se: string[]; lanh_dao_chi_dao: string | null } {
    return {
      bo_phan_chu_tri: chuoiHoacNull(d['bo_phan_chu_tri']),
      bo_phan_phoi_hop: mangChuoi(d['bo_phan_phoi_hop']),
      nguoi_chu_tri: chuoiHoacNull(d['nguoi_chu_tri']),
      nguoi_phoi_hop: mangChuoi(d['nguoi_phoi_hop']),
      chia_se: mangChuoi(d['chia_se']),
      lanh_dao_chi_dao: chuoiHoacNull(d['lanh_dao_chi_dao']),
    };
  }

  // ---------- khởi tạo (staging: dữ liệu giả; TT2 thay bằng trang quản trị) ----------

  async khoiTaoThu(k: KhoiTaoThu, doTen: string): Promise<TrangThai> {
    this.ctx.storage.transactionSync(() => {
      if (this.sql.exec<{ n: number }>('SELECT count(*) AS n FROM don_vi').one().n > 0) throw new Error('đơn vị đã khởi tạo');
      this.ganTen(doTen);
      const ghi = (loai: string, id: string, cot: Record<string, SqlStorageValue>): void => {
        const seq = this.seqKe();
        const ten = Object.keys(cot);
        this.sql.exec(`INSERT INTO ${loai} (id, ${ten.join(', ')}, version, seq) VALUES (?, ${ten.map(() => '?').join(', ')}, 1, ?)`, id, ...Object.values(cot), seq);
        this.ghiThayDoi(loai, id, 1, seq, 'he_thong', 'khoi_tao', ten);
        const sau = this.sql.exec<Dong>(`SELECT * FROM ${loai} WHERE id = ?`, id).one();
        this.ghiNhatKy({ nguoi: 'he_thong', thiet_bi: null, hanh_dong: 'khoi_tao', doi_tuong: `${loai}:${id}`, ket_qua: 'ap', bam_truoc: null, bam_sau: sha256Hex(JSON.stringify(sau)) });
      };
      ghi('don_vi', k.don_vi.id, { ten: k.don_vi.ten, cau_hinh_nhac: JSON.stringify(CAU_HINH_NHAC_MAC_DINH) });
      k.bo_phan.forEach((b, i) => {
        ghi('bo_phan', b.id, { ten: b.ten, thu_tu: i });
      });
      for (const t of k.tai_khoan) {
        ghi('tai_khoan', t.id, { ho_ten: t.ho_ten, chuc_vu: t.chuc_vu, bo_phan: t.bo_phan, vai_tro: t.vai_tro, phu_trach: JSON.stringify(t.phu_trach), trang_thai: 'hoat_dong' });
      }
      for (const d of k.thiet_bi) {
        // Khoá công khai giả: thiết bị thử không đăng nhập bằng chữ ký (TT2).
        ghi('thiet_bi', d.id, { tai_khoan: d.tai_khoan, ten: d.ten, nen_tang: d.nen_tang, khoa_cong_khai: 'thu', trang_thai: 'hoat_dong', tao_luc: Date.now() });
      }
    });
    await this.datLichSaoLuu();
    return this.trangThai();
  }

  // ---------- trạng thái, đọc thô (staging), sao lưu, khôi phục ----------

  private chuoiToanVen(): boolean {
    let truoc = '';
    for (const d of this.sql.exec<Dong>('SELECT * FROM nhat_ky ORDER BY seq')) {
      const bam = sha256Hex(`${truoc}\n${JSON.stringify([d['seq'], d['luc'], d['nguoi'], d['thiet_bi'], d['hanh_dong'], d['doi_tuong'], d['ket_qua'], d['bam_truoc'], d['bam_sau']])}`);
      if (bam !== d['bam_chuoi']) return false;
      truoc = bam;
    }
    return true;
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
      this.sql.exec('DELETE FROM bo_dem');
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
  const idTk = new Set(taiKhoan.map((t) => t.id));
  const thietBi = mang('thiet_bi').map((d) => {
    const ten = chuoi(d['ten'], 100);
    if (!laUuidV7(d['id']) || typeof d['tai_khoan'] !== 'string' || !idTk.has(d['tai_khoan']) || ten === null) return sai('thiet_bi');
    const nenTang: 'windows' | 'android' = d['nen_tang'] === 'windows' ? 'windows' : d['nen_tang'] === 'android' ? 'android' : sai('thiet_bi.nen_tang');
    return { id: d['id'], tai_khoan: d['tai_khoan'], ten, nen_tang: nenTang };
  });
  const idDv = dv['id'];
  const tatCa = [idDv, ...boPhan.map((b) => b.id), ...idTk, ...thietBi.map((d) => d.id)];
  if (new Set(tatCa).size !== tatCa.length) sai('id trùng');
  return { don_vi: { id: idDv, ten: tenDv }, bo_phan: boPhan, tai_khoan: taiKhoan, thiet_bi: thietBi };
}
