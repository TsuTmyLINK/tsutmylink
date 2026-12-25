// Cổng quản trị đơn vị (quyen.json hành động kênh quan_tri_web): bậc vai trò (`thap_hon`), không tự nâng quyền, không đụng chính mình, chỉ chủ
// hệ thống tạo đơn vị + cấp vai trò quan_tri, khuôn chặt, kiểm toán, D1 đồng bộ với DO.
import { env, exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { QuanTriApi, danhSachDonVi, lenhQuanTri, nhatKyDonVi, nhatKyMoiDonVi, taoDonVi, tongQuanDonVi } from '../src/quan-tri';
import { LoiApi } from '../src/phan-hoi';
import { saoLuuNgay } from './ban-thu';
import { kichHoatTho, spki, taoCapKhoa, uuid7 } from './tien-ich';

const CHU = { loai: 'he_thong', id: 'chu-test' } as const;

async function maLoi(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    if (e instanceof LoiApi) return e.ma;
    throw e;
  }
}

// Đơn vị có một quản trị (do chủ hệ thống tạo) + tài khoản các vai trò.
async function donViCoQuanTri(): Promise<{ dv: string; qt: string; bp: string; tk: Record<'ld' | 'tbp' | 'vt' | 'cc', string> }> {
  const dv = uuid7();
  const qt = uuid7();
  const bp = uuid7();
  await taoDonVi(env, CHU, { id: dv, ten: 'Xã Mẫu', bo_phan: [{ id: bp, ten: 'Văn phòng' }], quan_tri: { id: qt, ho_ten: 'Quản trị Mẫu', chuc_vu: 'Công chức VP' } });
  const QT = { loai: 'quan_tri', tai_khoan: qt } as const;
  const tk = { ld: uuid7(), tbp: uuid7(), vt: uuid7(), cc: uuid7() };
  const vai = { ld: 'lanh_dao', tbp: 'truong_bo_phan', vt: 'van_thu', cc: 'cong_chuc' } as const;
  for (const k of Object.keys(tk) as (keyof typeof tk)[]) {
    await lenhQuanTri(env, QT, dv, { loai: 'tao_tai_khoan', id: tk[k], ho_ten: `Người ${k}`, chuc_vu: '', bo_phan: k === 'ld' ? null : bp, vai_tro: vai[k], phu_trach: [] });
  }
  return { dv, qt, bp, tk };
}

describe('tạo đơn vị', () => {
  it('chỉ chủ hệ thống tạo đơn vị + quản trị đầu tiên; quản trị đơn vị không tạo được đơn vị, không liệt kê đơn vị', async () => {
    const { dv, qt } = await donViCoQuanTri();
    const QT = { loai: 'quan_tri', tai_khoan: qt } as const;
    expect(await maLoi(taoDonVi(env, QT, { id: uuid7(), ten: 'X', bo_phan: [], quan_tri: { id: uuid7(), ho_ten: 'Y' } }))).toBe('khong_du_quyen');
    expect(await maLoi(danhSachDonVi(env, QT))).toBe('khong_du_quyen');
    expect((await danhSachDonVi(env, CHU)).some((d) => d.id === dv && d.thu === 0)).toBe(true);
    const tq = await tongQuanDonVi(env, QT, dv);
    expect(tq.tai_khoan.find((t) => t.tai_khoan['id'] === qt)?.tai_khoan['vai_tro']).toBe('quan_tri');
  });

  it('khuôn chặt: id trùng, tên rỗng ⇒ du_lieu_sai; đơn vị đã có ⇒ xung_dot', async () => {
    const id = uuid7();
    expect(await maLoi(taoDonVi(env, CHU, { id, ten: '', bo_phan: [], quan_tri: { id: uuid7(), ho_ten: 'A' } }))).toBe('du_lieu_sai');
    expect(await maLoi(taoDonVi(env, CHU, { id, ten: 'A', bo_phan: [], quan_tri: { id, ho_ten: 'A' } }))).toBe('du_lieu_sai');
    expect(await maLoi(taoDonVi(env, CHU, { id, ten: 'A', bo_phan: [], quan_tri: { id: uuid7(), ho_ten: 'A' } }))).toBe('ok');
    expect(await maLoi(taoDonVi(env, CHU, { id, ten: 'A', bo_phan: [], quan_tri: { id: uuid7(), ho_ten: 'A' } }))).toBe('xung_dot');
  });
});

describe('bậc vai trò (thap_hon) và không tự nâng quyền', () => {
  it('quản trị tạo được mọi vai trò THẤP hơn, KHÔNG tạo được quan_tri; chủ hệ thống tạo được quan_tri', async () => {
    const { dv, qt, bp } = await donViCoQuanTri();
    const QT = { loai: 'quan_tri', tai_khoan: qt } as const;
    const tao = (tn: typeof QT | typeof CHU, vai: string): Promise<string> =>
      maLoi(lenhQuanTri(env, tn, dv, { loai: 'tao_tai_khoan', id: uuid7(), ho_ten: 'A', chuc_vu: '', bo_phan: bp, vai_tro: vai, phu_trach: [] }));
    for (const v of ['lanh_dao', 'truong_bo_phan', 'van_thu', 'cong_chuc']) expect(await tao(QT, v), v).toBe('ok');
    expect(await tao(QT, 'quan_tri')).toBe('khong_du_quyen');
    expect(await tao(CHU, 'quan_tri')).toBe('ok');
  });

  it('quản trị không sửa/khoá/cấp mã/thu hồi thiết bị của CHÍNH MÌNH hay quản trị khác; không nâng ai lên quan_tri', async () => {
    const { dv, qt, tk } = await donViCoQuanTri();
    const QT = { loai: 'quan_tri', tai_khoan: qt } as const;
    const qt2 = uuid7();
    await lenhQuanTri(env, CHU, dv, { loai: 'tao_tai_khoan', id: qt2, ho_ten: 'QT2', chuc_vu: '', bo_phan: null, vai_tro: 'quan_tri', phu_trach: [] });
    const ma = (await lenhQuanTri(env, CHU, dv, { loai: 'cap_ma_kich_hoat', id: qt })).ma?.ma ?? '';
    const tbQt = await (await kichHoatTho(ma, await spki(await taoCapKhoa()))).json<{ thiet_bi: string }>();
    for (const dich of [qt, qt2]) {
      expect(await maLoi(lenhQuanTri(env, QT, dv, { loai: 'sua_tai_khoan', id: dich, thay: { ho_ten: 'Đổi' } })), dich).toBe('khong_du_quyen');
      expect(await maLoi(lenhQuanTri(env, QT, dv, { loai: 'khoa_tai_khoan', id: dich, khoa: true }))).toBe('khong_du_quyen');
      expect(await maLoi(lenhQuanTri(env, QT, dv, { loai: 'cap_ma_kich_hoat', id: dich }))).toBe('khong_du_quyen');
    }
    expect(await maLoi(lenhQuanTri(env, QT, dv, { loai: 'thu_hoi_thiet_bi', id: tbQt.thiet_bi }))).toBe('khong_du_quyen');
    expect(await maLoi(lenhQuanTri(env, QT, dv, { loai: 'sua_tai_khoan', id: tk.cc, thay: { vai_tro: 'quan_tri', bo_phan: null } }))).toBe('khong_du_quyen');
    expect(await maLoi(lenhQuanTri(env, QT, dv, { loai: 'sua_tai_khoan', id: tk.cc, thay: { vai_tro: 'truong_bo_phan' } }))).toBe('ok');
  });

  it('quản trị bị khoá, hoặc tài khoản không phải quan_tri, hoặc quản trị của ĐƠN VỊ KHÁC ⇒ không làm được gì', async () => {
    const a = await donViCoQuanTri();
    const b = await donViCoQuanTri();
    const lam = (tn: { loai: 'quan_tri'; tai_khoan: string }, dv: string): Promise<string> =>
      maLoi(lenhQuanTri(env, tn, dv, { loai: 'cap_ma_kich_hoat', id: a.tk.cc }));
    expect(await lam({ loai: 'quan_tri', tai_khoan: b.qt }, a.dv)).toBe('khong_du_quyen');
    expect(await lam({ loai: 'quan_tri', tai_khoan: a.tk.ld }, a.dv)).toBe('khong_du_quyen');
    expect(await maLoi(tongQuanDonVi(env, { loai: 'quan_tri', tai_khoan: b.qt }, a.dv))).toBe('khong_du_quyen');
    expect(await maLoi(nhatKyDonVi(env, { loai: 'quan_tri', tai_khoan: a.tk.ld }, a.dv, 0, 10))).toBe('khong_du_quyen');
    expect(await maLoi(nhatKyMoiDonVi(env, { loai: 'quan_tri', tai_khoan: a.tk.ld }, a.dv, 0, '', 10))).toBe('khong_du_quyen');
    await lenhQuanTri(env, CHU, a.dv, { loai: 'khoa_tai_khoan', id: a.qt, khoa: true });
    expect(await lam({ loai: 'quan_tri', tai_khoan: a.qt }, a.dv)).toBe('khong_du_quyen');
  });
});

describe('ràng buộc dữ liệu tài khoản + cơ cấu', () => {
  it('trưởng bộ phận/công chức phải có bộ phận; chỉ lãnh đạo có phụ trách; bộ phận phải có thật', async () => {
    const { dv, bp } = await donViCoQuanTri();
    const tao = (x: Record<string, unknown>): Promise<string> =>
      maLoi(lenhQuanTri(env, CHU, dv, { loai: 'tao_tai_khoan', id: uuid7(), ho_ten: 'A', chuc_vu: '', bo_phan: null, vai_tro: 'cong_chuc', phu_trach: [], ...x }));
    expect(await tao({})).toBe('du_lieu_sai');
    expect(await tao({ vai_tro: 'truong_bo_phan' })).toBe('du_lieu_sai');
    expect(await tao({ bo_phan: bp, phu_trach: [bp] })).toBe('du_lieu_sai');
    expect(await tao({ bo_phan: uuid7() })).toBe('du_lieu_sai');
    expect(await tao({ vai_tro: 'lanh_dao', phu_trach: [bp] })).toBe('ok');
  });

  it('khuôn chặt: trường lạ, loại lạ, thay rỗng ⇒ truong_la/du_lieu_sai', async () => {
    const { dv, tk } = await donViCoQuanTri();
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'khoa_tai_khoan', id: tk.cc, khoa: true, la: 1 }))).toBe('truong_la');
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'xoa_tai_khoan', id: tk.cc }))).toBe('du_lieu_sai');
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_tai_khoan', id: tk.cc, thay: {} }))).toBe('du_lieu_sai');
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_tai_khoan', id: tk.cc, thay: { trang_thai: 'khoa' } }))).toBe('truong_la');
  });

  it('bộ phận: thêm, đổi tên; xoá khi còn người ⇒ trang_thai_sai; hết người ⇒ xoá được', async () => {
    const { dv, bp, tk } = await donViCoQuanTri();
    const moi = uuid7();
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_co_cau', thao_tac: 'them', id: moi, ten: 'Địa chính' }))).toBe('ok');
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_co_cau', thao_tac: 'doi_ten', id: moi, ten: 'Địa chính - Xây dựng' }))).toBe('ok');
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_co_cau', thao_tac: 'xoa', id: bp }))).toBe('trang_thai_sai');
    for (const id of [tk.tbp, tk.vt, tk.cc]) await lenhQuanTri(env, CHU, dv, { loai: 'sua_tai_khoan', id, thay: { bo_phan: moi } });
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_co_cau', thao_tac: 'xoa', id: bp }))).toBe('ok');
    expect(await maLoi(lenhQuanTri(env, CHU, dv, { loai: 'sua_co_cau', thao_tac: 'doi_ten', id: bp, ten: 'X' }))).toBe('khong_tim_thay');
    const tq = await tongQuanDonVi(env, CHU, dv);
    expect(tq.bo_phan.find((b) => b.id === moi)?.ten).toBe('Địa chính - Xây dựng');
  });
});

describe('cấp mã, tổng quan, kiểm toán', () => {
  it('cấp mã trả mã rõ MỘT lần + liên kết QR (mã sau #); tổng quan chỉ thấy hạn; kiểm toán ghi băm, không ghi mã', async () => {
    const { dv, qt, tk } = await donViCoQuanTri();
    const QT = { loai: 'quan_tri', tai_khoan: qt } as const;
    const kq = await lenhQuanTri(env, QT, dv, { loai: 'cap_ma_kich_hoat', id: tk.cc });
    expect(kq.ma?.lien_ket).toBe(`https://tmylink.tsumind.com/kich-hoat#${kq.ma?.ma ?? ''}`);
    const tq = await tongQuanDonVi(env, QT, dv);
    const dong = tq.tai_khoan.find((t) => t.tai_khoan['id'] === tk.cc);
    expect(dong?.ma_cho).toHaveLength(1);
    expect(JSON.stringify(tq)).not.toContain(kq.ma?.ma ?? 'x');
    const nk = await nhatKyDonVi(env, QT, dv, 0, 500);
    expect(JSON.stringify(nk)).not.toContain(kq.ma?.ma ?? 'x');
    expect(nk.at(-1)).toMatchObject({ nguoi: qt, hanh_dong: 'cap_ma_kich_hoat', doi_tuong: `tai_khoan:${tk.cc}` });
  });

  it('lệnh quản trị bị từ chối vẫn vào kiểm toán; chủ hệ thống ghi rõ là he_thong:<mã>', async () => {
    const { dv, qt } = await donViCoQuanTri();
    await maLoi(lenhQuanTri(env, { loai: 'quan_tri', tai_khoan: qt }, dv, { loai: 'khoa_tai_khoan', id: qt, khoa: true }));
    const ds = await nhatKyDonVi(env, CHU, dv, 0, 500);
    expect(ds.at(-1)).toMatchObject({ nguoi: qt, hanh_dong: 'khoa_tai_khoan', ket_qua: 'tu_choi:khong_du_quyen' });
    expect(ds[0]).toMatchObject({ nguoi: 'he_thong:chu-test', hanh_dong: 'khoi_tao' });
  });

  it('nhật ký mới nhất trước: lùi từng trang đủ dòng, lọc đúng người làm', async () => {
    const { dv, qt } = await donViCoQuanTri();
    const xuoi = await nhatKyDonVi(env, CHU, dv, 0, 500);
    const nguoc: Record<string, unknown>[] = [];
    for (let truoc = 0; ; ) {
      const t = await nhatKyMoiDonVi(env, CHU, dv, truoc, '', 2);
      if (t.length === 0) break;
      nguoc.push(...t);
      truoc = Number(t.at(-1)?.['seq']);
    }
    expect(nguoc.reverse()).toEqual(xuoi);
    const cua = await nhatKyMoiDonVi(env, CHU, dv, 0, qt, 500);
    expect(cua.length).toBeGreaterThan(0);
    expect(cua).toEqual(xuoi.filter((d) => d['nguoi'] === qt).reverse());
  });

  it('cổng RPC kiểm khuôn người làm, trả lỗi dạng giá trị (không ném qua RPC)', async () => {
    const { dv } = await donViCoQuanTri();
    const api = new QuanTriApi({ waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext, env);
    expect(await api.tongQuan({ loai: 'he_thong', id: 'chu-test', la: 1 }, dv)).toMatchObject({ ok: false, loi: 'du_lieu_sai' });
    expect(await api.tongQuan({ loai: 'quan_tri', tai_khoan: 'khong-phai-uuid' }, dv)).toMatchObject({ ok: false, loi: 'du_lieu_sai' });
    expect(await api.khoiPhuc({ loai: 'quan_tri', tai_khoan: uuid7() }, dv, 'a'.repeat(64), new Response('x').body, true)).toMatchObject({ ok: false, loi: 'khong_du_quyen' });
    expect(await api.tongQuan(CHU, dv)).toMatchObject({ ok: true });
  });

  it('khôi phục qua RPC THẬT (service binding): luồng tệp nén đi trọn qua hai lần chuyển, nạp ra đơn vị cùng băm', async () => {
    const { dv } = await donViCoQuanTri();
    const { gz, bam } = await saoLuuNgay(dv);
    const cong = (exports as unknown as { QuanTriApi: Pick<QuanTriApi, 'khoiPhuc'> }).QuanTriApi;
    expect(await cong.khoiPhuc(CHU, dv, bam, new Response(gz.slice(0, 200)).body, false)).toMatchObject({ ok: false, loi: 'du_lieu_sai' });
    const kq = await cong.khoiPhuc(CHU, dv, bam, new Response(gz).body, false);
    expect(kq).toMatchObject({ ok: true });
    expect(JSON.stringify(kq)).toContain(bam);
    expect(await cong.khoiPhuc(CHU, dv, bam, new Response(gz.slice(0, 200)).body, false)).toMatchObject({ ok: false, loi: 'du_lieu_sai' });
    expect(await cong.khoiPhuc(CHU, dv, bam, 'khong phai luong', false)).toMatchObject({ ok: false, loi: 'du_lieu_sai' });
  });
});
