// Ma trận quyền sinh tự động (ADR-0022 mục 2.4 luật 5, PLAN TT2): MỌI hành động + MỌI đối tượng xem của quyen.json × MỌI vai trò × MỌI phạm vi.
// Kỳ vọng = dòng cho phép của quyen.json ∩ bảng CHÂN TRỊ điều kiện viết tay ở đây (độc lập với bộ kiểm `quyen.ts`) - test hỏng khi bộ kiểm hiểu
// sai một điều kiện, khi quyen.json thêm điều kiện chưa có trong bảng, hoặc khi bậc vai trò lệch. Phần cuối chạy đầu-cuối qua `/v1/lenh` với
// phiên thật: sai quyền ⇒ 403, không thấy ⇒ 404 giống hệt bản ghi không tồn tại, không lộ trường nào - qua /v1/lenh, /v1/thay-doi, /v1/anh-chup
// (WebSocket dùng cùng hàm kéo - test/dong-bo.test.ts).
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import QUYEN_TEP from '../../docs/api/quyen.json';
import { lenhQuanTri } from '../src/quan-tri';
import { DIEU_KIEN, type NguCanh, type Nguoi, type VaiTro, QUYEN, VAI_TRO, bac, chieuTaiKhoan, duocLam, duocXem, kiemKhuon } from '../src/quyen';
import { goi, guiLo, kichHoat, lenh, phienCua, uuid7 } from './tien-ich';

// ---------- người và phạm vi ----------

const A = 'bp-a';
const B = 'bp-b';
type Ma = 'ct' | 'pa' | 'pb' | 'tbA' | 'tbB' | 'vt' | 'a1' | 'a2' | 'a3' | 'a4' | 'b1' | 'qt';
const NGUOI: Record<Ma, Nguoi> = {
  ct: { id: 'ct', vai_tro: 'lanh_dao', bo_phan: null, phu_trach: [] },
  pa: { id: 'pa', vai_tro: 'lanh_dao', bo_phan: null, phu_trach: [A] },
  pb: { id: 'pb', vai_tro: 'lanh_dao', bo_phan: null, phu_trach: [B] },
  tbA: { id: 'tbA', vai_tro: 'truong_bo_phan', bo_phan: A, phu_trach: [] },
  tbB: { id: 'tbB', vai_tro: 'truong_bo_phan', bo_phan: B, phu_trach: [] },
  vt: { id: 'vt', vai_tro: 'van_thu', bo_phan: A, phu_trach: [] },
  a1: { id: 'a1', vai_tro: 'cong_chuc', bo_phan: A, phu_trach: [] },
  a2: { id: 'a2', vai_tro: 'cong_chuc', bo_phan: A, phu_trach: [] },
  a3: { id: 'a3', vai_tro: 'cong_chuc', bo_phan: A, phu_trach: [] },
  a4: { id: 'a4', vai_tro: 'cong_chuc', bo_phan: A, phu_trach: [] },
  b1: { id: 'b1', vai_tro: 'cong_chuc', bo_phan: B, phu_trach: [] },
  qt: { id: 'qt', vai_tro: 'quan_tri', bo_phan: null, phu_trach: [] },
};

// Văn bản giao bộ phận A: a1 chủ trì, a2 phối hợp, a3 được chia sẻ; a4 cùng bộ phận nhưng không liên quan; b1 khác bộ phận.
interface Vb {
  bo_phan_chu_tri: string;
  bo_phan_phoi_hop: string[];
  nguoi_chu_tri: string;
  nguoi_phoi_hop: string[];
  chia_se: string[];
  lanh_dao_chi_dao: string | null;
}
const VB_A: Vb = { bo_phan_chu_tri: A, bo_phan_phoi_hop: [], nguoi_chu_tri: 'a1', nguoi_phoi_hop: ['a2'], chia_se: ['a3'], lanh_dao_chi_dao: null };
// Văn bản bộ phận B có lãnh đạo PA chỉ đạo (PA thấy dù không phụ trách B).
const VB_B_PA: Vb = { ...VB_A, bo_phan_chu_tri: B, nguoi_chu_tri: 'b1', nguoi_phoi_hop: [], chia_se: [], lanh_dao_chi_dao: 'pa' };
// Văn bản chỉ phối hợp bộ phận A.
const VB_PH_A: Vb = { ...VB_A, bo_phan_chu_tri: B, bo_phan_phoi_hop: [A], nguoi_chu_tri: 'b1', nguoi_phoi_hop: [], chia_se: [] };

const BAY = 1_800_000_000_000;
const GIO = 3600 * 1000;

interface PhamVi {
  ten: string;
  c: NguCanh;
}

const PHAM_VI: PhamVi[] = [
  { ten: 'moi (không văn bản)', c: {} },
  { ten: 'văn bản bộ phận A', c: { van_ban: VB_A } },
  { ten: 'văn bản B, PA chỉ đạo', c: { van_ban: VB_B_PA } },
  { ten: 'văn bản B, A phối hợp', c: { van_ban: VB_PH_A } },
  { ten: 'đôn đốc gửi a1 trên văn bản A', c: { van_ban: VB_A, nguoi_nhan: 'a1' } },
  { ten: 'tệp a2 tải 1 giờ trước', c: { van_ban: VB_A, tep: { nguoi_tai_len: 'a2', tai_len_luc: BAY - GIO }, luc: BAY } },
  { ten: 'tệp a2 tải 25 giờ trước', c: { van_ban: VB_A, tep: { nguoi_tai_len: 'a2', tai_len_luc: BAY - 25 * GIO }, luc: BAY } },
  { ten: 'thiết bị của a1', c: { chu: 'a1' } },
  ...(['quan_tri', 'lanh_dao', 'truong_bo_phan', 'van_thu', 'cong_chuc'] as VaiTro[]).map((v) => ({ ten: `tài khoản đích ${v}`, c: { dich: { id: `dich-${v}`, vai_tro: v } } })),
  { ten: 'đổi cong_chuc thành lanh_dao', c: { dich: { id: 'dich-cc', vai_tro: 'cong_chuc' }, vai_tro_moi: 'lanh_dao' } },
  { ten: 'đổi cong_chuc thành quan_tri', c: { dich: { id: 'dich-cc', vai_tro: 'cong_chuc' }, vai_tro_moi: 'quan_tri' } },
  { ten: 'đích là chính người hỏi', c: { dich: { id: '__chinh_minh__', vai_tro: 'cong_chuc' } } },
];

// Bậc viết tay (ADR-0022 mục 2.4) - lệch với quyen.json ⇒ test đỏ.
const BAC: Record<VaiTro, number> = { quan_tri: 40, lanh_dao: 30, truong_bo_phan: 20, van_thu: 20, cong_chuc: 10 };

// BẢNG CHÂN TRỊ: điều kiện nào ĐÚNG cho người hỏi trong phạm vi - viết theo câu mô tả `dieu_kien` của quyen.json, KHÔNG gọi bộ kiểm.
function chanTri(ma: Ma, pv: PhamVi): Set<string> {
  const n = NGUOI[ma];
  const c = pv.c;
  const dung = new Set<string>(['moi']);
  const vb = c.van_ban as Vb | undefined;
  if (vb !== undefined) {
    if (n.vai_tro === 'lanh_dao') {
      const trong = n.phu_trach.length === 0 || n.phu_trach.includes(vb.bo_phan_chu_tri) || vb.bo_phan_phoi_hop.some((b: string) => n.phu_trach.includes(b));
      if (trong || vb.lanh_dao_chi_dao === n.id) dung.add('lanh_dao_pham_vi');
    }
    if (n.bo_phan !== null && (vb.bo_phan_chu_tri === n.bo_phan || vb.bo_phan_phoi_hop.includes(n.bo_phan))) dung.add('bo_phan');
    if (vb.nguoi_chu_tri === n.id || vb.nguoi_phoi_hop.includes(n.id) || vb.chia_se.includes(n.id)) dung.add('lien_quan');
    if (vb.nguoi_chu_tri === n.id) dung.add('chu_tri');
    if (vb.nguoi_chu_tri === n.id || vb.nguoi_phoi_hop.includes(n.id)) dung.add('xu_ly');
  }
  if (c.nguoi_nhan === n.id) dung.add('nguoi_nhan');
  if (c.tep?.nguoi_tai_len === n.id && (c.luc ?? 0) - c.tep.tai_len_luc <= 24 * GIO) dung.add('nguoi_tai_len');
  if (c.chu === n.id) dung.add('ban_than');
  if (c.dich !== undefined) {
    const dich = c.dich.id === '__chinh_minh__' ? n.id : c.dich.id;
    if (dich !== n.id && BAC[c.dich.vai_tro] < BAC[n.vai_tro] && (c.vai_tro_moi === undefined || BAC[c.vai_tro_moi] < BAC[n.vai_tro])) dung.add('thap_hon');
  }
  return dung;
}

function ngCanh(ma: Ma, pv: PhamVi): NguCanh {
  if (pv.c.dich?.id === '__chinh_minh__') return { ...pv.c, dich: { id: NGUOI[ma].id, vai_tro: pv.c.dich.vai_tro } };
  return pv.c;
}

describe('ma trận quyền sinh từ quyen.json', () => {
  it('bậc vai trò trong quyen.json đúng ADR-0022; mọi điều kiện của tệp có trong bảng chân trị', () => {
    for (const v of VAI_TRO) expect(bac(v), v).toBe(BAC[v]);
    expect(Object.keys((QUYEN_TEP as { dieu_kien: object }).dieu_kien).sort()).toEqual([...DIEU_KIEN].sort());
  });

  it('MỌI hành động × MỌI vai trò × MỌI phạm vi: bộ kiểm = quyen.json ∩ bảng chân trị', () => {
    let so = 0;
    const sai: string[] = [];
    for (const [ten, h] of Object.entries(QUYEN.hanh_dong)) {
      for (const ma of Object.keys(NGUOI) as Ma[]) {
        for (const pv of PHAM_VI) {
          const dung = chanTri(ma, pv);
          const ky = (h.cho_phep[NGUOI[ma].vai_tro] ?? []).some((d) => dung.has(d));
          const thuc = duocLam(ten, NGUOI[ma], ngCanh(ma, pv));
          so++;
          if (ky !== thuc) sai.push(`${ten} / ${ma} / ${pv.ten}: kỳ vọng ${String(ky)}, bộ kiểm ${String(thuc)}`);
        }
      }
    }
    expect(sai).toEqual([]);
    expect(so).toBeGreaterThan(30 * 12 * 15);
  });

  it('MỌI đối tượng xem × MỌI vai trò × MỌI phạm vi', () => {
    const sai: string[] = [];
    const xem = QUYEN_TEP.xem as Record<string, unknown>;
    for (const doiTuong of Object.keys(xem)) {
      for (const ma of Object.keys(NGUOI) as Ma[]) {
        for (const pv of PHAM_VI) {
          const dung = chanTri(ma, pv);
          const dong = xem[doiTuong];
          // "Theo văn bản" ⇒ dùng dòng xem văn bản.
          const bang = (typeof dong === 'string' ? xem['van_ban'] : dong) as Record<string, string[]>;
          const ky = (bang[NGUOI[ma].vai_tro] ?? []).some((d) => dung.has(d));
          const thuc = duocXem(doiTuong as Parameters<typeof duocXem>[0], NGUOI[ma], ngCanh(ma, pv));
          if (ky !== thuc) sai.push(`xem ${doiTuong} / ${ma} / ${pv.ten}: kỳ vọng ${String(ky)}, bộ kiểm ${String(thuc)}`);
        }
      }
    }
    expect(sai).toEqual([]);
  });

  it('các ô then chốt (đọc bằng mắt): ai thấy văn bản bộ phận A', () => {
    const thay = (Object.keys(NGUOI) as Ma[]).filter((m) => duocXem('van_ban', NGUOI[m], { van_ban: VB_A }));
    expect(thay.sort()).toEqual(['a1', 'a2', 'a3', 'ct', 'pa', 'tbA', 'vt'].sort());
    // Quản trị bậc cao nhất nhưng KHÔNG thấy văn bản.
    expect(duocXem('van_ban', NGUOI.qt, { van_ban: VB_A })).toBe(false);
    expect(duocXem('van_ban', NGUOI.pa, { van_ban: VB_B_PA })).toBe(true);
    expect(duocXem('van_ban', NGUOI.pb, { van_ban: VB_A })).toBe(false);
  });

  it('thiếu ngữ cảnh ⇒ từ chối (mặc định từ chối), hành động lạ ⇒ từ chối', () => {
    expect(duocLam('sua_thong_tin_so', NGUOI.ct, {})).toBe(false);
    expect(duocLam('xac_nhan_da_xem', NGUOI.a1, { van_ban: VB_A })).toBe(false);
    expect(duocLam('khoa_tai_khoan', NGUOI.qt, {})).toBe(false);
    expect(duocLam('xoa_tep', NGUOI.a2, { van_ban: VB_A })).toBe(false);
    expect(duocLam('khong_co', NGUOI.ct, { van_ban: VB_A })).toBe(false);
    expect(duocLam('__proto__', NGUOI.ct, { van_ban: VB_A })).toBe(false);
  });

  it('tài khoản: mọi vai trò thấy danh bạ, chỉ quản trị thấy trạng thái khoá, thiết bị, lần đăng nhập cuối', () => {
    const tk = { id: 'x', ho_ten: 'A', vai_tro: 'cong_chuc', trang_thai: 'khoa', dang_nhap_luc: 1, thiet_bi: ['t'] };
    expect(chieuTaiKhoan(NGUOI.qt, tk)).toEqual(tk);
    for (const m of ['ct', 'tbA', 'vt', 'a1'] as Ma[]) expect(chieuTaiKhoan(NGUOI[m], tk), m).toEqual({ id: 'x', ho_ten: 'A', vai_tro: 'cong_chuc' });
  });

  it('quyen.json hỏng ⇒ nạp lỗi (không bao giờ cho phép mặc định)', () => {
    const goc = JSON.parse(JSON.stringify(QUYEN_TEP)) as Record<string, Record<string, unknown>>;
    const hong = (sua: (q: Record<string, Record<string, unknown>>) => void): (() => unknown) => {
      const q = JSON.parse(JSON.stringify(goc)) as Record<string, Record<string, unknown>>;
      sua(q);
      return () => kiemKhuon(q);
    };
    expect(hong(() => undefined)).not.toThrow();
    const choPhep = (q: Record<string, Record<string, unknown>>): Record<string, string[]> =>
      ((q['hanh_dong'] as Record<string, { cho_phep: Record<string, string[]> } | undefined>)['tao_van_ban']?.cho_phep ?? {});
    expect(hong((q) => (choPhep(q)['van_thu'] = ['tat_ca']))).toThrow(/điều kiện lạ/);
    expect(hong((q) => (choPhep(q)['chu_tich'] = ['moi']))).toThrow();
    expect(hong((q) => ((q['dieu_kien'] as Record<string, string>)['moi_them'] = 'x'))).toThrow(/chưa biết/);
    expect(hong((q) => delete (q['xem'] as Record<string, unknown>)['nhac'])).toThrow();
    expect(hong((q) => ((q['hanh_dong'] as Record<string, Record<string, unknown>>)['chia_se'] = { doi_tuong: 'bang_la', cho_phep: {} }))).toThrow();
    expect(hong((q) => ((q['vai_tro'] as Record<string, unknown>)['cong_chuc'] = { bac: '10' }))).toThrow();
  });
});

// ---------- đầu-cuối qua /v1/lenh với phiên thật ----------

interface DonViMaTran {
  dv: string;
  bp: { a: string; b: string };
  tk: Record<Ma, string>;
  tb: Record<Ma, string>;
}

async function donViMaTran(): Promise<DonViMaTran> {
  const dv = uuid7();
  const bp = { a: uuid7(), b: uuid7() };
  const tk = Object.fromEntries((Object.keys(NGUOI) as Ma[]).map((m) => [m, uuid7()])) as Record<Ma, string>;
  const bpThat = (x: string | null): string | null => (x === A ? bp.a : x === B ? bp.b : null);
  const r = await goi('/thu/don-vi', {
    v: 1,
    don_vi: { id: dv, ten: 'THỬ Ma trận' },
    bo_phan: [
      { id: bp.a, ten: 'A' },
      { id: bp.b, ten: 'B' },
    ],
    tai_khoan: (Object.keys(NGUOI) as Ma[]).map((m) => ({
      id: tk[m],
      ho_ten: `Người ${m}`,
      vai_tro: NGUOI[m].vai_tro,
      bo_phan: bpThat(NGUOI[m].bo_phan),
      phu_trach: NGUOI[m].phu_trach.map((p) => bpThat(p)),
    })),
  });
  if (r.status !== 201) throw new Error(await r.text());
  const tb = {} as Record<Ma, string>;
  for (const m of Object.keys(NGUOI) as Ma[]) {
    tb[m] = (await kichHoat(dv, tk[m])).id;
    await phienCua(tb[m]);
  }
  return { dv, bp, tk, tb };
}

const BI_MAT = 'Trích yếu riêng của việc bộ phận A';

describe('đầu-cuối: không lộ tồn tại, không lộ trường', () => {
  it('văn bản giao a1 (chủ trì), a2 (phối hợp): sửa sổ qua /v1/lenh đúng 404/403/ap theo ma trận; người không thấy nhận câu trả lời GIỐNG HỆT bản ghi không tồn tại', async () => {
    const m = await donViMaTran();
    const id = uuid7();
    const [tao] = await lenh(m.tb.ct, {
      loai: 'tao_van_ban',
      id,
      du_lieu: { chieu: 'den', trich_yeu: BI_MAT, bo_phan_chu_tri: m.bp.a, nguoi_chu_tri: m.tk.a1, nguoi_phoi_hop: [m.tk.a2], han_xu_ly: '2099-01-01' },
    });
    expect(tao?.ket_qua).toBe('ap');
    // Văn bản thật (không chia sẻ a3 vì lệnh chia_se mở ở TT4): phạm vi như VB_A trừ chia_se.
    const vb = { ...VB_A, chia_se: [] };
    let ver = 1;
    for (const ma of Object.keys(NGUOI) as Ma[]) {
      const pv = { ten: 'e2e', c: { van_ban: vb } };
      const thay = (QUYEN_TEP.xem.van_ban as Record<string, string[]>)[NGUOI[ma].vai_tro]?.some((d) => chanTri(ma, pv).has(d)) ?? false;
      const duoc = (QUYEN.hanh_dong['sua_thong_tin_so']?.cho_phep[NGUOI[ma].vai_tro] ?? []).some((d) => chanTri(ma, pv).has(d));
      const sua = await guiLo(m.tb[ma], { v: 1, lenh: [{ khoa: uuid7(), loai: 'sua_thong_tin_so', id, base_version: ver, du_lieu: { ghi_chu_so: `ghi ${ma}` } }] });
      const kq = await sua.text();
      const khongCo = await guiLo(m.tb[ma], { v: 1, lenh: [{ khoa: uuid7(), loai: 'sua_thong_tin_so', id: uuid7(), base_version: 1, du_lieu: { ghi_chu_so: 'x' } }] });
      const kqKhongCo = await khongCo.text();
      const chuan = (s: string): string => s.replace(/"khoa":"[^"]+"/g, '"khoa":"K"');
      if (!thay) {
        expect(chuan(kq), ma).toBe(chuan(kqKhongCo));
        expect(kq, ma).toContain('"ma_loi":"khong_tim_thay"');
        expect(kq, ma).not.toContain(BI_MAT);
      } else if (!duoc) {
        expect(kq, ma).toContain('"ma_loi":"khong_du_quyen"');
        expect(kq, ma).not.toContain(BI_MAT);
      } else {
        expect(kq, ma).toContain('"ket_qua":"ap"');
        ver++;
      }
    }
  });

  it('thay-doi + anh-chup (TT3): người không thấy KHÔNG nhận id hay trường nào của văn bản, kể cả sau khi văn bản đổi; người thấy nhận đủ', async () => {
    const m = await donViMaTran();
    const id = uuid7();
    const [tao] = await lenh(m.tb.ct, {
      loai: 'tao_van_ban',
      id,
      du_lieu: { chieu: 'den', trich_yeu: BI_MAT, bo_phan_chu_tri: m.bp.a, nguoi_chu_tri: m.tk.a1, nguoi_phoi_hop: [m.tk.a2], han_xu_ly: '2099-01-01' },
    });
    expect(tao?.ket_qua).toBe('ap');
    // Một lần đổi sau tạo: thay đổi người không thấy cũng không được lộ qua thay-doi.
    expect((await lenh(m.tb.vt, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { ghi_chu_so: BI_MAT } }))[0]?.ket_qua).toBe('ap');
    const vb = { ...VB_A, chia_se: [] };
    for (const ma of Object.keys(NGUOI) as Ma[]) {
      const pv = { ten: 'e2e', c: { van_ban: vb } };
      const thay = (QUYEN_TEP.xem.van_ban as Record<string, string[]>)[NGUOI[ma].vai_tro]?.some((d) => chanTri(ma, pv).has(d)) ?? false;
      const phien = await phienCua(m.tb[ma]);
      for (const duong of ['/v1/thay-doi?tu=0', '/v1/anh-chup']) {
        const r = await goi(duong, undefined, { khoa: phien });
        expect(r.status, `${ma} ${duong}`).toBe(200);
        const t = await r.text();
        if (thay) expect(t, `${ma} ${duong}`).toContain(BI_MAT);
        else {
          expect(t, `${ma} ${duong}`).not.toContain(BI_MAT);
          expect(t, `${ma} ${duong}`).not.toContain(id);
        }
      }
    }
  });

  it('khác đơn vị: thiết bị đơn vị khác KHÔNG chạm được văn bản (cùng id) - 404 như không tồn tại', async () => {
    const m = await donViMaTran();
    const khac = await donViMaTran();
    const id = uuid7();
    await lenh(m.tb.vt, { loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: BI_MAT } });
    for (const ma of ['ct', 'vt'] as Ma[]) {
      const [k] = await lenh(khac.tb[ma], { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'chiếm' } });
      expect(k).toEqual({ khoa: k?.khoa, ket_qua: 'tu_choi', ma_loi: 'khong_tim_thay' });
    }
  });

  it('lệnh gửi lại (trung) chiếu theo quyền HIỆN TẠI: mất phạm vi ⇒ không kèm bản ghi', async () => {
    const m = await donViMaTran();
    const id = uuid7();
    const khoa = uuid7();
    const l = { khoa, loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: BI_MAT, bo_phan_chu_tri: m.bp.a } };
    const [dau] = await lenh(m.tb.pa, l);
    expect(dau?.ban_ghi?.['trich_yeu']).toBe(BI_MAT);
    const [lai] = await lenh(m.tb.pa, l);
    expect(lai).toMatchObject({ ket_qua: 'trung', seq: dau?.seq });
    expect(lai?.ban_ghi?.['trich_yeu']).toBe(BI_MAT);
    // Quản trị đổi phụ trách của PA sang B ⇒ PA hết thấy văn bản A.
    await lenhQuanTri(env, { loai: 'he_thong', id: 'chu-test' }, m.dv, { loai: 'sua_tai_khoan', id: m.tk.pa, thay: { phu_trach: [m.bp.b] } });
    const r = await guiLo(m.tb.pa, { v: 1, lenh: [l] });
    const t = await r.text();
    expect(t).toContain('"ket_qua":"trung"');
    expect(t).not.toContain(BI_MAT);
    expect(t).not.toContain('ban_ghi');
  });
});

describe('lãnh đạo phụ trách tạo văn bản (phát hiện TT1)', () => {
  it('không đặt bộ phận trong phạm vi ⇒ khong_du_quyen; bộ phận chủ trì/phối hợp trong phạm vi hoặc tự chỉ đạo ⇒ áp và thấy được', async () => {
    const m = await donViMaTran();
    const tao = async (them: Record<string, unknown>): Promise<string> =>
      (await lenh(m.tb.pa, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc', ...them } }))[0]?.ma_loi ?? 'ap';
    expect(await tao({})).toBe('khong_du_quyen');
    expect(await tao({ bo_phan_chu_tri: m.bp.b })).toBe('khong_du_quyen');
    expect(await tao({ lanh_dao_chi_dao: m.tk.ct })).toBe('khong_du_quyen');
    expect(await tao({ bo_phan_chu_tri: m.bp.a })).toBe('ap');
    expect(await tao({ bo_phan_phoi_hop: [m.bp.a] })).toBe('ap');
    expect(await tao({ lanh_dao_chi_dao: m.tk.pa })).toBe('ap');
    // Bộ phận chủ trì ngoài phạm vi ⇒ từ chối, kể cả khi tự chỉ đạo hoặc có bộ phận phối hợp trong phạm vi (quyen.json ghi chú tao_van_ban).
    expect(await tao({ bo_phan_chu_tri: m.bp.b, bo_phan_phoi_hop: [m.bp.a] })).toBe('khong_du_quyen');
    expect(await tao({ bo_phan_chu_tri: m.bp.b, lanh_dao_chi_dao: m.tk.pa })).toBe('khong_du_quyen');
    // Chủ tịch (không phụ trách) tạo không cần gì thêm.
    expect((await lenh(m.tb.ct, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc' } }))[0]?.ket_qua).toBe('ap');
  });

  it('ràng buộc giao việc: chủ trì phải thuộc bộ phận chủ trì, người phải hoạt động, lãnh đạo chỉ đạo phải là lãnh đạo, hạn ≥ ngày đến', async () => {
    const m = await donViMaTran();
    const tao = async (tb: string, them: Record<string, unknown>): Promise<string> =>
      (await lenh(tb, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc', ...them } }))[0]?.ma_loi ?? 'ap';
    expect(await tao(m.tb.ct, { bo_phan_chu_tri: m.bp.a, nguoi_chu_tri: m.tk.b1 })).toBe('nguoi_khong_hop_le');
    expect(await tao(m.tb.ct, { nguoi_chu_tri: m.tk.a1 })).toBe('nguoi_khong_hop_le');
    expect(await tao(m.tb.ct, { lanh_dao_chi_dao: m.tk.a1 })).toBe('nguoi_khong_hop_le');
    expect(await tao(m.tb.ct, { nguoi_phoi_hop: [uuid7()] })).toBe('nguoi_khong_hop_le');
    expect(await tao(m.tb.ct, { bo_phan_chu_tri: uuid7() })).toBe('du_lieu_sai');
    expect(await tao(m.tb.ct, { bo_phan_chu_tri: m.bp.a, bo_phan_phoi_hop: [m.bp.a] })).toBe('du_lieu_sai');
    expect(await tao(m.tb.ct, { ngay_den: '2026-12-20', han_xu_ly: '2026-12-19' })).toBe('han_sai');
    expect(await tao(m.tb.ct, { y_kien_chi_dao: 'Xử lý theo chế độ MẬT' })).toBe('nghi_van_ban_mat');
    await lenhQuanTri(env, { loai: 'he_thong', id: 'chu-test' }, m.dv, { loai: 'khoa_tai_khoan', id: m.tk.a2, khoa: true });
    expect(await tao(m.tb.ct, { nguoi_phoi_hop: [m.tk.a2] })).toBe('nguoi_khong_hop_le');
    expect(await tao(m.tb.ct, { bo_phan_chu_tri: m.bp.a, nguoi_chu_tri: m.tk.a1, ngay_den: '2026-12-20', han_xu_ly: '2026-12-20' })).toBe('ap');
  });

  it('văn thư chỉ ghi trường phân phối (không hạn, không người cụ thể); công chức không ghi trường giao việc nào', async () => {
    const m = await donViMaTran();
    const tao = async (tb: string, them: Record<string, unknown>): Promise<string> =>
      (await lenh(tb, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'Việc', ...them } }))[0]?.ma_loi ?? 'ap';
    expect(await tao(m.tb.vt, { han_xu_ly: '2099-01-01' })).toBe('truong_la');
    expect(await tao(m.tb.vt, { nguoi_chu_tri: m.tk.a1 })).toBe('truong_la');
    expect(await tao(m.tb.vt, { bo_phan_chu_tri: m.bp.b, lanh_dao_chi_dao: m.tk.pb, y_kien_chi_dao: 'Giao Địa chính' })).toBe('ap');
    expect(await tao(m.tb.a1, { bo_phan_chu_tri: m.bp.a })).toBe('khong_du_quyen');
  });
});
