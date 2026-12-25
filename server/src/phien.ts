// Kích hoạt thiết bị, thách thức, phiên, xác thực Bearer (dong-bo.md mục 2). D1 giữ định tuyến + băm thách thức/phiên; Durable Object của đơn
// vị giữ khoá công khai, trạng thái thiết bị/tài khoản và là nơi QUYẾT (thu hồi, khoá luôn được DO kiểm lại ở mọi lệnh).
import { chuoi, laUuidV7, sha256Hex } from './chuan-hoa';
import type { Env } from './env';
import { HAN_PHIEN_MS, HAN_THACH_THUC_MS, bamMa, bamPhien, chuanHoaMa, chuoiKyPhien, ngauNhien, uuidV7 } from './khoa-thiet-bi';
import { LoiApi, V, json } from './phan-hoi';
import { stubDonVi } from './sao-luu';
import { chiCoKhoa, docJson } from './than';

// Giới hạn cửa sổ dài (dong-bo.md mục 8) đếm ở D1: binding Rate Limiting chỉ có cửa sổ 10/60 giây.
const KICH_HOAT_IP = { tran: 10, cuaSo: 15 * 60 * 1000 };
const PHIEN_THIET_BI = { tran: 30, cuaSo: 10 * 60 * 1000 };

export async function demCuaSo(db: D1Database, khoa: string, gh: { tran: number; cuaSo: number }, luc = Date.now()): Promise<void> {
  // `cua_so` = mốc bắt đầu cửa sổ (mili-giây) ⇒ dọn chung được cho mọi cỡ cửa sổ.
  const cuaSo = Math.floor(luc / gh.cuaSo) * gh.cuaSo;
  // Quá trần thì KHÔNG ghi nữa (không dòng trả về ⇒ null): người lạ gọi liên tục không được đốt hạn mức ghi D1 trong ngày của cả tài khoản.
  const r = await db
    .prepare('INSERT INTO dem_tan_suat (khoa, cua_so, dem) VALUES (?, ?, 1) ON CONFLICT (khoa, cua_so) DO UPDATE SET dem = dem + 1 WHERE dem <= ? RETURNING dem')
    .bind(khoa, cuaSo, gh.tran)
    .first<{ dem: number }>();
  // Dọn cửa sổ đã qua (thưa thớt, không cần mỗi yêu cầu).
  if (Math.random() < 0.02) await db.prepare('DELETE FROM dem_tan_suat WHERE cua_so < ?').bind(luc - 3600 * 1000).run();
  if (r === null || r.dem > gh.tran) throw new LoiApi('qua_nhieu');
}

// Một thuê bao IPv6 có cả dải /64: đếm theo dải, không thì đổi địa chỉ là né được trần. IPv4 giữ nguyên.
export function mangIp(ip: string): string {
  if (!ip.includes(':')) return ip;
  // IPv4 ánh xạ (`::ffff:192.0.2.7`) là một máy IPv4, không phải một dải IPv6.
  const v4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)?.[1];
  if (v4 !== undefined) return v4;
  const [dau = '', cuoi] = ip.toLowerCase().split('::');
  const a = dau === '' ? [] : dau.split(':');
  const b = cuoi === undefined || cuoi === '' ? [] : cuoi.split(':');
  const du = cuoi === undefined ? a : [...a, ...Array.from({ length: Math.max(0, 8 - a.length - b.length) }, () => '0'), ...b];
  return `${du.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

interface ThietBiD1 {
  don_vi: string;
  tai_khoan: string;
  thu_hoi: number;
  do_ten: string;
}

async function thietBiD1(env: Env, id: string): Promise<ThietBiD1 | null> {
  return env.DB.prepare('SELECT t.don_vi, t.tai_khoan, t.thu_hoi, d.do_ten FROM thiet_bi t JOIN don_vi d ON d.id = t.don_vi WHERE t.id = ?').bind(id).first<ThietBiD1>();
}

// POST /v1/thiet-bi/kich-hoat {v, ma, khoa_cong_khai, ten_thiet_bi, nen_tang, khoa_phan_cung?}
export async function kichHoat(req: Request, env: Env): Promise<Response> {
  const than = await docJson(req);
  chiCoKhoa(than, ['v', 'ma', 'khoa_cong_khai', 'ten_thiet_bi', 'nen_tang'], ['khoa_phan_cung']);
  const ten = chuoi(than['ten_thiet_bi'], 100);
  const nenTang = than['nen_tang'];
  const khoa = than['khoa_cong_khai'];
  const phanCung = than['khoa_phan_cung'] ?? null;
  if (ten === null || ten === '' || (nenTang !== 'windows' && nenTang !== 'android') || typeof khoa !== 'string' || khoa.length > 512 || (phanCung !== null && typeof phanCung !== 'boolean')) throw new LoiApi('du_lieu_sai');
  const ma = chuanHoaMa(than['ma']);
  if (ma === null) throw new LoiApi('ma_khong_hop_le');
  // Đếm sau khi khuôn đúng (yêu cầu rác không làm D1 ghi), trước khi tra mã.
  await demCuaSo(env.DB, sha256Hex(`kich-hoat-ip\n${mangIp(req.headers.get('cf-connecting-ip') ?? 'khong-ro')}`), KICH_HOAT_IP);
  const bam = bamMa(ma);
  const luc = Date.now();
  const dinhTuyen = await env.DB.prepare('SELECT m.don_vi, d.do_ten FROM ma_kich_hoat m JOIN don_vi d ON d.id = m.don_vi WHERE m.bam = ? AND m.het_han > ?')
    .bind(bam, luc)
    .first<{ don_vi: string; do_ten: string }>();
  // Sai, hết hạn, đã dùng, đã huỷ: cùng một câu trả lời.
  if (dinhTuyen === null) throw new LoiApi('ma_khong_hop_le');
  const id = uuidV7(luc);
  const stub = stubDonVi(env, dinhTuyen.do_ten);
  const kq = await stub.kichHoat(bam, id, khoa, ten, nenTang, phanCung);
  if (!kq.ok) {
    if (kq.loi === 'qua_nhieu_thiet_bi') throw new LoiApi('khong_du_quyen', 'Tài khoản đã có 3 thiết bị. Nhờ quản trị thu hồi một thiết bị cũ.');
    throw new LoiApi(kq.loi);
  }
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO thiet_bi (id, don_vi, tai_khoan, tao_luc) VALUES (?, ?, ?, ?)').bind(id, dinhTuyen.don_vi, kq.tai_khoan.id, luc),
      env.DB.prepare('DELETE FROM ma_kich_hoat WHERE bam = ?').bind(bam),
    ]);
  } catch (e) {
    try {
      await stub.huyKichHoat(id, bam);
    } catch {
      console.error(JSON.stringify({ su_kien: 'huy_kich_hoat_loi', don_vi: dinhTuyen.don_vi }));
    }
    throw e;
  }
  return json({ v: V, thiet_bi: id, tai_khoan: kq.tai_khoan, don_vi: kq.don_vi }, 201);
}

// Đã thu hồi ⇒ app phải xoá bản đệm của chế độ Đơn vị. Không có dòng nào (thu hồi không bao giờ xoá dòng ⇒ mã bịa, hoặc D1 mất/lùi dữ liệu) ⇒
// chỉ báo tạm ngưng: không ra lệnh cho máy đang tốt xoá dữ liệu.
function conDung<T extends { thu_hoi: number }>(r: T | null): T {
  if (r === null) throw new LoiApi('tam_ngung');
  if (r.thu_hoi !== 0) throw new LoiApi('thu_hoi');
  return r;
}

// POST /v1/phien/thach-thuc {v, thiet_bi}
export async function thachThuc(req: Request, env: Env): Promise<Response> {
  const than = await docJson(req);
  chiCoKhoa(than, ['v', 'thiet_bi']);
  const tb = than['thiet_bi'];
  if (!laUuidV7(tb)) throw new LoiApi('du_lieu_sai');
  // Tra TRƯỚC khi đếm: mã thiết bị bịa không làm D1 ghi dòng nào.
  conDung(await thietBiD1(env, tb));
  await demCuaSo(env.DB, sha256Hex(`phien-tb\n${tb}`), PHIEN_THIET_BI);
  const tt = ngauNhien(32);
  const luc = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM thach_thuc WHERE het_han < ?').bind(luc),
    env.DB.prepare('INSERT INTO thach_thuc (bam, thiet_bi, het_han) VALUES (?, ?, ?)').bind(sha256Hex(tt), tb, luc + HAN_THACH_THUC_MS),
  ]);
  return json({ v: V, thach_thuc: tt, het_han: luc + HAN_THACH_THUC_MS });
}

// POST /v1/phien {v, thiet_bi, thach_thuc, chu_ky}
export async function moPhien(req: Request, env: Env): Promise<Response> {
  const than = await docJson(req);
  chiCoKhoa(than, ['v', 'thiet_bi', 'thach_thuc', 'chu_ky']);
  const { thiet_bi: tb, thach_thuc: tt, chu_ky: ck } = than;
  if (!laUuidV7(tb) || typeof tt !== 'string' || tt.length > 64 || typeof ck !== 'string' || ck.length > 128) throw new LoiApi('du_lieu_sai');
  conDung(await thietBiD1(env, tb));
  await demCuaSo(env.DB, sha256Hex(`phien-tb\n${tb}`), PHIEN_THIET_BI);
  const luc = Date.now();
  // Thách thức dùng một lần: xoá TRƯỚC khi kiểm chữ ký (thử lại cùng thách thức luôn thất bại).
  const dung = await env.DB.prepare('DELETE FROM thach_thuc WHERE bam = ? AND thiet_bi = ? RETURNING het_han').bind(sha256Hex(tt), tb).first<{ het_han: number }>();
  if (dung === null || dung.het_han < luc) throw new LoiApi('chu_ky_sai');
  const r = conDung(await thietBiD1(env, tb));
  const kq = await stubDonVi(env, r.do_ten).xacMinhPhien(tb, chuoiKyPhien(tb, tt, env.TEN_MIEN), ck);
  if (!kq.ok) throw new LoiApi(kq.loi);
  const phien = ngauNhien(32);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM phien WHERE het_han < ?').bind(luc),
    env.DB.prepare('INSERT INTO phien (bam, thiet_bi, het_han, tao_luc) VALUES (?, ?, ?, ?)').bind(bamPhien(phien), tb, luc + HAN_PHIEN_MS, luc),
  ]);
  return json({ v: V, phien, het_han: luc + HAN_PHIEN_MS, tai_khoan: kq.tai_khoan, vai_tro: kq.vai_tro, seq_hien_tai: kq.seq_hien_tai });
}

const DA_XAC_THUC = new WeakMap<Request, DanhTinh>();

export interface DanhTinh {
  thiet_bi: string;
  tai_khoan: string;
  don_vi: string;
  do_ten: string;
  het_han: number;
}

// `Authorization: Bearer <phien>` ⇒ danh tính đã định tuyến. DO vẫn kiểm lại thiết bị + tài khoản ở từng lệnh.
// Cổng vào kiểm trước để chọn ngăn giới hạn theo IP (index.ts); hàm xử lý gọi lại thì dùng kết quả đó, không đọc D1 lần hai.
export async function xacThuc(req: Request, env: Env): Promise<DanhTinh> {
  const san = DA_XAC_THUC.get(req);
  if (san !== undefined) return san;
  const h = req.headers.get('authorization') ?? '';
  const m = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(h);
  if (m === null) throw new LoiApi('chua_dang_nhap');
  const r = await env.DB.prepare(
    `SELECT p.het_han, t.id AS thiet_bi, t.tai_khoan, t.thu_hoi, t.don_vi, d.do_ten
     FROM phien p JOIN thiet_bi t ON t.id = p.thiet_bi JOIN don_vi d ON d.id = t.don_vi WHERE p.bam = ?`,
  )
    .bind(bamPhien(m[1] ?? ''))
    .first<DanhTinh & { het_han: number; thu_hoi: number }>();
  if (r === null) throw new LoiApi('chua_dang_nhap');
  if (r.thu_hoi !== 0) throw new LoiApi('thu_hoi');
  if (r.het_han < Date.now()) throw new LoiApi('phien_het_han');
  const dt = { thiet_bi: r.thiet_bi, tai_khoan: r.tai_khoan, don_vi: r.don_vi, do_ten: r.do_ten, het_han: r.het_han };
  DA_XAC_THUC.set(req, dt);
  return dt;
}
