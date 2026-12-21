// Worker API đơn vị `tsutmylink-api` (ADR-0022). TT1: nền (định tuyến, giới hạn tần suất, trần thân, tiêu đề an toàn, lỗi không lộ chi tiết,
// sao lưu hằng ngày bằng Alarm của từng DO). Kích hoạt thiết bị + phiên (TT2), kéo thay đổi + WebSocket (TT3), tệp (TT6) chưa mở: điểm cuối trả 401/404 rõ ràng.
import { DonVi } from './don-vi';
import type { Env } from './env';
import { LoiApi, V, json, loi } from './phan-hoi';
import { moThu, xuLyThu } from './thu';

export { DonVi };

// Điểm cuối của openapi.yaml cần phiên (TT2 nối). Chưa có phiên ⇒ 401, không bao giờ chạy lệnh không danh tính.
const CAN_PHIEN = new Set(['/v1/lenh', '/v1/thay-doi', '/v1/anh-chup', '/v1/ws']);
const CHUA_MO = new Set(['/v1/thiet-bi/kich-hoat', '/v1/phien/thach-thuc', '/v1/phien']);

async function dinhTuyen(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname;

  if (p.startsWith('/thu/')) {
    if (!moThu(env)) return loi('khong_tim_thay');
    return xuLyThu(req, env, url);
  }

  // Yêu cầu chưa có danh tính: giới hạn theo IP.
  const ip = req.headers.get('cf-connecting-ip') ?? 'khong-ro';
  if (!(await env.RL_IP.limit({ key: ip })).success) return loi('qua_nhieu', undefined, { 'retry-after': '60' });

  if (p === '/v1/suc-khoe' && req.method === 'GET') return json({ v: V, ok: true, moi_truong: env.MOI_TRUONG });
  if (CAN_PHIEN.has(p) || p.startsWith('/v1/tep/')) return loi('chua_dang_nhap');
  if (CHUA_MO.has(p)) return loi('tam_ngung', 'Chức năng chưa mở.');
  return loi('khong_tim_thay');
}

export default {
  async fetch(req, env): Promise<Response> {
    try {
      return await dinhTuyen(req, env);
    } catch (e) {
      if (e instanceof LoiApi) return loi(e.ma, e.chiTiet, e.ma === 'qua_nhieu' ? { 'retry-after': '60' } : {});
      // Không ghi thông điệp lỗi (có thể chứa dữ liệu), chỉ tên lỗi.
      console.error(JSON.stringify({ su_kien: 'loi_khong_luong', ten: e instanceof Error ? e.name : 'khac' }));
      return loi('loi_may_chu');
    }
  },
} satisfies ExportedHandler<Env>;
