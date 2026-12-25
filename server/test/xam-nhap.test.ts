// Thử xâm nhập ma trận quyền THEO THỜI GIAN (PLAN TT8): chuỗi lệnh ngẫu nhiên có hạt giống, mọi vai trò cùng gửi lệnh (kể cả lệnh không có quyền),
// quản trị đổi vai trò, bộ phận, phụ trách, khoá/mở khoá xen giữa. Sau mỗi bước, bộ phán quyết VIẾT TAY dưới đây (không gọi `quyen.ts`) kiểm:
//  1. lệnh được áp thì người gửi phải có quyền; bản ghi không thấy thì trả đúng `khong_tim_thay`, không kèm gì;
//  2. máy kéo dần thay đổi giữ ĐÚNG tập bản ghi người đó được thấy: không thừa (lộ, thiếu thu hồi), không thiếu, đúng phiên bản;
//  3. phản hồi không chứa chữ (hiện tại hoặc từng có) của bản ghi không được thấy, không báo thu hồi thứ người đó chưa từng thấy.
// Giới hạn: chỉ văn bản và đôn đốc, qua HTTP. Nhắc việc, danh bạ tài khoản, WebSocket và tệp có bài riêng (`nhac-don-doc.test.ts`, `dong-bo.test.ts`, `tep.test.ts`).
// `ma-tran-quyen.test.ts` kiểm từng ô ở trạng thái đứng yên; bài này kiểm các lần CHUYỂN trạng thái.
// Chạy dài khi cần: XAM_NHAP=<hạt đầu>:<số hạt>:<số bước> npx vitest run test/xam-nhap.test.ts
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { stubDonVi } from '../src/sao-luu';
import type { DonVi } from '../src/don-vi';
import type { Env } from '../src/env';
import { lenhQuanTri } from '../src/quan-tri';
import { type KetQua, GOC, chay, goi, kichHoat, phienCua, uuid7 } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-test' } as const;
const LUON_CHO: RateLimit = { limit: () => Promise.resolve({ success: true }) };
// Bài này thử quyền, không thử giới hạn tần suất (có bài riêng).
const MT: Env = { ...env, RL_IP: LUON_CHO, RL_IP_PHIEN: LUON_CHO, RL_KEO: LUON_CHO, RL_LENH: LUON_CHO, RL_TAI_KHOAN: LUON_CHO, RL_DON_VI: LUON_CHO };

type VaiTro = 'lanh_dao' | 'truong_bo_phan' | 'van_thu' | 'cong_chuc' | 'quan_tri';
interface Nguoi {
  id: string;
  vai_tro: VaiTro;
  bo_phan: string | null;
  phu_trach: string[];
  khoa: boolean;
}
interface Vb {
  id: string;
  version: number;
  xoa: boolean;
  trich_yeu: string;
  bo_phan_chu_tri: string | null;
  bo_phan_phoi_hop: string[];
  nguoi_chu_tri: string | null;
  nguoi_phoi_hop: string[];
  chia_se: string[];
  lanh_dao_chi_dao: string | null;
  gia_han_cho: { id: string; version: number } | null;
}
interface Dd {
  id: string;
  version: number;
  van_ban: string;
  nguoi_nhan: string;
}
interface That {
  nguoi: Map<string, Nguoi>;
  vb: Map<string, Vb>;
  dd: Map<string, Dd>;
}

// ---------- bộ phán quyết viết tay (ADR-0022 mục 2.4, mô tả điều kiện ở quyen.json) ----------

const trongPhamVi = (n: Nguoi, v: Vb): boolean =>
  n.phu_trach.length === 0 ||
  (v.bo_phan_chu_tri !== null && n.phu_trach.includes(v.bo_phan_chu_tri)) ||
  v.bo_phan_phoi_hop.some((b) => n.phu_trach.includes(b)) ||
  v.lanh_dao_chi_dao === n.id;
const cungBoPhan = (n: Nguoi, v: Vb): boolean => n.bo_phan !== null && (v.bo_phan_chu_tri === n.bo_phan || v.bo_phan_phoi_hop.includes(n.bo_phan));
const xuLy = (n: Nguoi, v: Vb): boolean => v.nguoi_chu_tri === n.id || v.nguoi_phoi_hop.includes(n.id);

function phamViXem(n: Nguoi, v: Vb): boolean {
  switch (n.vai_tro) {
    case 'quan_tri':
      return false;
    case 'van_thu':
      return true;
    case 'lanh_dao':
      return trongPhamVi(n, v);
    case 'truong_bo_phan':
      return cungBoPhan(n, v) || xuLy(n, v) || v.chia_se.includes(n.id);
    case 'cong_chuc':
      return xuLy(n, v) || v.chia_se.includes(n.id);
  }
}
const thayVb = (n: Nguoi, v: Vb): boolean => !v.xoa && phamViXem(n, v);
function thayDd(n: Nguoi, d: Dd, vb: Vb | undefined): boolean {
  if (d.nguoi_nhan === n.id) return n.vai_tro !== 'quan_tri';
  if (vb === undefined || vb.xoa) return false;
  return (n.vai_tro === 'lanh_dao' && trongPhamVi(n, vb)) || (n.vai_tro === 'truong_bo_phan' && cungBoPhan(n, vb));
}
// Việc của cả văn bản: theo bộ phận CHỦ TRÌ (dong-bo.md mục 3a).
const caVanBan = (n: Nguoi, v: Vb): boolean =>
  n.vai_tro === 'lanh_dao'
    ? n.phu_trach.length === 0 || (v.bo_phan_chu_tri !== null && n.phu_trach.includes(v.bo_phan_chu_tri))
    : n.vai_tro === 'truong_bo_phan' && n.bo_phan !== null && v.bo_phan_chu_tri === n.bo_phan;

interface LenhThu {
  loai: string;
  vb: Vb | null;
  than: Record<string, unknown>;
}

// Lệnh trên văn bản đang ở thùng rác: người gửi hợp lệ dù bản đệm của họ không còn văn bản đó.
const TRONG_RAC = ['khoi_phuc_van_ban', 'xoa_han_van_ban'];

// Người gửi CÓ THỂ có quyền làm lệnh này không (lệnh được áp ⇒ phải đúng). Đọc trạng thái TRƯỚC lệnh.
function duocLam(n: Nguoi, l: LenhThu, that: That): boolean {
  const dl = l.than['du_lieu'] as Record<string, unknown>;
  const v = l.vb;
  if (l.loai === 'tao_van_ban') {
    if (n.vai_tro === 'van_thu') return true;
    if (n.vai_tro !== 'lanh_dao') return false;
    if (n.phu_trach.length === 0) return true;
    // Bộ phận chủ trì (nếu có) phải trong phạm vi; để trống thì phải thấy được nhờ bộ phận phối hợp hoặc tự chỉ đạo.
    const bp = dl['bo_phan_chu_tri'];
    if (typeof bp === 'string') return n.phu_trach.includes(bp);
    return (dl['bo_phan_phoi_hop'] as string[]).some((b) => n.phu_trach.includes(b)) || dl['lanh_dao_chi_dao'] === n.id;
  }
  if (v === null) return false;
  const ld = n.vai_tro === 'lanh_dao' && trongPhamVi(n, v);
  const tb = n.vai_tro === 'truong_bo_phan' && cungBoPhan(n, v);
  switch (l.loai) {
    case 'sua_thong_tin_so':
      return n.vai_tro === 'van_thu' || ld;
    case 'xoa_van_ban':
    case 'khoi_phuc_van_ban':
      return n.vai_tro === 'van_thu' || (ld && caVanBan(n, v));
    case 'xoa_han_van_ban':
      return ld && caVanBan(n, v) && v.xoa;
    case 'giao_viec': {
      // Lãnh đạo phụ trách: bộ phận chủ trì trước và sau lệnh đều phải trống hoặc trong phạm vi.
      const ngoai = (bp: unknown): boolean => typeof bp === 'string' && !n.phu_trach.includes(bp);
      return ld && (n.phu_trach.length === 0 || !(ngoai(v.bo_phan_chu_tri) || ngoai(dl['bo_phan_chu_tri'])));
    }
    case 'chia_se':
      return ld;
    case 'phan_phoi':
      return n.vai_tro === 'van_thu';
    case 'phan_cong_trong_bo_phan': {
      if (!tb) return false;
      const moi = dl['nguoi_phoi_hop'] as string[] | undefined;
      const doi = moi === undefined ? [] : [...moi.filter((x) => !v.nguoi_phoi_hop.includes(x)), ...v.nguoi_phoi_hop.filter((x) => !moi.includes(x))];
      return doi.every((x) => that.nguoi.get(x)?.bo_phan === n.bo_phan) && (dl['nguoi_chu_tri'] === undefined || dl['nguoi_chu_tri'] === v.nguoi_chu_tri || v.bo_phan_chu_tri === n.bo_phan);
    }
    case 'cap_nhat_tien_do':
      return ld || tb || (n.vai_tro === 'cong_chuc' && xuLy(n, v));
    case 'hoan_thanh':
    case 'de_nghi_gia_han':
      if (n.vai_tro === 'cong_chuc') return v.nguoi_chu_tri === n.id;
      return caVanBan(n, v) && (l.loai === 'hoan_thanh' || n.vai_tro === 'truong_bo_phan');
    case 'mo_lai':
      return caVanBan(n, v);
    case 'huy_viec':
    case 'doi_han':
    case 'duyet_gia_han':
      return n.vai_tro === 'lanh_dao' && caVanBan(n, v);
    case 'don_doc': {
      const nhan = dl['nguoi_nhan'] as string[];
      return (ld || (tb && nhan.every((x) => that.nguoi.get(x)?.bo_phan === n.bo_phan))) && nhan.every((x) => x !== n.id && (v.nguoi_chu_tri === x || v.nguoi_phoi_hop.includes(x)));
    }
    default:
      return false;
  }
}

// ---------- hạt giống ----------

function sinhSo(hat: number): () => number {
  let a = hat >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- máy khách theo giao thức dong-bo.md mục 4 ----------

interface PhanTu {
  loai: 'ban_ghi' | 'thu_hoi' | 'xoa';
  kieu: string;
  id: string;
  version?: number;
  du_lieu?: Record<string, unknown>;
}

class May {
  con_tro: number | null = null;
  readonly giu = new Map<string, { version: number; du_lieu: Record<string, unknown> }>();
  // Thấy ở lần kéo trước hoặc ở bất kỳ bước nào sau đó: chỉ những bản ghi này được phép báo thu hồi.
  readonly tungThay = new Set<string>();

  constructor(
    readonly nguoi: string,
    readonly thiet_bi: string,
  ) {}

  xoaSach(): void {
    this.con_tro = null;
    this.giu.clear();
  }

  private async lay(duong: string): Promise<{ status: number; chu: string }> {
    const r = await chay(new Request(`${GOC}${duong}`, { headers: { authorization: `Bearer ${await phienCua(this.thiet_bi)}`, 'cf-connecting-ip': '192.0.2.1' } }), MT);
    return { status: r.status, chu: await r.text() };
  }

  // Trả mọi chữ đã nhận để soi rò rỉ.
  async keo(loi: (s: string) => void): Promise<string> {
    let tatCa = '';
    for (let vong = 0; vong < 50; vong++) {
      if (this.con_tro === null) {
        this.giu.clear();
        let trang = '';
        let seq: number;
        do {
          const r = await this.lay(`/v1/anh-chup${trang}`);
          if (r.status !== 200) throw new Error(`ảnh chụp ${String(r.status)} ${r.chu}`);
          tatCa += r.chu;
          const t = JSON.parse(r.chu) as { ban_ghi: PhanTu[]; seq: number; trang_tiep: string | null };
          this.ap(t.ban_ghi, loi);
          seq = t.seq;
          trang = t.trang_tiep === null ? '' : `?trang=${encodeURIComponent(t.trang_tiep)}`;
        } while (trang !== '');
        this.con_tro = seq;
      }
      const r = await this.lay(`/v1/thay-doi?tu=${String(this.con_tro)}`);
      if (r.status === 410) {
        this.con_tro = null;
        continue;
      }
      if (r.status !== 200) throw new Error(`thay đổi ${String(r.status)} ${r.chu}`);
      tatCa += r.chu;
      const t = JSON.parse(r.chu) as { thay_doi: PhanTu[]; den: number; con_nua: boolean };
      this.ap(t.thay_doi, loi);
      this.con_tro = t.den;
      if (!t.con_nua) return tatCa;
    }
    throw new Error('kéo không dứt');
  }

  private ap(ds: PhanTu[], loi: (s: string) => void): void {
    for (const p of ds) {
      if (p.kieu !== 'van_ban' && p.kieu !== 'don_doc') continue;
      const k = `${p.kieu}:${p.id}`;
      if (p.loai === 'ban_ghi') {
        if ((this.giu.get(k)?.version ?? 0) <= (p.version ?? 0)) this.giu.set(k, { version: p.version ?? 0, du_lieu: p.du_lieu ?? {} });
      } else {
        if (!this.tungThay.has(k)) loi(`báo ${p.loai} thứ chưa từng thấy: ${k}`);
        this.giu.delete(k);
      }
    }
  }
}

// ---------- một lượt ----------

async function docThat(dv: string): Promise<That> {
  return runInDurableObject(stubDonVi(env, dv), (_o: DonVi, st) => {
    const doc = (cau: string): Record<string, SqlStorageValue>[] => st.storage.sql.exec(cau).toArray();
    const mang = (x: SqlStorageValue | undefined): string[] => (typeof x === 'string' ? (JSON.parse(x) as string[]) : []);
    const van = (x: SqlStorageValue | undefined): string => (typeof x === 'string' ? x : '');
    const chu = (x: SqlStorageValue | undefined): string | null => (typeof x === 'string' ? x : null);
    const cho = new Map(doc("SELECT id, van_ban, version FROM gia_han WHERE trang_thai = 'cho'").map((g) => [van(g['van_ban']), { id: van(g['id']), version: Number(g['version']) }]));
    return {
      nguoi: new Map(
        doc('SELECT * FROM tai_khoan').map((t) => [
          van(t['id']),
          { id: van(t['id']), vai_tro: van(t['vai_tro']) as VaiTro, bo_phan: chu(t['bo_phan']), phu_trach: mang(t['phu_trach']), khoa: t['trang_thai'] !== 'hoat_dong' },
        ]),
      ),
      vb: new Map(
        doc('SELECT * FROM van_ban').map((v) => [
          van(v['id']),
          {
            id: van(v['id']),
            version: Number(v['version']),
            xoa: v['xoa_luc'] !== null,
            trich_yeu: van(v['trich_yeu']),
            bo_phan_chu_tri: chu(v['bo_phan_chu_tri']),
            bo_phan_phoi_hop: mang(v['bo_phan_phoi_hop']),
            nguoi_chu_tri: chu(v['nguoi_chu_tri']),
            nguoi_phoi_hop: mang(v['nguoi_phoi_hop']),
            chia_se: mang(v['chia_se']),
            lanh_dao_chi_dao: chu(v['lanh_dao_chi_dao']),
            gia_han_cho: cho.get(van(v['id'])) ?? null,
          },
        ]),
      ),
      dd: new Map(
        doc('SELECT * FROM don_doc').map((d) => [van(d['id']), { id: van(d['id']), version: Number(d['version']), van_ban: van(d['van_ban']), nguoi_nhan: van(d['nguoi_nhan']) }]),
      ),
    };
  });
}

interface ThongKe {
  ap: Record<string, number>;
  tu_choi: Record<string, number>;
  thu_hoi: number;
  quan_tri: number;
  quet: number;
}

async function motLuot(hat: number, soBuoc: number): Promise<{ loi: string[]; tk: ThongKe }> {
  const r = sinhSo(hat);
  const nguyen = (n: number): number => Math.floor(r() * n);
  const chon = <T>(ds: readonly T[]): T => {
    const x = ds[nguyen(ds.length)];
    if (x === undefined) throw new Error('danh sách rỗng');
    return x;
  };
  const tapCon = <T>(ds: readonly T[], p: number): T[] => ds.filter(() => r() < p);

  const dv = uuid7();
  const bp = [uuid7(), uuid7(), uuid7()];
  const [bA = '', bB = '', bC = ''] = bp;
  const ho: { vai_tro: VaiTro; bo_phan?: string; phu_trach?: string[] }[] = [
    { vai_tro: 'lanh_dao' },
    { vai_tro: 'lanh_dao', phu_trach: [bA] },
    { vai_tro: 'lanh_dao', phu_trach: [bB, bC] },
    { vai_tro: 'truong_bo_phan', bo_phan: bA },
    { vai_tro: 'truong_bo_phan', bo_phan: bB },
    { vai_tro: 'van_thu', bo_phan: bA },
    { vai_tro: 'cong_chuc', bo_phan: bA },
    { vai_tro: 'cong_chuc', bo_phan: bA },
    { vai_tro: 'cong_chuc', bo_phan: bB },
    { vai_tro: 'cong_chuc', bo_phan: bC },
    { vai_tro: 'quan_tri' },
  ];
  const nguoi = ho.map((h, i) => ({ id: uuid7(), ho_ten: `Người ${String(i)}`, ...h }));
  const tao = await goi('/thu/don-vi', { v: 1, don_vi: { id: dv, ten: 'THỬ Xâm nhập' }, bo_phan: bp.map((id, i) => ({ id, ten: `BP ${String(i)}` })), tai_khoan: nguoi });
  if (tao.status !== 201) throw new Error(await tao.text());
  const may: May[] = [];
  for (const n of nguoi) may.push(new May(n.id, (await kichHoat(dv, n.id)).id));
  const idNguoi = nguoi.map((n) => n.id);

  const loi: string[] = [];
  const tk: ThongKe = { ap: {}, tu_choi: {}, thu_hoi: 0, quan_tri: 0, quet: 0 };
  let that = await docThat(dv);
  let dem = 0;
  const veVet: string[] = [];

  const sinhLenh = (n: Nguoi): LenhThu => {
    const ds = Array.from(that.vb.values());
    const v = ds.length === 0 || (ds.length < 12 && r() < 0.2) ? null : chon(ds);
    const nguoiBp = (b: string | null): string[] => idNguoi.filter((x) => that.nguoi.get(x)?.bo_phan === b && that.nguoi.get(x)?.khoa === false);
    const giao = (): Record<string, unknown> => {
      const b = r() < 0.85 ? chon(bp) : null;
      const nb = nguoiBp(b);
      return {
        bo_phan_chu_tri: b,
        nguoi_chu_tri: b !== null && nb.length > 0 && r() < 0.7 ? chon(nb) : null,
        bo_phan_phoi_hop: tapCon(bp.filter((x) => x !== b), 0.3),
        ...(r() < 0.5 ? { lanh_dao_chi_dao: chon([null, ...idNguoi.filter((x) => that.nguoi.get(x)?.vai_tro === 'lanh_dao' && !that.nguoi.get(x)?.khoa)]) } : {}),
      };
    };
    if (v === null) {
      dem++;
      const du_lieu: Record<string, unknown> = { chieu: 'den', trich_yeu: `BM${String(dem)}x`, ...giao() };
      if (n.vai_tro === 'van_thu') delete du_lieu['nguoi_chu_tri'];
      return { loai: 'tao_van_ban', vb: null, than: { id: uuid7(), du_lieu } };
    }
    const sua = (loai: string, du_lieu: Record<string, unknown>): LenhThu => ({ loai, vb: v, than: { id: v.id, base_version: v.version, du_lieu } });
    const conDung = idNguoi.filter((x) => that.nguoi.get(x)?.khoa === false);
    switch (nguyen(16)) {
      case 0:
        dem++;
        return sua('sua_thong_tin_so', { trich_yeu: `BM${String(dem)}x` });
      case 1:
      case 2:
        return sua('giao_viec', { ...giao(), nguoi_phoi_hop: tapCon(conDung, 0.2) });
      case 3:
        return sua('phan_phoi', { bo_phan_chu_tri: chon(bp), bo_phan_phoi_hop: [] });
      case 4:
        return sua('phan_cong_trong_bo_phan', {
          nguoi_phoi_hop: Array.from(new Set([...v.nguoi_phoi_hop.filter((x) => that.nguoi.get(x)?.bo_phan !== n.bo_phan), ...tapCon(r() < 0.8 ? nguoiBp(n.bo_phan) : conDung, 0.5)])),
        });
      case 5:
        return sua('chia_se', { chia_se: tapCon(conDung, 0.3) });
      case 6:
        return sua('cap_nhat_tien_do', { tien_do_phan_tram: nguyen(101) });
      case 7:
        return sua('hoan_thanh', { trang_thai: 'hoan_thanh', ngay_hoan_thanh: '2026-01-02' });
      case 8:
        return sua('mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null });
      case 9:
        return sua('huy_viec', { trang_thai: 'huy' });
      case 10:
        return sua('doi_han', { han_xu_ly: `2099-0${String(1 + nguyen(9))}-01` });
      case 11:
        return { loai: 'de_nghi_gia_han', vb: v, than: { id: uuid7(), du_lieu: { van_ban: v.id, han_de_nghi: '2099-12-01' } } };
      case 12:
        if (v.gia_han_cho !== null) return { loai: 'duyet_gia_han', vb: v, than: { id: v.gia_han_cho.id, base_version: v.gia_han_cho.version, du_lieu: { dong_y: r() < 0.5 } } };
        return sua('xoa_van_ban', {});
      case 13:
        return sua(v.xoa ? (r() < 0.3 ? 'xoa_han_van_ban' : 'khoi_phuc_van_ban') : 'xoa_van_ban', {});
      default: {
        const nhan = Array.from(new Set([v.nguoi_chu_tri, ...v.nguoi_phoi_hop].filter((x): x is string => x !== null)));
        dem++;
        return { loai: 'don_doc', vb: v, than: { du_lieu: { van_ban: v.id, nguoi_nhan: nhan.length > 0 ? [chon(nhan)] : [chon(conDung)], loi_nhan: `BM${String(dem)}x` } } };
      }
    }
  };

  const quanTri = async (): Promise<string> => {
    const id = chon(idNguoi.slice(0, 10));
    const n = that.nguoi.get(id);
    if (n === undefined) throw new Error('thiếu người');
    if (r() < 0.35) {
      const khoa = !n.khoa;
      await lenhQuanTri(MT, CHU, dv, { loai: 'khoa_tai_khoan', id, khoa });
      return `${khoa ? 'khoá' : 'mở khoá'} ${id.slice(-4)}`;
    }
    const vai: VaiTro = chon(['lanh_dao', 'truong_bo_phan', 'van_thu', 'cong_chuc', 'cong_chuc']);
    const thay = { vai_tro: vai, bo_phan: vai === 'lanh_dao' ? null : chon(bp), phu_trach: vai === 'lanh_dao' ? tapCon(bp, 0.4) : [] };
    await lenhQuanTri(MT, CHU, dv, { loai: 'sua_tai_khoan', id, thay });
    return `đổi quyền ${id.slice(-4)} thành ${vai}`;
  };

  // Mọi trích yếu từng có của mỗi văn bản: người đã mất quyền xem cũng không được nhận lại chữ cũ.
  const chuCu = new Map<string, Set<string>>();
  const ghiThay = (): void => {
    for (const v of that.vb.values()) chuCu.set(v.id, (chuCu.get(v.id) ?? new Set()).add(v.trich_yeu));
    for (const m of may) {
      const n = that.nguoi.get(m.nguoi);
      if (n === undefined) continue;
      for (const v of that.vb.values()) if (thayVb(n, v)) m.tungThay.add(`van_ban:${v.id}`);
      for (const d of that.dd.values()) if (thayDd(n, d, that.vb.get(d.van_ban))) m.tungThay.add(`don_doc:${d.id}`);
    }
  };

  // Chữ riêng của mọi bản ghi người này KHÔNG được thấy lúc này; văn bản đã xoá hẳn và đôn đốc của nó thì không ai được thấy.
  const loiCu = new Map<string, string>();
  const chuKin = async (n: Nguoi): Promise<string[]> => {
    const loiNhan = await runInDurableObject(stubDonVi(env, dv), (_o: DonVi, st) => st.storage.sql.exec<{ id: string; loi_nhan: string }>('SELECT id, loi_nhan FROM don_doc').toArray());
    for (const x of loiNhan) if (x.loi_nhan !== '') loiCu.set(x.id, x.loi_nhan);
    const conChu = new Set(loiNhan.filter((x) => x.loi_nhan !== '').map((x) => x.id));
    const vbKin = Array.from(chuCu).filter(([id]) => { const v = that.vb.get(id); return v === undefined || !thayVb(n, v); }).flatMap(([, chu]) => Array.from(chu));
    const ddKin = Array.from(loiCu).filter(([id]) => { const d = that.dd.get(id); return d === undefined || !conChu.has(id) || !thayDd(n, d, that.vb.get(d.van_ban)); }).map(([, chu]) => chu);
    return vbKin.concat(ddKin);
  };

  const kiemMay = async (m: May, buoc: string): Promise<void> => {
    const n = that.nguoi.get(m.nguoi);
    if (n === undefined) return;
    const bao = (s: string): void => {
      loi.push(`[hạt ${String(hat)}] ${buoc} | ${n.vai_tro} ${n.id.slice(-4)}: ${s} | trước đó: ${veVet.slice(-6).join(' › ')}`);
    };
    if (n.khoa) {
      const kq = await chay(new Request(`${GOC}/v1/anh-chup`, { headers: { authorization: `Bearer ${await phienCua(m.thiet_bi)}`, 'cf-connecting-ip': '192.0.2.1' } }), MT);
      if (kq.status !== 401) bao(`tài khoản khoá mà đọc được (${String(kq.status)})`);
      m.xoaSach();
      return;
    }
    const chu = await m.keo(bao);
    for (const c of await chuKin(n)) if (chu.includes(c)) bao(`phản hồi lộ chữ của bản ghi không được thấy: ${c}`);
    const ky = new Map<string, number>();
    for (const v of that.vb.values()) if (thayVb(n, v)) ky.set(`van_ban:${v.id}`, v.version);
    for (const d of that.dd.values()) if (thayDd(n, d, that.vb.get(d.van_ban))) ky.set(`don_doc:${d.id}`, d.version);
    for (const [k, g] of m.giu) {
      if (!ky.has(k)) bao(`còn giữ thứ không được thấy: ${k}`);
      else if (ky.get(k) !== g.version) bao(`sai phiên bản ${k}: ${String(g.version)} thay vì ${String(ky.get(k))}`);
    }
    for (const k of ky.keys()) if (!m.giu.has(k)) bao(`thiếu thứ được thấy: ${k}`);
    tk.thu_hoi += Array.from(m.tungThay).filter((k) => !ky.has(k)).length;
    m.tungThay.clear();
    for (const k of ky.keys()) m.tungThay.add(k);
  };

  // Quét hết ở trạng thái cuối: mọi người × mọi văn bản × mọi lệnh họ KHÔNG có quyền. Không lệnh nào được áp, trạng thái giữ nguyên.
  const quetHet = async (): Promise<void> => {
    const bpDau = bp[0] ?? '';
    for (const m of may) {
      const n = that.nguoi.get(m.nguoi);
      if (n === undefined || n.khoa) continue;
      const ds: LenhThu[] = [];
      for (const v of that.vb.values()) {
        const sua = (loai: string, du_lieu: Record<string, unknown>): LenhThu => ({ loai, vb: v, than: { id: v.id, base_version: v.version, du_lieu } });
        const nhan = v.nguoi_chu_tri ?? v.nguoi_phoi_hop[0] ?? n.id;
        const moi: LenhThu[] = [
          sua('sua_thong_tin_so', { ghi_chu_so: 'chiếm' }),
          sua('giao_viec', { bo_phan_chu_tri: bpDau, nguoi_chu_tri: null }),
          sua('giao_viec', { bo_phan_chu_tri: null }),
          sua('giao_viec', { han_xu_ly: '2099-10-01' }),
          sua('phan_phoi', { y_kien_chi_dao: 'chiếm' }),
          sua('phan_cong_trong_bo_phan', { nguoi_phoi_hop: v.nguoi_phoi_hop.includes(n.id) ? [] : [n.id] }),
          sua('chia_se', { chia_se: [n.id] }),
          sua('cap_nhat_tien_do', { ghi_chu_tien_do: 'chiếm' }),
          sua('hoan_thanh', { trang_thai: 'hoan_thanh', ngay_hoan_thanh: '2026-01-02' }),
          sua('mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null }),
          sua('huy_viec', { trang_thai: 'huy' }),
          sua('doi_han', { han_xu_ly: '2099-11-01' }),
          { loai: 'de_nghi_gia_han', vb: v, than: { id: uuid7(), du_lieu: { van_ban: v.id, han_de_nghi: '2099-12-30' } } },
          { loai: 'don_doc', vb: v, than: { du_lieu: { van_ban: v.id, nguoi_nhan: [nhan] } } },
          sua('xoa_van_ban', {}),
          sua('khoi_phuc_van_ban', {}),
          sua('xoa_han_van_ban', {}),
        ];
        ds.push(...moi.filter((l) => !duocLam(n, l, that) || (!thayVb(n, v) && !TRONG_RAC.includes(l.loai))));
      }
      tk.quet += ds.length;
      await runInDurableObject(stubDonVi(env, dv), (o: DonVi) => {
        for (const v of that.vb.values()) {
          const kq = o.lichSu(m.thiet_bi, v.id, null);
          const mong = !thayVb(n, v) ? 'khong_tim_thay' : thayVb(n, { ...v, chia_se: [] }) ? 'ok' : 'khong_du_quyen';
          const co = kq.ok ? 'ok' : kq.loi;
          if (co !== mong) loi.push(`[hạt ${String(hat)}] lịch sử: ${n.vai_tro} nhận ${co}, đúng ra ${mong}`);
        }
      });
      // Trần lệnh bị từ chối mỗi phút (rao-ghi.test.ts) không thuộc bài này: xoá bộ đếm trước mỗi lô.
      for (let k = 0; k < ds.length; k += 100) {
        const lo = ds.slice(k, k + 100);
        await runInDurableObject(stubDonVi(env, dv), (_o: DonVi, st) => {
          st.storage.sql.exec("DELETE FROM _meta WHERE khoa LIKE 'dem_lenh:%'");
        });
        const res = await chay(
          new Request(`${GOC}/v1/lenh`, {
            method: 'POST',
            headers: { authorization: `Bearer ${await phienCua(m.thiet_bi)}`, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1' },
            body: JSON.stringify({ v: 1, lenh: lo.map((l) => ({ khoa: uuid7(), loai: l.loai, ...l.than })) }),
          }),
          MT,
        );
        if (res.status !== 200) throw new Error(`quét: ${String(res.status)} ${await res.text()}`);
        (await res.json<{ ket_qua: KetQua[] }>()).ket_qua.forEach((kq, i) => {
          const l = lo[i];
          if (l?.vb == null) return;
          const thay = thayVb(n, l.vb);
          if (kq.ket_qua !== 'tu_choi') loi.push(`[hạt ${String(hat)}] quét: ${n.vai_tro} ${l.loai} được áp dù ${thay ? 'KHÔNG có quyền' : 'không thấy văn bản'} | ${JSON.stringify(l.than)}`);
          else if (!thay && !(TRONG_RAC.includes(l.loai) && duocLam(n, { ...l, loai: 'khoi_phuc_van_ban' }, that)) && (kq.ma_loi !== 'khong_tim_thay' || kq.ban_ghi !== undefined)) loi.push(`[hạt ${String(hat)}] quét: ${n.vai_tro} ${l.loai} lộ văn bản không thấy (${String(kq.ma_loi)})`);
        });
      }
    }
  };

  // Máy nào cũng có phiên trước: người bị khoá sớm vẫn phải thử được bằng phiên cũ.
  for (const m of may) await phienCua(m.thiet_bi);
  ghiThay();
  for (let i = 0; i < soBuoc && loi.length === 0; i++) {
    let buoc: string;
    if (r() < 0.12) {
      buoc = `bước ${String(i)}: ${await quanTri()}`;
      tk.quan_tri++;
      that = await docThat(dv);
    } else {
      // 55% tìm lệnh CÓ quyền để trạng thái thật sự đổi; 35% tìm lệnh trên văn bản người đó THẤY mà KHÔNG có quyền (chỗ dễ sai nhất); còn lại gửi bừa.
      const kieu = r();
      const hop = (ng: Nguoi, x: LenhThu): boolean => {
        const thay = x.vb === null || thayVb(ng, x.vb) || (x.vb.xoa && TRONG_RAC.includes(x.loai));
        return kieu < 0.55 ? thay && duocLam(ng, x, that) : kieu >= 0.9 || (x.vb !== null && thay && !duocLam(ng, x, that));
      };
      let m = chon(may);
      let n = that.nguoi.get(m.nguoi);
      let l = n === undefined || n.khoa ? null : sinhLenh(n);
      for (let k = 0; k < 40 && (n === undefined || l === null || !hop(n, l)); k++) {
        m = chon(may);
        n = that.nguoi.get(m.nguoi);
        l = n === undefined || n.khoa ? null : sinhLenh(n);
      }
      if (n === undefined || l === null) continue;
      buoc = `bước ${String(i)}: ${n.vai_tro} ${n.id.slice(-4)} ${l.loai}`;
      const res = await chay(
        new Request(`${GOC}/v1/lenh`, {
          method: 'POST',
          headers: { authorization: `Bearer ${await phienCua(m.thiet_bi)}`, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1' },
          body: JSON.stringify({ v: 1, lenh: [{ khoa: uuid7(), loai: l.loai, ...l.than }] }),
        }),
        MT,
      );
      const chu = await res.text();
      if (res.status !== 200) throw new Error(`${buoc}: ${String(res.status)} ${chu}`);
      const kq = (JSON.parse(chu) as { ket_qua: KetQua[] }).ket_qua[0];
      const thayTruoc = l.vb !== null && thayVb(n, l.vb);
      const duoc = duocLam(n, l, that);
      that = await docThat(dv);
      const bao = (s: string): void => {
        loi.push(`[hạt ${String(hat)}] ${buoc}: ${s} | ${JSON.stringify(l.than)} | ${chu.slice(0, 300)}`);
      };
      if (kq?.ket_qua === 'ap') {
        tk.ap[l.loai] = (tk.ap[l.loai] ?? 0) + 1;
        if (!duoc) bao('được áp dù KHÔNG có quyền');
        if (l.vb !== null && !thayTruoc && !TRONG_RAC.includes(l.loai)) bao('được áp trên văn bản không thấy');
      } else {
        const ma = kq?.ma_loi ?? '?';
        tk.tu_choi[ma] = (tk.tu_choi[ma] ?? 0) + 1;
        if (l.vb !== null && !thayTruoc && !TRONG_RAC.includes(l.loai) && ma !== 'khong_tim_thay') bao(`văn bản không thấy mà trả ${ma}, lộ là có thật`);
        if (l.vb !== null && !phamViXem(n, l.vb) && ma !== 'khong_tim_thay') bao(`ngoài phạm vi mà trả ${ma}`);
      }
      for (const c of await chuKin(n)) if (chu.includes(c)) bao(`kết quả lệnh lộ chữ của bản ghi không được thấy: ${c}`);
    }
    veVet.push(buoc);
    ghiThay();
    // Vài máy kéo ngay, máy khác tụt lại nhiều bước rồi mới kéo.
    for (const m of tapCon(may, 0.3)) await kiemMay(m, buoc);
  }
  if (loi.length === 0) for (const m of may) await kiemMay(m, 'cuối lượt');
  if (loi.length === 0) await quetHet();
  return { loi, tk };
}

describe('thử xâm nhập ma trận quyền theo thời gian', () => {
  const [hatDau = 1, soHat = 3, soBuoc = 150] = (env.XAM_NHAP === '' ? [] : env.XAM_NHAP.split(':')).map(Number);
  it.concurrent.each(Array.from({ length: soHat }, (_x, i) => hatDau + i))('hạt %i: không lộ, không thiếu, không áp lệnh trái quyền', { timeout: 280_000 }, async (hat) => {
    const { loi, tk } = await motLuot(hat, soBuoc);
    expect(loi).toEqual([]);
    // Không rỗng nghĩa: lượt chạy phải thật sự có lệnh được áp, lệnh bị chặn vì quyền và vì không thấy, quyền đổi, bản ghi bị thu hồi.
    expect(Object.values(tk.ap).reduce((a, b) => a + b, 0)).toBeGreaterThan(soBuoc / 8);
    expect(tk.tu_choi['khong_du_quyen'] ?? 0).toBeGreaterThan(0);
    expect(tk.tu_choi['khong_tim_thay'] ?? 0).toBeGreaterThan(0);
    expect(tk.quan_tri).toBeGreaterThan(0);
    expect(tk.quet).toBeGreaterThan(300);
    expect(tk.thu_hoi).toBeGreaterThan(0);
    if (env.XAM_NHAP !== '') console.log(`hạt ${String(hat)}`, JSON.stringify(tk));
  });
});
