// Sao lưu hằng ngày mã hoá age + diễn tập khôi phục (nghiệm thu TT1: "khôi phục từ bản sao lưu ra đúng dữ liệu").
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { Decrypter } from 'age-encryption';
import { describe, expect, it } from 'vitest';
import { lanNhacKe } from '../src/nhac';
import { lanSaoLuuKe, maHoa, ngayVietNam } from '../src/sao-luu';
import { denMocSaoLuu, goi, lenh, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const VB = { chieu: 'di', so_ky_hieu: '7/BC', trich_yeu: 'Báo cáo thử', do_khan: 0 };

async function giaiMa(khoa: string): Promise<Record<string, unknown>> {
  const o = await env.SAO_LUU.get(khoa);
  if (o === null) throw new Error('thiếu đối tượng R2');
  const d = new Decrypter();
  d.addIdentity(env.TEST_DANH_TINH_AGE);
  return JSON.parse(await d.decrypt(new Uint8Array(await o.arrayBuffer()), 'text')) as Record<string, unknown>;
}

async function saoLuu(donVi: string): Promise<{ khoa_r2: string; seq: number; bam: string; ket_qua: string }> {
  const r = await goi('/thu/sao-luu', { v: 1, don_vi: donVi });
  expect(r.status).toBe(200);
  const [k] = (await r.json<{ ket_qua: { khoa_r2: string; seq: number; bam: string; ket_qua: string }[] }>()).ket_qua;
  if (k === undefined) throw new Error('không có kết quả sao lưu');
  return k;
}

describe('sao lưu và khôi phục', () => {
  it('bản sao lưu mã hoá age, không đọc được bản rõ trên R2, giải mã bằng khoá riêng ra đúng băm', async () => {
    const dv = await taoDonViGia();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const tt = await trangThai(dv.don_vi);
    const k = await saoLuu(dv.don_vi);
    expect(k.ket_qua).toBe('dat');
    expect(k.khoa_r2).toMatch(new RegExp(`^${dv.don_vi}/\\d{4}-\\d{2}-\\d{2}/\\d+\\.json\\.age$`));
    const tho = await (await env.SAO_LUU.get(k.khoa_r2))?.text();
    expect(tho?.startsWith('age-encryption.org/v1')).toBe(true);
    expect(tho).not.toContain('Báo cáo thử');
    const ban = await giaiMa(k.khoa_r2);
    expect(ban).toMatchObject({ v: 1, dinh_dang: 'tsutmylink-don-vi', don_vi: dv.don_vi, seq: tt.seq, bam: tt.bam_du_lieu });
    const nk = await env.DB.prepare('SELECT ket_qua, seq FROM sao_luu WHERE don_vi = ?').bind(dv.don_vi).first();
    expect(nk).toEqual({ ket_qua: 'dat', seq: tt.seq });
  });

  it('khôi phục vào DO mới ra đúng dữ liệu (cùng băm, chuỗi kiểm toán toàn vẹn), chuyển định tuyến rồi làm việc tiếp được', async () => {
    const dv = await taoDonViGia();
    const id = uuid7();
    const khoa = uuid7();
    await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id, du_lieu: VB });
    await lenh(dv.tb.chu_tich, { loai: 'sua_thong_tin_so', id, base_version: 1, du_lieu: { trich_yeu: 'Đã sửa' } });
    const goc = await trangThai(dv.don_vi);
    const ban = await giaiMa((await saoLuu(dv.don_vi)).khoa_r2);

    // Diễn tập (không chuyển): dữ liệu y hệt bản gốc, cùng băm.
    const thuNap = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: ban });
    expect((await thuNap.json<{ trang_thai: typeof goc }>()).trang_thai).toEqual(goc);

    const r = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: ban, chuyen: true });
    expect(r.status).toBe(200);
    const kp = await r.json<{ do_ten: string; da_chuyen: boolean; trang_thai: typeof goc }>();
    expect(kp.do_ten).not.toBe(dv.don_vi);
    // Chuyển thật: chỉ bộ đếm seq, điểm nén, version nhảy sang thế hệ mới (khoi-phuc-the-he.test.ts), dữ liệu và kiểm toán giữ nguyên.
    expect(kp.trang_thai).toEqual({ ...goc, seq: kp.trang_thai.seq, bam_du_lieu: kp.trang_thai.bam_du_lieu });
    expect(kp.trang_thai.seq).toBeGreaterThan(goc.seq);

    // Định tuyến đã sang DO mới: đọc lại qua /thu ra đúng văn bản, seq tăng tiếp, idempotency còn nhớ khoá cũ.
    const vb = await goi(`/thu/don-vi/${dv.don_vi}/van-ban/${id}`);
    expect((await vb.json<{ van_ban: Record<string, unknown> }>()).van_ban).toMatchObject({ trich_yeu: 'Đã sửa', version: 1_000_002 });
    const [lai] = await lenh(dv.tb.van_thu, { khoa, loai: 'tao_van_ban', id, du_lieu: VB });
    expect(lai?.ket_qua).toBe('trung');
    const [moi] = await lenh(dv.tb.van_thu, { loai: 'sua_thong_tin_so', id, base_version: 1_000_002, du_lieu: { so_ky_hieu: '8/BC' } });
    expect(moi?.seq).toBe(kp.trang_thai.seq + 1);
  });

  it('bản sao lưu bị sửa (một ô) ⇒ từ chối, định tuyến không đổi', async () => {
    const dv = await taoDonViGia();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const ban = await giaiMa((await saoLuu(dv.don_vi)).khoa_r2);
    const bang = ban['bang'] as Record<string, { dong: unknown[][] }>;
    const dong = bang['van_ban']?.dong[0];
    if (dong === undefined) throw new Error('thiếu dòng');
    dong[6] = 'Trích yếu bị sửa';
    const r = await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: ban, chuyen: true });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ loi: 'du_lieu_sai' });
    const d = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>();
    expect(d?.do_ten).toBe(dv.don_vi);
  });

  it('bản sao lưu của đơn vị khác ⇒ từ chối; nạp vào DO đang có dữ liệu ⇒ từ chối', async () => {
    const a = await taoDonViGia();
    const b = await taoDonViGia();
    const banA = await giaiMa((await saoLuu(a.don_vi)).khoa_r2);
    expect((await goi('/thu/khoi-phuc', { v: 1, don_vi: b.don_vi, ban_sao_luu: banA })).status).toBe(400);
    const stub = env.DON_VI.get(env.DON_VI.idFromName(b.don_vi));
    await runInDurableObject(stub, async (o) => {
      await expect(o.nhapSaoLuu(banA, b.don_vi)).rejects.toThrow(/không rỗng/);
    });
  });

  it('Alarm: khởi tạo đặt lịch 02:30 giờ VN; Alarm chạy ⇒ sao lưu đạt + đặt lịch hôm sau', async () => {
    const dv = await taoDonViGia();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    const truoc = Date.now();
    // MỘT Alarm cho hai lịch (TT5): mốc sớm hơn giữa sao lưu 02:30 và nhắc 07:30 giờ VN; mốc từng lịch ở `_meta`.
    const lich = await runInDurableObject(stub, (_o, st) => st.storage.getAlarm());
    expect(lich).toBe(Math.min(lanSaoLuuKe(truoc), lanNhacKe(truoc, '07:30')));
    expect(await runInDurableObject(stub, (_o, st) => st.storage.sql.exec("SELECT gia_tri FROM _meta WHERE khoa = 'sao_luu_ke'").one()['gia_tri'])).toBe(String(lanSaoLuuKe(truoc)));
    // Alarm nổ khi CHƯA tới mốc sao lưu (vd. nổ cho lịch nhắc) ⇒ không sao lưu.
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM sao_luu WHERE don_vi = ?').bind(dv.don_vi).first<{ n: number }>()).toMatchObject({ n: 0 });
    await denMocSaoLuu(stub);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const r = await env.DB.prepare('SELECT ket_qua, khoa_r2 FROM sao_luu WHERE don_vi = ? AND ngay = ?').bind(dv.don_vi, ngayVietNam(Date.now())).first<{ ket_qua: string; khoa_r2: string }>();
    expect(r?.ket_qua).toBe('dat');
    expect((await giaiMa(r?.khoa_r2 ?? '')).don_vi).toBe(dv.don_vi);
    const ke = await runInDurableObject(stub, (_o, st) => st.storage.getAlarm());
    expect(ke).toBe(Math.min(lanSaoLuuKe(Date.now()), lanNhacKe(truoc, '07:30')));
  });

  it('DO diễn tập (không được định tuyến) không sao lưu và thôi đặt lịch', async () => {
    const dv = await taoDonViGia();
    const ban = await giaiMa((await saoLuu(dv.don_vi)).khoa_r2);
    const kp = await (await goi('/thu/khoi-phuc', { v: 1, don_vi: dv.don_vi, ban_sao_luu: ban })).json<{ do_ten: string }>();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(kp.do_ten));
    await denMocSaoLuu(stub);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(await runInDurableObject(stub, (_o, st) => st.storage.getAlarm())).toBeNull();
    const kq = await runInDurableObject(stub, (o) => o.saoLuu(Date.now()));
    expect(kq.ket_qua).toBe('bo_qua');
  });
});

describe('lịch và mã hoá', () => {
  it('mốc 02:30 giờ Việt Nam kế tiếp, nghiêm ngặt sau thời điểm hiện tại', () => {
    expect(lanSaoLuuKe(Date.UTC(2026, 11, 21, 10, 0))).toBe(Date.UTC(2026, 11, 21, 19, 30));
    expect(lanSaoLuuKe(Date.UTC(2026, 11, 21, 19, 30))).toBe(Date.UTC(2026, 11, 22, 19, 30));
    expect(lanSaoLuuKe(Date.UTC(2026, 11, 21, 19, 29))).toBe(Date.UTC(2026, 11, 21, 19, 30));
    expect(lanSaoLuuKe(Date.UTC(2026, 11, 21, 20, 0))).toBe(Date.UTC(2026, 11, 22, 19, 30));
    expect(ngayVietNam(Date.UTC(2026, 11, 21, 17, 0))).toBe('2026-12-22');
  });

  it('không mã hoá bằng giá trị không phải khoá công khai age (kể cả khoá riêng)', async () => {
    await expect(maHoa('age1khongphaikhoa', 'x')).rejects.toThrow();
    await expect(maHoa(env.TEST_DANH_TINH_AGE, 'x')).rejects.toThrow();
  });
});
