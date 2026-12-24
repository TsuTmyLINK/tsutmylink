// Đồng bộ (TT3, dong-bo.md mục 4): kéo thay đổi lọc quyền, thu hồi chỉ tới người từng thấy, `410` khi quyền đổi / con trỏ quá cũ, ảnh chụp
// theo trang, nén nhật ký thay đổi, WebSocket Hibernation (đẩy đã chiếu theo từng phiên, đóng 4401/4409/4000/4400). Lệnh giao việc mở ở TT3
// để có thay đổi phạm vi xem thật.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi } from '../src/don-vi';
import { maConTro } from '../src/dong-bo';
import { LUOC_DO } from '../src/luoc-do';
import { lenhQuanTri } from '../src/quan-tri';
import { GOC, chay, goi, lenh, phienCua, taoDonViGia, trangThai, uuid7, type DonViGia } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-test' } as const;
const VB = { chieu: 'den', so_ky_hieu: '7/UBND', ngay_den: '2026-12-21', co_quan_ban_hanh: 'UBND huyện', trich_yeu: 'Đồng bộ thử', do_khan: 0 };

interface PhanTu {
  loai: 'ban_ghi' | 'thu_hoi' | 'xoa';
  kieu: string;
  id: string;
  seq: number;
  version?: number;
  du_lieu?: Record<string, unknown>;
}

interface Keo {
  thay_doi: PhanTu[];
  den: number;
  con_nua: boolean;
}

async function keoTho(thietBi: string, truyVan: string): Promise<Response> {
  return goi(`/v1/thay-doi?${truyVan}`, undefined, { khoa: await phienCua(thietBi) });
}

async function keo(thietBi: string, tu: number, gioiHan?: number): Promise<Keo> {
  const r = await keoTho(thietBi, `tu=${String(tu)}${gioiHan === undefined ? '' : `&gioi_han=${String(gioiHan)}`}`);
  if (r.status !== 200) throw new Error(`kéo: ${String(r.status)} ${await r.text()}`);
  return r.json<Keo>();
}

// Kéo hết (theo trang) từ `tu`.
async function keoHet(thietBi: string, tu: number): Promise<Keo> {
  const ra: PhanTu[] = [];
  let den = tu;
  for (;;) {
    const k = await keo(thietBi, den);
    ra.push(...k.thay_doi);
    den = k.den;
    if (!k.con_nua) return { thay_doi: ra, den, con_nua: false };
  }
}

function vanBan(ds: PhanTu[]): Map<string, PhanTu['loai']> {
  return new Map(ds.filter((p) => p.kieu === 'van_ban').map((p) => [p.id, p.loai]));
}

function stub(dv: DonViGia): DurableObjectStub<DonVi> {
  return env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
}

// Đơn vị giả + văn bản A (chủ trì bộ phận a, người chủ trì công chức a) + văn bản B (chủ trì bộ phận b). Mọi thiết bị kéo xong tới hiện tại.
async function chuanBi(): Promise<{ dv: DonViGia; a: string; b: string }> {
  const dv = await taoDonViGia();
  const a = uuid7();
  const b = uuid7();
  const kq = await lenh(
    dv.tb.chu_tich,
    { loai: 'tao_van_ban', id: a, du_lieu: { ...VB, bo_phan_chu_tri: dv.bp.a, nguoi_chu_tri: dv.tk.cong_chuc_a } },
    { loai: 'tao_van_ban', id: b, du_lieu: { ...VB, bo_phan_chu_tri: dv.bp.b } },
  );
  expect(kq.map((k) => k.ket_qua)).toEqual(['ap', 'ap']);
  return { dv, a, b };
}

describe('GET /v1/thay-doi', () => {
  it('chỉ trả bản ghi người kéo được thấy, đã chiếu trường; `den` tiến qua thay đổi không thấy', async () => {
    const { dv, a, b } = await chuanBi();
    const tt = await trangThai(dv.don_vi);
    const cc = await keoHet(dv.tb.cong_chuc_a, 0);
    expect(cc.den).toBe(tt.seq);
    expect(vanBan(cc.thay_doi)).toEqual(new Map([[a, 'ban_ghi']]));
    const pho = await keoHet(dv.tb.pho_ct_b, 0);
    expect(vanBan(pho.thay_doi)).toEqual(new Map([[b, 'ban_ghi']]));
    const truong = await keoHet(dv.tb.truong_a, 0);
    expect(vanBan(truong.thay_doi)).toEqual(new Map([[a, 'ban_ghi']]));
    const vt = await keoHet(dv.tb.van_thu, 0);
    expect(vanBan(vt.thay_doi)).toEqual(new Map([[a, 'ban_ghi'], [b, 'ban_ghi']]));
    // Danh bạ: mọi vai trò thấy tài khoản nhưng không thấy trường chỉ quản trị; bộ phận + đơn vị ai cũng thấy.
    const tk = cc.thay_doi.filter((p) => p.kieu === 'tai_khoan');
    expect(tk.length).toBe(5);
    for (const p of tk) {
      expect(Object.keys(p.du_lieu ?? {})).not.toContain('trang_thai');
      expect(Object.keys(p.du_lieu ?? {})).not.toContain('quyen_seq');
      expect(Array.isArray(p.du_lieu?.['phu_trach'])).toBe(true);
    }
    expect(cc.thay_doi.filter((p) => p.kieu === 'bo_phan').length).toBe(2);
    expect(cc.thay_doi.filter((p) => p.kieu === 'don_vi').length).toBe(1);
    // Thiết bị, mã kích hoạt không bao giờ đi qua đồng bộ.
    expect(new Set(cc.thay_doi.map((p) => p.kieu))).toEqual(new Set(['don_vi', 'bo_phan', 'tai_khoan', 'van_ban']));
  });

  it('theo trang: gioi_han nhỏ ⇒ con_nua, den tăng dần, ghép lại đủ', async () => {
    const { dv } = await chuanBi();
    const het = await keoHet(dv.tb.van_thu, 0);
    let den = 0;
    let so = 0;
    for (let i = 0; i < 100; i++) {
      const k = await keo(dv.tb.van_thu, den, 3);
      so += k.thay_doi.length;
      expect(k.den).toBeGreaterThan(den);
      den = k.den;
      if (!k.con_nua) break;
    }
    expect(den).toBe(het.den);
    expect(so).toBeGreaterThanOrEqual(het.thay_doi.length);
  });

  it('một bản ghi đổi nhiều lần trong trang ⇒ một phần tử, trạng thái hiện tại', async () => {
    const { dv, a } = await chuanBi();
    const tu = (await keoHet(dv.tb.cong_chuc_a, 0)).den;
    for (const ty of ['Lần 1', 'Lần 2', 'Lần 3']) {
      const v = (await keoHet(dv.tb.van_thu, 0)).thay_doi.find((p) => p.id === a)?.version ?? 0;
      expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: a, base_version: v, du_lieu: { trich_yeu: ty } }))[0]?.ket_qua).toBe('ap');
    }
    const k = await keo(dv.tb.cong_chuc_a, tu);
    expect(k.thay_doi.length).toBe(1);
    expect(k.thay_doi[0]).toMatchObject({ loai: 'ban_ghi', id: a, version: 4 });
    expect(k.thay_doi[0]?.du_lieu?.['trich_yeu']).toBe('Lần 3');
  });

  it('giao lại việc ⇒ người mất quyền nhận thu_hoi, người được giao nhận bản ghi, người chưa từng thấy không nhận gì', async () => {
    const { dv, a, b } = await chuanBi();
    const tu = (await trangThai(dv.don_vi)).seq;
    // Chủ tịch chuyển A sang bộ phận b, bỏ người chủ trì.
    const [k] = await lenh(dv.tb.chu_tich, { loai: 'giao_viec', id: a, base_version: 1, du_lieu: { bo_phan_chu_tri: dv.bp.b, nguoi_chu_tri: null } });
    expect(k?.ket_qua).toBe('ap');
    expect(vanBan((await keo(dv.tb.cong_chuc_a, tu)).thay_doi)).toEqual(new Map([[a, 'thu_hoi']]));
    expect(vanBan((await keo(dv.tb.truong_a, tu)).thay_doi)).toEqual(new Map([[a, 'thu_hoi']]));
    expect(vanBan((await keo(dv.tb.pho_ct_b, tu)).thay_doi)).toEqual(new Map([[a, 'ban_ghi']]));
    // Văn bản B đổi: công chức a chưa từng thấy B ⇒ không có phần tử nào, `den` vẫn tiến.
    const tu2 = (await trangThai(dv.don_vi)).seq;
    expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: b, base_version: 1, du_lieu: { trich_yeu: 'B đổi' } }))[0]?.ket_qua).toBe('ap');
    const kc = await keo(dv.tb.cong_chuc_a, tu2);
    expect(kc.thay_doi).toEqual([]);
    expect(kc.den).toBe(tu2 + 1);
    // Kéo từ đầu (con trỏ 0): A từng thấy ở trạng thái đầu ⇒ thu_hoi; B chưa từng ⇒ không có.
    expect(vanBan((await keoHet(dv.tb.cong_chuc_a, 0)).thay_doi)).toEqual(new Map([[a, 'thu_hoi']]));
  });

  it('giao việc: lãnh đạo phụ trách không giao bộ phận ngoài phạm vi; văn thư phân phối không chọn người; ràng buộc tham chiếu', async () => {
    const { dv, b } = await chuanBi();
    const [k1] = await lenh(dv.tb.pho_ct_b, { loai: 'giao_viec', id: b, base_version: 1, du_lieu: { bo_phan_chu_tri: dv.bp.a } });
    expect(k1).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'khong_du_quyen' });
    const [k2] = await lenh(dv.tb.van_thu, { loai: 'phan_phoi', id: b, base_version: 1, du_lieu: { nguoi_chu_tri: dv.tk.cong_chuc_a } });
    expect(k2).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'truong_la' });
    const [k3] = await lenh(dv.tb.chu_tich, { loai: 'giao_viec', id: b, base_version: 1, du_lieu: { nguoi_chu_tri: dv.tk.cong_chuc_a } });
    expect(k3).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'nguoi_khong_hop_le' });
    const [k4] = await lenh(dv.tb.cong_chuc_a, { loai: 'giao_viec', id: b, base_version: 1, du_lieu: { y_kien_chi_dao: 'x' } });
    expect(k4).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'khong_tim_thay' });
    const [k5] = await lenh(dv.tb.van_thu, { loai: 'phan_phoi', id: b, base_version: 1, du_lieu: { bo_phan_chu_tri: dv.bp.a, y_kien_chi_dao: 'Giao VP' } });
    expect(k5?.ket_qua).toBe('ap');
  });

  it('quyền của chính người kéo đổi ⇒ 410 can_tai_lai với con trỏ cũ; ảnh chụp mới rồi kéo tiếp được', async () => {
    const { dv } = await chuanBi();
    const tu = (await keoHet(dv.tb.cong_chuc_a, 0)).den;
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.cong_chuc_a, thay: { bo_phan: dv.bp.b } });
    const r = await keoTho(dv.tb.cong_chuc_a, `tu=${String(tu)}`);
    expect(r.status).toBe(410);
    expect(await r.json()).toEqual({ v: 1, loi: 'can_tai_lai' });
    const anh = await goi('/v1/anh-chup', undefined, { khoa: await phienCua(dv.tb.cong_chuc_a) });
    expect(anh.status).toBe(200);
    const { seq } = await anh.json<{ seq: number }>();
    expect((await keoTho(dv.tb.cong_chuc_a, `tu=${String(seq)}`)).status).toBe(200);
  });

  it('khuôn truy vấn chặt: thiếu tu, số lạ, tham số lạ, gioi_han ngoài 1..500, tu vượt seq', async () => {
    const { dv } = await chuanBi();
    const seq = (await trangThai(dv.don_vi)).seq;
    const sai: [string, string][] = [
      ['', 'du_lieu_sai'],
      ['tu=-1', 'du_lieu_sai'],
      ['tu=01', 'du_lieu_sai'],
      ['tu=1e3', 'du_lieu_sai'],
      ['tu=0&gioi_han=0', 'du_lieu_sai'],
      ['tu=0&gioi_han=501', 'du_lieu_sai'],
      ['tu=0&x=1', 'truong_la'],
      ['tu=0&tu=1', 'du_lieu_sai'],
    ];
    for (const [q, ma] of sai) {
      const r = await keoTho(dv.tb.van_thu, q);
      expect(r.status, q).toBe(400);
      expect((await r.json<{ loi: string }>()).loi, q).toBe(ma);
    }
    // Con trỏ vượt seq (vd. đơn vị vừa khôi phục từ bản sao lưu cũ hơn) ⇒ tải lại, không 400.
    expect((await keoTho(dv.tb.van_thu, `tu=${String(seq + 1)}`)).status).toBe(410);
  });

  it('lãnh đạo phụ trách: không giao việc trong văn bản có bộ phận chủ trì ngoài phạm vi, không gỡ bộ phận đó (rà độc lập PR #144)', async () => {
    const { dv } = await chuanBi();
    // Văn bản chủ trì bộ phận a, phó chủ tịch (phụ trách b) thấy vì b phối hợp.
    const id = uuid7();
    expect((await lenh(dv.tb.chu_tich, { loai: 'tao_van_ban', id, du_lieu: { ...VB, bo_phan_chu_tri: dv.bp.a, bo_phan_phoi_hop: [dv.bp.b] } }))[0]?.ket_qua).toBe('ap');
    for (const du_lieu of [{ nguoi_chu_tri: dv.tk.cong_chuc_a }, { han_xu_ly: '2099-01-01' }, { bo_phan_chu_tri: null }]) {
      const [k] = await lenh(dv.tb.pho_ct_b, { loai: 'giao_viec', id, base_version: 1, du_lieu });
      expect(k, JSON.stringify(du_lieu)).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'khong_du_quyen' });
    }
    // Ý kiến chỉ đạo không phải trường giao việc theo phạm vi ⇒ được.
    expect((await lenh(dv.tb.pho_ct_b, { loai: 'giao_viec', id, base_version: 1, du_lieu: { y_kien_chi_dao: 'Phối hợp tốt' } }))[0]?.ket_qua).toBe('ap');
  });

  it('khoá/mở khoá tài khoản (cột chỉ quản trị) không phát tới vai trò khác', async () => {
    const { dv } = await chuanBi();
    const tu = (await trangThai(dv.don_vi)).seq;
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.truong_a, khoa: true });
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'khoa_tai_khoan', id: dv.tk.truong_a, khoa: false });
    const k = await keo(dv.tb.cong_chuc_a, tu);
    expect(k.thay_doi).toEqual([]);
    expect(k.den).toBe((await trangThai(dv.don_vi)).seq);
  });

  it('V5 điền pham_vi cho dòng cũ: không gửi thừa thu_hoi cho người chưa từng thấy', async () => {
    const { dv, b } = await chuanBi();
    const tu = (await trangThai(dv.don_vi)).seq;
    await runInDurableObject(stub(dv), (_o: DonVi, st) => {
      st.storage.sql.exec("UPDATE thay_doi SET pham_vi = NULL WHERE loai_ban_ghi = 'van_ban'");
      for (const cau of LUOC_DO[4] ?? []) st.storage.sql.exec(cau);
      expect(st.storage.sql.exec("SELECT count(*) AS n FROM thay_doi WHERE loai_ban_ghi = 'van_ban' AND pham_vi IS NULL").one()['n']).toBe(0);
    });
    expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: b, base_version: 1, du_lieu: { trich_yeu: 'B đổi' } }))[0]?.ket_qua).toBe('ap');
    // Công chức a chưa từng thấy B: với pham_vi NULL sẽ nhận thu_hoi thừa; sau V5 không nhận gì.
    expect((await keo(dv.tb.cong_chuc_a, tu)).thay_doi).toEqual([]);
  });

  it('thiết bị bị thu hồi ⇒ 401 thu_hoi + xoa_ban_dem', async () => {
    const { dv } = await chuanBi();
    const phien = await phienCua(dv.tb.cong_chuc_a);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: dv.tb.cong_chuc_a });
    const r = await goi('/v1/thay-doi?tu=0', undefined, { khoa: phien });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ v: 1, loi: 'thu_hoi', xoa_ban_dem: true });
  });
});

describe('GET /v1/anh-chup', () => {
  it('trang dừng theo số ký tự: nối các trang lại đủ, không trùng, không sót; mỗi trang ít nhất một bản ghi', async () => {
    const dv = await taoDonViGia();
    for (let i = 0; i < 12; i++) await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: `Văn bản ${String(i)} ${'x'.repeat(400)}` } });
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    await runInDurableObject(stub, (o: DonVi) => {
      const doc = (tranKyTu?: number): { id: string[]; trang: number } => {
        const id: string[] = [];
        let trang = 0;
        for (let c: Parameters<DonVi['anhChup']>[1] = null; ; ) {
          const r = o.anhChup(dv.tb.van_thu, c, 2000, tranKyTu);
          if (!r.ok) throw new Error(r.loi);
          trang++;
          if (r.tiep !== null) expect(r.ban_ghi.length).toBeGreaterThan(0);
          id.push(...r.ban_ghi.map((b) => `${b.kieu}:${b.id}`));
          if (r.tiep === null) return { id, trang };
          c = r.tiep;
        }
      };
      const du = doc();
      expect(du.trang).toBe(1);
      const nho = doc(1500);
      expect(nho.trang).toBeGreaterThan(4);
      expect(nho.id).toEqual(du.id);
      expect(new Set(nho.id).size).toBe(nho.id.length);
    });
  });

  it('trả đúng tập bản ghi người hỏi thấy, ghép trang theo con trỏ, seq cố định từ trang đầu', async () => {
    const { dv, a, b } = await chuanBi();
    const r = await goi('/v1/anh-chup', undefined, { khoa: await phienCua(dv.tb.cong_chuc_a) });
    const anh = await r.json<{ ban_ghi: PhanTu[]; seq: number; trang_tiep: string | null }>();
    expect(anh.trang_tiep).toBeNull();
    expect(anh.seq).toBe((await trangThai(dv.don_vi)).seq);
    expect(vanBan(anh.ban_ghi)).toEqual(new Map([[a, 'ban_ghi']]));
    // Trang nhỏ qua RPC: ghép lại đúng bằng một lần.
    const ghep: PhanTu[] = [];
    let con: Parameters<DonVi['anhChup']>[1] = null;
    let seq: number | null = null;
    for (let i = 0; i < 50; i++) {
      const kq = await stub(dv).anhChup(dv.tb.van_thu, con, 2);
      if (!kq.ok) throw new Error(kq.loi);
      seq ??= kq.seq;
      expect(kq.seq).toBe(seq);
      ghep.push(...kq.ban_ghi);
      if (kq.tiep === null) break;
      con = kq.tiep;
    }
    expect(new Set(ghep.map((p) => p.id)).size).toBe(ghep.length);
    expect(vanBan(ghep)).toEqual(new Map([[a, 'ban_ghi'], [b, 'ban_ghi']]));
    expect(ghep.length).toBe(1 + 2 + 5 + 2);
  });

  it('con trỏ hỏng ⇒ 400; con trỏ sửa tay chỉ đọc được bản ghi người đó vốn thấy', async () => {
    const { dv, a } = await chuanBi();
    const phien = await phienCua(dv.tb.cong_chuc_a);
    for (const t of ['khong hop le', 'e30', 'W10', maConTro({ s: 0, k: 9, i: '' }).slice(0, 10), 'A'.repeat(201)]) {
      const r = await goi(`/v1/anh-chup?trang=${encodeURIComponent(t)}`, undefined, { khoa: phien });
      expect(r.status, t).toBe(400);
    }
    const r = await goi(`/v1/anh-chup?trang=${maConTro({ s: 0, k: 3, i: '' })}`, undefined, { khoa: phien });
    expect(vanBan((await r.json<{ ban_ghi: PhanTu[] }>()).ban_ghi)).toEqual(new Map([[a, 'ban_ghi']]));
  });
});

describe('nén nhật ký thay đổi', () => {
  it('dòng > 30 ngày có dòng mới hơn bị xoá, dòng cuối mỗi bản ghi giữ; con trỏ < điểm nén ⇒ 410; trộn thiếu dấu vết ⇒ xung đột', async () => {
    const { dv, a } = await chuanBi();
    expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: a, base_version: 1, du_lieu: { ghi_chu_so: 'g1' } }))[0]?.ket_qua).toBe('ap');
    expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: a, base_version: 2, du_lieu: { ghi_chu_so: 'g2' } }))[0]?.ket_qua).toBe('ap');
    const seqTruoc = (await trangThai(dv.don_vi)).seq;
    const xoa = await runInDurableObject(stub(dv), (o: DonVi, st) => {
      st.storage.sql.exec('UPDATE thay_doi SET luc = 0');
      return o.nenThayDoi(Date.now());
    });
    // Văn bản A có 3 dòng (version 1-3) ⇒ xoá 2, giữ dòng version 3; các bản ghi khác chỉ có 1 dòng.
    expect(xoa).toBe(2);
    expect((await keoTho(dv.tb.van_thu, 'tu=0')).status).toBe(410);
    expect((await keoTho(dv.tb.van_thu, `tu=${String(seqTruoc)}`)).status).toBe(200);
    // Sửa trường khác từ base_version 1: bình thường trộn được, nhưng dấu vết version 2 đã nén ⇒ xung đột. Từ base_version 2: dấu vết
    // version 3 còn (dòng cuối luôn giữ) ⇒ trộn được.
    const [k] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: a, base_version: 1, du_lieu: { so_ky_hieu: '8/UBND' } });
    expect(k).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'xung_dot' });
    const [k2] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: a, base_version: 2, du_lieu: { so_ky_hieu: '8/UBND' } });
    expect(k2?.ket_qua).toBe('ap');
    // Nén lại không đổi gì.
    expect(await runInDurableObject(stub(dv), (o: DonVi) => o.nenThayDoi(Date.now()))).toBe(0);
  });
});

// ---------- WebSocket ----------

interface KetNoi {
  ws: WebSocket;
  den: () => Promise<Record<string, unknown>>;
  dong: Promise<{ code: number; reason: string }>;
}

async function moWs(thietBi: string, tu: number, phien?: string): Promise<KetNoi> {
  const r = await chay(
    new Request(`${GOC}/v1/ws?tu=${String(tu)}`, {
      headers: { upgrade: 'websocket', authorization: `Bearer ${phien ?? (await phienCua(thietBi))}`, 'cf-connecting-ip': uuid7() },
    }),
  );
  const ws = r.webSocket;
  if (r.status !== 101 || ws === null) throw new Error(`ws: ${String(r.status)} ${await r.text()}`);
  ws.accept();
  const hang: Record<string, unknown>[] = [];
  const cho: ((x: Record<string, unknown>) => void)[] = [];
  ws.addEventListener('message', (e) => {
    const x = JSON.parse(String(e.data)) as Record<string, unknown>;
    const c = cho.shift();
    if (c) c(x);
    else hang.push(x);
  });
  const dong = new Promise<{ code: number; reason: string }>((ok) => { ws.addEventListener('close', (e) => { ok({ code: e.code, reason: e.reason }); }); });
  return {
    ws,
    dong,
    den: () => {
      const x = hang.shift();
      return x !== undefined ? Promise.resolve(x) : new Promise((ok) => cho.push(ok));
    },
  };
}

function hetGio<T>(p: Promise<T>, ms = 3000): Promise<T | 'het_gio'> {
  return Promise.race([p, new Promise<'het_gio'>((ok) => setTimeout(() => { ok('het_gio'); }, ms))]);
}

describe('WebSocket /v1/ws', () => {
  it('chưa xác thực ⇒ 401 trước khi nâng cấp; không phải Upgrade ⇒ 400', async () => {
    const r = await chay(new Request(`${GOC}/v1/ws?tu=0`, { headers: { upgrade: 'websocket', 'cf-connecting-ip': uuid7() } }));
    expect(r.status).toBe(401);
    expect(r.webSocket).toBeNull();
    const { dv } = await chuanBi();
    const r2 = await goi('/v1/ws?tu=0', undefined, { khoa: await phienCua(dv.tb.van_thu) });
    expect(r2.status).toBe(400);
  });

  it('đẩy phần còn thiếu khi nối, rồi đẩy thay đổi đã chiếu theo quyền từng kết nối; thay đổi không thấy ⇒ không gửi gì', async () => {
    const { dv, a, b } = await chuanBi();
    const tu = (await keoHet(dv.tb.cong_chuc_a, 0)).den;
    // Nối với con trỏ cũ hơn 0 ⇒ nhận phần thiếu (A) ngay.
    const cu = await moWs(dv.tb.cong_chuc_a, 0);
    const dau = await cu.den();
    expect(dau['loai']).toBe('thay_doi');
    expect(vanBan(dau['thay_doi'] as PhanTu[])).toEqual(new Map([[a, 'ban_ghi']]));
    cu.ws.close(1000);
    const cc = await moWs(dv.tb.cong_chuc_a, tu);
    // B đổi (cc không thấy) rồi A đổi: thông điệp đầu tiên cc nhận phải là A, không có gì về B.
    expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: b, base_version: 1, du_lieu: { trich_yeu: 'B mới' } }))[0]?.ket_qua).toBe('ap');
    expect((await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: a, base_version: 1, du_lieu: { trich_yeu: 'A mới' } }))[0]?.ket_qua).toBe('ap');
    const m = await cc.den();
    const ds = m['thay_doi'] as PhanTu[];
    expect(ds.map((p) => [p.id, p.loai])).toEqual([[a, 'ban_ghi']]);
    expect(ds[0]?.du_lieu?.['trich_yeu']).toBe('A mới');
    expect(m['den']).toBe((await trangThai(dv.don_vi)).seq);
    // Giao lại A sang bộ phận b ⇒ cc nhận thu_hoi qua WebSocket.
    expect((await lenh(dv.tb.chu_tich, { loai: 'giao_viec', id: a, base_version: 2, du_lieu: { bo_phan_chu_tri: dv.bp.b, nguoi_chu_tri: null } }))[0]?.ket_qua).toBe('ap');
    expect(vanBan(((await cc.den())['thay_doi'] as PhanTu[]))).toEqual(new Map([[a, 'thu_hoi']]));
    cc.ws.close(1000);
  });

  it('thu hồi thiết bị ⇒ đóng 4401; quyền đổi ⇒ đóng 4409; kết nối thứ ba ⇒ đóng kết nối cũ nhất 4000; thông điệp lạ ⇒ 4400', async () => {
    const { dv } = await chuanBi();
    const seq = (await trangThai(dv.don_vi)).seq;
    const x1 = await moWs(dv.tb.truong_a, seq);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'thu_hoi_thiet_bi', id: dv.tb.truong_a });
    expect((await hetGio(x1.dong))).toMatchObject({ code: 4401 });

    const y = await moWs(dv.tb.cong_chuc_a, seq);
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.cong_chuc_a, thay: { bo_phan: dv.bp.b } });
    expect((await hetGio(y.dong))).toMatchObject({ code: 4409 });

    const seq2 = (await trangThai(dv.don_vi)).seq;
    const v1 = await moWs(dv.tb.van_thu, seq2);
    const v2 = await moWs(dv.tb.van_thu, seq2);
    const v3 = await moWs(dv.tb.van_thu, seq2);
    expect((await hetGio(v1.dong))).toMatchObject({ code: 4000 });
    v3.ws.send(JSON.stringify({ v: 1, loai: 'la' }));
    expect((await hetGio(v3.dong))).toMatchObject({ code: 4400 });
    v2.ws.close(1000);
  });

  it('nối lại sau khi quyền đổi với con trỏ cũ ⇒ đóng 4409 ngay; phiên hết hạn ⇒ 4401', async () => {
    const { dv } = await chuanBi();
    const seq = (await trangThai(dv.don_vi)).seq;
    await lenhQuanTri(env, CHU, dv.don_vi, { loai: 'sua_tai_khoan', id: dv.tk.cong_chuc_a, thay: { bo_phan: dv.bp.b } });
    const x = await moWs(dv.tb.cong_chuc_a, seq);
    expect((await hetGio(x.dong))).toMatchObject({ code: 4409 });
    // Phiên hết hạn: gọi thẳng DO với hạn đã qua (Worker chặn phiên hết hạn ở D1 - đây là lớp thứ hai của DO).
    const r = await stub(dv).fetch(
      new Request(`${GOC}/v1/ws?tu=${String(seq)}`, { headers: { upgrade: 'websocket', 'x-thiet-bi': dv.tb.van_thu, 'x-het-han': '1' } }),
    );
    const ws = r.webSocket;
    if (ws === null) throw new Error('không nâng cấp');
    ws.accept();
    const dong = new Promise<number>((ok) => { ws.addEventListener('close', (e) => { ok(e.code); }); });
    expect(await hetGio(dong)).toBe(4401);
  });
});
