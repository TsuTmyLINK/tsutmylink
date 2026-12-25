// Worker API đơn vị `tsutmylink-api` (ADR-0022). TT1: nền (định tuyến, giới hạn tần suất, trần thân, tiêu đề an toàn, lỗi không lộ chi tiết,
// sao lưu hằng ngày bằng Alarm của từng DO). TT2: kích hoạt thiết bị, phiên ES256, `POST /v1/lenh` có phiên; cổng RPC `QuanTriApi` cho trang
// quản trị. TT3: kéo thay đổi, ảnh chụp, WebSocket Hibernation (dong-bo.md mục 4). TT6: tệp đính kèm (tep.ts).
import { laUuidV7 } from './chuan-hoa';
import { DonVi } from './don-vi';
import type { Env } from './env';
import { kiemLo } from './lenh';
import { LoiApi, V, json, loi } from './phan-hoi';
import { kichHoat, moPhien, thachThuc, xacThuc } from './phien';
import { QuanTriApi } from './quan-tri';
import { stubDonVi } from './sao-luu';
import { docJson } from './than';
import { TRANG_ANH, TRANG_KEO, giaiConTro, maConTro, soTruyVan, thamSo } from './dong-bo';
import { taiLen, taiXuong } from './tep';
import { moThu, xuLyThu } from './thu';
import { XuLyTep } from './xu-ly-tep';

export { DonVi, QuanTriApi, XuLyTep };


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
  if (!kq.ok) throw new LoiApi(kq.loi, undefined, kq.cho_giay);
  return json({ v: V, ket_qua: kq.ket_qua });
}

// GET /v1/thay-doi?tu=<seq>&gioi_han=<1..500>
async function keoThayDoi(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  const ts = thamSo(url, ['tu', 'gioi_han']);
  const tu = soTruyVan(ts['tu'] ?? null, Number.MAX_SAFE_INTEGER);
  if (tu === null) throw new LoiApi('du_lieu_sai');
  const gioiHanKeo = soTruyVan(ts['gioi_han'] ?? null, TRANG_KEO) ?? TRANG_KEO;
  if (gioiHanKeo < 1) throw new LoiApi('du_lieu_sai');
  await gioiHan(env.RL_KEO, dt.thiet_bi);
  const kq = await stubDonVi(env, dt.do_ten).keoThayDoi(dt.thiet_bi, tu, gioiHanKeo);
  if (!kq.ok) throw new LoiApi(kq.loi);
  return json({ v: V, thay_doi: kq.thay_doi, den: kq.den, con_nua: kq.con_nua });
}

// GET /v1/thung-rac: văn bản đã xoá mà người hỏi khôi phục được (ADR-0023). App không lưu lại.
async function thungRac(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  thamSo(url, []);
  await gioiHan(env.RL_KEO, dt.thiet_bi);
  const kq = await stubDonVi(env, dt.do_ten).thungRac(dt.thiet_bi);
  if (!kq.ok) throw new LoiApi(kq.loi);
  return json({ v: V, van_ban: kq.van_ban, con_nua: kq.con_nua });
}

// GET /v1/lich-su?van_ban=<id>[&truoc=<version>]: các lần sửa một văn bản, mới nhất trước (ADR-0024). App không lưu lại.
async function lichSu(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  const ts = thamSo(url, ['van_ban', 'truoc']);
  const id = ts['van_ban'];
  if (!laUuidV7(id) || (ts['truoc'] !== undefined && !/^[1-9][0-9]{0,14}$/.test(ts['truoc']))) throw new LoiApi('du_lieu_sai');
  await gioiHan(env.RL_KEO, dt.thiet_bi);
  const kq = await stubDonVi(env, dt.do_ten).lichSu(dt.thiet_bi, id, ts['truoc'] === undefined ? null : Number(ts['truoc']));
  if (!kq.ok) throw new LoiApi(kq.loi);
  return json({ v: V, muc: kq.muc, con_nua: kq.con_nua });
}

// GET /v1/anh-chup?trang=<con_tro>
async function anhChup(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  const ts = thamSo(url, ['trang']);
  const conTro = ts['trang'] === undefined ? null : giaiConTro(ts['trang']);
  await gioiHan(env.RL_KEO, dt.thiet_bi);
  const kq = await stubDonVi(env, dt.do_ten).anhChup(dt.thiet_bi, conTro, TRANG_ANH);
  if (!kq.ok) throw new LoiApi(kq.loi);
  return json({ v: V, ban_ghi: kq.ban_ghi, seq: kq.seq, trang_tiep: kq.tiep === null ? null : maConTro(kq.tiep) });
}

// GET /v1/ws?tu=<seq> (Upgrade). Xác thực bằng `Authorization: Bearer` NGAY trên yêu cầu nâng cấp: kết nối chưa xác thực không bao giờ tới DO.
async function moWs(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') throw new LoiApi('du_lieu_sai');
  const ts = thamSo(url, ['tu']);
  const tu = soTruyVan(ts['tu'] ?? null, Number.MAX_SAFE_INTEGER);
  if (tu === null) throw new LoiApi('du_lieu_sai');
  await gioiHan(env.RL_KEO, dt.thiet_bi);
  // URL dựng từ chính yêu cầu (không có máy chủ cố định trong mã - cổng egress); DO chỉ đọc đường dẫn + `tu`, danh tính đi bằng tiêu đề.
  const toi = new URL(url.pathname, url.origin);
  toi.searchParams.set('tu', String(tu));
  return stubDonVi(env, dt.do_ten).fetch(
    new Request(toi, { headers: { upgrade: 'websocket', 'x-thiet-bi': dt.thiet_bi, 'x-het-han': String(dt.het_han) } }),
  );
}

const CAN_PHIEN = ['/v1/lenh', '/v1/thay-doi', '/v1/anh-chup', '/v1/thung-rac', '/v1/lich-su', '/v1/ws'];
const canPhien = (p: string): boolean => p.startsWith('/v1/tep/') || CAN_PHIEN.includes(p);

async function dinhTuyen(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname;

  if (p.startsWith('/thu/')) {
    if (!moThu(env)) return loi('khong_tim_thay');
    return xuLyThu(req, env, url);
  }

  // Giới hạn theo IP. Yêu cầu có phiên HỢP LỆ dùng ngăn đếm riêng, rộng hơn: cả phòng thường chung một IP, và từng máy còn bị giới hạn theo thiết bị
  // (ADR-0026). Phiên sai, hết hạn, thiếu ⇒ tính vào ngăn hẹp như người lạ.
  const ip = req.headers.get('cf-connecting-ip') ?? 'khong-ro';
  if (canPhien(p)) {
    await gioiHan(env.RL_IP_PHIEN, ip);
    try {
      await xacThuc(req, env);
    } catch (e) {
      if (e instanceof LoiApi) await gioiHan(env.RL_IP, ip);
      throw e;
    }
  } else await gioiHan(env.RL_IP, ip);

  if (p === '/v1/suc-khoe' && req.method === 'GET') return json({ v: V, ok: true, moi_truong: env.MOI_TRUONG });
  if (req.method === 'POST') {
    if (p === '/v1/thiet-bi/kich-hoat') return kichHoat(req, env);
    if (p === '/v1/phien/thach-thuc') return thachThuc(req, env);
    if (p === '/v1/phien') return moPhien(req, env);
    if (p === '/v1/lenh') return guiLenh(req, env);
  }
  if (req.method === 'GET') {
    if (p === '/v1/thay-doi') return keoThayDoi(req, env, url);
    if (p === '/v1/anh-chup') return anhChup(req, env, url);
    if (p === '/v1/thung-rac') return thungRac(req, env, url);
    if (p === '/v1/lich-su') return lichSu(req, env, url);
    if (p === '/v1/ws') return moWs(req, env, url);
    if (p.startsWith('/v1/tep/')) return taiXuong(req, env, url);
  }
  if (req.method === 'PUT' && p.startsWith('/v1/tep/')) return taiLen(req, env, url);
  // Điểm cuối cần phiên nhưng sai phương thức cũng tới đây: phiên đã kiểm ở trên (không lộ gì cho người chưa đăng nhập).
  return loi('khong_tim_thay');
}

export default {
  async fetch(req, env): Promise<Response> {
    try {
      return await dinhTuyen(req, env);
    } catch (e) {
      if (e instanceof LoiApi) return loi(e.ma, e.chiTiet, e.ma === 'qua_nhieu' ? { 'retry-after': String(e.choGiay ?? 60) } : e.ma === 'tam_ngung' ? { 'retry-after': '30' } : {});
      // Không ghi thông điệp lỗi (có thể chứa dữ liệu), chỉ tên lỗi.
      console.error(JSON.stringify({ su_kien: 'loi_khong_luong', ten: e instanceof Error ? e.name : 'khac' }));
      return loi('loi_may_chu');
    }
  },
} satisfies ExportedHandler<Env>;
