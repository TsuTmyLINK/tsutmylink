// TT5 mốc A (dong-bo.md mục 5): lịch nhắc ở DO theo giờ Việt Nam + ngày làm việc, đôn đốc thủ công (quyền, người nhận, giới hạn 1 lần/giờ),
// biên nhận đã xem/phản hồi, thông điệp WebSocket `da_toi`, nhắc + đôn đốc đi qua đồng bộ đã chiếu theo quyền.
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { DonVi as DoDonVi } from '../src/don-vi';
import { CAU_HINH_NHAC_MAC_DINH, docCauHinhNhac, kiemCauHinhNhac, lanNhacKe, lanNhacSauDoiGio, mocHomNay, ngayLamViecTruoc } from '../src/nhac';
import { lenhQuanTri, nhatKyDonVi, tongQuanDonVi } from '../src/quan-tri';
import { ngayVietNam } from '../src/sao-luu';
import { type Ban, banR2, khoiPhuc, moGoi } from './ban-thu';
import { GOC, chay, goi, kichHoat, lenh, phienCua, uuid7 } from './tien-ich';

// Tháng 1/2099: 09 là thứ sáu, 10-11 cuối tuần, 12 thứ hai.
const luc = (ngay: number, gio = 0, phut = 30): number => Date.UTC(2099, 0, ngay, gio, phut);

describe('lịch nhắc - hàm thuần', () => {
  it('07:30 giờ VN kế tiếp quanh nửa đêm (UTC+7, nghiêm ngặt sau)', () => {
    // 00:00 VN ngày 09 = 17:00 UTC ngày 08.
    expect(lanNhacKe(Date.UTC(2099, 0, 8, 17, 0), '07:30')).toBe(luc(9));
    // 23:59 VN ngày 08 = 16:59 UTC ngày 08 ⇒ vẫn 07:30 ngày 09.
    expect(lanNhacKe(Date.UTC(2099, 0, 8, 16, 59), '07:30')).toBe(luc(9));
    expect(lanNhacKe(luc(9), '07:30')).toBe(luc(10));
    expect(lanNhacKe(luc(9) - 1, '07:30')).toBe(luc(9));
    expect(lanNhacKe(Date.UTC(2099, 0, 8, 17, 0), '23:15')).toBe(Date.UTC(2099, 0, 9, 16, 15));
    expect(ngayVietNam(Date.UTC(2099, 0, 8, 16, 59))).toBe('2099-01-08');
    expect(ngayVietNam(Date.UTC(2099, 0, 8, 17, 0))).toBe('2099-01-09');
  });

  it('mốc rơi vào ngày nghỉ gửi sớm vào ngày làm việc liền trước; dồn mốc ⇒ chỉ mốc gấp nhất; quá hạn chỉ ngày làm việc', () => {
    const ch = CAU_HINH_NHAC_MAC_DINH;
    // Hạn thứ hai 12: trước 1 ngày = chủ nhật ⇒ thứ sáu 09 (trùng trước 3 ngày) ⇒ một mốc truoc_1.
    expect(mocHomNay('2099-01-12', '2099-01-09', ch)).toBe('truoc_1');
    expect(mocHomNay('2099-01-12', '2099-01-08', ch)).toBeNull();
    expect(mocHomNay('2099-01-12', '2099-01-12', ch)).toBe('dung_han');
    // Hạn chủ nhật 11 ⇒ đúng hạn gửi thứ sáu 09; thứ hai 12 đã quá hạn.
    expect(mocHomNay('2099-01-11', '2099-01-09', ch)).toBe('dung_han');
    expect(mocHomNay('2099-01-11', '2099-01-10', ch)).toBeNull();
    expect(mocHomNay('2099-01-11', '2099-01-12', ch)).toBe('qua_han');
    // Hạn thứ sáu 16: trước 3 ngày = thứ ba 13.
    expect(mocHomNay('2099-01-16', '2099-01-13', ch)).toBe('truoc_3');
    expect(mocHomNay('2099-01-16', '2099-01-15', ch)).toBe('truoc_1');
    // Ngày lễ: thứ ba 13 nghỉ ⇒ trước 3 ngày lùi về thứ hai 12; quá hạn không gửi ngày lễ.
    const le = { ...ch, ngay_le: ['2099-01-13'] };
    expect(mocHomNay('2099-01-16', '2099-01-12', le)).toBe('truoc_3');
    expect(mocHomNay('2099-01-16', '2099-01-13', le)).toBeNull();
    expect(mocHomNay('2099-01-05', '2099-01-13', le)).toBeNull();
    expect(mocHomNay('2099-01-05', '2099-01-14', le)).toBe('qua_han');
    expect(mocHomNay('2099-01-05', '2099-01-14', { ...ch, qua_han: 'khong' })).toBeNull();
    expect(mocHomNay('khong-phai-ngay', '2099-01-14', ch)).toBeNull();
    expect(ngayLamViecTruoc('2099-01-11', ch)).toBe('2099-01-09');
  });

  it('đổi giờ nhắc: lượt hôm nay chưa chạy thì không mất; đã chạy hoặc giờ mới còn ở phía trước ⇒ theo giờ mới', () => {
    // Bây giờ 07:00 VN ngày 09, lượt 07:30 hôm nay chưa chạy.
    const bay = luc(9, 0, 0);
    expect(lanNhacSauDoiGio(bay, luc(9), '06:30')).toBe(luc(9));
    expect(lanNhacSauDoiGio(bay, luc(9), '09:00')).toBe(luc(9, 2, 0));
    // 08:00, lượt hôm nay đã chạy.
    expect(lanNhacSauDoiGio(luc(9, 1, 0), luc(10), '06:30')).toBe(luc(9, 23, 30));
    expect(lanNhacSauDoiGio(luc(9, 1, 0), luc(10), '09:00')).toBe(luc(9, 2, 0));
    // Alarm trễ qua nửa đêm: 00:01 ngày 09 còn nợ lượt 23:50 ngày 08 ⇒ giữ để chạy bù; trễ quá một ngày ⇒ thôi.
    const no = Date.UTC(2099, 0, 8, 16, 50);
    expect(lanNhacSauDoiGio(Date.UTC(2099, 0, 8, 17, 1), no, '07:30')).toBe(no);
    expect(lanNhacSauDoiGio(no + 24 * 3600 * 1000, no, '07:30')).toBe(luc(10));
    expect(lanNhacSauDoiGio(bay, null, '06:30')).toBe(luc(9, 23, 30));
  });

  it('kiểm chặt khi ghi: từng trường sai ⇒ null, không đoán hộ', () => {
    const md = { ...CAU_HINH_NHAC_MAC_DINH };
    expect(kiemCauHinhNhac({ ...md, truoc_ngay: [1, 3], ngay_nghi: [7, 6], ngay_le: ['2099-01-13', '2099-01-01'] })).toEqual({ ...md, ngay_le: ['2099-01-01', '2099-01-13'] });
    expect(kiemCauHinhNhac({ ...md, truoc_ngay: [], ngay_nghi: [], qua_han: 'khong' })).not.toBeNull();
    const nhieu = Array.from({ length: 401 }, (_, i) => new Date(Date.UTC(2099, 0, 1 + i)).toISOString().slice(0, 10));
    expect(kiemCauHinhNhac({ ...md, ngay_le: nhieu.slice(1) })).not.toBeNull();
    const sai: Record<string, unknown>[] = [
      { truoc_ngay: [2] },
      { truoc_ngay: [1, 1] },
      { truoc_ngay: 3 },
      { gio: '24:00' },
      { gio: '7:30' },
      { gio: null },
      { qua_han: 'co' },
      { ngay_nghi: [1, 2, 3, 4, 5, 6, 7] },
      { ngay_nghi: [0] },
      { ngay_nghi: [6, 6] },
      { ngay_nghi: ['6'] },
      { ngay_le: ['13/01/2099'] },
      { ngay_le: ['2099-02-30'] },
      { ngay_le: ['2099-01-13', '2099-01-13'] },
      { ngay_le: nhieu },
      { tong_hop_lanh_dao: 1 },
    ];
    for (const x of sai) expect(kiemCauHinhNhac({ ...md, ...x }), JSON.stringify(x).slice(0, 80)).toBeNull();
  });

  it('cấu hình hỏng ⇒ mặc định từng trường; nghỉ cả tuần ⇒ coi là hỏng', () => {
    expect(docCauHinhNhac('không phải JSON')).toEqual(CAU_HINH_NHAC_MAC_DINH);
    expect(docCauHinhNhac(JSON.stringify({ gio: '25:00', truoc_ngay: [2, 3], ngay_nghi: [1, 2, 3, 4, 5, 6, 7], ngay_le: ['2099-02-30x', '2099-01-13'] }))).toEqual({
      ...CAU_HINH_NHAC_MAC_DINH,
      truoc_ngay: [3],
      ngay_le: ['2099-01-13'],
    });
    expect(docCauHinhNhac(JSON.stringify({ gio: '06:45', qua_han: 'khong', tong_hop_lanh_dao: false })).gio).toBe('06:45');
  });
});

// ---------- dựng đơn vị ----------

type Ai = 'vt' | 'ct' | 'pb' | 'pa' | 'a1' | 'a2' | 'b1' | 'tbA' | 'tbB';

interface Dv {
  id: string;
  bp: { a: string; b: string };
  tk: Record<Ai, string>;
  tb: Record<Ai, string>;
}

async function donVi(): Promise<Dv> {
  const id = uuid7();
  const bp = { a: uuid7(), b: uuid7() };
  const tk = { vt: uuid7(), ct: uuid7(), pb: uuid7(), pa: uuid7(), a1: uuid7(), a2: uuid7(), b1: uuid7(), tbA: uuid7(), tbB: uuid7() };
  const r = await goi('/thu/don-vi', {
    v: 1,
    don_vi: { id, ten: 'THỬ Nhắc việc' },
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
    tb[k] = (await kichHoat(id, tk[k])).id;
    await phienCua(tb[k]);
  }
  return { id, bp, tk, tb };
}

const stub = (m: Dv): DurableObjectStub<DoDonVi> => env.DON_VI.get(env.DON_VI.idFromName(m.id));

// Văn bản A: bộ phận A chủ trì (a1), B phối hợp (b1). Văn bản Y: bộ phận A chủ trì, CHƯA có người chủ trì.
async function taoVb(m: Dv, han: string, nguoi: boolean): Promise<string> {
  const id = uuid7();
  const du_lieu: Record<string, unknown> = { chieu: 'den', trich_yeu: 'Việc có hạn', bo_phan_chu_tri: m.bp.a, han_xu_ly: han };
  if (nguoi) Object.assign(du_lieu, { nguoi_chu_tri: m.tk.a1, bo_phan_phoi_hop: [m.bp.b], nguoi_phoi_hop: [m.tk.b1] });
  const [k] = await lenh(m.tb.ct, { loai: 'tao_van_ban', id, du_lieu });
  expect(k?.ket_qua).toBe('ap');
  return id;
}

interface Nhac {
  van_ban: string;
  nguoi_nhan: string;
  moc: string;
  ngay: string;
}

async function nhacNgay(m: Dv, ngay: string): Promise<Nhac[]> {
  return runInDurableObject(stub(m), (_o, st) =>
    st.storage.sql.exec<Nhac & Record<string, SqlStorageValue>>('SELECT van_ban, nguoi_nhan, moc, ngay FROM nhac WHERE ngay = ? ORDER BY van_ban, moc, nguoi_nhan', ngay).toArray(),
  );
}

const bo = (ds: Nhac[]): string[] => ds.map((n) => `${n.van_ban}|${n.nguoi_nhan}|${n.moc}`).sort();

interface PhanTu {
  loai: string;
  kieu: string;
  id: string;
  du_lieu?: Record<string, unknown>;
}

async function keo(thietBi: string, tu = 0): Promise<{ thay_doi: PhanTu[]; den: number }> {
  const r = await goi(`/v1/thay-doi?tu=${String(tu)}`, undefined, { khoa: await phienCua(thietBi) });
  expect(r.status).toBe(200);
  return r.json();
}

async function kieu(thietBi: string, k: string, tu = 0): Promise<PhanTu[]> {
  return (await keo(thietBi, tu)).thay_doi.filter((p) => p.kieu === k);
}

describe('lượt nhắc hằng ngày (Alarm của DO)', () => {
  it('đúng người nhận theo mốc, không nhắc ngày nghỉ/lễ, chạy lại không lặp, tài khoản khoá không nhận, tổng hợp cho lãnh đạo trong phạm vi', async () => {
    const m = await donVi();
    const a = await taoVb(m, '2099-01-12', true);
    const y = await taoVb(m, '2099-01-11', false);
    // Thứ năm 08: Y (hạn chủ nhật 11) ⇒ trước 3 ngày; A (hạn thứ hai 12) trước 3 ngày là thứ sáu.
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(8)));
    expect(bo(await nhacNgay(m, '2099-01-08'))).toEqual([`${y}|${m.tk.tbA}|truoc_3`]);

    // Thứ sáu 09: A (hạn thứ hai) ⇒ truoc_1 cho a1; Y (hạn chủ nhật) ⇒ dung_han cho trưởng A (thay người chủ trì còn trống).
    expect(await runInDurableObject(stub(m), (o) => o.chayNhac(luc(9)))).toBe(2);
    expect(bo(await nhacNgay(m, '2099-01-09'))).toEqual([`${a}|${m.tk.a1}|truoc_1`, `${y}|${m.tk.tbA}|dung_han`].sort());
    // Alarm chạy lại cùng ngày (thử lại, giờ khác) ⇒ không nhắc lặp.
    expect(await runInDurableObject(stub(m), (o) => o.chayNhac(luc(9, 9)))).toBe(0);
    // Cuối tuần.
    expect(await runInDurableObject(stub(m), (o) => o.chayNhac(luc(10)))).toBe(0);
    expect(await runInDurableObject(stub(m), (o) => o.chayNhac(luc(11)))).toBe(0);

    // Thứ hai 12: A đúng hạn ⇒ a1 + b1 (phối hợp); Y quá hạn ⇒ trưởng A (một bản dù vừa thay chủ trì vừa là trưởng bộ phận);
    // tổng hợp: chủ tịch + phó CT phụ trách A thấy Y; phó CT phụ trách B không thấy văn bản quá hạn nào.
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(12)));
    expect(bo(await nhacNgay(m, '2099-01-12'))).toEqual(
      [`${a}|${m.tk.a1}|dung_han`, `${a}|${m.tk.b1}|dung_han`, `${y}|${m.tk.tbA}|qua_han`, `|${m.tk.ct}|tong_hop`, `|${m.tk.pa}|tong_hop`].sort(),
    );

    // Thứ ba 13 là ngày lễ của đơn vị; a1 bị khoá trước thứ tư 14.
    await runInDurableObject(stub(m), (_o, st) => {
      st.storage.sql.exec('UPDATE don_vi SET cau_hinh_nhac = ?', JSON.stringify({ ...CAU_HINH_NHAC_MAC_DINH, ngay_le: ['2099-01-13'] }));
      st.storage.sql.exec("UPDATE tai_khoan SET trang_thai = 'khoa' WHERE id = ?", m.tk.a1);
    });
    expect(await runInDurableObject(stub(m), (o) => o.chayNhac(luc(13)))).toBe(0);
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(14)));
    // A quá hạn: a1 (khoá) không nhận, trưởng A nhận; phó CT phụ trách B giờ thấy A (B phối hợp) ⇒ có tổng hợp.
    expect(bo(await nhacNgay(m, '2099-01-14'))).toEqual(
      [`${a}|${m.tk.tbA}|qua_han`, `${y}|${m.tk.tbA}|qua_han`, `|${m.tk.ct}|tong_hop`, `|${m.tk.pa}|tong_hop`, `|${m.tk.pb}|tong_hop`].sort(),
    );
  });

  it('quản trị đổi mốc nhắc + ngày lễ: có hiệu lực ngay, đặt lại lịch, tới máy người dùng, có nhật ký; người không quản trị bị từ chối', async () => {
    const m = await donVi();
    const y = await taoVb(m, '2099-01-11', false);
    const CHU = { loai: 'he_thong', id: 'thu' } as const;
    const cau_hinh = { truoc_ngay: [1], gio: '06:15', qua_han: 'moi_ngay_lam_viec', ngay_nghi: [7], ngay_le: ['2099-01-09'], tong_hop_lanh_dao: false };
    const gui = (tn: Parameters<typeof lenhQuanTri>[1], them: Record<string, unknown> = {}) => lenhQuanTri(env, tn, m.id, { loai: 'cau_hinh_nhac', id: m.id, version: 1, cau_hinh, ...them });
    await expect(gui({ loai: 'quan_tri', tai_khoan: m.tk.ct })).rejects.toMatchObject({ ma: 'khong_du_quyen' });
    await expect(gui(CHU, { id: uuid7() })).rejects.toMatchObject({ ma: 'khong_tim_thay' });
    await expect(gui(CHU, { version: '1' })).rejects.toMatchObject({ ma: 'du_lieu_sai' });
    await expect(gui(CHU, { cau_hinh: { ...cau_hinh, la: 1 } })).rejects.toMatchObject({ ma: 'truong_la' });
    await expect(gui(CHU, { cau_hinh: { ...cau_hinh, gio: '6:15' } })).rejects.toMatchObject({ ma: 'du_lieu_sai' });
    expect(JSON.parse((await tongQuanDonVi(env, CHU, m.id)).don_vi.cau_hinh_nhac)).toEqual(CAU_HINH_NHAC_MAC_DINH);
    const tu = (await keo(m.tb.a1)).den;

    // Mốc cũ đặt xa để thấy lệnh thật sự tính lại, và Alarm dời sớm lên theo.
    await runInDurableObject(stub(m), async (_o, st) => {
      const xa = Date.now() + 40 * 24 * 3600 * 1000;
      st.storage.sql.exec("UPDATE _meta SET gia_tri = ? WHERE khoa IN ('nhac_ke', 'sao_luu_ke')", String(xa));
      await st.storage.setAlarm(xa);
    });
    await gui(CHU);
    const ke = lanNhacKe(Date.now(), '06:15');
    await runInDurableObject(stub(m), async (_o, st) => {
      expect(st.storage.sql.exec<{ v: string }>("SELECT gia_tri AS v FROM _meta WHERE khoa = 'nhac_ke'").one().v).toBe(String(ke));
      expect(await st.storage.getAlarm()).toBe(ke);
    });
    // Người thứ hai còn cầm bản cũ ⇒ bị chặn, không đè.
    await expect(gui(CHU, { cau_hinh: { ...cau_hinh, ngay_le: [] } })).rejects.toMatchObject({ ma: 'xung_dot' });
    const dv = (await tongQuanDonVi(env, CHU, m.id)).don_vi;
    expect(JSON.parse(dv.cau_hinh_nhac)).toEqual(cau_hinh);
    expect(dv.version).toBe(2);
    const toi = (await keo(m.tb.a1, tu)).thay_doi.filter((p) => p.loai === 'don_vi' || p.kieu === 'don_vi');
    expect(toi).toHaveLength(1);
    expect(JSON.stringify(toi[0]?.du_lieu)).toContain('2099-01-09');
    expect((await nhatKyDonVi(env, CHU, m.id, 0, 500)).slice(-2)).toMatchObject([
      { nguoi: 'he_thong:thu', hanh_dong: 'cau_hinh_nhac', doi_tuong: `don_vi:${m.id}`, ket_qua: 'ap' },
      { nguoi: 'he_thong:thu', hanh_dong: 'cau_hinh_nhac', ket_qua: 'tu_choi:xung_dot' },
    ]);

    // Hạn chủ nhật 11: thứ sáu 09 là lễ, thứ bảy 10 thành ngày làm việc ⇒ nhắc đúng hạn vào thứ bảy.
    expect(await runInDurableObject(stub(m), (o) => o.chayNhac(luc(9)))).toBe(0);
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(10)));
    expect(bo(await nhacNgay(m, '2099-01-10'))).toEqual([`${y}|${m.tk.tbA}|dung_han`]);
    // Quá hạn: trưởng bộ phận được nhắc, tổng hợp cho lãnh đạo đã tắt.
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(12)));
    expect(bo(await nhacNgay(m, '2099-01-12'))).toEqual([`${y}|${m.tk.tbA}|qua_han`]);
  });

  it('nhắc đi qua đồng bộ CHỈ tới người nhận; nhắc cũ hơn 60 ngày bị dọn', async () => {
    const m = await donVi();
    await taoVb(m, '2099-01-12', true);
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(12)));
    const cuaA1 = await kieu(m.tb.a1, 'nhac');
    expect(cuaA1.map((p) => p.du_lieu?.['nguoi_nhan'])).toEqual([m.tk.a1]);
    expect(cuaA1[0]?.du_lieu).toMatchObject({ moc: 'dung_han', ngay: '2099-01-12', da_toi: null });
    expect(await kieu(m.tb.a2, 'nhac')).toEqual([]);
    expect(await kieu(m.tb.ct, 'nhac')).toEqual([]);
    // Ảnh chụp cũng chỉ có nhắc của mình.
    const anh = await goi('/v1/anh-chup', undefined, { khoa: await phienCua(m.tb.b1) });
    const ban = (await anh.json<{ ban_ghi: PhanTu[] }>()).ban_ghi.filter((p) => p.kieu === 'nhac');
    expect(ban.map((p) => p.du_lieu?.['nguoi_nhan'])).toEqual([m.tk.b1]);
    expect(await runInDurableObject(stub(m), (o) => o.donNhac(luc(12) + 60 * 86400000))).toBe(0);
    expect(await runInDurableObject(stub(m), (o) => o.donNhac(luc(12) + 61 * 86400000))).toBe(2);
    expect(await nhacNgay(m, '2099-01-12')).toEqual([]);
  });
});

describe('đôn đốc', () => {
  it('quyền + người nhận + giới hạn 1 lần/văn bản/người/giờ + trạng thái + lời nhắn', async () => {
    const m = await donVi();
    const a = await taoVb(m, '2099-01-12', true);
    const dd = (ai: Ai, du_lieu: Record<string, unknown>): Promise<string> =>
      lenh(m.tb[ai], { loai: 'don_doc', du_lieu }).then(([k]) => (k?.ket_qua === 'ap' ? 'ap' : (k?.ma_loi ?? '?')));
    // Không đủ quyền: công chức phối hợp, văn thư (thấy văn bản nhưng không được đôn đốc).
    expect(await dd('b1', { van_ban: a, nguoi_nhan: [m.tk.a1] })).toBe('khong_du_quyen');
    expect(await dd('vt', { van_ban: a, nguoi_nhan: [m.tk.a1] })).toBe('khong_du_quyen');
    // Không thấy văn bản (công chức không liên quan) / văn bản không tồn tại: cùng một câu trả lời.
    expect(await dd('a2', { van_ban: a, nguoi_nhan: [m.tk.a1] })).toBe('khong_tim_thay');
    expect(await dd('pa', { van_ban: uuid7(), nguoi_nhan: [m.tk.a1] })).toBe('khong_tim_thay');
    // Người nhận không xử lý văn bản, chính mình, trưởng B đôn đốc người bộ phận A.
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [m.tk.a2] })).toBe('nguoi_khong_hop_le');
    expect(await dd('tbB', { van_ban: a, nguoi_nhan: [m.tk.a1] })).toBe('nguoi_khong_hop_le');
    // Khuôn: thiếu người nhận, trùng, quá dài, trường lạ.
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [] })).toBe('du_lieu_sai');
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [m.tk.a1, m.tk.a1] })).toBe('du_lieu_sai');
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [m.tk.a1], loi_nhan: 'x'.repeat(501) })).toBe('du_lieu_sai');
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [m.tk.a1], muc_do: 1 })).toBe('du_lieu_sai');
    // Đạt: phó CT phụ trách A đôn đốc a1 + b1; trưởng B đôn đốc b1 (người bộ phận mình, B phối hợp) ⇒ b1 vừa bị đôn đốc ⇒ qua_nhieu.
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [m.tk.a1, m.tk.b1], loi_nhan: 'Báo cáo trước thứ hai' })).toBe('ap');
    expect(await dd('tbB', { van_ban: a, nguoi_nhan: [m.tk.b1] })).toBe('qua_nhieu');
    // Cả lệnh bị từ chối khi một người nhận vượt giới hạn (không áp một phần).
    expect(await dd('ct', { van_ban: a, nguoi_nhan: [m.tk.a1] })).toBe('qua_nhieu');
    const n = await runInDurableObject(stub(m), (_o, st) => st.storage.sql.exec('SELECT count(*) AS n FROM don_doc').one()['n']);
    expect(n).toBe(2);
    // Hết 60 phút ⇒ được đôn đốc lại.
    await runInDurableObject(stub(m), (_o, st) => st.storage.sql.exec('UPDATE don_doc SET gui_luc = gui_luc - 3600001'));
    expect(await dd('tbB', { van_ban: a, nguoi_nhan: [m.tk.b1] })).toBe('ap');
    // Kiểm toán: mỗi bản ghi một dòng `don_doc`.
    const nk = await runInDurableObject(stub(m), (_o, st) => st.storage.sql.exec("SELECT count(*) AS n FROM nhat_ky WHERE hanh_dong = 'don_doc' AND ket_qua = 'ap'").one()['n']);
    expect(nk).toBe(3);
    // Văn bản đã hoàn thành ⇒ trang_thai_sai.
    const [h] = await lenh(m.tb.pa, { loai: 'hoan_thanh', id: a, base_version: 1, du_lieu: { trang_thai: 'hoan_thanh', ngay_hoan_thanh: ngayVietNam(Date.now()) } });
    expect(h?.ket_qua).toBe('ap');
    await runInDurableObject(stub(m), (_o, st) => st.storage.sql.exec('UPDATE don_doc SET gui_luc = gui_luc - 3600001'));
    expect(await dd('pa', { van_ban: a, nguoi_nhan: [m.tk.a1] })).toBe('trang_thai_sai');
  });

  it('xem/phản hồi chỉ người nhận; đồng bộ: người nhận + lãnh đạo/trưởng bộ phận theo phạm vi; giao lại bộ phận ⇒ thu hồi/nhận đôn đốc', async () => {
    const m = await donVi();
    const a = await taoVb(m, '2099-01-12', true);
    const [k] = await lenh(m.tb.pa, { loai: 'don_doc', du_lieu: { van_ban: a, nguoi_nhan: [m.tk.a1] } });
    expect(k?.ket_qua).toBe('ap');
    const id = (await kieu(m.tb.a1, 'don_doc'))[0]?.id ?? '';
    expect(id).not.toBe('');
    // Ai thấy: a1 (người nhận), chủ tịch, phó CT A (phạm vi), trưởng A + trưởng B (bộ phận chủ trì/phối hợp), phó CT B (B phối hợp).
    for (const ai of ['a1', 'ct', 'pa', 'tbA', 'tbB', 'pb'] as const) expect((await kieu(m.tb[ai], 'don_doc')).map((p) => p.id)).toEqual([id]);
    // Không thấy: công chức khác (kể cả người phối hợp b1), văn thư.
    for (const ai of ['a2', 'b1', 'vt'] as const) expect(await kieu(m.tb[ai], 'don_doc')).toEqual([]);

    const tl = (ai: Ai, loai: string, du_lieu: Record<string, unknown> = {}): Promise<string> =>
      lenh(m.tb[ai], { loai, id, du_lieu }).then(([x]) => (x?.ket_qua === 'ap' ? 'ap' : (x?.ma_loi ?? '?')));
    expect(await tl('pa', 'xac_nhan_da_xem')).toBe('khong_tim_thay');
    expect(await tl('a2', 'phan_hoi_don_doc', { phan_hoi: 'x' })).toBe('khong_tim_thay');
    expect(await tl('a1', 'phan_hoi_don_doc', { phan_hoi: '  ' })).toBe('du_lieu_sai');
    expect(await tl('a1', 'xac_nhan_da_xem', { phan_hoi: 'x' })).toBe('du_lieu_sai');
    const tuPa = (await keo(m.tb.pa)).den;
    expect(await tl('a1', 'xac_nhan_da_xem')).toBe('ap');
    expect(await tl('a1', 'phan_hoi_don_doc', { phan_hoi: 'Đang làm, thứ hai xong' })).toBe('ap');
    const thay = await kieu(m.tb.pa, 'don_doc', tuPa);
    expect(thay[0]?.du_lieu).toMatchObject({ phan_hoi: 'Đang làm, thứ hai xong' });
    expect(thay[0]?.du_lieu?.['xem_luc']).toEqual(expect.any(Number));
    expect(thay[0]?.du_lieu?.['toi_luc']).toEqual(expect.any(Number));

    // Chủ tịch giao lại: bộ phận B chủ trì (b1), bỏ phối hợp ⇒ phó CT A + trưởng A ra khỏi phạm vi (thu hồi văn bản + đôn đốc).
    const tu = { pa: (await keo(m.tb.pa)).den, tbA: (await keo(m.tb.tbA)).den, pb: (await keo(m.tb.pb)).den };
    const [g] = await lenh(m.tb.ct, {
      loai: 'giao_viec',
      id: a,
      base_version: 1,
      du_lieu: { bo_phan_chu_tri: m.bp.b, nguoi_chu_tri: m.tk.b1, bo_phan_phoi_hop: [], nguoi_phoi_hop: [] },
    });
    expect(g?.ket_qua).toBe('ap');
    for (const ai of ['pa', 'tbA'] as const) {
      const ds = (await keo(m.tb[ai], tu[ai])).thay_doi.map((p) => `${p.kieu}:${p.loai}`).sort();
      expect(ds).toEqual(['don_doc:thu_hoi', 'van_ban:thu_hoi']);
    }
    // Phó CT B vẫn thấy (nay chủ trì); người nhận a1 vẫn thấy đôn đốc của mình (dù không còn thấy văn bản).
    expect((await keo(m.tb.pb, tu.pb)).thay_doi.find((p) => p.kieu === 'don_doc')?.loai).toBe('ban_ghi');
    expect((await kieu(m.tb.a1, 'don_doc')).map((p) => p.id)).toEqual([id]);
  });
});

// ---------- WebSocket `da_toi` ----------

async function moWs(thietBi: string, tu: number): Promise<{ ws: WebSocket; den: () => Promise<Record<string, unknown>>; dong: Promise<number> }> {
  const r = await chay(
    new Request(`${GOC}/v1/ws?tu=${String(tu)}`, {
      headers: { upgrade: 'websocket', authorization: `Bearer ${await phienCua(thietBi)}`, 'cf-connecting-ip': uuid7() },
    }),
  );
  const ws = r.webSocket;
  if (r.status !== 101 || ws === null) throw new Error(`ws: ${String(r.status)}`);
  ws.accept();
  const hang: Record<string, unknown>[] = [];
  const cho: ((x: Record<string, unknown>) => void)[] = [];
  ws.addEventListener('message', (e) => {
    const x = JSON.parse(String(e.data)) as Record<string, unknown>;
    const c = cho.shift();
    if (c) c(x);
    else hang.push(x);
  });
  const dong = new Promise<number>((ok) => {
    ws.addEventListener('close', (e) => {
      ok(e.code);
    });
  });
  return { ws, dong, den: () => (hang.length > 0 ? Promise.resolve(hang.shift() ?? {}) : new Promise((ok) => cho.push(ok))) };
}

function hetGio<T>(p: Promise<T>, ms = 3000): Promise<T | 'het_gio'> {
  return Promise.race([p, new Promise<'het_gio'>((ok) => setTimeout(() => { ok('het_gio'); }, ms))]);
}

describe('WebSocket da_toi', () => {
  it('người nhận báo đã tới ⇒ nhắc + đôn đốc có dấu thời gian, người gửi thấy ngay; mã không phải của mình bị bỏ qua; sai khuôn ⇒ 4400', async () => {
    const m = await donVi();
    const a = await taoVb(m, '2099-01-12', true);
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(12)));
    expect((await lenh(m.tb.pa, { loai: 'don_doc', du_lieu: { van_ban: a, nguoi_nhan: [m.tk.a1, m.tk.b1] } }))[0]?.ket_qua).toBe('ap');
    const nhac = (await kieu(m.tb.a1, 'nhac'))[0]?.id ?? '';
    const ddA1 = (await kieu(m.tb.a1, 'don_doc'))[0]?.id ?? '';
    const ddB1 = (await kieu(m.tb.b1, 'don_doc'))[0]?.id ?? '';
    const den = (await keo(m.tb.a1)).den;
    const denPa = (await keo(m.tb.pa)).den;
    const pa = await moWs(m.tb.pa, denPa);
    const a1 = await moWs(m.tb.a1, den);
    // Mã của b1 trong thông điệp của a1 ⇒ bỏ qua im lặng.
    a1.ws.send(JSON.stringify({ v: 1, loai: 'da_toi', id: [nhac, ddA1, ddB1, uuid7()] }));
    const tin = await hetGio(pa.den());
    expect(tin).not.toBe('het_gio');
    const ds = (tin as { thay_doi: PhanTu[] }).thay_doi;
    expect(ds.map((p) => p.id)).toEqual([ddA1]);
    expect(ds[0]?.du_lieu?.['toi_luc']).toEqual(expect.any(Number));
    const cua = await runInDurableObject(stub(m), (_o, st) => ({
      nhac: st.storage.sql.exec('SELECT da_toi FROM nhac WHERE id = ?', nhac).one()['da_toi'],
      b1: st.storage.sql.exec('SELECT toi_luc FROM don_doc WHERE id = ?', ddB1).one()['toi_luc'],
    }));
    expect(cua.nhac).toEqual(expect.any(Number));
    expect(cua.b1).toBeNull();
    // Báo lại ⇒ không đổi gì (giữ lần tới đầu tiên).
    a1.ws.send(JSON.stringify({ v: 1, loai: 'da_toi', id: [ddA1] }));
    expect(await hetGio(pa.den(), 1000)).toBe('het_gio');
    // Sai khuôn ⇒ 4400.
    a1.ws.send(JSON.stringify({ v: 1, loai: 'da_toi', id: ddA1 }));
    expect(await hetGio(a1.dong)).toBe(4400);
    pa.ws.close(1000);
  });
});

// ---------- các ca rà độc lập PR #159 ----------

async function banSaoLuu(donVi: string): Promise<Ban> {
  const r = await goi('/thu/sao-luu', { v: 1, don_vi: donVi });
  expect(r.status).toBe(200);
  return moGoi(await banR2((await r.json<{ ket_qua: { khoa_r2: string }[] }>()).ket_qua[0]?.khoa_r2 ?? ''));
}

type CoDatLich = { datLich: (moi?: boolean) => Promise<void> };

describe('rà độc lập PR #159', () => {
  it('DO cũ chưa có mốc sao lưu, thức dậy lúc chính Alarm đang chạy (getAlarm null) ⇒ sao lưu ngay, không bỏ lượt', async () => {
    const m = await donVi();
    const s = stub(m);
    await runInDurableObject(s, async (o, st) => {
      st.storage.sql.exec("DELETE FROM _meta WHERE khoa IN ('sao_luu_ke', 'nhac_ke')");
      await st.storage.deleteAlarm();
      await (o as unknown as CoDatLich).datLich();
      expect(await st.storage.getAlarm()).toBeLessThanOrEqual(Date.now());
    });
    expect(await runDurableObjectAlarm(s)).toBe(true);
    const r = await env.DB.prepare('SELECT ket_qua FROM sao_luu WHERE don_vi = ?').bind(m.id).first<{ ket_qua: string }>();
    expect(r?.ket_qua).toBe('dat');
  });

  it('DO không còn được định tuyến (diễn tập) tới giờ nhắc ⇒ không tạo nhắc, thôi đặt lịch', async () => {
    const m = await donVi();
    await taoVb(m, ngayVietNam(Date.now()), true);
    const kp = await (await khoiPhuc(m.id, await banSaoLuu(m.id))).json<{ do_ten: string }>();
    const s = env.DON_VI.get(env.DON_VI.idFromName(kp.do_ten));
    await runInDurableObject(s, (_o, st) => {
      st.storage.sql.exec("UPDATE _meta SET gia_tri = ? WHERE khoa = 'sao_luu_ke'", String(Date.now() + 86400000));
      st.storage.sql.exec("UPDATE _meta SET gia_tri = '0' WHERE khoa = 'nhac_ke'");
    });
    expect(await runDurableObjectAlarm(s)).toBe(true);
    await runInDurableObject(s, async (_o, st) => {
      expect(st.storage.sql.exec('SELECT count(*) AS n FROM nhac').one()['n']).toBe(0);
      // Chỉ còn lịch tự xoá sau 30 ngày.
      expect(await st.storage.getAlarm()).toBeGreaterThan(Date.now() + 29 * 86400000);
    });
  });

  it('dọn nhắc giữ dòng thay đổi cuối ⇒ bản sao lưu sau đó vẫn khôi phục được', async () => {
    const m = await donVi();
    await taoVb(m, '2099-01-12', true);
    await runInDurableObject(stub(m), (o) => o.chayNhac(luc(12)));
    expect(await runInDurableObject(stub(m), (o) => o.donNhac(luc(12) + 61 * 86400000))).toBe(2);
    const ban = await banSaoLuu(m.id);
    const r = await khoiPhuc(m.id, ban);
    expect(r.status).toBeLessThan(300);
  });

  it('gửi lại cùng khoá ⇒ trung, không tạo bản ghi thứ hai; người mất phạm vi TRƯỚC khi đôn đốc ra đời không nhận thu_hoi', async () => {
    const m = await donVi();
    const a = await taoVb(m, '2099-01-12', true);
    const khoa = uuid7();
    const l = { khoa, loai: 'don_doc', du_lieu: { van_ban: a, nguoi_nhan: [m.tk.a1] } };
    expect((await lenh(m.tb.pa, l))[0]?.ket_qua).toBe('ap');
    expect((await lenh(m.tb.pa, l))[0]?.ket_qua).toBe('trung');
    expect(await runInDurableObject(stub(m), (_o, st) => st.storage.sql.exec('SELECT count(*) AS n FROM don_doc').one()['n'])).toBe(1);
    // Giao lại cho B: phó CT A mất phạm vi; sau đó phó CT B đôn đốc b1 ⇒ phó CT A chỉ nhận thu_hoi của văn bản + đôn đốc cũ (đã thấy).
    const tu = (await keo(m.tb.pa)).den;
    const [g] = await lenh(m.tb.ct, { loai: 'giao_viec', id: a, base_version: 1, du_lieu: { bo_phan_chu_tri: m.bp.b, nguoi_chu_tri: m.tk.b1, bo_phan_phoi_hop: [], nguoi_phoi_hop: [] } });
    expect(g?.ket_qua).toBe('ap');
    expect((await lenh(m.tb.pb, { loai: 'don_doc', du_lieu: { van_ban: a, nguoi_nhan: [m.tk.b1] } }))[0]?.ket_qua).toBe('ap');
    const cu = (await kieu(m.tb.a1, 'don_doc')).map((p) => p.id);
    const ds = (await keo(m.tb.pa, tu)).thay_doi.filter((p) => p.kieu === 'don_doc');
    expect(ds.map((p) => `${p.id}:${p.loai}`)).toEqual(cu.map((id) => `${id}:thu_hoi`));
  });

  it('da_toi: khoá thừa / v sai ⇒ 4400; quá 30 thông điệp một phút ⇒ 4400', async () => {
    const m = await donVi();
    const sai = async (tin: unknown): Promise<void> => {
      const k = await moWs(m.tb.a1, (await keo(m.tb.a1)).den);
      k.ws.send(JSON.stringify(tin));
      expect(await hetGio(k.dong)).toBe(4400);
    };
    await sai({ v: 1, loai: 'da_toi', id: [uuid7()], them: 1 });
    await sai({ v: 2, loai: 'da_toi', id: [uuid7()] });
    const k = await moWs(m.tb.a1, (await keo(m.tb.a1)).den);
    for (let i = 0; i < 31; i++) k.ws.send(JSON.stringify({ v: 1, loai: 'da_toi', id: [uuid7()] }));
    expect(await hetGio(k.dong)).toBe(4400);
  });
});
