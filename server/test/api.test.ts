// Biên HTTP: tiêu đề an toàn, mã lỗi, trần thân, lược đồ chặt, cổng /thu, giới hạn tần suất.
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { GOC, chay, goi, guiLo, phienCua, taoDonViGia, uuid7 } from './tien-ich';

describe('biên HTTP', () => {
  it('mọi phản hồi có tiêu đề an toàn, JSON, không đệm', async () => {
    for (const r of [await goi('/v1/suc-khoe', undefined, { khoa: null }), await goi('/khong-co', undefined, { khoa: null })]) {
      expect(r.headers.get('content-security-policy')).toBe("default-src 'none'; frame-ancestors 'none'");
      expect(r.headers.get('strict-transport-security')).toContain('max-age=');
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    }
  });

  it('điểm cuối cần phiên: thiếu/sai Bearer ⇒ 401 chua_dang_nhap (kể cả điểm cuối chưa mở), đường lạ 404', async () => {
    for (const p of ['/v1/lenh', '/v1/thay-doi', '/v1/anh-chup', '/v1/ws', `/v1/tep/${uuid7()}`]) {
      for (const khoa of [null, 'khong-dung-khuon', 'A'.repeat(43)]) {
        const r = await goi(p, { v: 1, lenh: [] }, { khoa });
        expect(r.status).toBe(401);
        expect(await r.json()).toEqual({ v: 1, loi: 'chua_dang_nhap' });
      }
    }
    const r = await goi('/v1/khong-co', undefined, { khoa: null });
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ v: 1, loi: 'khong_tim_thay' });
  });

  it('/thu/* cần đúng khoá thử; sai/thiếu ⇒ 401', async () => {
    expect((await goi('/thu/sao-luu', { v: 1 }, { khoa: null })).status).toBe(401);
    expect((await goi('/thu/sao-luu', { v: 1 }, { khoa: 'test-token-not-real-0123456789abcdeX' })).status).toBe(401);
  });

  it('/thu/* đóng hẳn ở production, kể cả khi có khoá', async () => {
    const r = await chay(
      new Request(`${GOC}/thu/sao-luu`, { method: 'POST', headers: { authorization: 'Bearer test-token-not-real-0123456789abcdef', 'content-type': 'application/json' }, body: '{"v":1}' }),
      { ...env, MOI_TRUONG: 'production' },
    );
    expect(r.status).toBe(404);
  });

  it('/thu/* đóng khi khoá thử ngắn hơn 32 ký tự', async () => {
    const r = await chay(new Request(`${GOC}/thu/sao-luu`, { method: 'POST', headers: { authorization: 'Bearer ngan' } }), { ...env, KHOA_THU: 'ngan' });
    expect(r.status).toBe(404);
  });

  it('lược đồ chặt: v lạ, trường lạ, kiểu nội dung sai, JSON hỏng', async () => {
    const dv = await taoDonViGia();
    const lenh = [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: {} }];
    const tests: [unknown, number, string][] = [
      [{ v: 2, lenh }, 400, 'phien_ban_la'],
      [{ v: 1, lenh, la: 1 }, 400, 'truong_la'],
      // Thiết bị lấy từ phiên, không nhận từ thân.
      [{ v: 1, thiet_bi: dv.tb.van_thu, lenh }, 400, 'truong_la'],
      [{ v: 1, lenh: [{ ...lenh[0], la: 1 }] }, 400, 'truong_la'],
      [{ v: 1, lenh: [{ ...lenh[0], khoa: 'khong-phai-uuid' }] }, 400, 'du_lieu_sai'],
      [{ v: 1, lenh: [] }, 400, 'du_lieu_sai'],
      [{ v: 1, lenh: [{ ...lenh[0], base_version: 0 }] }, 400, 'du_lieu_sai'],
      ['{"v":1,', 400, 'du_lieu_sai'],
    ];
    for (const [than, ma, loi] of tests) {
      const r = await guiLo(dv.tb.van_thu, than);
      expect(r.status, JSON.stringify(than)).toBe(ma);
      expect((await r.json<{ loi: string }>()).loi).toBe(loi);
    }
    const phien = await phienCua(dv.tb.van_thu);
    const sai = await chay(new Request(`${GOC}/v1/lenh`, { method: 'POST', headers: { authorization: `Bearer ${phien}`, 'content-type': 'text/plain' }, body: '{}' }));
    expect(sai.status).toBe(400);
  });

  it('lô quá 100 lệnh ⇒ 413; thân quá 256 KiB ⇒ 413 (cả khi không khai Content-Length)', async () => {
    const dv = await taoDonViGia();
    const lo = Array.from({ length: 101 }, () => ({ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: {} }));
    expect((await guiLo(dv.tb.van_thu, { v: 1, lenh: lo })).status).toBe(413);
    const lon = JSON.stringify({ v: 1, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { trich_yeu: 'x'.repeat(300 * 1024) } }] });
    expect((await guiLo(dv.tb.van_thu, lon)).status).toBe(413);
    const luong = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(lon));
        c.close();
      },
    });
    const r = await chay(
      new Request(`${GOC}/v1/lenh`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await phienCua(dv.tb.van_thu)}`, 'content-type': 'application/json' },
        body: luong,
      }),
    );
    expect(r.status).toBe(413);
  });

  it('thiết bị bị thu hồi ở bảng định tuyến ⇒ 401 thu_hoi kèm xoa_ban_dem, kể cả phiên còn hạn', async () => {
    const dv = await taoDonViGia();
    const lo = [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'a' } }];
    await phienCua(dv.tb.van_thu);
    await env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 1 WHERE id = ?').bind(dv.tb.van_thu).run();
    const r = await guiLo(dv.tb.van_thu, { v: 1, lenh: lo });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ v: 1, loi: 'thu_hoi', xoa_ban_dem: true });
    // Mã thiết bị không có trong bảng (bịa, hoặc bảng mất dữ liệu) ⇒ không ra lệnh xoá.
    const la = await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: uuid7() }, { khoa: null });
    expect(la.status).toBe(503);
    expect(await la.json()).toEqual({ v: 1, loi: 'tam_ngung' });
    const t = await goi('/v1/phien/thach-thuc', { v: 1, thiet_bi: dv.tb.van_thu }, { khoa: null });
    expect(t.status).toBe(401);
    expect(await t.json()).toEqual({ v: 1, loi: 'thu_hoi', xoa_ban_dem: true });
  });

  it('giới hạn tần suất theo IP cho yêu cầu chưa danh tính ⇒ 429 kèm Retry-After', async () => {
    // Bộ đếm về 0 ở mốc phút đồng hồ: gửi đủ hai lần trần thì dù mốc phút rơi vào giữa, một bên vẫn vượt trần.
    let chan: Response | undefined;
    for (let i = 0; i < 122 && chan === undefined; i++) {
      const r = await goi('/v1/suc-khoe', undefined, { khoa: null, ip: '198.51.100.99' });
      if (r.status === 429) chan = r;
      // Không chặn sớm hơn trần.
      if (i < 60) expect(r.status).toBe(200);
    }
    expect(chan?.headers.get('retry-after')).toBe('60');
  });

  it('nhiều máy chung một IP: yêu cầu có phiên hợp lệ không bị ngăn 60/phút của người lạ; phiên sai vẫn bị', async () => {
    const dv = await taoDonViGia();
    const ip = '198.51.100.98';
    const [a, b] = await Promise.all([phienCua(dv.tb.van_thu), phienCua(dv.tb.chu_tich)]);
    const ma: number[] = [];
    for (let i = 0; i < 80; i++) ma.push((await goi('/v1/thay-doi?tu=0', undefined, { khoa: i % 2 === 0 ? a : b, ip })).status);
    expect(new Set(ma)).toEqual(new Set([200]));
    const la: number[] = [];
    // Tới khi bị chặn (mốc phút có thể rơi vào giữa, như bài trên).
    while (la.length < 122 && la.at(-1) !== 429) la.push((await goi('/v1/thay-doi?tu=0', undefined, { khoa: 'A'.repeat(43), ip })).status);
    expect([la[0], la.at(-1)]).toEqual([401, 429]);
    // Người lạ dùng hết ngăn hẹp không chặn máy đã đăng nhập cùng mạng.
    expect((await goi('/v1/thay-doi?tu=0', undefined, { khoa: a, ip })).status).toBe(200);
  });

  it('khởi tạo thử: tên đơn vị phải bắt đầu "THỬ ", khuôn chặt', async () => {
    const r = await goi('/thu/don-vi', { v: 1, don_vi: { id: uuid7(), ten: 'Xã Thật' }, bo_phan: [], tai_khoan: [] });
    expect(r.status).toBe(400);
  });
});
