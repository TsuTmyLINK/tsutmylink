// Sao lưu hằng ngày mã hoá age + diễn tập khôi phục (nghiệm thu TT1: "khôi phục từ bản sao lưu ra đúng dữ liệu").
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { lanNhacKe } from '../src/nhac';
import type { DonVi } from '../src/don-vi';
import { lanSaoLuuKe, maHoaLuong, nenGzip, ngayVietNam, taiNhieuPhan } from '../src/sao-luu';
import { type Ban, banR2, dongGoi, khoiPhuc, khoiPhucGoi, moGoi, napBan, napGoi } from './ban-thu';
import { denMocSaoLuu, goi, lenh, taoDonViGia, trangThai, uuid7 } from './tien-ich';

const VB = { chieu: 'di', so_ky_hieu: '7/BC', trich_yeu: 'Báo cáo thử', do_khan: 0 };

const luong = (b: Uint8Array): ReadableStream<Uint8Array> => new Response(b).body as ReadableStream<Uint8Array>;
const moR2 = async (khoa: string): Promise<Ban> => moGoi(await banR2(khoa));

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
    expect(k.khoa_r2).toMatch(new RegExp(`^${dv.don_vi}/\\d{4}-\\d{2}-\\d{2}/\\d+\\.ndjson\\.gz\\.age$`));
    const tho = await (await env.SAO_LUU.get(k.khoa_r2))?.text();
    expect(tho?.startsWith('age-encryption.org/v1')).toBe(true);
    expect(tho).not.toContain('Báo cáo thử');
    const ban = await moR2(k.khoa_r2);
    expect(ban).toMatchObject({ don_vi: dv.don_vi, seq: tt.seq, bam: tt.bam_du_lieu });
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
    const ban = await moR2((await saoLuu(dv.don_vi)).khoa_r2);

    // Diễn tập (không chuyển): dữ liệu y hệt bản gốc, cùng băm.
    const thuNap = await khoiPhuc(dv.don_vi, ban);
    expect((await thuNap.json<{ trang_thai: typeof goc }>()).trang_thai).toEqual(goc);

    // Đã nạp sẵn bản đúng mà gửi tệp bị sửa (khai băm cũ) ⇒ vẫn từ chối, bản đã nạp không đổi.
    const { gz: gzDung, bam: bamDung } = await dongGoi(ban);
    const chu = await new Response(luong(gzDung).pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).text();
    expect(chu).toContain('Đã sửa');
    const gzSua = new Uint8Array(await new Response(nenGzip(luong(new TextEncoder().encode(chu.replaceAll('Đã sửa', 'Bị sửa'))))).arrayBuffer());
    expect((await khoiPhucGoi(dv.don_vi, gzSua, bamDung)).status).toBe(400);

    const r = await khoiPhuc(dv.don_vi, ban, true);
    expect(r.status).toBe(200);
    const kp = await r.json<{ do_ten: string; da_chuyen: boolean; trang_thai: typeof goc }>();
    expect(kp.do_ten).not.toBe(dv.don_vi);
    // Chuyển thật: chỉ bộ đếm seq, điểm nén, version nhảy (kèm một dòng nhật ký) sang thế hệ mới (khoi-phuc-the-he.test.ts), dữ liệu và kiểm toán giữ nguyên.
    expect(kp.trang_thai).toEqual({ ...goc, so_nhat_ky: goc.so_nhat_ky + 1, seq: kp.trang_thai.seq, bam_du_lieu: kp.trang_thai.bam_du_lieu });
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
    const ban = await moR2((await saoLuu(dv.don_vi)).khoa_r2);
    const goc = ban.bam;
    const dong = ban.bang['van_ban']?.dong[0];
    if (dong === undefined) throw new Error('thiếu dòng');
    dong[6] = 'Trích yếu bị sửa';
    // Khai băm THẬT của máy chủ kèm nội dung đã sửa (dòng cuối của tệp đã tính lại) ⇒ nội dung không khớp băm khai.
    const { gz } = await dongGoi(ban);
    const r = await khoiPhucGoi(dv.don_vi, gz, goc, true);
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ loi: 'du_lieu_sai', chi_tiet: expect.stringContaining('băm bản sao lưu') as string });
    const d = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(dv.don_vi).first<{ do_ten: string }>();
    expect(d?.do_ten).toBe(dv.don_vi);
  });

  it('bản sao lưu của đơn vị khác ⇒ từ chối; nạp vào DO đang có dữ liệu ⇒ từ chối', async () => {
    const a = await taoDonViGia();
    const b = await taoDonViGia();
    const banA = await moR2((await saoLuu(a.don_vi)).khoa_r2);
    expect((await khoiPhuc(b.don_vi, banA)).status).toBe(400);
    const stub = env.DON_VI.get(env.DON_VI.idFromName(b.don_vi));
    expect(await napBan(stub, banA, b.don_vi)).toMatch(/không rỗng/);
    // Từ chối trước khi đụng dữ liệu đang có.
    expect((await trangThai(b.don_vi)).seq).toBeGreaterThan(0);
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
    expect((await moR2(r?.khoa_r2 ?? '')).don_vi).toBe(dv.don_vi);
    const ke = await runInDurableObject(stub, (_o, st) => st.storage.getAlarm());
    expect(ke).toBe(Math.min(lanSaoLuuKe(Date.now()), lanNhacKe(truoc, '07:30')));
  });

  it('DO diễn tập (không được định tuyến) không sao lưu và thôi đặt lịch', async () => {
    const dv = await taoDonViGia();
    const ban = await moR2((await saoLuu(dv.don_vi)).khoa_r2);
    const kp = await (await khoiPhuc(dv.don_vi, ban)).json<{ do_ten: string }>();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(kp.do_ten));
    await denMocSaoLuu(stub);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    // Chỉ còn lịch tự xoá sau 30 ngày.
    expect(await runInDurableObject(stub, (_o, st) => st.storage.getAlarm())).toBeGreaterThan(Date.now() + 29 * 86400000);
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
    await expect(maHoaLuong('age1khongphaikhoa', luong(new Uint8Array(1)))).rejects.toThrow();
    await expect(maHoaLuong(env.TEST_DANH_TINH_AGE, luong(new Uint8Array(1)))).rejects.toThrow();
  });
});

describe('sao lưu theo luồng (TT8)', () => {
  it('bảng dài hơn nhiều khối: đủ dòng, đúng thứ tự, nạp lại cùng băm; khoá hai cột không sót ở ranh giới khối', async () => {
    const dv = await taoDonViGia();
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    // 1.250 khoá lệnh của hai thiết bị: ranh giới khối 500 rơi giữa một thiết bị và giữa hai thiết bị.
    await runInDurableObject(stub, (_o: DonVi, st) => {
      const cot = st.storage.sql.exec('SELECT * FROM lenh_da_ap LIMIT 0').columnNames;
      expect(cot).toContain('khoa');
      for (let i = 0; i < 1250; i++) st.storage.sql.exec('INSERT INTO lenh_da_ap (thiet_bi, khoa, luc, ket_qua) VALUES (?, ?, ?, ?)', i < 700 ? 'a' : 'b', `k${String(i).padStart(5, '0')}`, i, '{}');
    });
    const ban = await moR2((await saoLuu(dv.don_vi)).khoa_r2);
    expect(ban.bang['lenh_da_ap']?.dong).toHaveLength(1250);
    const dich = env.DON_VI.get(env.DON_VI.idFromName(`thu-${uuid7()}`));
    expect(await napBan(dich, ban)).toBe('dat');
    expect(await runInDurableObject(dich, (o: DonVi) => o.trangThai().bam_du_lieu)).toBe(ban.bam);
  });

  it('có lệnh ghi xen vào giữa lúc xuất ⇒ xuất lại; bản đạt khớp đúng dữ liệu sau cùng', async () => {
    const dv = await taoDonViGia();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const stub = env.DON_VI.get(env.DON_VI.idFromName(dv.don_vi));
    const lan = await runInDurableObject(stub, async (o: DonVi, st) => {
      const that = o.luongBan.bind(o);
      let n = 0;
      // Đổi một dòng SAU khi bảng đó đã xuất xong, chỉ ở lượt đầu.
      o.luongBan = (id, xong) =>
        that(id, (h) => {
          n++;
          if (n === 1) st.storage.sql.exec("UPDATE bo_phan SET ten = 'Đổi giữa chừng'");
          xong(h);
        });
      const kq = await o.saoLuu(Date.now());
      expect(kq).toMatchObject({ ket_qua: 'dat', bam: o.trangThai().bam_du_lieu });
      return { n, khoa: kq.khoa_r2 ?? '' };
    });
    expect(lan.n).toBe(2);
    const ban = await moR2(lan.khoa);
    const cot = ban.bang['bo_phan']?.cot.indexOf('ten') ?? -1;
    expect(ban.bang['bo_phan']?.dong.every((d) => d[cot] === 'Đổi giữa chừng')).toBe(true);
  });

  it('tệp cụt, chưa giải mã, thừa dữ liệu ⇒ từ chối có lý do, không bao giờ coi là đã nạp xong; gửi lại bản đúng thì được', async () => {
    const dv = await taoDonViGia();
    await lenh(dv.tb.van_thu, { loai: 'tao_van_ban', id: uuid7(), du_lieu: VB });
    const k = await saoLuu(dv.don_vi);
    const gz = await banR2(k.khoa_r2);
    const dich = env.DON_VI.get(env.DON_VI.idFromName(`thu-${uuid7()}`));
    const thua = new Uint8Array([...gz, ...gz]);
    for (const [ten, b] of [
      ['cụt', gz.slice(0, Math.floor(gz.length / 2))],
      ['không nén', new TextEncoder().encode('age-encryption.org/v1')],
      ['thừa', thua],
    ] as const) {
      expect(await napGoi(dich, b, k.bam, dv.don_vi), ten).toMatch(/^NAP: /);
      expect(await runInDurableObject(dich, (_o: DonVi, st) => st.storage.sql.exec("SELECT khoa FROM _meta WHERE khoa IN ('nap_xong', 'do_ten')").toArray()), ten).toEqual([]);
    }
    expect(await napGoi(dich, gz, k.bam, dv.don_vi)).toBe('dat');
    expect(await runInDurableObject(dich, (o: DonVi) => o.trangThai())).toMatchObject({ bam_du_lieu: k.bam, chuoi_toan_ven: true });
  });

  it('tải R2 nhiều phần: 20 MiB ra đúng nội dung; không duyệt ⇒ không có đối tượng', async () => {
    const lon = new Uint8Array(20 * 1024 * 1024 + 123);
    for (let i = 0; i < lon.length; i += 4096) lon[i] = (i / 4096) % 251;
    const khoa = `thu/${uuid7()}`;
    expect(await taiNhieuPhan(env.SAO_LUU, khoa, {}, luong(lon), () => false)).toBe(false);
    expect(await env.SAO_LUU.head(khoa)).toBeNull();
    expect(await taiNhieuPhan(env.SAO_LUU, khoa, { a: '1' }, luong(lon), () => true)).toBe(true);
    const o = await env.SAO_LUU.get(khoa);
    const bam = async (b: ArrayBuffer | Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].join();
    expect(o?.size).toBe(lon.length);
    expect(await bam(await (o as R2ObjectBody).arrayBuffer())).toBe(await bam(lon));
  });

  it('bản nén đúng nhưng sai cấu trúc ⇒ từ chối, DO sạch, hết lịch: thừa dòng sau kết thúc, thiếu bảng, đảo bảng, lệch cột, dòng quá dài', async () => {
    const dv = await taoDonViGia();
    const k = await saoLuu(dv.don_vi);
    const giai = new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
    const dong = (await new Response(luong(await banR2(k.khoa_r2)).pipeThrough(giai)).text()).trimEnd().split('\n');
    const moc = dong.flatMap((d, i) => (d.startsWith('{"bang"') ? [i] : []));
    const [b0 = 0, b1 = 0, b2 = 0] = moc;
    const cuoi = dong.at(-1) ?? '';
    const ca: [string, string[], RegExp][] = [
      ['thừa', dong.concat('[1]'), /sau dòng kết thúc/],
      ['thiếu bảng', dong.slice(0, moc.at(-1)).concat(cuoi), /thiếu bảng/],
      ['đảo bảng', dong.slice(0, b0).concat(dong.slice(b1, b2), dong.slice(b0, b1), dong.slice(b2)), /sai thứ tự/],
      ['lệch cột', dong.map((d, i) => (i === b0 ? d.replace('"cot":["', '"cot":["x') : d)), /cột bảng/],
      ['dòng dài', [dong[0] ?? '', JSON.stringify(['x'.repeat(1_200_000)])], /quá dài/],
    ];
    const dich = env.DON_VI.get(env.DON_VI.idFromName(`thu-${uuid7()}`));
    for (const [ten, ds, loi] of ca) {
      const gz = new Uint8Array(await new Response(nenGzip(luong(new TextEncoder().encode(`${ds.join('\n')}\n`)))).arrayBuffer());
      expect(await napGoi(dich, gz, k.bam, dv.don_vi), ten).toMatch(loi);
      await runInDurableObject(dich, async (_o: DonVi, st) => {
        expect(st.storage.sql.exec('SELECT count(*) AS n FROM tai_khoan').one()['n'], ten).toBe(0);
        expect(await st.storage.getAlarm(), ten).toBeNull();
      });
    }
  });

  it('DO khởi động lại giữa lần nạp ⇒ Alarm xoá phần dở; đang nạp hoặc đã chốt thì Alarm không xoá', async () => {
    const dv = await taoDonViGia();
    const k = await saoLuu(dv.don_vi);
    const gz = await banR2(k.khoa_r2);
    const dich = env.DON_VI.get(env.DON_VI.idFromName(`thu-${uuid7()}`));
    interface Trong {
      dangNap: boolean;
      chotNap?: () => void;
      boNapDo?: () => Promise<void>;
    }
    const dem = () => runInDurableObject(dich, (_o: DonVi, st) => st.storage.sql.exec('SELECT count(*) AS n FROM tai_khoan').one()['n']);
    // Giả lập chết đột ngột: không chốt, cũng không kịp dọn. `delete` trả về phương thức thật của lớp.
    await runInDurableObject(dich, async (o: DonVi) => {
      const t = o as unknown as Trong;
      t.chotNap = () => {
        throw new Error('chết giữa chừng');
      };
      t.boNapDo = () => Promise.reject(new Error('không kịp dọn'));
      await expect(o.nhapSaoLuu(luong(gz), k.bam, dv.don_vi, 'x')).rejects.toThrow('chết giữa chừng');
      delete t.chotNap;
      delete t.boNapDo;
      t.dangNap = true;
    });
    expect(await dem()).toBe(5);
    expect(await runDurableObjectAlarm(dich)).toBe(true);
    expect(await dem()).toBe(5);
    await runInDurableObject(dich, (o: DonVi) => {
      (o as unknown as Trong).dangNap = false;
    });
    expect(await runDurableObjectAlarm(dich)).toBe(true);
    expect(await dem()).toBe(0);
    expect(await napGoi(dich, gz, k.bam, dv.don_vi)).toBe('dat');
    await runDurableObjectAlarm(dich);
    expect(await dem()).toBe(5);
  });
});
