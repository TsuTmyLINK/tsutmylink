// Cổng quản trị đơn vị: CHỈ tới được qua service binding từ Worker trang quản trị (sau Cloudflare Access, ADR-0020/0037) - không có đường HTTP
// công khai. Trang quản trị xác thực người dùng rồi truyền `TacNhan`; cổng kiểm khuôn mọi đối số (không tin bên gọi về khuôn), Durable Object
// kiểm quyền theo quyen.json. Lỗi trả dạng giá trị `{ok: false, loi}` (lớp lỗi không đi qua RPC).
import { WorkerEntrypoint } from 'cloudflare:workers';
import { chuoi, laUuidV7 } from './chuan-hoa';
import { GIU_DON_VI_NGUNG_MS, type NapDo, type SoLieu, type TongQuanDonVi, type TrangThai } from './don-vi';
import type { Env } from './env';
import { type LenhQuanTri, type TacNhan, kiemLenhQuanTri, kiemTacNhan } from './quan-tri-kieu';
import { LoiApi, type MaLoi } from './phan-hoi';
import type { BanGhi } from './quyen';
import { stubDonVi } from './sao-luu';
import { laDoiTuong } from './than';
import { LoiTruong } from './van-ban';

export type TraVe<T> = { ok: true; gia_tri: T } | { ok: false; loi: MaLoi; chi_tiet?: string };

export interface MaCap {
  ma: string;
  het_han: number;
  lien_ket: string;
}

export interface KhoiTaoDonVi {
  id: string;
  ten: string;
  bo_phan: { id: string; ten: string }[];
  quan_tri: { id: string; ho_ten: string; chuc_vu: string };
}

function kiemKhoiTao(x: unknown): KhoiTaoDonVi {
  const sai = (m: string): never => {
    throw new LoiApi('du_lieu_sai', m);
  };
  if (!laDoiTuong(x)) return sai('du_lieu');
  const ten = chuoi(x['ten'], 200);
  if (!laUuidV7(x['id']) || ten === null || ten === '') return sai('ten');
  const bp = x['bo_phan'];
  if (!Array.isArray(bp) || bp.length > 200) return sai('bo_phan');
  const boPhan = bp.map((b: unknown) => {
    if (!laDoiTuong(b)) return sai('bo_phan');
    const t = chuoi(b['ten'], 200);
    if (!laUuidV7(b['id']) || t === null || t === '') return sai('bo_phan');
    return { id: b['id'], ten: t };
  });
  const qt = x['quan_tri'];
  if (!laDoiTuong(qt)) return sai('quan_tri');
  const hoTen = chuoi(qt['ho_ten'], 200);
  const chucVu = chuoi(qt['chuc_vu'] ?? '', 200);
  if (!laUuidV7(qt['id']) || hoTen === null || hoTen === '' || chucVu === null) return sai('quan_tri');
  const tatCa = [x['id'], qt['id'], ...boPhan.map((b) => b.id)];
  if (new Set(tatCa).size !== tatCa.length) sai('id trùng');
  return { id: x['id'], ten, bo_phan: boPhan, quan_tri: { id: qt['id'], ho_ten: hoTen, chuc_vu: chucVu } };
}

async function doTen(env: Env, donVi: unknown): Promise<string> {
  if (!laUuidV7(donVi)) throw new LoiApi('du_lieu_sai');
  const r = await env.DB.prepare('SELECT do_ten FROM don_vi WHERE id = ?').bind(donVi).first<{ do_ten: string }>();
  if (r === null) throw new LoiApi('khong_tim_thay');
  return r.do_ten;
}

function chiHeThong(tn: TacNhan): void {
  if (tn.loai !== 'he_thong') throw new LoiApi('khong_du_quyen');
}

// Chủ hệ thống tạo đơn vị: cơ cấu ban đầu + tài khoản quản trị đầu tiên của đơn vị (chỉ chủ hệ thống cấp vai trò quan_tri - quyen.json).
export async function taoDonVi(env: Env, tn: TacNhan, x: unknown): Promise<TrangThai> {
  chiHeThong(tn);
  const k = kiemKhoiTao(x);
  if ((await env.DB.prepare('SELECT 1 AS co FROM don_vi WHERE id = ?').bind(k.id).first()) !== null) throw new LoiApi('xung_dot', 'Đơn vị đã có.');
  await env.DB.prepare('INSERT INTO don_vi (id, ten, do_ten, thu, tao_luc) VALUES (?, ?, ?, 0, ?)').bind(k.id, k.ten, k.id, Date.now()).run();
  return stubDonVi(env, k.id).khoiTao(
    {
      don_vi: { id: k.id, ten: k.ten },
      bo_phan: k.bo_phan,
      tai_khoan: [{ ...k.quan_tri, bo_phan: null, vai_tro: 'quan_tri', phu_trach: [] }],
    },
    k.id,
    `he_thong:${tn.loai === 'he_thong' ? tn.id : ''}`,
  );
}

export interface DongDonVi {
  id: string;
  ten: string;
  thu: number;
  tao_luc: number;
  ngung_luc: number | null;
  // Lúc sớm nhất được tự xoá (còn đòi `trao_luc`).
  xoa_tu: number | null;
  trao_luc: number | null;
  xoa_luc: number | null;
  xoa_xong_luc: number | null;
}

export async function danhSachDonVi(env: Env, tn: TacNhan): Promise<DongDonVi[]> {
  chiHeThong(tn);
  const r = await env.DB.prepare('SELECT id, ten, thu, tao_luc, ngung_luc, trao_luc, xoa_luc, xoa_xong_luc FROM don_vi ORDER BY tao_luc').all<Omit<DongDonVi, 'xoa_tu'>>();
  return r.results.map((d) => ({ ...d, xoa_tu: d.ngung_luc === null ? null : d.ngung_luc + GIU_DON_VI_NGUNG_MS }));
}

// Ngừng sử dụng: kho TRƯỚC (đóng mọi đường dữ liệu ngay), D1 sau. D1 lỗi ⇒ đơn vị vẫn đóng, bấm lại là ghi nốt; chưa ghi được D1 thì kho không tự xoá.
export async function ngungDonVi(env: Env, tn: TacNhan, donVi: unknown): Promise<{ ngung_luc: number; xoa_tu: number }> {
  chiHeThong(tn);
  const ten = await doTen(env, donVi);
  const lucD1 = await env.DB.prepare('SELECT ngung_luc FROM don_vi WHERE id = ?').bind(donVi).first<number>('ngung_luc');
  const kq = await stubDonVi(env, ten).ngung(`he_thong:${tn.loai === 'he_thong' ? tn.id : ''}`, lucD1);
  if (!kq.ok) throw new LoiApi(kq.loi);
  const [r] = await env.DB.batch([
    env.DB.prepare('UPDATE don_vi SET ngung_luc = ?1, trao_luc = CASE WHEN ngung_luc = ?1 THEN trao_luc END WHERE id = ?2 AND do_ten = ?3 AND xoa_luc IS NULL').bind(kq.luc, donVi, ten),
    env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 1 WHERE don_vi = ?').bind(donVi),
    env.DB.prepare('DELETE FROM ma_kich_hoat WHERE don_vi = ?').bind(donVi),
  ]);
  if (r?.meta.changes !== 1) throw new LoiApi('da_ngung');
  // Lượt Mở lại chen giữa hai bước trên có thể vừa gỡ dấu trong kho ⇒ kho đang mở mà D1 báo đã ngừng.
  if (!(await stubDonVi(env, ten).dangNgung(kq.luc))) throw new LoiApi('xung_dot', 'Có người vừa mở lại đơn vị. Bấm Ngừng lần nữa.');
  return { ngung_luc: kq.luc, xoa_tu: kq.luc + GIU_DON_VI_NGUNG_MS };
}

// Đã trao bản xuất cho đơn vị ⇒ từ ngày `xoa_tu` máy chủ được tự xoá. `ngungLuc`: lượt ngừng người bấm đang xem; đơn vị đã mở lại rồi ngừng lượt khác
// thì không tính.
export async function xacNhanTrao(env: Env, tn: TacNhan, donVi: unknown, ngungLuc: unknown): Promise<{ trao_luc: number }> {
  chiHeThong(tn);
  if (!Number.isSafeInteger(ngungLuc)) throw new LoiApi('du_lieu_sai');
  await doTen(env, donVi);
  const r = await env.DB.prepare('UPDATE don_vi SET trao_luc = coalesce(trao_luc, ?) WHERE id = ? AND ngung_luc = ? AND xoa_luc IS NULL RETURNING trao_luc')
    .bind(Date.now(), donVi, ngungLuc)
    .first<{ trao_luc: number }>();
  if (r === null) throw new LoiApi('trang_thai_sai');
  return r;
}

// Mở lại: D1 TRƯỚC - một câu lệnh phân xử với lượt xoá (đã giành quyền xoá thì không mở lại được).
export async function moLaiDonVi(env: Env, tn: TacNhan, donVi: unknown): Promise<void> {
  chiHeThong(tn);
  const ten = await doTen(env, donVi);
  const r = await env.DB.prepare('UPDATE don_vi SET ngung_luc = NULL, trao_luc = NULL WHERE id = ? AND do_ten = ? AND xoa_luc IS NULL').bind(donVi, ten).run();
  if (r.meta.changes !== 1) throw new LoiApi('da_ngung');
  await stubDonVi(env, ten).moLai(`he_thong:${tn.loai === 'he_thong' ? tn.id : ''}`);
}

export async function tongQuanDonVi(env: Env, tn: TacNhan, donVi: unknown): Promise<TongQuanDonVi> {
  const r = await stubDonVi(env, await doTen(env, donVi)).tongQuan(tn);
  if (r === null) throw new LoiApi('khong_du_quyen');
  return r;
}

export async function nhatKyDonVi(env: Env, tn: TacNhan, donVi: unknown, tu: unknown, gioiHan: unknown): Promise<Record<string, SqlStorageValue>[]> {
  if (!Number.isSafeInteger(tu) || (tu as number) < 0 || !Number.isSafeInteger(gioiHan)) throw new LoiApi('du_lieu_sai');
  const r = await stubDonVi(env, await doTen(env, donVi)).nhatKyQuanTri(tn, tu as number, gioiHan as number);
  if (r === null) throw new LoiApi('khong_du_quyen');
  return r;
}

export async function nhatKyMoiDonVi(env: Env, tn: TacNhan, donVi: unknown, truoc: unknown, nguoi: unknown, gioiHan: unknown): Promise<Record<string, SqlStorageValue>[]> {
  if (!Number.isSafeInteger(truoc) || (truoc as number) < 0 || !Number.isSafeInteger(gioiHan) || typeof nguoi !== 'string' || nguoi.length > 200) throw new LoiApi('du_lieu_sai');
  const r = await stubDonVi(env, await doTen(env, donVi)).nhatKyMoi(tn, truoc as number, nguoi, gioiHan as number);
  if (r === null) throw new LoiApi('khong_du_quyen');
  return r;
}

// Áp một lệnh quản trị, rồi làm phần D1: định tuyến mã kích hoạt, đánh dấu thiết bị thu hồi, huỷ phiên. DO đã ghi trước và luôn tự kiểm
// thu hồi/khoá ở mọi lệnh ⇒ D1 lỗi giữa chừng không mở lại quyền nào (chỉ làm mã mới chưa dùng được - cấp lại).
export interface KetQuaLenhQT {
  ban_ghi?: BanGhi;
  ma?: MaCap;
}

export async function lenhQuanTri(env: Env, tn: TacNhan, donVi: unknown, x: unknown): Promise<KetQuaLenhQT> {
  let l: LenhQuanTri;
  try {
    l = kiemLenhQuanTri(x);
  } catch (e) {
    if (e instanceof LoiTruong) throw new LoiApi(e.ma, e.truong);
    throw e;
  }
  const dv = donVi as string;
  const kq = await stubDonVi(env, await doTen(env, donVi)).quanTri(tn, l);
  if (!kq.ok) throw new LoiApi(kq.ma_loi);
  const lo: D1PreparedStatement[] = [];
  for (const b of kq.ma_huy) lo.push(env.DB.prepare('DELETE FROM ma_kich_hoat WHERE bam = ?').bind(b));
  if (kq.ma !== undefined) lo.push(env.DB.prepare('INSERT INTO ma_kich_hoat (bam, don_vi, het_han) VALUES (?, ?, ?)').bind(kq.ma.bam, dv, kq.ma.het_han));
  // Thiết bị thu hồi: GIỮ dòng phiên (hết hạn sau ≤ 10 phút) - phiên đó giờ trả `401 thu_hoi` + `xoa_ban_dem` thay vì `chua_dang_nhap`, để app
  // đang mở biết phải xoá bản đệm ngay ở yêu cầu kế.
  for (const t of kq.thiet_bi_thu_hoi) lo.push(env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 1 WHERE id = ?').bind(t));
  for (const t of kq.thiet_bi_huy_phien) lo.push(env.DB.prepare('DELETE FROM phien WHERE thiet_bi = ?').bind(t));
  for (const t of kq.thiet_bi_mo_lai ?? []) lo.push(env.DB.prepare('UPDATE thiet_bi SET thu_hoi = 0 WHERE id = ?').bind(t));
  if (lo.length > 0) await env.DB.batch(lo);
  const ra: KetQuaLenhQT = {};
  if (kq.ban_ghi !== undefined) ra.ban_ghi = kq.ban_ghi;
  // Mã rõ chỉ trả MỘT lần cho người cấp; QR chứa liên kết có mã sau `#` (không bao giờ tới máy chủ website).
  if (kq.ma !== undefined) ra.ma = { ma: kq.ma.ma, het_han: kq.ma.het_han, lien_ket: `https://tmylink.tsumind.com/kich-hoat#${kq.ma.ma}` };
  return ra;
}

// Phải ngắn hơn hạn niêm phong của DO (`HAN_NIEM_PHONG_MS`, don-vi.ts).
const HAN_CHUYEN_MS = 4 * 60 * 1000;

// Nơi nạp của bản sao lưu này: cùng một bản thì luôn cùng một DO (nạp tiếp, hoặc dùng lại bản đã nạp xong) tới khi chuyển xong. Ghi dấu TRƯỚC khi nạp:
// lỗi giữa chừng hay hai lượt bấm cùng lúc cũng không sinh DO thứ hai, nên trần ghi mỗi ngày của DO đó giữ đúng.
async function layNoiNap(env: Env, donVi: string, bam: string, doCu: string): Promise<string> {
  const ten = `${donVi}~kp-${String(Date.now())}-${crypto.randomUUID().slice(0, 8)}`;
  // Dấu sót lại trỏ tới DO đơn vị đang dùng (đã chuyển mà xoá dấu bị lỗi) ⇒ nạp vào nơi mới.
  await env.DB.prepare('DELETE FROM nap_do WHERE do_ten = ?').bind(doCu).run();
  await env.DB.prepare('INSERT INTO nap_do (don_vi, bam, do_ten, luc) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(donVi, bam, ten, Date.now()).run();
  const r = await env.DB.prepare('SELECT do_ten FROM nap_do WHERE don_vi = ? AND bam = ?').bind(donVi, bam).first<{ do_ten: string }>();
  if (r === null) throw new Error('mất dấu nơi nạp');
  return r.do_ten;
}

// Lỗi D1 ở đây không được làm hỏng lần khôi phục đã nạp xong.
async function boNapDo(env: Env, doTenNap: string): Promise<void> {
  try {
    await env.DB.prepare('DELETE FROM nap_do WHERE do_ten = ?').bind(doTenNap).run();
  } catch {
    console.error(JSON.stringify({ su_kien: 'bo_nap_do_loi' }));
  }
}

// Khôi phục đơn vị từ bản sao lưu ĐÃ GIẢI MÃ (giải mã ở máy người vận hành; khoá riêng age không lên máy chủ) vào một DO MỚI; `chuyen` ⇒ đổi
// định tuyến sang DO mới (DO cũ giữ nguyên để đối chiếu). Nguồn gốc (T63): băm của bản nạp phải khớp một lượt sao lưu ĐẠT của chính đơn vị.
export async function khoiPhucDonVi(
  env: Env,
  donVi: unknown,
  bam: unknown,
  luong: ReadableStream<Uint8Array>,
  chuyen: boolean,
): Promise<
  | (NapDo & { do_ten: string })
  | { dang_do?: undefined; do_ten: string; da_chuyen: boolean; trang_thai: TrangThai; tai_khoan_thieu: string[]; thu_hoi_het: boolean; so_may_can_ma: number; so_lieu: SoLieu }
> {
  if (!laUuidV7(donVi) || typeof bam !== 'string' || !/^[0-9a-f]{64}$/.test(bam)) throw new LoiApi('du_lieu_sai', 'Thiếu đơn vị hoặc băm bản sao lưu.');
  const doCu = await doTen(env, donVi);
  if ((await env.DB.prepare('SELECT 1 AS co FROM don_vi WHERE id = ? AND ngung_luc IS NOT NULL').bind(donVi).first()) !== null) throw new LoiApi('da_ngung');
  const nguon = await env.DB.prepare("SELECT 1 AS co FROM sao_luu WHERE don_vi = ? AND bam = ? AND ket_qua = 'dat'").bind(donVi, bam).first();
  if (nguon === null) throw new LoiApi('du_lieu_sai', 'Bản sao lưu không khớp lượt sao lưu nào của máy chủ.');
  const doMoi = await layNoiNap(env, donVi, bam, doCu);
  let trangThai: TrangThai;
  try {
    const kq = await stubDonVi(env, doMoi).nhapSaoLuu(luong, bam, donVi, doMoi);
    if ('dang_do' in kq) return { ...kq, do_ten: doMoi };
    trangThai = kq;
  } catch (e) {
    // Chỉ lỗi có chủ đích (tiền tố NAP:) mới thành 400 kèm lý do; lỗi khác (hạ tầng, SQLite) ⇒ 500 không chi tiết.
    const m = e instanceof Error ? /NAP: (.*)$/s.exec(e.message) : null;
    if (m === null) throw e;
    // Nơi nạp cũ đã có thay đổi, không còn đúng bản sao lưu ⇒ bỏ dấu, gửi lại là nạp vào nơi mới.
    if (m[1] === 'DO đích không rỗng') {
      await boNapDo(env, doMoi);
      throw new LoiApi('du_lieu_sai', 'Nơi nạp cũ của bản này đã có thay đổi. Gửi lại tệp để nạp vào nơi mới.');
    }
    throw new LoiApi('du_lieu_sai', (m[1] ?? '').slice(0, 200));
  }
  // Đọc số liệu TRƯỚC khi chuyển: lỗi ở đây thì đơn vị chưa bị chuyển, và số liệu là của đúng bản sao lưu (bước dưới ghi thêm nhật ký).
  const soLieu = await stubDonVi(env, doMoi).soLieu();
  // Trước khi chuyển: áp trạng thái an ninh HIỆN TẠI của DO cũ (khoá, vai trò, phụ trách, thiết bị thu hồi) vào DO mới - bản sao lưu cũ không
  // được mở lại quyền đã thu. Không đọc được DO cũ ⇒ không chuyển (đóng an toàn). Tài khoản tạo sau mốc sao lưu ⇒ trả về để tạo lại.
  // DO cũ mất dữ liệu ⇒ thu hồi mọi thiết bị (`thu_hoi_het`), mọi người kích hoạt lại.
  let thieu: string[] = [];
  let thuHoiHet = false;
  let soMay = 0;
  if (chuyen) {
    const moi = stubDonVi(env, doMoi);
    const cu = stubDonVi(env, doCu);
    const batDau = Date.now();
    // Riêng từng lượt: hai lượt của cùng một bản dùng chung nơi nạp, nhưng chỉ một lượt được chuyển.
    const luot = `${doMoi}#${crypto.randomUUID()}`;
    let daGhiD1 = false;
    try {
      if (!(await cu.niemPhong(luot)) || (await doTen(env, donVi)) !== doCu)
        throw new LoiApi('da_chuyen_luot_khac');
      await moi.nhanLuot(luot);
      ({ tai_khoan_thieu: thieu, thu_hoi_het: thuHoiHet, so_may_can_ma: soMay } = await moi.apAnNinh(await cu.anNinh(), luot));
      trangThai = await moi.trangThai();
      if (Date.now() - batDau > HAN_CHUYEN_MS) throw new Error('chuyển đơn vị quá lâu, niêm phong sắp hết');
      daGhiD1 = true;
      const r = await env.DB.prepare('UPDATE don_vi SET do_ten = ? WHERE id = ? AND do_ten = ?').bind(doMoi, donVi, doCu).run();
      if (r.meta.changes !== 1) throw new LoiApi('da_chuyen_luot_khac');
    } catch (e) {
      // D1 có thể đã ghi mà mất phản hồi ⇒ đọc lại rồi mới kết luận.
      const nay = await doTen(env, donVi).catch(() => null);
      if (nay === null) {
        console.error(JSON.stringify({ su_kien: 'chuyen_chua_ro', don_vi: donVi }));
        throw new LoiApi('chuyen_chua_ro');
      }
      if (nay !== doMoi || !daGhiD1) {
        // Chưa chuyển ⇒ nơi cũ nhận việc lại ngay (không gọi được thì niêm phong tự hết).
        try {
          await cu.boNiemPhong(luot);
        } catch {
          console.error(JSON.stringify({ su_kien: 'bo_niem_phong_loi', don_vi: donVi }));
        }
        throw e;
      }
    }
    try {
      await cu.daChuyenDi(luot);
    } catch {
      console.error(JSON.stringify({ su_kien: 'niem_phong_han_loi', don_vi: donVi }));
    }
    // Đã chuyển: lỗi từ đây không được báo thành khôi phục hỏng. DO mới còn tự bật lịch ở lô lệnh đầu tiên (`tuBatLich`).
    try {
      await moi.batLich();
    } catch {
      console.error(JSON.stringify({ su_kien: 'bat_lich_loi', don_vi: donVi }));
    }
    await boNapDo(env, doMoi);
  }
  // Thiết bị + phiên giữ nguyên (định tuyến theo đơn vị, không theo tên DO); DO mới có cùng bảng thiết bị.
  return { do_ten: doMoi, da_chuyen: chuyen, trang_thai: trangThai, tai_khoan_thieu: thieu, thu_hoi_het: thuHoiHet, so_may_can_ma: soMay, so_lieu: soLieu };
}

async function boc<T>(f: () => Promise<T>): Promise<TraVe<T>> {
  try {
    return { ok: true, gia_tri: await f() };
  } catch (e) {
    if (e instanceof LoiApi) return e.chiTiet === undefined ? { ok: false, loi: e.ma } : { ok: false, loi: e.ma, chi_tiet: e.chiTiet };
    if (e instanceof LoiTruong) return { ok: false, loi: e.ma, chi_tiet: e.truong };
    console.error(JSON.stringify({ su_kien: 'quan_tri_loi', ten: e instanceof Error ? e.name : 'khac' }));
    return { ok: false, loi: 'loi_may_chu' };
  }
}

// Cổng RPC (service binding `API` ở Worker trang quản trị). Mọi đối số là `unknown`: kiểm khuôn trước khi dùng.
export class QuanTriApi extends WorkerEntrypoint<Env> {
  danhSachDonVi(tn: unknown): Promise<TraVe<Awaited<ReturnType<typeof danhSachDonVi>>>> {
    return boc(() => danhSachDonVi(this.env, kiemTacNhan(tn)));
  }

  taoDonVi(tn: unknown, du_lieu: unknown): Promise<TraVe<TrangThai>> {
    return boc(() => taoDonVi(this.env, kiemTacNhan(tn), du_lieu));
  }

  ngungDonVi(tn: unknown, donVi: unknown): Promise<TraVe<{ ngung_luc: number; xoa_tu: number }>> {
    return boc(() => ngungDonVi(this.env, kiemTacNhan(tn), donVi));
  }

  xacNhanTrao(tn: unknown, donVi: unknown, ngungLuc: unknown): Promise<TraVe<{ trao_luc: number }>> {
    return boc(() => xacNhanTrao(this.env, kiemTacNhan(tn), donVi, ngungLuc));
  }

  moLaiDonVi(tn: unknown, donVi: unknown): Promise<TraVe<null>> {
    return boc(async () => {
      await moLaiDonVi(this.env, kiemTacNhan(tn), donVi);
      return null;
    });
  }

  tongQuan(tn: unknown, donVi: unknown): Promise<TraVe<TongQuanDonVi>> {
    return boc(() => tongQuanDonVi(this.env, kiemTacNhan(tn), donVi));
  }

  lenh(tn: unknown, donVi: unknown, l: unknown): Promise<TraVe<KetQuaLenhQT>> {
    return boc(() => lenhQuanTri(this.env, kiemTacNhan(tn), donVi, l));
  }

  nhatKy(tn: unknown, donVi: unknown, tu: unknown, gioiHan: unknown): Promise<TraVe<Record<string, SqlStorageValue>[]>> {
    return boc(() => nhatKyDonVi(this.env, kiemTacNhan(tn), donVi, tu, gioiHan));
  }

  nhatKyMoi(tn: unknown, donVi: unknown, truoc: unknown, nguoi: unknown, gioiHan: unknown): Promise<TraVe<Record<string, SqlStorageValue>[]>> {
    return boc(() => nhatKyMoiDonVi(this.env, kiemTacNhan(tn), donVi, truoc, nguoi, gioiHan));
  }

  // Khôi phục production (T63): chỉ chủ hệ thống; trang quản trị đặt sau ứng dụng Access nhạy (/nhay/*, phiên ≤ 15 phút; passkey đã bỏ từ QT2b).
  // `luong`: bản sao lưu đã giải mã age, còn nén gzip; `bam`: băm ở dòng cuối của bản, phải khớp một lượt sao lưu đạt VÀ khớp nội dung.
  khoiPhuc(tn: unknown, donVi: unknown, bam: unknown, luong: unknown, chuyen: unknown): Promise<TraVe<Awaited<ReturnType<typeof khoiPhucDonVi>>>> {
    return boc(async () => {
      chiHeThong(kiemTacNhan(tn));
      if (!(luong instanceof ReadableStream)) throw new LoiApi('du_lieu_sai');
      return khoiPhucDonVi(this.env, donVi, bam, luong as ReadableStream<Uint8Array>, chuyen === true);
    });
  }
}
