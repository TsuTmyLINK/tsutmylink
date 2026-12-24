// Đường `/thu/*` - CHỈ ở staging (MOI_TRUONG = "staging" VÀ có secret `KHOA_THU` ≥ 32 ký tự), chỉ dữ liệu giả (đơn vị `thu = 1`, tên bắt đầu
// "THỬ "). TT2 (rà lại T62): GỠ đường gửi lệnh thay thiết bị - lệnh chỉ còn qua `POST /v1/lenh` với phiên thật (khoá thiết bị ký thách thức).
// Còn lại: khởi tạo đơn vị giả, cấp mã kích hoạt cho tài khoản giả (thay trang quản trị khi nghiệm thu tự động), đọc thô nhật ký, sao lưu và
// diễn tập khôi phục. Production: index.ts không bao giờ chuyển tới đây; kiem-cau-hinh.mjs chặn deploy production có biến thử.
import { kiemKhoiTaoThu } from './don-vi';
import type { Env } from './env';
import { LoiApi, V, json } from './phan-hoi';
import { khoiPhucDonVi, lenhQuanTri } from './quan-tri';
import { stubDonVi } from './sao-luu';
import { chiCoKhoa, docJson } from './than';
import { laUuidV7 } from './chuan-hoa';
import { LoiTruong } from './van-ban';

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

async function doTenCua(env: Env, donVi: unknown): Promise<string> {
  if (!laUuidV7(donVi)) throw new LoiApi('du_lieu_sai');
  const r = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ? AND thu = 1').bind(donVi).first<{ do_ten: string }>();
  if (r === null) throw new LoiApi('khong_tim_thay');
  return r.do_ten;
}

export async function xuLyThu(req: Request, env: Env, url: URL): Promise<Response> {
  if (!(await dungKhoa(env, req))) throw new LoiApi('chua_dang_nhap');
  const p = url.pathname;
  const m = /^\/thu\/don-vi\/([0-9a-f-]{36})(\/(thay-doi|nhat-ky|van-ban\/([0-9a-f-]{36})))?$/.exec(p);

  if (req.method === 'POST' && p === '/thu/don-vi') {
    const than = await docJson(req);
    chiCoKhoa(than, ['v', 'don_vi', 'bo_phan', 'tai_khoan']);
    let k;
    try {
      k = kiemKhoiTaoThu(than);
    } catch (e) {
      if (e instanceof LoiTruong) throw new LoiApi('du_lieu_sai', e.truong);
      throw e;
    }
    const luc = Date.now();
    if ((await env.DB.prepare('SELECT 1 AS co FROM don_vi WHERE id = ?').bind(k.don_vi.id).first()) !== null) throw new LoiApi('xung_dot', 'Đơn vị đã có.');
    await env.DB.prepare('INSERT INTO don_vi (id, ten, do_ten, thu, tao_luc) VALUES (?, ?, ?, 1, ?)').bind(k.don_vi.id, k.don_vi.ten, k.don_vi.id, luc).run();
    return json({ v: V, trang_thai: await stubDonVi(env, k.don_vi.id).khoiTao(k, k.don_vi.id, 'he_thong:thu') }, 201);
  }

  // Cấp mã kích hoạt cho tài khoản của đơn vị giả - cùng đường với trang quản trị (lenhQuanTri), người làm là chủ hệ thống "thu".
  if (req.method === 'POST' && p === '/thu/ma-kich-hoat') {
    const than = await docJson(req);
    chiCoKhoa(than, ['v', 'don_vi', 'tai_khoan']);
    await doTenCua(env, than['don_vi']);
    const kq = await lenhQuanTri(env, { loai: 'he_thong', id: 'thu' }, than['don_vi'], { loai: 'cap_ma_kich_hoat', id: than['tai_khoan'] });
    return json({ v: V, ma: kq.ma }, 201);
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

  // Đo hạn CPU của gói với tệp thật cỡ lớn (TT6): thân là nội dung tệp, chạy trọn đường ống trong DO rồi bỏ kết quả, không ghi R2.
  if (req.method === 'POST' && p === '/thu/do-tep') {
    const coTho = req.headers.get('x-co') ?? '';
    const co = Number(coTho);
    let ten: string;
    try {
      ten = decodeURIComponent(req.headers.get('x-ten-tep') ?? '');
    } catch {
      throw new LoiApi('du_lieu_sai');
    }
    if (!/^\d{1,9}$/.test(coTho) || req.body === null) throw new LoiApi('du_lieu_sai');
    const dau = Date.now();
    const kq = await env.XU_LY_TEP.get(env.XU_LY_TEP.idFromName('thu'), { locationHint: 'apac' }).thuDo(ten, co, req.body as ReadableStream<Uint8Array>);
    if (!kq.ok) throw new LoiApi(kq.ma, kq.chi_tiet);
    return json({ v: V, ten: kq.ten, mime: kq.mime, co: kq.co, sha256: kq.sha256, ban_ma: kq.ban_ma, ms: Date.now() - dau });
  }

  // Diễn tập khôi phục: thân = bản sao lưu ĐÃ GIẢI MÃ age, còn nén gzip (giải mã ở máy người vận hành, khoá riêng không lên máy chủ), nạp theo
  // luồng vào một DO MỚI. `chuyen=1` ⇒ đổi định tuyến của đơn vị sang DO mới (DO cũ giữ nguyên để đối chiếu). Không bao giờ ghi đè DO đang có dữ liệu.
  if (req.method === 'POST' && p === '/thu/khoi-phuc') {
    if (req.headers.get('content-type') !== 'application/gzip' || req.body === null) throw new LoiApi('du_lieu_sai');
    const ts = url.searchParams;
    const donVi = ts.get('don_vi') ?? '';
    await doTenCua(env, donVi);
    return json({ v: V, ...(await khoiPhucDonVi(env, donVi, ts.get('bam'), req.body as ReadableStream<Uint8Array>, ts.get('chuyen') === '1')) });
  }

  throw new LoiApi('khong_tim_thay');
}
