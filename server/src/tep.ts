// Tải lên / tải xuống tệp đính kèm (dong-bo.md mục 6). Worker chỉ điều phối: `DonVi` quyết quyền + trần + kiểm toán, `XuLyTep` làm việc nặng.
import { laUuidV7 } from './chuan-hoa';
import type { Env } from './env';
import { TRAN_TEP } from './kiem-tep';
import { LoiApi, TIEU_DE_AN_TOAN, V, json } from './phan-hoi';
import { demCuaSo, xacThuc } from './phien';
import { stubDonVi } from './sao-luu';
import { stubXuLyTep } from './xu-ly-tep';

const TAI_LEN = { tran: 60, cuaSo: 3600 * 1000 };

function maTep(url: URL): string {
  const id = url.pathname.slice('/v1/tep/'.length);
  if (!laUuidV7(id) || url.search !== '') throw new LoiApi('khong_tim_thay');
  return id;
}

async function gioiHan(rl: RateLimit, khoa: string): Promise<void> {
  if (!(await rl.limit({ key: khoa })).success) throw new LoiApi('qua_nhieu');
}

// PUT /v1/tep/{id}: giữ chỗ (quyền, trần) ⇒ xử lý + ghi R2 ⇒ chốt bản ghi (kiểm LẠI quyền). Bước nào hỏng thì xoá đối tượng R2 và bỏ chỗ; Worker
// chết giữa chừng thì bảo trì hằng ngày của `DonVi` dọn.
export async function taiLen(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  const id = maTep(url);
  const vanBan = req.headers.get('x-van-ban');
  const sha256 = req.headers.get('x-sha256') ?? '';
  const coTho = req.headers.get('content-length') ?? '';
  let ten: string;
  try {
    ten = decodeURIComponent(req.headers.get('x-ten-tep') ?? '');
  } catch {
    throw new LoiApi('du_lieu_sai');
  }
  if (!laUuidV7(vanBan) || !/^[0-9a-f]{64}$/.test(sha256) || !/^[1-9]\d{0,11}$/.test(coTho) || ten === '' || req.body === null) throw new LoiApi('du_lieu_sai');
  const co = Number(coTho);
  if (co > TRAN_TEP) throw new LoiApi('qua_lon', 'Tệp lớn hơn mức cho phép.');
  await gioiHan(env.RL_TAI_KHOAN, dt.tai_khoan);
  await gioiHan(env.RL_DON_VI, dt.don_vi);
  await demCuaSo(env.DB, `tai-len\n${dt.tai_khoan}`, TAI_LEN);

  const donVi = stubDonVi(env, dt.do_ten);
  const cho = await donVi.giuChoTep(dt.thiet_bi, { id, van_ban: vanBan, ten, co, sha256 });
  if (!cho.ok) throw new LoiApi(cho.ma, cho.chi_tiet);
  if (cho.trung) return json({ v: V, ket_qua: 'trung', ban_ghi: cho.ban_ghi });

  let daChot = false;
  let ma: string = 'loi_may_chu';
  try {
    const kq = await stubXuLyTep(env, cho.don_vi).luuTep(
      { tai_khoan: dt.tai_khoan, thiet_bi: dt.thiet_bi, don_vi: cho.don_vi, id, ten, co, sha256, boc: cho.boc, khoa_r2: cho.khoa_r2 },
      req.body as ReadableStream<Uint8Array>,
    );
    if (!kq.ok) {
      ma = kq.ma;
      throw new LoiApi(kq.ma, kq.chi_tiet);
    }
    const chot = await donVi.chotTep(dt.thiet_bi, cho.khoa_r2, { ten: kq.ten, mime: kq.mime });
    if (!chot.ok) {
      ma = chot.ma;
      throw new LoiApi(chot.ma, chot.chi_tiet);
    }
    daChot = true;
    return json({ v: V, ket_qua: 'ap', ban_ghi: chot.ban_ghi }, 201);
  } finally {
    if (!daChot) await donVi.huyChoTep(dt.thiet_bi, cho.khoa_r2, ma).catch(() => undefined);
  }
}

// GET /v1/tep/{id}: quyền xem văn bản kiểm mỗi lần, ghi kiểm toán, giải mã theo luồng. App kiểm `X-Sha256` trước khi lưu.
export async function taiXuong(req: Request, env: Env, url: URL): Promise<Response> {
  const dt = await xacThuc(req, env);
  const id = maTep(url);
  await gioiHan(env.RL_LENH, dt.thiet_bi);
  await gioiHan(env.RL_TAI_KHOAN, dt.tai_khoan);
  const t = await stubDonVi(env, dt.do_ten).moTep(dt.thiet_bi, id);
  if (!t.ok) throw new LoiApi(t.ma);
  const luong = await stubXuLyTep(env, t.don_vi).docTep({ tai_khoan: dt.tai_khoan, don_vi: t.don_vi, id, sha256: t.sha256, co: t.co, boc: t.boc, khoa_r2: t.khoa_r2 });
  if (typeof luong === 'string') {
    if (luong === 'khong_tim_thay') console.error(JSON.stringify({ su_kien: 'tep_mat_o_r2', don_vi: t.don_vi, tep: id }));
    throw new LoiApi(luong);
  }
  return new Response(luong.pipeThrough(new FixedLengthStream(t.co)), {
    // Luôn là dữ liệu nhị phân tải về: không trình duyệt nào được dựng nội dung tệp ở nguồn gốc của API.
    headers: { ...TIEU_DE_AN_TOAN, 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'x-sha256': t.sha256 },
  });
}
