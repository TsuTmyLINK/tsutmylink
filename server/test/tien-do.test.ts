// TT4 mốc A: lệnh tiến độ, hoàn thành, mở lại, huỷ, đổi hạn, phân công trong bộ phận, đề nghị + duyệt gia hạn (dong-bo.md mục 3a).
// Quyền theo quyen.json đã có trong test/ma-tran-quyen.test.ts (sinh tự động); ở đây là ràng buộc nghiệp vụ + đường đi đầu-cuối qua /v1/lenh.
import { describe, expect, it } from 'vitest';
import { ngayVietNam } from '../src/sao-luu';
import { type KetQua, goi, kichHoat, lenh, phienCua, uuid7 } from './tien-ich';

type Ai = 'vt' | 'ct' | 'pb' | 'pa' | 'a1' | 'a2' | 'b1' | 'tbA' | 'tbB';

interface DonVi {
  bp: { a: string; b: string };
  tk: Record<Ai, string>;
  tb: Record<Ai, string>;
}

async function donVi(): Promise<DonVi> {
  const dv = uuid7();
  const bp = { a: uuid7(), b: uuid7() };
  const tk = { vt: uuid7(), ct: uuid7(), pb: uuid7(), pa: uuid7(), a1: uuid7(), a2: uuid7(), b1: uuid7(), tbA: uuid7(), tbB: uuid7() };
  const r = await goi('/thu/don-vi', {
    v: 1,
    don_vi: { id: dv, ten: 'THỬ Tiến độ' },
    bo_phan: [
      { id: bp.a, ten: 'A' },
      { id: bp.b, ten: 'B' },
    ],
    tai_khoan: [
      { id: tk.vt, ho_ten: 'Văn thư', vai_tro: 'van_thu', bo_phan: bp.a },
      { id: tk.ct, ho_ten: 'Chủ tịch', vai_tro: 'lanh_dao' },
      { id: tk.pb, ho_ten: 'Phó CT phụ trách B', vai_tro: 'lanh_dao', phu_trach: [bp.b] },
      { id: tk.pa, ho_ten: 'Phó CT phụ trách A', vai_tro: 'lanh_dao', phu_trach: [bp.a] },
      { id: tk.a1, ho_ten: 'Công chức A1', vai_tro: 'cong_chuc', bo_phan: bp.a },
      { id: tk.a2, ho_ten: 'Công chức A2', vai_tro: 'cong_chuc', bo_phan: bp.a },
      { id: tk.b1, ho_ten: 'Công chức B1', vai_tro: 'cong_chuc', bo_phan: bp.b },
      { id: tk.tbA, ho_ten: 'Trưởng A', vai_tro: 'truong_bo_phan', bo_phan: bp.a },
      { id: tk.tbB, ho_ten: 'Trưởng B', vai_tro: 'truong_bo_phan', bo_phan: bp.b },
    ],
  });
  if (r.status !== 201) throw new Error(await r.text());
  const tb = {} as Record<Ai, string>;
  for (const k of Object.keys(tk) as Ai[]) {
    tb[k] = (await kichHoat(dv, tk[k])).id;
    await phienCua(tb[k]);
  }
  return { bp, tk, tb };
}

// Văn bản bộ phận A chủ trì (a1), B phối hợp, hạn 2099-01-01.
async function vanBan(m: DonVi): Promise<string> {
  const id = uuid7();
  const [k] = await lenh(m.tb.ct, {
    loai: 'tao_van_ban',
    id,
    du_lieu: { chieu: 'den', trich_yeu: 'Báo cáo tiến độ', bo_phan_chu_tri: m.bp.a, nguoi_chu_tri: m.tk.a1, bo_phan_phoi_hop: [m.bp.b], han_xu_ly: '2099-01-01' },
  });
  expect(k?.ket_qua).toBe('ap');
  return id;
}

// Một lệnh sửa văn bản với base_version hiện tại (người gửi tự theo dõi phiên bản như app).
class Vb {
  ver = 1;
  constructor(
    readonly m: DonVi,
    readonly id: string,
  ) {}

  async gui(ai: Ai, loai: string, du_lieu: Record<string, unknown>): Promise<KetQua> {
    const [k] = await lenh(this.m.tb[ai], { loai, id: this.id, base_version: this.ver, du_lieu });
    if (k === undefined) throw new Error('không có kết quả');
    if (k.ket_qua === 'ap' && typeof k.ban_ghi?.['version'] === 'number') this.ver = k.ban_ghi['version'];
    return k;
  }

  async ma(ai: Ai, loai: string, du_lieu: Record<string, unknown>): Promise<string> {
    const k = await this.gui(ai, loai, du_lieu);
    return k.ket_qua === 'ap' ? 'ap' : (k.ma_loi ?? k.ket_qua);
  }
}

const HOM_NAY = (): string => ngayVietNam(Date.now());

describe('TT4 mốc A: vòng đời tiến độ', () => {
  it('moi ⇒ dang_xu_ly ⇒ hoan_thanh ⇒ mở lại ⇒ huỷ ⇒ mở lại; chuyển trạng thái sai bị từ chối', async () => {
    const m = await donVi();
    const v = new Vb(m, await vanBan(m));
    // Không liên quan ⇒ như không tồn tại.
    expect(await v.ma('a2', 'cap_nhat_tien_do', { tien_do_phan_tram: 10 })).toBe('khong_tim_thay');
    // Trạng thái chỉ nhận dang_xu_ly qua cập nhật tiến độ.
    expect(await v.ma('a1', 'cap_nhat_tien_do', { trang_thai: 'hoan_thanh' })).toBe('trang_thai_sai');
    expect(await v.ma('a1', 'cap_nhat_tien_do', { tien_do_phan_tram: 101 })).toBe('du_lieu_sai');
    expect(await v.ma('a1', 'cap_nhat_tien_do', { ghi_chu_tien_do: 'Đã xin ý kiến văn bản MẬT' })).toBe('nghi_van_ban_mat');
    const tienDo = await v.gui('a1', 'cap_nhat_tien_do', { tien_do_phan_tram: 50, trang_thai: 'dang_xu_ly', ghi_chu_tien_do: 'Đang tổng hợp' });
    expect(tienDo.ket_qua).toBe('ap');
    expect(tienDo.ban_ghi?.['trang_thai']).toBe('dang_xu_ly');
    expect(tienDo.ban_ghi?.['tien_do_phan_tram']).toBe(50);
    // Trường ngoài danh sách của hành động ⇒ truong_la.
    expect(await v.ma('a1', 'cap_nhat_tien_do', { han_xu_ly: '2099-12-31' })).toBe('truong_la');
    // Bộ phận phối hợp cập nhật tiến độ được, hoàn thành cả văn bản thì không.
    expect(await v.ma('tbB', 'cap_nhat_tien_do', { ghi_chu_tien_do: 'B đã gửi số liệu' })).toBe('ap');
    expect(await v.ma('tbB', 'hoan_thanh', { trang_thai: 'hoan_thanh', ngay_hoan_thanh: HOM_NAY() })).toBe('khong_du_quyen');
    // Hoàn thành: bắt buộc ngày, không ở tương lai.
    expect(await v.ma('a1', 'hoan_thanh', { trang_thai: 'hoan_thanh' })).toBe('du_lieu_sai');
    expect(await v.ma('a1', 'hoan_thanh', { trang_thai: 'hoan_thanh', ngay_hoan_thanh: '2098-01-01' })).toBe('han_sai');
    expect(await v.ma('a1', 'hoan_thanh', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: HOM_NAY() })).toBe('trang_thai_sai');
    const xong = await v.gui('a1', 'hoan_thanh', { trang_thai: 'hoan_thanh', ngay_hoan_thanh: HOM_NAY(), ket_qua: 'Đã gửi báo cáo' });
    expect(xong.ket_qua).toBe('ap');
    expect(xong.ban_ghi?.['ngay_hoan_thanh']).toBe(HOM_NAY());
    // Đã xong: không cập nhật tiến độ, không đổi hạn, không huỷ.
    expect(await v.ma('a1', 'cap_nhat_tien_do', { tien_do_phan_tram: 60 })).toBe('trang_thai_sai');
    expect(await v.ma('ct', 'doi_han', { han_xu_ly: '2099-06-01' })).toBe('trang_thai_sai');
    expect(await v.ma('ct', 'huy_viec', { trang_thai: 'huy' })).toBe('trang_thai_sai');
    // Mở lại: công chức không có quyền; phải xoá ngày hoàn thành.
    expect(await v.ma('a1', 'mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null })).toBe('khong_du_quyen');
    expect(await v.ma('tbA', 'mo_lai', { trang_thai: 'dang_xu_ly' })).toBe('trang_thai_sai');
    expect(await v.ma('tbB', 'mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null })).toBe('khong_du_quyen');
    const moLai = await v.gui('tbA', 'mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null });
    expect(moLai.ket_qua).toBe('ap');
    expect(moLai.ban_ghi?.['ngay_hoan_thanh']).toBeNull();
    // Huỷ: lãnh đạo phụ trách bộ phận phối hợp không huỷ được việc của bộ phận chủ trì; Chủ tịch huỷ được.
    expect(await v.ma('pb', 'huy_viec', { trang_thai: 'huy' })).toBe('khong_du_quyen');
    expect(await v.ma('tbA', 'huy_viec', { trang_thai: 'huy' })).toBe('khong_du_quyen');
    expect(await v.ma('ct', 'huy_viec', { trang_thai: 'moi' })).toBe('trang_thai_sai');
    expect(await v.ma('ct', 'huy_viec', { trang_thai: 'huy' })).toBe('ap');
    // Việc đã huỷ chỉ lãnh đạo mở lại (trưởng bộ phận không gỡ được quyết định huỷ).
    expect(await v.ma('tbA', 'mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null })).toBe('trang_thai_sai');
    expect(await v.ma('pa', 'mo_lai', { trang_thai: 'dang_xu_ly', ngay_hoan_thanh: null })).toBe('ap');
  });

  it('đổi hạn: hạn không trước ngày nhận, không bỏ trống; lãnh đạo phụ trách bộ phận phối hợp không đổi được', async () => {
    const m = await donVi();
    const v = new Vb(m, await vanBan(m));
    expect(await v.ma('ct', 'doi_han', { han_xu_ly: '2000-01-01' })).toBe('han_sai');
    expect(await v.ma('ct', 'doi_han', { han_xu_ly: null })).toBe('han_sai');
    expect(await v.ma('pb', 'doi_han', { han_xu_ly: '2099-03-01' })).toBe('khong_du_quyen');
    expect(await v.ma('tbA', 'doi_han', { han_xu_ly: '2099-03-01' })).toBe('khong_du_quyen');
    const k = await v.gui('pa', 'doi_han', { han_xu_ly: '2099-03-01' });
    expect(k.ket_qua).toBe('ap');
    expect(k.ban_ghi?.['han_xu_ly']).toBe('2099-03-01');
  });
});

describe('TT4 mốc A: phân công trong bộ phận', () => {
  it('trưởng bộ phận chủ trì đổi người chủ trì trong bộ phận mình; bộ phận phối hợp chỉ thêm/bớt người của mình', async () => {
    const m = await donVi();
    const v = new Vb(m, await vanBan(m));
    // Người chủ trì phải thuộc bộ phận chủ trì.
    expect(await v.ma('tbA', 'phan_cong_trong_bo_phan', { nguoi_chu_tri: m.tk.b1 })).toBe('nguoi_khong_hop_le');
    // Trưởng bộ phận phối hợp không đổi người chủ trì.
    expect(await v.ma('tbB', 'phan_cong_trong_bo_phan', { nguoi_chu_tri: m.tk.a2 })).toBe('khong_du_quyen');
    // Thêm người bộ phận khác vào phối hợp ⇒ từ chối.
    expect(await v.ma('tbB', 'phan_cong_trong_bo_phan', { nguoi_phoi_hop: [m.tk.a2] })).toBe('khong_du_quyen');
    expect(await v.ma('tbB', 'phan_cong_trong_bo_phan', { nguoi_phoi_hop: [m.tk.b1] })).toBe('ap');
    // Trưởng A không gỡ được người của B, thêm người của A thì được (giữ nguyên b1).
    expect(await v.ma('tbA', 'phan_cong_trong_bo_phan', { nguoi_phoi_hop: [m.tk.a2] })).toBe('khong_du_quyen');
    expect(await v.ma('tbA', 'phan_cong_trong_bo_phan', { nguoi_phoi_hop: [m.tk.b1, m.tk.a2] })).toBe('ap');
    // Không đổi hạn qua phân công.
    expect(await v.ma('tbA', 'phan_cong_trong_bo_phan', { han_xu_ly: '2099-05-01' })).toBe('truong_la');
    // Đổi chủ trì a1 ⇒ a2 (a2 rời phối hợp cùng lệnh): a1 mất quyền thấy văn bản.
    const k = await v.gui('tbA', 'phan_cong_trong_bo_phan', { nguoi_chu_tri: m.tk.a2, nguoi_phoi_hop: [m.tk.b1] });
    expect(k.ket_qua).toBe('ap');
    expect(k.ban_ghi?.['nguoi_chu_tri']).toBe(m.tk.a2);
    expect(await v.ma('a1', 'cap_nhat_tien_do', { tien_do_phan_tram: 10 })).toBe('khong_tim_thay');
    expect(await v.ma('a2', 'cap_nhat_tien_do', { tien_do_phan_tram: 10 })).toBe('ap');
  });
});

describe('TT4 mốc A: đề nghị + duyệt gia hạn', () => {
  it('chủ trì đề nghị, lãnh đạo duyệt ⇒ hạn đổi cùng giao dịch; đề nghị nhúng trong văn bản và tới người thấy văn bản qua thay-doi', async () => {
    const m = await donVi();
    const id = await vanBan(m);
    const deNghi = (ai: Ai, du_lieu: Record<string, unknown>, gh = uuid7()): Promise<KetQua[]> => lenh(m.tb[ai], { loai: 'de_nghi_gia_han', id: gh, du_lieu });
    const ma = (k: KetQua[]): string => (k[0]?.ket_qua === 'ap' ? 'ap' : (k[0]?.ma_loi ?? '?'));
    expect(ma(await deNghi('a1', { van_ban: id, han_de_nghi: '2099-01-01' }))).toBe('han_sai');
    expect(ma(await deNghi('a1', { van_ban: id, han_de_nghi: '2099-02-01', thua: 1 }))).toBe('truong_la');
    expect(ma(await deNghi('a1', { van_ban: id, han_de_nghi: '2099-02-01', ly_do: 'Chờ hồ sơ TỐI MẬT' }))).toBe('nghi_van_ban_mat');
    expect(ma(await deNghi('a2', { van_ban: id, han_de_nghi: '2099-02-01' }))).toBe('khong_tim_thay');
    expect(ma(await deNghi('a1', { van_ban: uuid7(), han_de_nghi: '2099-02-01' }))).toBe('khong_tim_thay');
    expect(ma(await deNghi('tbB', { van_ban: id, han_de_nghi: '2099-02-01' }))).toBe('khong_du_quyen');
    expect(ma(await deNghi('ct', { van_ban: id, han_de_nghi: '2099-02-01' }))).toBe('khong_du_quyen');
    const gh = uuid7();
    const khoa = uuid7();
    const [dn] = await lenh(m.tb.a1, { khoa, loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: id, han_de_nghi: '2099-02-01', ly_do: 'Chờ số liệu' } });
    expect(dn?.ket_qua).toBe('ap');
    const nhung = dn?.ban_ghi?.['gia_han'] as Record<string, unknown>[];
    expect(nhung).toEqual([{ id: gh, nguoi_de_nghi: m.tk.a1, han_de_nghi: '2099-02-01', ly_do: 'Chờ số liệu', trang_thai: 'cho', nguoi_duyet: null, version: 1 }]);
    expect(dn?.ban_ghi?.['han_xu_ly']).toBe('2099-01-01');
    // Gửi lại cùng khoá ⇒ trung, kèm văn bản (không phải bản ghi gia hạn).
    const [lai] = await lenh(m.tb.a1, { khoa, loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: id, han_de_nghi: '2099-02-01', ly_do: 'Chờ số liệu' } });
    expect(lai?.ket_qua).toBe('trung');
    expect(lai?.ban_ghi?.['id']).toBe(id);
    // Một đề nghị đang chờ mỗi văn bản.
    expect(ma(await deNghi('tbA', { van_ban: id, han_de_nghi: '2099-03-01' }))).toBe('trang_thai_sai');
    // Người thấy văn bản nhận đề nghị qua thay-doi.
    const r = await goi('/v1/thay-doi?tu=0', undefined, { khoa: await phienCua(m.tb.tbB) });
    const td = await r.json<{ thay_doi: { kieu: string; id: string; du_lieu?: Record<string, unknown> }[] }>();
    const vb = td.thay_doi.find((x) => x.kieu === 'van_ban' && x.id === id);
    expect((vb?.du_lieu?.['gia_han'] as unknown[]).length).toBe(1);
    // Duyệt: không thấy ⇒ như không tồn tại; công chức/trưởng bộ phận không duyệt; lãnh đạo phụ trách bộ phận phối hợp không duyệt.
    const duyet = (ai: Ai, base: number, dong_y: boolean, ghId = gh): Promise<KetQua[]> =>
      lenh(m.tb[ai], { loai: 'duyet_gia_han', id: ghId, base_version: base, du_lieu: { dong_y } });
    expect(ma(await duyet('a2', 1, true))).toBe('khong_tim_thay');
    expect(ma(await duyet('ct', 1, true, uuid7()))).toBe('khong_tim_thay');
    expect(ma(await duyet('tbA', 1, true))).toBe('khong_du_quyen');
    expect(ma(await duyet('pb', 1, true))).toBe('khong_du_quyen');
    expect(ma(await duyet('ct', 2, true))).toBe('du_lieu_sai');
    const [ok] = await duyet('ct', 1, true);
    expect(ok?.ket_qua).toBe('ap');
    expect(ok?.ban_ghi?.['han_xu_ly']).toBe('2099-02-01');
    expect((ok?.ban_ghi?.['gia_han'] as Record<string, unknown>[])[0]).toMatchObject({ trang_thai: 'dong_y', nguoi_duyet: m.tk.ct, version: 2 });
    // Đã duyệt ⇒ không duyệt lại.
    expect(ma(await duyet('ct', 2, false))).toBe('trang_thai_sai');
    // Đề nghị mới sau khi duyệt xong; từ chối giữ hạn.
    const gh2 = uuid7();
    expect(ma(await deNghi('tbA', { van_ban: id, han_de_nghi: '2099-04-01' }, gh2))).toBe('ap');
    const [tc] = await duyet('pa', 1, false, gh2);
    expect(tc?.ket_qua).toBe('ap');
    expect(tc?.ban_ghi?.['han_xu_ly']).toBe('2099-02-01');
    expect((tc?.ban_ghi?.['gia_han'] as Record<string, unknown>[]).map((g) => g['trang_thai'])).toEqual(['tu_choi', 'dong_y']);
  });

  it('lệnh đổi hạn soạn trước khi gia hạn được duyệt ⇒ xung đột (cùng trường han_xu_ly); lệnh tiến độ cũ vẫn trộn được', async () => {
    const m = await donVi();
    const id = await vanBan(m);
    const gh = uuid7();
    const [dn] = await lenh(m.tb.a1, { loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: id, han_de_nghi: '2099-02-01' } });
    expect(dn?.ket_qua).toBe('ap');
    const [ok] = await lenh(m.tb.ct, { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: true } });
    expect(ok?.ket_qua).toBe('ap');
    const [doi] = await lenh(m.tb.ct, { loai: 'doi_han', id, base_version: 1, du_lieu: { han_xu_ly: '2099-05-01' } });
    expect(doi?.ma_loi).toBe('xung_dot');
    const [td] = await lenh(m.tb.a1, { loai: 'cap_nhat_tien_do', id, base_version: 1, du_lieu: { tien_do_phan_tram: 30 } });
    expect(td?.ket_qua).toBe('ap');
  });
});

describe('TT4 mốc A: góp ý rà độc lập PR #147', () => {
  it('người chỉ được chia sẻ (chia_se) xem được nhưng KHÔNG cập nhật tiến độ (điều kiện xu_ly)', async () => {
    const m = await donVi();
    const v = new Vb(m, await vanBan(m));
    expect(await v.ma('ct', 'chia_se', { chia_se: [m.tk.a2] })).toBe('ap');
    expect(await v.ma('a2', 'cap_nhat_tien_do', { tien_do_phan_tram: 100 })).toBe('khong_du_quyen');
    // Người phối hợp thì được.
    expect(await v.ma('tbA', 'phan_cong_trong_bo_phan', { nguoi_phoi_hop: [m.tk.a2] })).toBe('ap');
    expect(await v.ma('a2', 'cap_nhat_tien_do', { tien_do_phan_tram: 20 })).toBe('ap');
  });

  it('đổi hạn sau khi đề nghị rồi mới duyệt ⇒ han_sai (không rút hạn về); ngày đến đổi sau hạn đề nghị ⇒ han_sai', async () => {
    const m = await donVi();
    const v = new Vb(m, await vanBan(m));
    const gh = uuid7();
    const [dn] = await lenh(m.tb.a1, { loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: v.id, han_de_nghi: '2099-02-01' } });
    expect(dn?.ket_qua).toBe('ap');
    v.ver = dn?.ban_ghi?.['version'] as number;
    expect(await v.ma('ct', 'doi_han', { han_xu_ly: '2099-03-01' })).toBe('ap');
    const [k] = await lenh(m.tb.ct, { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: true } });
    expect(k?.ma_loi).toBe('han_sai');
    expect(k?.ban_ghi?.['han_xu_ly']).toBe('2099-03-01');
    // Từ chối vẫn được (giữ hạn hiện tại).
    const [tc] = await lenh(m.tb.ct, { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: false } });
    expect(tc?.ket_qua).toBe('ap');
    // Ngày đến dời ra sau hạn đề nghị ⇒ đồng ý bị từ chối (hạn phải ≥ ngày nhận).
    const v2 = new Vb(m, await vanBan(m));
    const gh2 = uuid7();
    const [dn2] = await lenh(m.tb.a1, { loai: 'de_nghi_gia_han', id: gh2, du_lieu: { van_ban: v2.id, han_de_nghi: '2099-02-01' } });
    v2.ver = dn2?.ban_ghi?.['version'] as number;
    expect(await v2.ma('vt', 'sua_thong_tin_so', { ngay_den: '2099-06-01' })).toBe('ap');
    const [k2] = await lenh(m.tb.ct, { loai: 'duyet_gia_han', id: gh2, base_version: 1, du_lieu: { dong_y: true } });
    expect(k2?.ma_loi).toBe('han_sai');
  });

  it('hai lãnh đạo cùng duyệt: người sau nhận xung_dot kèm văn bản mới nhất', async () => {
    const m = await donVi();
    const id = await vanBan(m);
    const gh = uuid7();
    await lenh(m.tb.a1, { loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: id, han_de_nghi: '2099-02-01' } });
    const [a] = await lenh(m.tb.ct, { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: true } });
    expect(a?.ket_qua).toBe('ap');
    const [b] = await lenh(m.tb.pa, { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: false } });
    expect(b?.ma_loi).toBe('xung_dot');
    expect((b?.ban_ghi?.['gia_han'] as Record<string, unknown>[])[0]?.['trang_thai']).toBe('dong_y');
  });

  it('văn bản tạo lỗi trong lô ⇒ đề nghị gia hạn trên nó là phu_thuoc_loi; đề nghị lỗi ⇒ duyệt cùng mã là phu_thuoc_loi', async () => {
    const m = await donVi();
    const x = uuid7();
    const gh = uuid7();
    const kq = await lenh(
      m.tb.ct,
      { loai: 'tao_van_ban', id: x, du_lieu: { chieu: 'den' } },
      { loai: 'de_nghi_gia_han', id: uuid7(), du_lieu: { van_ban: x, han_de_nghi: '2099-02-01' } },
    );
    expect(kq.map((k) => k.ma_loi)).toEqual(['du_lieu_sai', 'phu_thuoc_loi']);
    const id = await vanBan(m);
    const kq2 = await lenh(
      m.tb.ct,
      { loai: 'de_nghi_gia_han', id: gh, du_lieu: { van_ban: id, han_de_nghi: '2099-02-01' } },
      { loai: 'duyet_gia_han', id: gh, base_version: 1, du_lieu: { dong_y: true } },
    );
    expect(kq2.map((k) => k.ma_loi)).toEqual(['khong_du_quyen', 'phu_thuoc_loi']);
  });

  it('kết quả có dấu hiệu mật ⇒ nghi_van_ban_mat; lãnh đạo phụ trách chỉ là người chỉ đạo không đổi hạn văn bản chưa có bộ phận chủ trì', async () => {
    const m = await donVi();
    const v = new Vb(m, await vanBan(m));
    expect(await v.ma('a1', 'hoan_thanh', { trang_thai: 'hoan_thanh', ngay_hoan_thanh: HOM_NAY(), ket_qua: 'Đã nộp tài liệu mật' })).toBe('nghi_van_ban_mat');
    const id = uuid7();
    const [t] = await lenh(m.tb.pb, { loai: 'tao_van_ban', id, du_lieu: { chieu: 'den', trich_yeu: 'Chỉ đạo riêng', lanh_dao_chi_dao: m.tk.pb, han_xu_ly: '2099-01-01' } });
    expect(t?.ket_qua).toBe('ap');
    const [d] = await lenh(m.tb.pb, { loai: 'doi_han', id, base_version: 1, du_lieu: { han_xu_ly: '2099-02-01' } });
    expect(d?.ma_loi).toBe('khong_du_quyen');
  });

  it('ảnh chụp mang mảng gia_han nhúng trong văn bản', async () => {
    const m = await donVi();
    const id = await vanBan(m);
    await lenh(m.tb.a1, { loai: 'de_nghi_gia_han', id: uuid7(), du_lieu: { van_ban: id, han_de_nghi: '2099-02-01' } });
    const r = await goi('/v1/anh-chup', undefined, { khoa: await phienCua(m.tb.a1) });
    expect(r.status).toBe(200);
    const j = await r.json<{ ban_ghi: { kieu: string; id: string; du_lieu: Record<string, unknown> }[] }>();
    const vb = j.ban_ghi.find((x) => x.kieu === 'van_ban' && x.id === id);
    expect((vb?.du_lieu['gia_han'] as Record<string, unknown>[])[0]?.['trang_thai']).toBe('cho');
  });
});
