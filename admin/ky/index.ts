// Worker ký Danh bạ (ADR-0019 mục 2.4): giữ khoá ký, KHÔNG route công khai, chỉ Worker quản trị gọi qua service binding.
// KHÔNG tin bên gọi: chỉ nhận MÃ yêu cầu, tự đọc D1 (người yêu cầu/duyệt còn là người phát hành, luật hai người, đóng băng, trần tần suất,
// băm nháp, nội dung bản gốc khi khôi phục), tự kiểm lược đồ + URL + trần 512 KiB, tự cấp số = max(D1, R2) + 1. Lỗi ở bất kỳ bước nào ⇒
// huỷ lượt, không bao giờ lùi số, không bao giờ phát bản chưa kiểm.
import wasm from '../worker/gen/kiem-url.wasm';
import { ghiLo } from '../worker/kiem-toan';
import { taoBoKiemUrl } from '../worker/kiem-url';
import { CHU_KY_BYTE, docSoDaKy, kyBanPhat, LoiDinhDang, nhapKhoaKy, TRAN_JSON_BYTE } from './dinh-dang';
import { bamNoiDung, docNhap, dkDuoiTran, haiBanCuoi, kiemNoiDung, SQL_DONG_BANG, SQL_HAI_NGUOI, SQL_KHOI_PHUC_MOT_MINH, SQL_NGUOI_PHAT_HANH, SQL_NHAP_CHUA_DUYET, VAN_TAY_NHAP, type NoiDung } from './luat';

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

// Sổ D1 được đi trước bản đang phục vụ (lượt bị huỷ vẫn giữ số) nhưng không quá mức này: một dòng `ban_phat` có số rất lớn sẽ đốt hết
// không gian số và khoá mọi app ở bản đó, xoay khoá cũng không cứu được (runbook KHOA-KY-DANH-BA mục 9).
export const SO_NHAY_TOI_DA = 1000;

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

type BanKy = NonNullable<Awaited<ReturnType<typeof docBanDaKy>>>;

// Yêu cầu phải có vết kiểm toán do đúng người ghi, đúng nội dung (ADR-0019 mục 2.4): dòng `yeu_cau_phat` đứng một mình không đủ để ký.
async function coKiemToan(db: D1Database, yc: YeuCau): Promise<boolean> {
  const co = (hanhDong: string, ai: string) =>
    dung(
      db,
      "EXISTS (SELECT 1 FROM kiem_toan WHERE doi_tuong = ?1 AND hanh_dong = ?2 AND ai = ?3 AND json_extract(sau, ?4) = ?5)",
      `yeu_cau:${yc.id}`,
      hanhDong,
      `tk:${ai}`,
      yc.loai === 'phat_hanh' ? '$.bam' : '$.so_goc',
      yc.loai === 'phat_hanh' ? yc.bam : yc.so_goc,
    );
  if (yc.loai === 'phat_hanh') return co('danh_ba.phat_hanh', yc.phat_boi);
  if (yc.duyet_boi === null) return co('danh_ba.khoi_phuc', yc.phat_boi);
  return (await co('danh_ba.khoi_phuc.de_nghi', yc.phat_boi)) && (await co('danh_ba.khoi_phuc.duyet', yc.duyet_boi));
}

// Bản bị rút bằng khôi phục về `soGoc`: đánh dấu hỏng, và người đã sửa chúng lại mang dấu "đã sửa" (nháp vẫn chứa nội dung của họ).
// Ghi đè `sua_luc` để vân tay nháp đổi: lượt phát trước kết thúc trễ không xoá nhầm dấu vừa nạp.
const rutBan = (db: D1Database, soGoc: number | null, soMoi: number, luc: string) => [
  db
    .prepare(
      `INSERT INTO dm_nguoi_sua (tai_khoan_id, sua_luc) SELECT DISTINCT j.value, ?2 FROM ban_phat b, json_each(b.nguoi_sua) j
       WHERE b.so > ?1 AND b.trang_thai = 'da_phat' ON CONFLICT (tai_khoan_id) DO UPDATE SET sua_luc = excluded.sua_luc`,
    )
    .bind(soGoc, luc),
  db.prepare("UPDATE ban_phat SET hong = 1 WHERE so > ?1 AND so < ?2 AND trang_thai = 'da_phat' AND bam <> (SELECT bam FROM ban_phat WHERE so = ?2)").bind(soGoc, soMoi),
];

// Đối soát sổ với bản THẬT SỰ đang phục vụ trên R2 (lượt trước ghi R2 xong nhưng chưa kịp ghi D1) trước khi xét bất kỳ luật nào.
async function doiSoat(db: D1Database, hienCo: BanKy | null): Promise<void> {
  if (!hienCo) return;
  const d = await mot<{ loai: string; bam: string; trang_thai: string; so_goc: number | null; yeu_cau_id: string | null }>(db, 'SELECT loai, bam, trang_thai, so_goc, yeu_cau_id FROM ban_phat WHERE so = ?', hienCo.so);
  if (!d || d.trang_thai === 'da_phat') return;
  if (d.trang_thai === 'huy') {
    // Bản đã huỷ không bao giờ do Worker ký đưa lên: có ai ghi R2 ngoài Worker ký. Không công nhận, ghi sự cố MỘT lần; lượt phát hoặc khôi phục
    // kế tiếp vẫn chạy được và đè bằng số lớn hơn.
    const dt = `ban:${String(hienCo.so)}`;
    if (await mot(db, "SELECT 1 AS c FROM kiem_toan WHERE doi_tuong = ? AND hanh_dong = 'danh_ba.ky.ban_huy_tren_r2'", dt)) return;
    await ghiLo(db, [], { luc: new Date().toISOString(), ai: 'worker-ky', hanh_dong: 'danh_ba.ky.ban_huy_tren_r2', doi_tuong: dt, ly_do: null, truoc: null, sau: null });
    return;
  }
  if ((await bamNoiDung(hienCo.nd as unknown as NoiDung)) !== d.bam) tu(500, 'so-lech-r2');
  const luc = new Date().toISOString();
  const cau = [
    db.prepare("UPDATE ban_phat SET trang_thai = 'da_phat' WHERE so = ?").bind(hienCo.so),
    db.prepare("UPDATE yeu_cau_phat SET trang_thai = 'da_dung', ket_qua = ? WHERE id = ?").bind(String(hienCo.so), d.yeu_cau_id),
  ];
  if (d.loai === 'khoi_phuc') cau.push(...rutBan(db, d.so_goc, hienCo.so, luc));
  await ghiLo(db, cau, { luc, ai: 'worker-ky', hanh_dong: 'danh_ba.ky.doi_soat', doi_tuong: `ban:${String(hienCo.so)}`, ly_do: null, truoc: JSON.stringify({ trang_thai: d.trang_thai }), sau: JSON.stringify({ trang_thai: 'da_phat' }) });
}

// Kiểm lại toàn bộ điều kiện của yêu cầu từ D1 và dựng nội dung sẽ ký.
async function kiemYeuCau(env: EnvKy, yc: YeuCau, congKhai: CryptoKey[], hienCo: BanKy | null): Promise<{ nd: NoiDung; vanTay: string | null }> {
  const db = env.DB;
  if (!(await coKiemToan(db, yc))) tu(403, 'thieu-kiem-toan');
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
    // Sổ phải khớp bản thật trên R2 (D1 khôi phục từ sao lưu cũ ⇒ "liền trước" trong sổ không còn đáng tin).
    const { hienHanh: cuoi } = await haiBanCuoi(db);
    if (cuoi?.so !== hienCo?.so || !(await dung(db, SQL_KHOI_PHUC_MOT_MINH, yc.so_goc, yc.phat_boi))) tu(403, 'can-nguoi-thu-hai');
  }
  const ban = await docBanDaKy(env.KHO, duongLichSu(yc.so_goc ?? 0), congKhai);
  if (!ban || ban.so !== yc.so_goc) return tu(500, 'r2-khong-kiem-duoc');
  const nd = ban.nd as unknown as NoiDung;
  if ((await bamNoiDung(nd)) !== goc.bam) tu(500, 'ban-goc-sai-bam');
  return { nd, vanTay: null };
}

// Điều kiện xét lại NGAY TRONG câu giữ chỗ số (một câu SQL = một ảnh chụp): yêu cầu chưa bị huỷ, tư cách còn nguyên, hai người, đóng băng,
// nháp không đổi. ?1 = mã yêu cầu, ?2 = vân tay nháp (null khi khôi phục).
const DK_GIU_CHO = `y.id = ?1 AND y.trang_thai = 'dang_ky' AND y.phat_boi IN (${SQL_NGUOI_PHAT_HANH})
  AND (y.duyet_boi IS NULL OR y.duyet_boi IN (${SQL_NGUOI_PHAT_HANH}))
  AND NOT ((${SQL_HAI_NGUOI}) AND y.tu_duyet = 1)
  AND (y.loai = 'khoi_phuc' OR (NOT (${SQL_DONG_BANG}) AND (${VAN_TAY_NHAP}) = ?2 AND (NOT (${SQL_HAI_NGUOI}) OR (
    y.phat_boi NOT IN (SELECT tai_khoan_id FROM dm_nguoi_sua)
    AND NOT ((${SQL_NHAP_CHUA_DUYET}) AND y.phat_boi IN (SELECT id FROM tai_khoan WHERE vai_tro = 'chu'))))))`;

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
  let daGhiLichSu = false;
  let khongRo = false;
  try {
    const congKhai = await khoaCongKhai(env);
    const khoa = await nhapKhoaKy(env.KHOA_KY).catch(() => tu(503, 'chua-bat'));
    const hienCo = await docBanDaKy(env.KHO, DUONG_BAN, congKhai);
    await doiSoat(db, hienCo);
    const { nd, vanTay } = await kiemYeuCau(env, yc, congKhai, hienCo);
    const loiNd = kiemNoiDung(nd, kiemUrl);
    if (loiNd.length > 0) tu(422, `noi-dung:${loiNd[0]?.loi ?? ''}`);

    const maxD1 = (await mot<{ m: number | null }>(db, 'SELECT MAX(so) AS m FROM ban_phat'))?.m ?? 0;
    if (maxD1 - (hienCo?.so ?? 0) > SO_NHAY_TOI_DA) tu(409, 'so-nhay-bat-thuong');
    const soMoi = Math.max(maxD1, hienCo?.so ?? 0) + 1;
    const phatLuc = new Date().toISOString();
    // Giữ chỗ số: khoá chính `so` ⇒ hai lượt song song không lấy trùng (lượt thua ném lỗi, bị huỷ).
    const giu = await db
      .prepare(
        `INSERT INTO ban_phat (so, loai, bam, trang_thai, phat_boi, duyet_boi, ly_do, phat_luc, so_goc, tu_duyet, nguoi_sua, yeu_cau_id)
         SELECT ?3, y.loai, y.bam, 'giu_cho', y.phat_boi, IFNULL(y.duyet_boi, CASE WHEN y.tu_duyet = 0 THEN y.phat_boi END), y.ly_do, ?4, y.so_goc, y.tu_duyet,
         CASE WHEN y.loai = 'phat_hanh' THEN (SELECT json_group_array(tai_khoan_id) FROM dm_nguoi_sua) ELSE '[]' END, y.id
         FROM yeu_cau_phat y WHERE ${DK_GIU_CHO} RETURNING so`,
      )
      .bind(yc.id, vanTay, soMoi, phatLuc)
      .first<{ so: number }>()
      .catch(() => tu(409, 'trung-so'));
    if (!giu) return tu(409, 'dieu-kien-da-doi');
    so = soMoi;

    const bin = await kyBanPhat(khoa, { so, phatLuc, nhom: nd.nhom as unknown as Record<string, unknown>[], muc: nd.muc as unknown as Record<string, unknown>[] });
    // Tự kiểm: khoá ký phải khớp một khoá công khai app ghim (cấu hình lệch ⇒ không phát bản app sẽ bỏ).
    if ((await docSoDaKy(bin, congKhai)) !== so) tu(500, 'khoa-khong-khop');
    // Kiểm trước khi ghi bất cứ gì đã ký ra R2 (kho công khai), rồi kiểm lại sau lượt ghi lịch sử: đóng băng bấm trong lúc đang ký huỷ yêu cầu.
    // Khe còn lại tới lúc R2 ghi xong chỉ là một lời gọi (D1 và R2 không chung giao dịch) - runbook đóng băng có bước kiểm bản đang phục vụ.
    const conHieuLuc = () =>
      dung(db, `EXISTS (SELECT 1 FROM yeu_cau_phat WHERE id = ?1 AND trang_thai = 'dang_ky') AND (?2 = 'khoi_phuc' OR NOT (${SQL_DONG_BANG}))`, yc.id, yc.loai);
    if (!(await conHieuLuc())) tu(409, 'dieu-kien-da-doi');
    // Đặt cờ TRƯỚC lượt ghi: đứt kết nối sau khi R2 đã ghi vẫn phải gỡ tệp.
    daGhiLichSu = true;
    const lichSu = await env.KHO.put(duongLichSu(so), bin, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'public, max-age=31536000, immutable' } });
    if (!lichSu) {
      // Tệp của lượt khác: không được gỡ.
      daGhiLichSu = false;
      tu(409, 'lich-su-da-co');
    }
    if (!(await conHieuLuc())) tu(409, 'dieu-kien-da-doi');
    const ban = await env.KHO.put(DUONG_BAN, bin, {
      onlyIf: hienCo ? { etagMatches: hienCo.etag } : { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'public, max-age=60, must-revalidate' },
    }).catch(() => null);
    if (!ban) {
      // Trượt điều kiện HOẶC đứt kết nối sau khi đã ghi: đọc lại để biết sự thật. Không đọc được ⇒ chưa rõ: giữ `giu_cho`, lượt sau đối soát.
      khongRo = true;
      const thuc = await docBanDaKy(env.KHO, DUONG_BAN, congKhai);
      khongRo = false;
      if (thuc?.so !== so || (await bamNoiDung(thuc.nd as unknown as NoiDung)) !== yc.bam) tu(409, 'r2-doi');
    }
    daLenR2 = true;
    await ketThuc(db, yc, so, 'da_phat', vanTay);
    return traJson({ so });
  } catch (e) {
    const ma = e instanceof LoiKy ? e.ma : e instanceof LoiDinhDang ? `dinh-dang:${e.message}` : 'loi-trong';
    const status = e instanceof LoiKy ? e.status : e instanceof LoiDinhDang ? 422 : 500;
    if (khongRo) {
      await ghiLo(db, [], { luc: new Date().toISOString(), ai: 'worker-ky', hanh_dong: 'danh_ba.ky.khong_ro', doi_tuong: `yeu_cau:${yc.id}`, ly_do: null, truoc: null, sau: JSON.stringify({ so }) }).catch(() => undefined);
      return traJson({ loi: 'r2-khong-ro' }, 500);
    }
    // Lượt bị huỷ: gỡ tệp lịch sử vừa ghi để bản đã ký mà không được phát không nằm trên kho công khai (ai ghi được R2 có thể chép đè).
    let conTep = false;
    if (daGhiLichSu && !daLenR2 && so !== null) await env.KHO.delete(duongLichSu(so)).catch(() => (conTep = true));
    // Đã lên R2 thì bản ĐANG phục vụ: ghi đúng trạng thái `da_phat` (nếu được), không ghi `huy`.
    await ketThuc(db, yc, so, daLenR2 ? 'da_phat' : 'huy', null, ma, conTep).catch(() => undefined);
    return daLenR2 ? traJson({ so, canh_bao: ma }) : traJson({ loi: ma }, status);
  }
}

async function ketThuc(db: D1Database, yc: YeuCau, so: number | null, kq: 'da_phat' | 'huy', vanTay: string | null, ma: string | null = null, conTep = false): Promise<void> {
  const luc = new Date().toISOString();
  const cau: D1PreparedStatement[] = [db.prepare('UPDATE yeu_cau_phat SET trang_thai = ?, ket_qua = ? WHERE id = ?').bind(kq === 'da_phat' ? 'da_dung' : 'huy', kq === 'da_phat' ? String(so) : ma, yc.id)];
  if (so !== null) cau.push(db.prepare("UPDATE ban_phat SET trang_thai = ? WHERE so = ? AND trang_thai = 'giu_cho'").bind(kq, so));
  if (kq === 'da_phat' && yc.loai === 'phat_hanh') {
    // Xoá dấu "đã sửa" CHỈ KHI đây vẫn là bản mới nhất (không có lượt khôi phục chen trước lô này) và nháp không đổi kể từ lúc dựng nội dung (vân tay khớp): sửa chen giữa giữ nguyên dấu, người sửa đó không tự phát được.
    cau.push(db.prepare(`DELETE FROM dm_nguoi_sua WHERE (${VAN_TAY_NHAP}) = ?1 AND ?2 = (SELECT MAX(so) FROM ban_phat WHERE trang_thai = 'da_phat')`).bind(vanTay ?? '', so));
    cau.push(db.prepare("UPDATE co_he_thong SET gia_tri = '0', sua_luc = ? WHERE khoa = 'nhap_chua_duyet'").bind(luc));
  }
  if (kq === 'da_phat' && yc.loai === 'khoi_phuc' && so !== null) cau.push(...rutBan(db, yc.so_goc, so, luc));
  await ghiLo(db, cau, {
    luc,
    ai: 'worker-ky',
    hanh_dong: kq === 'da_phat' ? 'danh_ba.ky.da_phat' : 'danh_ba.ky.huy',
    doi_tuong: `yeu_cau:${yc.id}`,
    ly_do: null,
    truoc: null,
    sau: JSON.stringify(kq === 'da_phat' ? { so, loai: yc.loai, so_goc: yc.so_goc } : { so, loi: ma, ...(conTep ? { con_tep_lich_su: true } : {}) }),
  });
}

// Một bản trong lịch sử (đã kiểm chữ ký) để người duyệt khôi phục thấy đúng nội dung mình duyệt.
async function banLichSu(env: EnvKy, so: number): Promise<Response> {
  const ban = await docBanDaKy(env.KHO, duongLichSu(so), await khoaCongKhai(env));
  if (!ban) return traJson({ loi: 'chua-co' }, 404);
  if (ban.so !== so) return tu(500, 'r2-khong-kiem-duoc');
  return traJson({ so: ban.so, nhom: ban.nd.nhom, muc: ban.nd.muc });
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
      // Worker quản trị gọi trước khi xét khôi phục: sổ phải biết đúng bản đang phục vụ, kể cả khi lượt phát trước chết giữa chừng.
      if (req.method === 'POST' && url.pathname === '/doi-soat') {
        const hienCo = await docBanDaKy(env.KHO, DUONG_BAN, await khoaCongKhai(env));
        await doiSoat(env.DB, hienCo);
        return traJson({ so: hienCo?.so ?? null });
      }
      if (req.method === 'GET' && url.pathname === '/hien-hanh') return await hienHanh(env);
      const ls = /^\/ban\/([1-9]\d{0,14})$/.exec(url.pathname);
      if (req.method === 'GET' && ls) return await banLichSu(env, Number(ls[1]));
      return traJson({ loi: 'khong-co' }, 404);
    } catch (e) {
      if (e instanceof LoiKy) return traJson({ loi: e.ma }, e.status);
      return traJson({ loi: 'loi-trong' }, 500);
    }
  },
};

