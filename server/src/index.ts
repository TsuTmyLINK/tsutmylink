// Worker API đơn vị `tsutmylink-api` (ADR-0022). TT1: nền (định tuyến, giới hạn tần suất, trần thân, tiêu đề an toàn, lỗi không lộ chi tiết,
// sao lưu hằng ngày bằng Alarm của từng DO). TT2: kích hoạt thiết bị, phiên ES256, `POST /v1/lenh` có phiên; cổng RPC `QuanTriApi` cho trang
// quản trị. Kéo thay đổi + WebSocket (TT3), tệp (TT6) chưa mở: cần phiên rồi trả 404.
import { DonVi } from './don-vi';
import type { Env } from './env';
import { kiemLo } from './lenh';
import { LoiApi, V, json, loi } from './phan-hoi';
import { kichHoat, moPhien, thachThuc, xacThuc } from './phien';
import { QuanTriApi } from './quan-tri';
import { stubDonVi } from './sao-luu';
import { docJson } from './than';
import { moThu, xuLyThu } from './thu';

export { DonVi, QuanTriApi };

// Điểm cuối của openapi.yaml cần phiên nhưng chưa mở (TT3, TT6): kiểm phiên TRƯỚC (không lộ gì cho người chưa đăng nhập) rồi 404.
const CHUA_MO = new Set(['/v1/thay-doi', '/v1/anh-chup', '/v1/ws']);

async function gioiHan(rl: RateLimit, khoa: string): Promise<void> {
  if (!(await rl.limit({ key: khoa })).success) throw new LoiApi('qua_nhieu');
}

// POST /v1/lenh: phiên ⇒ lược đồ ⇒ giới hạn ⇒ DO (quyền, nghiệp vụ, kiểm toán). Thứ tự dong-bo.md mục 3.
async function guiLenh(req: Request, env: Env): Promise<Response> {
  const dt = await xacThuc(req, env);
  const lo = kiemLo(await docJson(req));
  await gioiHan(env.RL_LENH, dt.thiet_bi);
  await gioiHan(env.RL_TAI_KHOAN, dt.tai_khoan);
  await gioiHan(env.RL_DON_VI, dt.don_vi);
  const kq = await stubDonVi(env, dt.do_ten).apLenh(dt.thiet_bi, lo);
  if (!kq.ok) throw new LoiApi('thu_hoi');
  return json({ v: V, ket_qua: kq.ket_qua });
}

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
  if (req.method === 'POST') {
    if (p === '/v1/thiet-bi/kich-hoat') return kichHoat(req, env);
    if (p === '/v1/phien/thach-thuc') return thachThuc(req, env);
    if (p === '/v1/phien') return moPhien(req, env);
    if (p === '/v1/lenh') return guiLenh(req, env);
  }
  if (CHUA_MO.has(p) || p.startsWith('/v1/tep/') || p === '/v1/lenh') {
    await xacThuc(req, env);
    return loi('khong_tim_thay');
  }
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
