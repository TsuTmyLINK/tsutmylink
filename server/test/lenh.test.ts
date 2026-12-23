// Lệnh trong Durable Object: tạo/sửa văn bản, quyền, xung đột + trộn theo trường, idempotency, phụ thuộc lỗi, seq, kiểm toán.
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { docTho, guiLo, lenh, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const VB = { chieu: 'den', so_ky_hieu: '12/UBND', ngay_den: '2026-12-21', co_quan_ban_hanh: 'UBND huyện', trich_yeu: 'Về việc thử nghiệm', do_khan: 1 };

describe('tạo và sửa văn bản', () => {
  it('văn thư tạo văn bản: áp, seq tăng đúng 1, dữ liệu đã chuẩn hoá NFC + cắt khoảng trắng', async () => {
    const dv = await taoDonViGia();
    const truoc = await trangThai(dv.don_vi);
    const id = uuid7();
    const [k] = await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: { ...VB, trich_yeu: '  Về vie\u0302\u0323c thử  ' } });
    expect(k?.ket_qua).toBe('ap');
    expect(k?.seq).toBe(truoc.seq + 1);
    expect(k?.ban_ghi?.['trich_yeu']).toBe('Về việc thử');
    expect(k?.ban_ghi?.['version']).toBe(1);
    expect(k?.ban_ghi?.['nguoi_tao']).toBe(dv.tk.van_thu);
    expect(k?.ban_ghi?.['bo_phan_phoi_hop']).toEqual([]);
    const sau = await trangThai(dv.don_vi);
    expect(sau.seq).toBe(truoc.seq + 1);
    expect(sau.so_thay_doi).toBe(truoc.so_thay_doi + 1);
    expect(sau.so_nhat_ky).toBe(truoc.so_nhat_ky + 1);
    expect(sau.chuoi_toan_ven).toBe(true);
  });

  it('chỉ văn thư và lãnh đạo được tạo (quyen.json); khác ⇒ khong_du_quyen', async () => {
    const dv = await taoDonViGia();
    for (const tb of [dv.tb.cong_chuc_a, dv.tb.truong_a]) {
      const [k] = await lenh(tb, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
      expect(k).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'khong_du_quyen' });
    }
    const [k] = await lenh(dv.tb.chu_tich, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    expect(k?.ket_qua).toBe('ap');
  });

  it('thiếu trường bắt buộc, trường lạ, giá trị sai khuôn ⇒ từ chối đúng mã, không ghi gì vào dữ liệu', async () => {
    const dv = await taoDonViGia();
    const truoc = await trangThai(dv.don_vi);
    const kq = await lenh(
      dv.tb.van_thu,
      { loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den' } },
      { loai: 'tao_van_ban', id: uuid7(), du_lieu: { ...VB, han_xu_ly: '2027-01-01' } },
      { loai: 'tao_van_ban', id: uuid7(), du_lieu: { ...VB, ngay_den: '2026-02-30' } },
      { loai: 'tao_van_ban', id: uuid7(), du_lieu: { ...VB, do_khan: 3 } },
      { loai: 'tao_van_ban', id: uuid7(), du_lieu: { ...VB, trich_yeu: 'x'.repeat(2001) } },
      { loai: 'tao_van_ban', du_lieu: VB },
    );
    expect(kq.map((k) => k.ma_loi)).toEqual(['du_lieu_sai', 'truong_la', 'du_lieu_sai', 'du_lieu_sai', 'du_lieu_sai', 'du_lieu_sai']);
    const sau = await trangThai(dv.don_vi);
    expect(sau.seq).toBe(truoc.seq);
    expect(sau.so_thay_doi).toBe(truoc.so_thay_doi);
    // Lệnh bị từ chối VẪN vào nhật ký kiểm toán.
    expect(sau.so_nhat_ky).toBe(truoc.so_nhat_ky + 6);
  });

  it('dấu hiệu văn bản mật ⇒ nghi_van_ban_mat (ADR-0022 mục 2.7)', async () => {
    const dv = await taoDonViGia();
    for (const ty of ['Văn bản MẬT số 5', 'Tài liệu   tối mật về quốc phòng', 'Gửi kèm văn bản mật']) {
      const [k] = await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { ...VB, trich_yeu: ty } });
      expect(k, ty).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'nghi_van_ban_mat' });
    }
    const [k] = await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: { ...VB, trich_yeu: 'Mất giấy tờ, mặt bằng' } });
    expect(k?.ket_qua).toBe('ap');
  });

  it('hành động lạ, chưa mở (đăng ký đánh thức - TT5 mốc C), hoặc chỉ làm ở trang quản trị ⇒ lenh_la', async () => {
    const dv = await taoDonViGia();
    const kq = await lenh(dv.tb.chu_tich, { loai: 'khong_co', id: uuid7() }, { loai: 'dang_ky_danh_thuc', id: uuid7() }, { loai: 'tao_tai_khoan', id: uuid7() });
    expect(kq.map((k) => k.ma_loi)).toEqual(['lenh_la', 'lenh_la', 'lenh_la']);
  });

  it('sửa thông tin sổ: version + 1, seq tăng, thay_doi ghi đúng trường đã đổi', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    const [k] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Mới', so_ky_hieu: '12/UBND' } });
    expect(k?.ket_qua).toBe('ap');
    expect(k?.ban_ghi).toMatchObject({ trich_yeu: 'Mới', version: 2, seq: k?.seq });
    const td = await docTho(dv.don_vi, 'thay-doi');
    expect(td.at(-1)).toMatchObject({ loai_ban_ghi: 'van_ban', id, version: 2, lenh: 'sua_thong_tin_so', truong: '["trich_yeu"]', nguoi: dv.tk.van_thu });
  });

  it('sửa trường ngoài danh sách của hành động ⇒ truong_la; không có id/base_version ⇒ du_lieu_sai', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    const kq = await lenh(
      dv.tb.van_thu,
      { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { han_xu_ly: '2027-01-01' } },
      { loai: 'sua_thong_tin_so', id, du_lieu: { trich_yeu: 'a' } },
      { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: {} },
      { loai: 'sua_thong_tin_so', id, base_version: 5, du_lieu: { trich_yeu: 'a' } },
    );
    expect(kq.map((k) => k.ma_loi)).toEqual(['truong_la', 'du_lieu_sai', 'du_lieu_sai', 'du_lieu_sai']);
  });

  it('không được thấy văn bản ⇒ khong_tim_thay giống hệt văn bản không tồn tại; thấy nhưng không được làm ⇒ khong_du_quyen', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    // Phó chủ tịch phụ trách bộ phận B không thấy văn bản chưa giao cho B.
    const [a] = await lenh(dv.tb.pho_ct_b, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'x' } });
    const [b] = await lenh(dv.tb.pho_ct_b, { loai: 'sua_thong_tin_so', id: uuid7(), base_version: 1, du_lieu: { trich_yeu: 'x' } });
    expect(a).toEqual({ khoa: a?.khoa, ket_qua: 'tu_choi', ma_loi: 'khong_tim_thay' });
    expect(b).toEqual({ khoa: b?.khoa, ket_qua: 'tu_choi', ma_loi: 'khong_tim_thay' });
    // Công chức không liên quan cũng không thấy.
    const [c] = await lenh(dv.tb.cong_chuc_a, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'x' } });
    expect(c?.ma_loi).toBe('khong_tim_thay');
    // Chủ tịch (không gán phụ trách) thấy mọi văn bản và được sửa thông tin sổ.
    const [d] = await lenh(dv.tb.chu_tich, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'x' } });
    expect(d?.ket_qua).toBe('ap');
  });

  it('văn bản thấy được nhưng vai trò không có quyền sửa ⇒ khong_du_quyen', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    // Đặt bộ phận chủ trì = A trực tiếp trong DO (lệnh giao việc mở ở TT2) ⇒ trưởng bộ phận A thấy văn bản.
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    await runInDurableObject(stub, (_o, st) => {
      st.storage.sql.exec('UPDATE van_ban SET bo_phan_chu_tri = ? WHERE id = ?', dv.bp.a, id);
    });
    const [k] = await lenh(dv.tb.truong_a, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'x' } });
    expect(k?.ma_loi).toBe('khong_du_quyen');
  });
});

describe('xung đột và trộn theo trường', () => {
  it('base_version cũ nhưng khác trường ⇒ trộn; cùng trường ⇒ 409 xung_dot kèm bản ghi mới nhất', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    const [a] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Từ máy 1' } });
    expect(a?.ban_ghi?.['version']).toBe(2);
    const [b] = await lenh(dv.tb.chu_tich, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { so_ky_hieu: '99/UBND' } });
    expect(b?.ket_qua).toBe('ap');
    expect(b?.ban_ghi).toMatchObject({ version: 3, trich_yeu: 'Từ máy 1', so_ky_hieu: '99/UBND' });
    const [c] = await lenh(dv.tb.chu_tich, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Từ máy 2' } });
    expect(c).toMatchObject({ ket_qua: 'tu_choi', ma_loi: 'xung_dot' });
    expect(c?.ban_ghi).toMatchObject({ version: 3, trich_yeu: 'Từ máy 1' });
  });

  it('dấu vết thay đổi đã mất (nén) ⇒ coi là xung đột, không trộn mù', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'b' } });
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    await runInDurableObject(stub, (_o, st) => {
      st.storage.sql.exec("DELETE FROM thay_doi WHERE id = ? AND version = 2", id);
    });
    const [k] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { so_ky_hieu: 'z' } });
    expect(k?.ma_loi).toBe('xung_dot');
  });
});

describe('idempotency và phụ thuộc trong lô', () => {
  it('gửi lại cùng khoá ⇒ trung, cùng kết quả, không áp lần hai', async () => {
    const dv = await taoDonViGia();
    const khoa = uuid7();
    const id = uuid7();
    const [a] = await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id, du_lieu: VB });
    const truoc = await trangThai(dv.don_vi);
    const [b] = await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id, du_lieu: VB });
    expect(b).toEqual({ ...a, ket_qua: 'trung' });
    const sau = await trangThai(dv.don_vi);
    expect(sau.seq).toBe(truoc.seq);
    expect(sau.so_thay_doi).toBe(truoc.so_thay_doi);
  });

  it('khoá idempotency theo thiết bị: cùng khoá từ thiết bị khác là lệnh khác', async () => {
    const dv = await taoDonViGia();
    const khoa = uuid7();
    await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const [b] = await lenh(dv.tb.chu_tich, { khoa, loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    expect(b?.ket_qua).toBe('ap');
  });

  it('lệnh phụ thuộc bản ghi mà lệnh tạo cùng lô bị từ chối ⇒ phu_thuoc_loi; lệnh độc lập sau đó vẫn áp', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    const kq = await lenh(
      dv.tb.van_thu,
      { loai: 'tao_van_ban', id, du_lieu: { ...VB, trich_yeu: 'Tài liệu MẬT' } },
      { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'sạch' } },
      { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB },
    );
    expect(kq.map((k) => k.ma_loi ?? k.ket_qua)).toEqual(['nghi_van_ban_mat', 'phu_thuoc_loi', 'ap']);
  });
});

describe('danh tính trong DO và kiểm toán', () => {
  it('thiết bị hoặc tài khoản bị thu hồi/khoá trong DO ⇒ 401 thu_hoi', async () => {
    const dv = await taoDonViGia();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    await runInDurableObject(stub, (_o, st) => {
      st.storage.sql.exec("UPDATE tai_khoan SET trang_thai = 'khoa' WHERE id = ?", dv.tk.van_thu);
    });
    const r = await guiLo(dv.tb.van_thu, { v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: VB }] });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ v: 1, loi: 'thu_hoi', xoa_ban_dem: true });
  });

  it('nhật ký ghi đủ: người, thiết bị, hành động, đối tượng, kết quả, băm trước/sau; chuỗi băm toàn vẹn', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    const truoc = await trangThai(dv.don_vi);
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id, du_lieu: VB });
    await lenh(dv.tb.chu_tich, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'đổi' } });
    await lenh(dv.tb.cong_chuc_a, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const nk = await docTho(dv.don_vi, 'nhat-ky', truoc.so_nhat_ky);
    expect(nk).toHaveLength(3);
    expect(nk[0]).toMatchObject({ nguoi: dv.tk.van_thu, thiet_bi: dv.tb.van_thu, hanh_dong: 'tao_van_ban', doi_tuong: `van_ban:${id}`, ket_qua: 'ap', bam_truoc: null });
    expect(nk[0]?.['bam_sau']).toMatch(/^[0-9a-f]{64}$/);
    expect(nk[1]).toMatchObject({ nguoi: dv.tk.chu_tich, hanh_dong: 'sua_thong_tin_so', ket_qua: 'ap', bam_truoc: nk[0]?.['bam_sau'] });
    expect(nk[2]).toMatchObject({ nguoi: dv.tk.cong_chuc_a, ket_qua: 'tu_choi:khong_du_quyen' });
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(true);
  });

  it('nhật ký chỉ thêm: trigger chặn sửa và xoá (kể cả từ mã trong DO); sửa lén ⇒ chuỗi báo không toàn vẹn', async () => {
    const dv = await taoDonViGia();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    await runInDurableObject(stub, (_o, st) => {
      expect(() => st.storage.sql.exec("UPDATE nhat_ky SET ket_qua = 'gia'")).toThrow(/nhat_ky chi them/);
      expect(() => st.storage.sql.exec('DELETE FROM nhat_ky')).toThrow(/nhat_ky giu 12 thang/);
      // Kẻ có quyền ghi thô bỏ trigger rồi sửa ⇒ chuỗi băm phát hiện.
      st.storage.sql.exec('DROP TRIGGER nhat_ky_khong_sua');
      st.storage.sql.exec("UPDATE nhat_ky SET ket_qua = 'gia' WHERE seq = 2");
    });
    expect((await trangThai(dv.don_vi)).chuoi_toan_ven).toBe(false);
  });

  it('seq của đơn vị liên tục, tăng ngặt, khớp bộ đếm', async () => {
    const dv = await taoDonViGia();
    const ids = [uuid7(), uuid7()];
    await lenh(dv.tb.van_thu, ...ids.map((id) => ({ loai: 'tao_van_ban', id, du_lieu: VB })));
    await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id: ids[0], base_version: 1, du_lieu: { trich_yeu: 'b' } });
    const td = await docTho(dv.don_vi, 'thay-doi');
    const seqs = td.map((d) => d['seq'] as number);
    expect(seqs).toEqual(seqs.map((_s, i) => i + 1));
    expect((await trangThai(dv.don_vi)).seq).toBe(seqs.length);
  });
});
