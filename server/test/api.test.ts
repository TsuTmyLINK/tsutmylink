// Biên HTTP: tiêu đề an toàn, mã lỗi, trần thân, lược đồ chặt, cổng /thu, giới hạn tần suất.
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { GOC, chay, goi, taoDonViGia, uuid7 } from './tien-ich';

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

  it('điểm cuối cần phiên trả 401 chua_dang_nhap (chưa có phiên ở TT1), đường lạ 404', async () => {
    for (const p of ['/v1/lenh', '/v1/thay-doi', '/v1/anh-chup', '/v1/ws', `/v1/tep/${uuid7()}`]) {
      const r = await goi(p, { v: 1, lenh: [] }, { khoa: null });
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ v: 1, loi: 'chua_dang_nhap' });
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
      [{ v: 2, thiet_bi: dv.tb.van_thu, lenh }, 400, 'phien_ban_la'],
      [{ v: 1, thiet_bi: dv.tb.van_thu, lenh, la: 1 }, 400, 'truong_la'],
      [{ v: 1, thiet_bi: dv.tb.van_thu, lenh: [{ ...lenh[0], la: 1 }] }, 400, 'truong_la'],
      [{ v: 1, thiet_bi: dv.tb.van_thu, lenh: [{ ...lenh[0], khoa: 'khong-phai-uuid' }] }, 400, 'du_lieu_sai'],
      [{ v: 1, thiet_bi: dv.tb.van_thu, lenh: [] }, 400, 'du_lieu_sai'],
      [{ v: 1, thiet_bi: dv.tb.van_thu, lenh: [{ ...lenh[0], base_version: 0 }] }, 400, 'du_lieu_sai'],
      ['{"v":1,', 400, 'du_lieu_sai'],
    ];
    for (const [than, ma, loi] of tests) {
      const r = await goi('/thu/lenh', than);
      expect(r.status, JSON.stringify(than)).toBe(ma);
      expect((await r.json<{ loi: string }>()).loi).toBe(loi);
    }
    const sai = await chay(new Request(`${GOC}/thu/lenh`, { method: 'POST', headers: { authorization: 'Bearer test-token-not-real-0123456789abcdef', 'content-type': 'text/plain' }, body: '{}' }));
    expect(sai.status).toBe(400);
  });

  it('lô quá 100 lệnh ⇒ 413; thân quá 256 KiB ⇒ 413 (cả khi không khai Content-Length)', async () => {
    const dv = await taoDonViGia();
    const lo = Array.from({ length: 101 }, () => ({ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: {} }));
    expect((await goi('/thu/lenh', { v: 1, thiet_bi: dv.tb.van_thu, lenh: lo })).status).toBe(413);
    const lon = JSON.stringify({ v: 1, thiet_bi: dv.tb.van_thu, lenh: [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { trich_yeu: 'x'.repeat(300 * 1024) } }] });
    expect((await goi('/thu/lenh', lon)).status).toBe(413);
    const luong = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(lon));
        c.close();
      },
    });
    const r = await chay(
      new Request(`${GOC}/thu/lenh`, {
        method: 'POST',
        headers: { authorization: 'Bearer test-token-not-real-0123456789abcdef', 'content-type': 'application/json' },
        body: luong,
      }),
    );
    expect(r.status).toBe(413);
  });

  it('thiết bị không có hoặc bị thu hồi ở bảng định tuyến ⇒ 401 thu_hoi', async () => {
    const dv = await taoDonViGia();
    const lo = [{ khoa: uuid7(), loai: 'tao_van_ban', id: uuid7(), du_lieu: { chieu: 'den', trich_yeu: 'a' } }];
    const r1 = await goi('/thu/lenh', { v: 1, thiet_bi: uuid7(), lenh: lo });
    expect(r1.status).toBe(401);
    expect(await r1.json()).toEqual({ v: 1, loi: 'thu_hoi' });
    await env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 1 WHERE id = ?').bind(dv.tb.van_thu).run();
    expect((await goi('/thu/lenh', { v: 1, thiet_bi: dv.tb.van_thu, lenh: lo })).status).toBe(401);
  });

  it('giới hạn tần suất theo IP cho yêu cầu chưa danh tính ⇒ 429 kèm Retry-After', async () => {
    let cuoi: Response | undefined;
    for (let i = 0; i < 62; i++) cuoi = await goi('/v1/suc-khoe', undefined, { khoa: null, ip: '198.51.100.99' });
    expect(cuoi?.status).toBe(429);
    expect(cuoi?.headers.get('retry-after')).toBe('60');
  });

  it('khởi tạo thử: tên đơn vị phải bắt đầu "THỬ ", khuôn chặt', async () => {
    const r = await goi('/thu/don-vi', { v: 1, don_vi: { id: uuid7(), ten: 'Xã Thật' }, bo_phan: [], tai_khoan: [], thiet_bi: [] });
    expect(r.status).toBe(400);
  });
});
