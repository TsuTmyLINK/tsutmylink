// API soạn nháp Danh bạ hệ thống (QT3, ADR-0019 mục 2.4). Phiên, CSRF, tần suất đã kiểm ở api.ts; ở đây: quyền (L4), kiểm dữ liệu,
// kiểm liên kết bằng chính mã của app, và ghi (dòng dữ liệu + `dm_nguoi_sua` + dòng kiểm toán trong MỘT lô có rào chắn).
import { chuHienThiHopLe, chuLienKetHopLe, MUC_TOI_DA, NHOM_TOI_DA } from '../../ky/luat';
import { docThan, ghi, loi, raoChan, type DuongPhien, type KetQua, type NguPhien } from '../chung';
import wasm from '../gen/kiem-url.wasm';
import { taoBoKiemUrl } from '../kiem-url';
import { json } from '../phan-hoi';
import { duoc } from '../quyen';
import { isoLuc, maNgauNhien, sha256Hex } from '../tien-ich';

const kiemUrl = taoBoKiemUrl(wasm);

// Trần sửa nháp theo ngày (UTC) của MỘT tài khoản, tính theo dòng dữ liệu phải ghi: tài khoản biên tập bị chiếm không đốt hết hạn mức ghi D1
// trong ngày (hết hạn mức thì khoá tài khoản, đóng băng, khôi phục cũng không ghi được - T47). Rộng hơn nhiều lần một ngày nhập liệu thật.
export const TRAN_SUA_NGAY = 3000;
const dauNgay = (bayMs: number) => Math.floor(bayMs / 86_400_000) * 86400;
const khoaDem = (n: NguPhien, nhom: string) => sha256Hex(`${nhom}\n${n.tk.tai_khoan_id}`);
const CONG_DEM = 'INSERT INTO dem_tan_suat (khoa, cua_so, dem) VALUES (?1, ?2, ?3) ON CONFLICT (khoa, cua_so) DO UPDATE SET dem = dem + ?3';

async function quyenSua(n: NguPhien): Promise<void> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.sua')) loi(403, 'khong-du-quyen');
  const ngay = dauNgay(n.bay);
  const khoa = await khoaDem(n, 'nhap-ngay');
  const dem = (k: string) => n.db.prepare('SELECT dem FROM dem_tan_suat WHERE khoa = ? AND cua_so = ?').bind(k, ngay).first<{ dem: number }>();
  if (((await dem(khoa))?.dem ?? 0) < TRAN_SUA_NGAY) {
    // Cộng cùng lô với lượt ghi: ghi hỏng thì không tính.
    n.rao.push(n.db.prepare(CONG_DEM).bind(khoa, ngay, 1));
    return;
  }
  // Vượt trần: chỉ đọc, trừ lượt đầu trong ngày ghi MỘT dòng kiểm toán.
  const vuot = await khoaDem(n, 'nhap-ngay-vuot');
  if (!(await dem(vuot))) await ghi(n, n.ai, 'tan_suat.vuot', 'nhom:nhap-ngay', [n.db.prepare(CONG_DEM).bind(vuot, ngay, 1)]);
  loi(429, 'qua-tran-ngay');
}

// Chuỗi hiển thị: NFC (app chỉ nhận NFC), một dòng, không ký tự điều khiển/định hướng/độ rộng 0, không nửa cặp thay thế; độ dài theo ký tự.
function hienThi(v: unknown, toiThieu: number, toiDa: number, ma: string): string {
  if (typeof v !== 'string') return loi(400, ma);
  const s = v.normalize('NFC').trim();
  // Cùng luật Worker ký kiểm lúc phát (thêm ký tự định hướng/độ rộng 0): nháp lưu được thì phát được.
  if (!chuHienThiHopLe(s, toiThieu, toiDa)) return loi(400, ma);
  return s;
}

function soNguyen(v: unknown, toiThieu: number, ma: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < toiThieu) return loi(400, ma);
  return v;
}

interface DuLieuNhom {
  ten: string;
  bieu_tuong: string;
}

function docNhom(than: Record<string, unknown>): DuLieuNhom {
  const bt = than['bieu_tuong'];
  if (typeof bt !== 'string' || !/^[a-z0-9_]{0,100}$/.test(bt)) return loi(400, 'bieu-tuong');
  return { ten: hienThi(than['ten'], 1, 200, 'ten'), bieu_tuong: bt };
}

interface DuLieuMuc {
  nhom: string | null;
  ten: string;
  mo_ta: string;
  url: string;
  tu_khoa: string[];
  sso: boolean;
  an: boolean;
}

function docMuc(than: Record<string, unknown>): DuLieuMuc {
  const nhom = than['nhom'];
  if (nhom !== null && typeof nhom !== 'string') return loi(400, 'nhom-khong-co');
  const tk: unknown = than['tu_khoa'];
  if (!Array.isArray(tk) || tk.length > 20) return loi(400, 'tu-khoa');
  const sso = than['sso'];
  const an = than['an'];
  if (typeof sso !== 'boolean' || typeof an !== 'boolean') return loi(400, 'du-lieu');
  const url = than['url'];
  if (typeof url !== 'string' || url.length > 2048) return loi(400, 'url-cu-phap');
  // Kiểm trên đúng chuỗi sẽ lưu, không chuẩn hoá trước. Trượt ⇒ không lưu gì (liên kết mang token không được vào CSDL hay kiểm toán).
  const ket = chuLienKetHopLe(url) ? kiemUrl(url) : 'cu-phap';
  if (ket !== 'dat') return loi(400, `url-${ket}`);
  const tuKhoa = tk.map((x: unknown) => hienThi(x, 1, 60, 'tu-khoa'));
  return {
    nhom,
    ten: hienThi(than['ten'], 1, 200, 'ten'),
    mo_ta: hienThi(than['mo_ta'], 0, 4000, 'mo-ta'),
    url,
    tu_khoa: tuKhoa.filter((x, i) => tuKhoa.indexOf(x) === i),
    sso,
    an,
  };
}

interface DongNhom extends DuLieuNhom {
  id: string;
  khoa: string;
  thu_tu: number;
  phien_ban: number;
  xoa_luc: string | null;
}

interface DongMuc {
  id: string;
  khoa: string;
  nhom_id: string | null;
  ten: string;
  mo_ta: string;
  url: string;
  tu_khoa: string;
  sso: number;
  an: number;
  thu_tu: number;
  phien_ban: number;
  xoa_luc: string | null;
}

const COT_NHOM = 'id, khoa, ten, bieu_tuong, thu_tu, phien_ban, xoa_luc';
const COT_MUC = 'id, khoa, nhom_id, ten, mo_ta, url, tu_khoa, sso, an, thu_tu, phien_ban, xoa_luc';

const mucRa = ({ nhom_id, tu_khoa, sso, an, ...con }: DongMuc) => ({ ...con, nhom: nhom_id, tu_khoa: JSON.parse(tu_khoa) as string[], sso: sso === 1, an: an === 1 });
// Vào nhật ký kiểm toán (chỉ-thêm, không gột được): URL không còn đạt bộ kiểm hiện hành chỉ được ghi dạng tên miền.
const urlGhi = (url: string): string => {
  if (kiemUrl(url) === 'dat') return url;
  try {
    return `(không đạt bộ kiểm) ${new URL(url).host}`;
  } catch {
    return '(không đạt bộ kiểm)';
  }
};
const noiDungMuc = (m: DongMuc): DuLieuMuc => {
  const r = mucRa(m);
  return { nhom: r.nhom, ten: r.ten, mo_ta: r.mo_ta, url: urlGhi(r.url), tu_khoa: r.tu_khoa, sso: r.sso, an: r.an };
};

// Câu lệnh đi kèm MỌI lượt sửa nháp.
function danhDau(n: NguPhien): D1PreparedStatement {
  return n.db
    .prepare('INSERT INTO dm_nguoi_sua (tai_khoan_id, sua_luc) VALUES (?, ?) ON CONFLICT (tai_khoan_id) DO UPDATE SET sua_luc = excluded.sua_luc')
    .bind(n.tk.tai_khoan_id, isoLuc(n.bay));
}

type Bang = 'dm_nhom' | 'dm_muc';

// Đọc dòng và buộc đúng phiên bản bên gọi đã thấy, cả lúc đọc lẫn lúc ghi (rào chắn trong lô).
async function docDong<T extends { phien_ban: number; xoa_luc: string | null }>(n: NguPhien, bang: Bang, id: string, phienBan: unknown, daXoa: boolean): Promise<T> {
  const pb = soNguyen(phienBan, 1, 'du-lieu');
  const r = await n.db.prepare(`SELECT ${bang === 'dm_nhom' ? COT_NHOM : COT_MUC} FROM ${bang} WHERE id = ?`).bind(id).first<T>();
  if (!r) return loi(404, 'khong-co');
  if (r.phien_ban !== pb) return loi(409, 'xung-dot');
  if ((r.xoa_luc !== null) !== daXoa) return loi(409, daXoa ? 'chua-xoa' : 'da-xoa');
  n.rao.push(...raoChan(n.db, `(SELECT phien_ban FROM ${bang} WHERE id = ?) = ?`, id, pb));
  return r;
}

async function nhomConSong(n: NguPhien, id: string | null, ma: 'nhom-khong-co' | 'nhom-da-xoa'): Promise<void> {
  if (id === null) return;
  if (!(await n.db.prepare('SELECT 1 AS c FROM dm_nhom WHERE id = ? AND xoa_luc IS NULL').bind(id).first())) loi(ma === 'nhom-da-xoa' ? 409 : 400, ma);
  n.rao.push(...raoChan(n.db, 'EXISTS (SELECT 1 FROM dm_nhom WHERE id = ? AND xoa_luc IS NULL)', id));
}

// `themDong` = lượt này thêm dòng mới. Khôi phục không thêm dòng nên chỉ xét trần dòng sống: bảng đầy dòng xoá mềm vẫn khôi phục được.
async function conCho(n: NguPhien, bang: Bang, themDong = true): Promise<void> {
  const tran = bang === 'dm_nhom' ? NHOM_TOI_DA : MUC_TOI_DA;
  // Dòng đã xoá mềm cũng có trần (gấp ba trần dòng sống) để thêm-rồi-xoá lặp lại không làm bảng phình mãi.
  const dk = `(SELECT COUNT(*) FROM ${bang} WHERE xoa_luc IS NULL) < ${String(tran)}${themDong ? ` AND (SELECT COUNT(*) FROM ${bang}) < ${String(tran * 3)}` : ''}`;
  if (!(await n.db.prepare(`SELECT 1 AS c WHERE ${dk}`).first())) loi(409, 'qua-nhieu-muc');
  n.rao.push(...raoChan(n.db, dk));
}

const CUOI_NHOM = '(SELECT IFNULL(MAX(thu_tu), -1) + 1 FROM dm_nhom WHERE xoa_luc IS NULL)';
const CUOI_MUC = '(SELECT IFNULL(MAX(thu_tu), -1) + 1 FROM dm_muc WHERE xoa_luc IS NULL AND nhom_id IS ?)';

const xong = (): KetQua => ({ res: json({ ok: true }), ma: 'ok' });

async function xem(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.xem')) return loi(403, 'khong-du-quyen');
  const [nhom, muc, ai] = await Promise.all([
    n.db.prepare(`SELECT ${COT_NHOM} FROM dm_nhom ORDER BY thu_tu, id`).all<DongNhom>(),
    n.db.prepare(`SELECT ${COT_MUC} FROM dm_muc ORDER BY thu_tu, id`).all<DongMuc>(),
    // Chỉ tên hiển thị: vai trò thấp không cần thấy email người khác.
    n.db.prepare('SELECT t.ten, s.sua_luc FROM dm_nguoi_sua s JOIN tai_khoan t ON t.id = s.tai_khoan_id ORDER BY s.sua_luc DESC').all(),
  ]);
  return { res: json({ nhom: nhom.results, muc: muc.results.map(mucRa), nguoi_sua: ai.results }), ma: 'ok' };
}

async function themNhom(n: NguPhien): Promise<KetQua> {
  await quyenSua(n);
  const d = docNhom(docThan(n));
  await conCho(n, 'dm_nhom');
  const id = maNgauNhien(12);
  const khoa = `nhom-${crypto.randomUUID()}`;
  await ghi(
    n,
    n.ai,
    'danh_ba.nhom.them',
    `nhom:${id}`,
    [n.db.prepare(`INSERT INTO dm_nhom (id, khoa, ten, bieu_tuong, thu_tu, sua_luc) VALUES (?, ?, ?, ?, ${CUOI_NHOM}, ?)`).bind(id, khoa, d.ten, d.bieu_tuong, isoLuc(n.bay)), danhDau(n)],
    { sau: { khoa, ...d } },
  );
  return { res: json({ id }, 201), ma: 'ok' };
}

async function suaNhom(n: NguPhien, id: string): Promise<KetQua> {
  await quyenSua(n);
  const than = docThan(n);
  const d = docNhom(than);
  const cu = await docDong<DongNhom>(n, 'dm_nhom', id, than['phien_ban'], false);
  await ghi(
    n,
    n.ai,
    'danh_ba.nhom.sua',
    `nhom:${id}`,
    [n.db.prepare('UPDATE dm_nhom SET ten = ?, bieu_tuong = ?, phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?').bind(d.ten, d.bieu_tuong, isoLuc(n.bay), id), danhDau(n)],
    { truoc: { ten: cu.ten, bieu_tuong: cu.bieu_tuong }, sau: { ...d } },
  );
  return xong();
}

async function xoaNhom(n: NguPhien, id: string): Promise<KetQua> {
  await quyenSua(n);
  const cu = await docDong<DongNhom>(n, 'dm_nhom', id, docThan(n)['phien_ban'], false);
  const trong = 'NOT EXISTS (SELECT 1 FROM dm_muc WHERE nhom_id = ? AND xoa_luc IS NULL)';
  if (!(await n.db.prepare(`SELECT 1 AS c WHERE ${trong}`).bind(id).first())) return loi(409, 'nhom-con-muc');
  n.rao.push(...raoChan(n.db, trong, id));
  const luc = isoLuc(n.bay);
  await ghi(n, n.ai, 'danh_ba.nhom.xoa', `nhom:${id}`, [n.db.prepare('UPDATE dm_nhom SET xoa_luc = ?, phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?').bind(luc, luc, id), danhDau(n)], {
    truoc: { khoa: cu.khoa, ten: cu.ten },
  });
  return xong();
}

async function khoiPhucNhom(n: NguPhien, id: string): Promise<KetQua> {
  await quyenSua(n);
  const cu = await docDong<DongNhom>(n, 'dm_nhom', id, docThan(n)['phien_ban'], true);
  await conCho(n, 'dm_nhom', false);
  await ghi(n, n.ai, 'danh_ba.nhom.khoi_phuc', `nhom:${id}`, [n.db.prepare(`UPDATE dm_nhom SET xoa_luc = NULL, thu_tu = ${CUOI_NHOM}, phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?`).bind(isoLuc(n.bay), id), danhDau(n)], {
    sau: { khoa: cu.khoa, ten: cu.ten },
  });
  return xong();
}

async function themMuc(n: NguPhien): Promise<KetQua> {
  await quyenSua(n);
  const d = docMuc(docThan(n));
  await nhomConSong(n, d.nhom, 'nhom-khong-co');
  await conCho(n, 'dm_muc');
  const id = maNgauNhien(12);
  const khoa = `muc-${crypto.randomUUID()}`;
  await ghi(
    n,
    n.ai,
    'danh_ba.muc.them',
    `muc:${id}`,
    [
      n.db
        .prepare(`INSERT INTO dm_muc (id, khoa, nhom_id, ten, mo_ta, url, tu_khoa, sso, an, thu_tu, sua_luc) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ${CUOI_MUC}, ?)`)
        .bind(id, khoa, d.nhom, d.ten, d.mo_ta, d.url, JSON.stringify(d.tu_khoa), Number(d.sso), Number(d.an), d.nhom, isoLuc(n.bay)),
      danhDau(n),
    ],
    { sau: { khoa, ...d } },
  );
  return { res: json({ id }, 201), ma: 'ok' };
}

async function suaMuc(n: NguPhien, id: string): Promise<KetQua> {
  await quyenSua(n);
  const than = docThan(n);
  const d = docMuc(than);
  const cu = await docDong<DongMuc>(n, 'dm_muc', id, than['phien_ban'], false);
  await nhomConSong(n, d.nhom, 'nhom-khong-co');
  // Đổi nhóm ⇒ xếp cuối nhóm mới; giữ nhóm ⇒ giữ chỗ.
  const doiNhom = d.nhom !== cu.nhom_id;
  const thuTu = doiNhom ? CUOI_MUC : 'thu_tu';
  const ts: unknown[] = [d.nhom, d.ten, d.mo_ta, d.url, JSON.stringify(d.tu_khoa), Number(d.sso), Number(d.an)];
  if (doiNhom) ts.push(d.nhom);
  await ghi(
    n,
    n.ai,
    'danh_ba.muc.sua',
    `muc:${id}`,
    [
      n.db
        .prepare(`UPDATE dm_muc SET nhom_id = ?, ten = ?, mo_ta = ?, url = ?, tu_khoa = ?, sso = ?, an = ?, thu_tu = ${thuTu}, phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?`)
        .bind(...ts, isoLuc(n.bay), id),
      danhDau(n),
    ],
    { truoc: { ...noiDungMuc(cu) }, sau: { ...d } },
  );
  return xong();
}

async function xoaMuc(n: NguPhien, id: string): Promise<KetQua> {
  await quyenSua(n);
  const cu = await docDong<DongMuc>(n, 'dm_muc', id, docThan(n)['phien_ban'], false);
  const luc = isoLuc(n.bay);
  await ghi(n, n.ai, 'danh_ba.muc.xoa', `muc:${id}`, [n.db.prepare('UPDATE dm_muc SET xoa_luc = ?, phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?').bind(luc, luc, id), danhDau(n)], {
    truoc: { khoa: cu.khoa, ...noiDungMuc(cu) },
  });
  return xong();
}

async function khoiPhucMuc(n: NguPhien, id: string): Promise<KetQua> {
  await quyenSua(n);
  const cu = await docDong<DongMuc>(n, 'dm_muc', id, docThan(n)['phien_ban'], true);
  // Luật kiểm liên kết có thể đã chặt hơn kể từ lúc xoá.
  const ket = chuLienKetHopLe(cu.url) ? kiemUrl(cu.url) : 'cu-phap';
  if (ket !== 'dat') return loi(400, `url-${ket}`);
  await nhomConSong(n, cu.nhom_id, 'nhom-da-xoa');
  await conCho(n, 'dm_muc', false);
  await ghi(
    n,
    n.ai,
    'danh_ba.muc.khoi_phuc',
    `muc:${id}`,
    [n.db.prepare(`UPDATE dm_muc SET xoa_luc = NULL, thu_tu = ${CUOI_MUC}, phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?`).bind(cu.nhom_id, isoLuc(n.bay), id), danhDau(n)],
    { sau: { khoa: cu.khoa, ...noiDungMuc(cu) } },
  );
  return xong();
}

// Chuyển một dòng tới vị trí mới trong danh sách chưa xoá cùng cấp rồi đánh số lại cả danh sách bằng MỘT câu lệnh.
// Rào chắn: thứ tự đã đọc phải còn nguyên lúc ghi (người khác vừa thêm/xoá/sắp ⇒ 409).
async function chuyenCho(n: NguPhien, bang: Bang, id: string): Promise<KetQua> {
  await quyenSua(n);
  const than = docThan(n);
  const viTri = soNguyen(than['vi_tri'], 0, 'vi-tri');
  const cu = await docDong<DongNhom | DongMuc>(n, bang, id, than['phien_ban'], false);
  const cha = 'nhom_id' in cu ? cu.nhom_id : null;
  const loc = bang === 'dm_muc' ? 'AND nhom_id IS ?1' : 'AND ?1 IS NULL';
  const sqlDs = `SELECT json_group_array(id) FROM (SELECT id FROM ${bang} WHERE xoa_luc IS NULL ${loc} ORDER BY thu_tu, id)`;
  const doc = await n.db.prepare(`SELECT (${sqlDs}) AS v`).bind(cha).first<{ v: string }>();
  const truoc = doc?.v ?? '[]';
  const ds = (JSON.parse(truoc) as string[]).filter((x) => x !== id);
  if (viTri > ds.length) return loi(400, 'vi-tri');
  ds.splice(viTri, 0, id);
  const sau = JSON.stringify(ds);
  if (sau === truoc) return loi(409, 'khong-doi');
  // Đánh số lại có thể ghi cả danh sách: tính vào trần ngày theo số dòng (mỗi lượt sửa thường ghi khoảng 10 dòng, kể cả chỉ mục và kiểm toán).
  n.rao.push(n.db.prepare(CONG_DEM).bind(await khoaDem(n, 'nhap-ngay'), dauNgay(n.bay), Math.ceil(ds.length / 10)));
  n.rao.push(...raoChan(n.db, `(${sqlDs}) = ?2`, cha, truoc));
  const loai = bang === 'dm_nhom' ? 'nhom' : 'muc';
  await ghi(
    n,
    n.ai,
    `danh_ba.${loai}.vi_tri`,
    `${loai}:${id}`,
    [
      // Chỉ ghi dòng thật sự đổi số.
      n.db.prepare(`UPDATE ${bang} SET thu_tu = j.key FROM json_each(?1) j WHERE ${bang}.id = j.value AND ${bang}.thu_tu <> j.key`).bind(sau),
      n.db.prepare(`UPDATE ${bang} SET phien_ban = phien_ban + 1, sua_luc = ? WHERE id = ?`).bind(isoLuc(n.bay), id),
      danhDau(n),
    ],
    { sau: { khoa: cu.khoa, vi_tri: viTri } },
  );
  return xong();
}

const ID = '([A-Za-z0-9_-]{16})';
const theoId = (duoi: string) => new RegExp(`^/api/danh-ba/${duoi}$`);

export const DUONG_DANH_BA: readonly DuongPhien[] = [
  ['GET', /^\/api\/danh-ba$/, (n) => xem(n)],
  ['POST', /^\/api\/danh-ba\/nhom$/, (n) => themNhom(n)],
  ['POST', theoId(`nhom/${ID}`), (n, m) => suaNhom(n, m[1] ?? '')],
  ['POST', theoId(`nhom/${ID}/xoa`), (n, m) => xoaNhom(n, m[1] ?? '')],
  ['POST', theoId(`nhom/${ID}/khoi-phuc`), (n, m) => khoiPhucNhom(n, m[1] ?? '')],
  ['POST', theoId(`nhom/${ID}/vi-tri`), (n, m) => chuyenCho(n, 'dm_nhom', m[1] ?? '')],
  ['POST', /^\/api\/danh-ba\/muc$/, (n) => themMuc(n)],
  ['POST', theoId(`muc/${ID}`), (n, m) => suaMuc(n, m[1] ?? '')],
  ['POST', theoId(`muc/${ID}/xoa`), (n, m) => xoaMuc(n, m[1] ?? '')],
  ['POST', theoId(`muc/${ID}/khoi-phuc`), (n, m) => khoiPhucMuc(n, m[1] ?? '')],
  ['POST', theoId(`muc/${ID}/vi-tri`), (n, m) => chuyenCho(n, 'dm_muc', m[1] ?? '')],
];
