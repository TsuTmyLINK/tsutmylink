// Worker ký Danh bạ (ADR-0019 mục 2.4): giữ khoá ký, KHÔNG route công khai, chỉ Worker quản trị gọi qua service binding.
// KHÔNG tin bên gọi: chỉ nhận MÃ yêu cầu, tự đọc D1 (người yêu cầu/duyệt còn là người phát hành, luật hai người, đóng băng, trần tần suất,
// băm nháp, nội dung bản gốc khi khôi phục), tự kiểm lược đồ + URL + trần 512 KiB, tự cấp số = max(D1, R2) + 1. Lỗi ở bất kỳ bước nào ⇒
// huỷ lượt, không bao giờ lùi số, không bao giờ phát bản chưa kiểm.
import wasm from '../worker/gen/kiem-url.wasm';
import { ghiLo } from '../worker/kiem-toan';
import { taoBoKiemUrl } from '../worker/kiem-url';
import { CHU_KY_BYTE, docSoDaKy, kyBanPhat, LoiDinhDang, nhapKhoaKy, TRAN_JSON_BYTE } from './dinh-dang';
import { bamNoiDung, docNhap, dkDuoiTran, haiBanCuoi, kiemNoiDung, SQL_DONG_BANG, SQL_HAI_NGUOI, SQL_NGUOI_PHAT_HANH, SQL_NHAP_CHUA_DUYET, VAN_TAY_NHAP, type NoiDung } from './luat';

export interface EnvKy {
  DB: D1Database;
  KHO: R2Bucket;
  // Secret `KHOA_KY`: PKCS8 Ed25519, base64. Nạp qua stdin `wrangler secret put`, không bao giờ in ra.
  KHOA_KY?: string;
  // Khoá công khai (đang dùng + dự phòng), Ed25519 thô 32 byte base64url, phân tách dấu phẩy. Công khai, khai ở `vars`.
  KHOA_CONG_KHAI?: string;
}

export const DUONG_BAN = 'v1/danhba.bin';
export const duongLichSu = (so: number) => `v1/lich-su/${String(so)}.bin`;
// Worker quản trị phải chuyển yêu cầu cho Worker ký trong 5 phút kể từ lúc ghi `san_sang`.
export const HAN_YEU_CAU_MS = 5 * 60 * 1000;

const kiemUrl = taoBoKiemUrl(wasm);

class LoiKy extends Error {
  constructor(
    readonly status: number,
    readonly ma: string,
  ) {
    super(ma);
  }
}
const tu = (status: number, ma: string): never => {
  throw new LoiKy(status, ma);
};

const traJson = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function b64urlGiai(s: string): Uint8Array<ArrayBuffer> {
  const chuan = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(chuan + '='.repeat((4 - (chuan.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

async function khoaCongKhai(env: EnvKy): Promise<CryptoKey[]> {
  const ds = (env.KHOA_CONG_KHAI ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (ds.length === 0 || ds.length > 2) return tu(503, 'chua-bat');
  try {
    return await Promise.all(
      ds.map((k) => {
        const raw = b64urlGiai(k);
        if (raw.length !== 32) throw new Error('do-dai');
        return crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
      }),
    );
  } catch {
    return tu(503, 'chua-bat');
  }
}

// Đọc tệp ký từ R2, kiểm chữ ký TRƯỚC khi phân tích; trả số + nội dung. Không có tệp ⇒ null. Có tệp mà không kiểm được ⇒ ném (đóng khi lỗi).
async function docBanDaKy(kho: R2Bucket, khoa: string, congKhai: CryptoKey[]): Promise<{ so: number; nd: { nhom: unknown; muc: unknown }; etag: string } | null> {
  const o = await kho.get(khoa);
  if (!o) return null;
  if (o.size > CHU_KY_BYTE + TRAN_JSON_BYTE) return tu(500, 'r2-khong-kiem-duoc');
  const bin = new Uint8Array(await o.arrayBuffer());
  const so = await docSoDaKy(bin, congKhai);
  if (so === null) return tu(500, 'r2-khong-kiem-duoc');
  const j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bin.subarray(CHU_KY_BYTE))) as { nhom: unknown; muc: unknown };
  return { so, nd: { nhom: j.nhom, muc: j.muc }, etag: o.etag };
}

interface YeuCau {
  id: string;
  loai: 'phat_hanh' | 'khoi_phuc';
  bam: string;
  so_goc: number | null;
  phat_boi: string;
  duyet_boi: string | null;
  tu_duyet: number;
  ly_do: string;
}

async function mot<T>(db: D1Database, sql: string, ...ts: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...ts).first<T>();
}
const dung = async (db: D1Database, sql: string, ...ts: unknown[]) => (await mot<{ v: number }>(db, `SELECT (${sql}) AS v`, ...ts))?.v === 1;

// Kiểm lại toàn bộ điều kiện của yêu cầu từ D1 và dựng nội dung sẽ ký.
async function kiemYeuCau(env: EnvKy, yc: YeuCau, congKhai: CryptoKey[]): Promise<{ nd: NoiDung; vanTay: string | null }> {
  const db = env.DB;
  const laNguoiPhatHanh = (id: string) => dung(db, `? IN (${SQL_NGUOI_PHAT_HANH})`, id);
  if (!(await laNguoiPhatHanh(yc.phat_boi))) tu(403, 'nguoi-phat-het-hieu-luc');
  if (yc.duyet_boi !== null && (yc.duyet_boi === yc.phat_boi || !(await laNguoiPhatHanh(yc.duyet_boi)))) tu(403, 'nguoi-duyet-het-hieu-luc');
  const hai = await dung(db, SQL_HAI_NGUOI);
  // Yêu cầu ghi lúc chưa có luật hai người (tự duyệt) mà nay đã có ⇒ không ký.
  if (hai && yc.tu_duyet === 1) tu(409, 'hai-nguoi-da-bat');
  const tran = dkDuoiTran(yc.loai, Date.now(), true);
  if (!(await dung(db, tran.sql, ...tran.ts))) tu(429, 'qua-tran');

  if (yc.loai === 'phat_hanh') {
    if (await dung(db, SQL_DONG_BANG)) tu(409, 'dong-bang');
    if (hai) {
      if (await mot(db, 'SELECT 1 AS c FROM dm_nguoi_sua WHERE tai_khoan_id = ?', yc.phat_boi)) tu(403, 'tu-sua-tu-phat');
      if ((await dung(db, SQL_NHAP_CHUA_DUYET)) && (await mot(db, "SELECT 1 AS c FROM tai_khoan WHERE id = ? AND vai_tro = 'chu'", yc.phat_boi))) tu(403, 'nhap-can-nguoi-khac');
    }
    const { nd, vanTay } = await docNhap(db);
    if ((await bamNoiDung(nd)) !== yc.bam) tu(409, 'nhap-da-doi');
    return { nd, vanTay };
  }

  // Khôi phục: nội dung lấy từ tệp lịch sử ĐÃ KÝ trên R2, đối chiếu băm trong sổ; bộ kiểm URL HIỆN HÀNH chạy lại (tên miền có thể đã đổi chủ).
  const goc = await mot<{ bam: string }>(db, "SELECT bam FROM ban_phat WHERE so = ? AND trang_thai = 'da_phat'", yc.so_goc);
  if (!goc || goc.bam !== yc.bam) return tu(404, 'ban-goc-khong-co');
  if (hai && yc.duyet_boi === null) {
    // Một mình chỉ khi về ĐÚNG bản liền trước và bản đó do người khác duyệt (ADR-0019 mục 2.3).
    const { lienTruoc } = await haiBanCuoi(db);
    if (!lienTruoc || lienTruoc.so !== yc.so_goc || lienTruoc.tu_duyet === 1 || lienTruoc.duyet_boi === null || lienTruoc.duyet_boi === yc.phat_boi) tu(403, 'can-nguoi-thu-hai');
  }
  const ban = await docBanDaKy(env.KHO, duongLichSu(yc.so_goc ?? 0), congKhai);
  if (!ban || ban.so !== yc.so_goc) return tu(500, 'r2-khong-kiem-duoc');
  const nd = ban.nd as unknown as NoiDung;
  if ((await bamNoiDung(nd)) !== goc.bam) tu(500, 'ban-goc-sai-bam');
  return { nd, vanTay: null };
}

async function phat(env: EnvKy, yeuCauId: unknown): Promise<Response> {
  if (typeof yeuCauId !== 'string' || !/^[A-Za-z0-9_-]{16}$/.test(yeuCauId)) return traJson({ loi: 'yeu-cau' }, 400);
  if (!env.KHOA_KY) return traJson({ loi: 'chua-bat' }, 503);
  const db = env.DB;
  const bay = Date.now();
  // Nhận yêu cầu MỘT lần: chuyển `san_sang` → `dang_ky` bằng một câu có điều kiện (hai lời gọi song song ⇒ chỉ một bên nhận được).
  const yc = await db
    .prepare("UPDATE yeu_cau_phat SET trang_thai = 'dang_ky' WHERE id = ? AND trang_thai = 'san_sang' AND san_luc > ? RETURNING id, loai, bam, so_goc, phat_boi, duyet_boi, tu_duyet, ly_do")
    .bind(yeuCauId, new Date(bay - HAN_YEU_CAU_MS).toISOString())
    .first<YeuCau>();
  if (!yc) return traJson({ loi: 'yeu-cau-khong-hop-le' }, 409);

  let so: number | null = null;
  let daLenR2 = false;
  try {
    const congKhai = await khoaCongKhai(env);
    const khoa = await nhapKhoaKy(env.KHOA_KY).catch(() => tu(503, 'chua-bat'));
    const { nd, vanTay } = await kiemYeuCau(env, yc, congKhai);
    const loiNd = kiemNoiDung(nd, kiemUrl);
    if (loiNd.length > 0) tu(422, `noi-dung:${loiNd[0]?.loi ?? ''}`);

    const hienCo = await docBanDaKy(env.KHO, DUONG_BAN, congKhai);
    const maxD1 = (await mot<{ m: number | null }>(db, 'SELECT MAX(so) AS m FROM ban_phat'))?.m ?? 0;
    so = Math.max(maxD1, hienCo?.so ?? 0) + 1;
    const phatLuc = new Date().toISOString();
    // Giữ chỗ số: khoá chính `so` ⇒ hai lượt song song không lấy trùng (lượt thua ném lỗi, bị huỷ).
    await db
      .prepare("INSERT INTO ban_phat (so, loai, bam, trang_thai, phat_boi, duyet_boi, ly_do, phat_luc, so_goc, tu_duyet, yeu_cau_id) VALUES (?, ?, ?, 'giu_cho', ?, ?, ?, ?, ?, ?, ?)")
      .bind(so, yc.loai, await bamNoiDung(nd), yc.phat_boi, yc.duyet_boi ?? (yc.tu_duyet === 1 ? null : yc.phat_boi), yc.ly_do, phatLuc, yc.so_goc, yc.tu_duyet, yc.id)
      .run()
      .catch(() => tu(409, 'trung-so'));

    const bin = await kyBanPhat(khoa, { so, phatLuc, nhom: nd.nhom as unknown as Record<string, unknown>[], muc: nd.muc as unknown as Record<string, unknown>[] });
    // Tự kiểm: khoá ký phải khớp một khoá công khai app ghim (cấu hình lệch ⇒ không phát bản app sẽ bỏ).
    if ((await docSoDaKy(bin, congKhai)) !== so) tu(500, 'khoa-khong-khop');
    const lichSu = await env.KHO.put(duongLichSu(so), bin, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'public, max-age=31536000, immutable' } });
    if (!lichSu) tu(409, 'lich-su-da-co');
    const ban = await env.KHO.put(DUONG_BAN, bin, {
      onlyIf: hienCo ? { etagMatches: hienCo.etag } : { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'public, max-age=60, must-revalidate' },
    });
    if (!ban) tu(409, 'r2-doi');
    daLenR2 = true;
    await ketThuc(db, yc, so, 'da_phat', vanTay);
    return traJson({ so });
  } catch (e) {
    const ma = e instanceof LoiKy ? e.ma : e instanceof LoiDinhDang ? `dinh-dang:${e.message}` : 'loi-trong';
    const status = e instanceof LoiKy ? e.status : e instanceof LoiDinhDang ? 422 : 500;
    // Đã lên R2 thì bản ĐANG phục vụ: ghi đúng trạng thái `da_phat` (nếu được), không ghi `huy`.
    await ketThuc(db, yc, so, daLenR2 ? 'da_phat' : 'huy', null, ma).catch(() => undefined);
    return daLenR2 ? traJson({ so, canh_bao: ma }) : traJson({ loi: ma }, status);
  }
}

async function ketThuc(db: D1Database, yc: YeuCau, so: number | null, kq: 'da_phat' | 'huy', vanTay: string | null, ma: string | null = null): Promise<void> {
  const luc = new Date().toISOString();
  const cau: D1PreparedStatement[] = [db.prepare('UPDATE yeu_cau_phat SET trang_thai = ?, ket_qua = ? WHERE id = ?').bind(kq === 'da_phat' ? 'da_dung' : 'huy', kq === 'da_phat' ? String(so) : ma, yc.id)];
  if (so !== null) cau.push(db.prepare("UPDATE ban_phat SET trang_thai = ? WHERE so = ? AND trang_thai = 'giu_cho'").bind(kq, so));
  if (kq === 'da_phat' && yc.loai === 'phat_hanh') {
    // Xoá dấu "đã sửa" CHỈ KHI nháp không đổi kể từ lúc dựng nội dung (vân tay khớp): sửa chen giữa giữ nguyên dấu, người sửa đó không tự phát được.
    cau.push(db.prepare(`DELETE FROM dm_nguoi_sua WHERE (${VAN_TAY_NHAP}) = ?`).bind(vanTay ?? ''));
    cau.push(db.prepare("UPDATE co_he_thong SET gia_tri = '0', sua_luc = ? WHERE khoa = 'nhap_chua_duyet'").bind(luc));
  }
  await ghiLo(db, cau, {
    luc,
    ai: 'worker-ky',
    hanh_dong: kq === 'da_phat' ? 'danh_ba.ky.da_phat' : 'danh_ba.ky.huy',
    doi_tuong: `yeu_cau:${yc.id}`,
    ly_do: null,
    truoc: null,
    sau: JSON.stringify(kq === 'da_phat' ? { so, loai: yc.loai, so_goc: yc.so_goc } : { so, loi: ma }),
  });
}

// Nội dung bản đang phục vụ (đã kiểm chữ ký) cho bảng khác biệt của trang quản trị. Dữ liệu này vốn công khai.
async function hienHanh(env: EnvKy): Promise<Response> {
  const ban = await docBanDaKy(env.KHO, DUONG_BAN, await khoaCongKhai(env));
  return ban ? traJson({ so: ban.so, nhom: ban.nd.nhom, muc: ban.nd.muc }) : traJson({ loi: 'chua-co' }, 404);
}

export default {
  async fetch(req: Request, env: EnvKy): Promise<Response> {
    const url = new URL(req.url);
    // Binding D1/R2 khai ở PR3c cùng hạ tầng; thiếu ⇒ đóng khi lỗi.
    if (!(env as Partial<EnvKy>).DB || !(env as Partial<EnvKy>).KHO) return traJson({ loi: 'chua-bat' }, 503);
    try {
      if (req.method === 'POST' && url.pathname === '/phat') {
        const than = (await req.json().catch(() => null)) as { yeu_cau_id?: unknown } | null;
        return await phat(env, than?.yeu_cau_id);
      }
      if (req.method === 'GET' && url.pathname === '/hien-hanh') return await hienHanh(env);
      return traJson({ loi: 'khong-co' }, 404);
    } catch (e) {
      if (e instanceof LoiKy) return traJson({ loi: e.ma }, e.status);
      return traJson({ loi: 'loi-trong' }, 500);
    }
  },
};

