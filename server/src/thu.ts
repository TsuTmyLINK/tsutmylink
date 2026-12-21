// Đường `/thu/*` - CHỈ ở staging (MOI_TRUONG = "staging" VÀ có secret `KHOA_THU` ≥ 32 ký tự), chỉ dữ liệu giả. Dùng để nghiệm thu TT1 trước khi
// có kích hoạt thiết bị + phiên (TT2): khởi tạo đơn vị giả, gửi lệnh thay một thiết bị giả, đọc thô nhật ký, sao lưu và diễn tập khôi phục.
// Production: index.ts không bao giờ chuyển tới đây; kiem-cau-hinh.mjs chặn deploy production có biến thử. THREAT_MODEL T62.
import { kiemKhoiTaoThu } from './don-vi';
import type { Env } from './env';
import { kiemLo } from './lenh';
import { LoiApi, V, json } from './phan-hoi';
import { stubDonVi } from './sao-luu';
import { chiCoKhoa, docJson, laDoiTuong } from './than';
import { laUuidV7 } from './chuan-hoa';
import { LoiTruong } from './van-ban';

const TRAN_KHOI_PHUC = 16 * 1024 * 1024;

export function moThu(env: Env): boolean {
  return env.MOI_TRUONG === 'staging' && typeof env.KHOA_THU === 'string' && env.KHOA_THU.length >= 32;
}

async function dungKhoa(env: Env, req: Request): Promise<boolean> {
  const h = req.headers.get('authorization') ?? '';
  if (!h.startsWith('Bearer ') || env.KHOA_THU === undefined) return false;
  const [a, b] = await Promise.all(
    [h.slice(7), env.KHOA_THU].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))),
  );
  return a !== undefined && b !== undefined && crypto.subtle.timingSafeEqual(a, b);
}

async function doTenCua(env: Env, donVi: string): Promise<string> {
  const r = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ? AND thu = 1').bind(donVi).first<{ do_ten: string }>();
  if (r === null) throw new LoiApi('khong_tim_thay');
  return r.do_ten;
}

async function gioiHan(rl: RateLimit, khoa: string): Promise<void> {
  if (!(await rl.limit({ key: khoa })).success) throw new LoiApi('qua_nhieu');
}

export async function xuLyThu(req: Request, env: Env, url: URL): Promise<Response> {
  if (!(await dungKhoa(env, req))) throw new LoiApi('chua_dang_nhap');
  const p = url.pathname;
  const m = /^\/thu\/don-vi\/([0-9a-f-]{36})(\/(thay-doi|nhat-ky|van-ban\/([0-9a-f-]{36})))?$/.exec(p);

  if (req.method === 'POST' && p === '/thu/don-vi') {
    const than = await docJson(req);
    chiCoKhoa(than, ['v', 'don_vi', 'bo_phan', 'tai_khoan', 'thiet_bi']);
    let k;
    try {
      k = kiemKhoiTaoThu(than);
    } catch (e) {
      if (e instanceof LoiTruong) throw new LoiApi('du_lieu_sai', e.truong);
      throw e;
    }
    const luc = Date.now();
    if ((await env.DB.prepare('SELECT 1 AS co FROM don_vi WHERE id = ?').bind(k.don_vi.id).first()) !== null) throw new LoiApi('xung_dot', 'Đơn vị đã có.');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO don_vi (id, ten, do_ten, thu, tao_luc) VALUES (?, ?, ?, 1, ?)').bind(k.don_vi.id, k.don_vi.ten, k.don_vi.id, luc),
      ...k.thiet_bi.map((d) => env.DB.prepare('INSERT INTO thiet_bi (id, don_vi, tai_khoan, tao_luc) VALUES (?, ?, ?, ?)').bind(d.id, k.don_vi.id, d.tai_khoan, luc)),
    ]);
    return json({ v: V, trang_thai: await stubDonVi(env, k.don_vi.id).khoiTaoThu(k, k.don_vi.id) }, 201);
  }

  if (req.method === 'POST' && p === '/thu/lenh') {
    const than = await docJson(req);
    const lo = kiemLo(than, ['thiet_bi']);
    const tb = than['thiet_bi'];
    if (!laUuidV7(tb)) throw new LoiApi('du_lieu_sai');
    const r = await env.DB.prepare(
      'SELECT t.don_vi, t.tai_khoan, t.thu_hoi, d.do_ten FROM thiet_bi t JOIN don_vi d ON d.id = t.don_vi WHERE t.id = ? AND d.thu = 1',
    )
      .bind(tb)
      .first<{ don_vi: string; tai_khoan: string; thu_hoi: number; do_ten: string }>();
    if (r === null || r.thu_hoi !== 0) throw new LoiApi('thu_hoi');
    await gioiHan(env.RL_LENH, tb);
    await gioiHan(env.RL_TAI_KHOAN, r.tai_khoan);
    await gioiHan(env.RL_DON_VI, r.don_vi);
    const kq = await stubDonVi(env, r.do_ten).apLenh(tb, lo);
    if ('ket_qua' in kq) return json({ v: V, ket_qua: kq.ket_qua });
    throw new LoiApi('thu_hoi');
  }

  if (req.method === 'GET' && m !== null) {
    const stub = stubDonVi(env, await doTenCua(env, m[1] ?? ''));
    if (m[2] === undefined) return json({ v: V, trang_thai: await stub.trangThai() });
    if (m[4] !== undefined) {
      const [vb] = await stub.docVanBanTho(m[4]);
      if (vb === undefined) throw new LoiApi('khong_tim_thay');
      return json({ v: V, van_ban: vb });
    }
    const tu = Number(url.searchParams.get('tu') ?? '0');
    const gh = Number(url.searchParams.get('gioi_han') ?? '500');
    if (!Number.isSafeInteger(tu) || tu < 0 || !Number.isSafeInteger(gh)) throw new LoiApi('du_lieu_sai');
    return json({ v: V, dong: await stub.docTho(m[3] === 'thay-doi' ? 'thay_doi' : 'nhat_ky', tu, gh) });
  }

  if (req.method === 'POST' && p === '/thu/sao-luu') {
    const than = await docJson(req);
    chiCoKhoa(than, ['v', 'don_vi']);
    if (!laUuidV7(than['don_vi'])) throw new LoiApi('du_lieu_sai');
    return json({ v: V, ket_qua: [await stubDonVi(env, await doTenCua(env, than['don_vi'])).saoLuu(Date.now())] });
  }

  // Diễn tập khôi phục: nạp bản sao lưu ĐÃ GIẢI MÃ (giải mã ở máy người vận hành, khoá riêng không lên máy chủ) vào một DO MỚI. `chuyen: true`
  // ⇒ đổi định tuyến của đơn vị sang DO mới (DO cũ giữ nguyên để đối chiếu). Không bao giờ ghi đè DO đang có dữ liệu.
  if (req.method === 'POST' && p === '/thu/khoi-phuc') {
    const than = await docJson(req, TRAN_KHOI_PHUC);
    chiCoKhoa(than, ['v', 'don_vi', 'ban_sao_luu'], ['chuyen']);
    const dv = than['don_vi'];
    const ban = than['ban_sao_luu'];
    if (!laUuidV7(dv) || !laDoiTuong(ban) || ban['don_vi'] !== dv) throw new LoiApi('du_lieu_sai', 'Bản sao lưu không thuộc đơn vị này.');
    await doTenCua(env, dv);
    // Nguồn gốc (T63): băm của bản nạp phải khớp một lượt sao lưu ĐẠT của chính đơn vị này do máy chủ ghi. Băm tự tính lại trên bản rõ đã
    // sửa sẽ không khớp lượt nào ⇒ từ chối trước khi chạm DO.
    const nguon = await env.DB.prepare("SELECT 1 AS co FROM sao_luu WHERE don_vi = ? AND bam = ? AND ket_qua = 'dat'").bind(dv, ban['bam']).first();
    if (nguon === null) throw new LoiApi('du_lieu_sai', 'Bản sao lưu không khớp lượt sao lưu nào của máy chủ.');
    const doMoi = `${dv}~kp-${String(Date.now())}`;
    let trangThai;
    try {
      trangThai = await stubDonVi(env, doMoi).nhapSaoLuu(ban, doMoi);
    } catch (e) {
      // Chỉ lỗi có chủ đích (tiền tố NAP:) mới thành 400 kèm lý do; lỗi khác (hạ tầng, SQLite) ⇒ 500 không chi tiết.
      const m = e instanceof Error ? /NAP: (.*)$/s.exec(e.message) : null;
      if (m === null) throw e;
      throw new LoiApi('du_lieu_sai', (m[1] ?? '').slice(0, 200));
    }
    if (than['chuyen'] === true) await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ?').bind(doMoi, dv).run();
    return json({ v: V, do_ten: doMoi, da_chuyen: than['chuyen'] === true, trang_thai: trangThai });
  }

  throw new LoiApi('khong_tim_thay');
}
