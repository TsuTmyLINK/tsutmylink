// Phát hành, khôi phục, duyệt khôi phục, đóng băng Danh bạ (QT3 PR3b, ADR-0019 mục 2.3-2.4). Danh tính, CSRF, tần suất API đã kiểm ở api.ts.
// Mọi đường ghi ở đây là đường NHẠY (`/nhay/api/`, ADR-0020): quyền (L4) + tư cách người phát hành, phiên Access ngắn + băm hành động (L6-A),
// luật hai người, đóng băng, trần toàn hệ,
// rồi ghi yêu cầu + kiểm toán trong MỘT lô có rào chắn và chuyển MÃ yêu cầu cho Worker ký. Worker ký tự kiểm lại tất cả (không tin bên này).
import { bamNoiDung, docNhap, dkDuoiTran, haiBanCuoi, kiemNoiDung, SQL_DONG_BANG, SQL_HAI_NGUOI, SQL_KHOI_PHUC_MOT_MINH, SQL_NGUOI_PHAT_HANH, SQL_NHAP_CHUA_DUYET, type MucPhat, type NoiDung } from '../../ky/luat';
import { dungJson, LoiDinhDang } from '../../ky/dinh-dang';
import { capNhatCoHaiNguoi, kiemHanhDong, LA_NGUOI_PHAT_HANH, lyDo, nguoiPhatHanh } from '../api';
import { docThan, ghi, loi, raoChan, type DuongPhien, type KetQua, type NguPhien } from '../chung';
import wasm from '../gen/kiem-url.wasm';
import { taoBoKiemUrl } from '../kiem-url';
import { json } from '../phan-hoi';
import { duoc } from '../quyen';
import { vuotTran } from '../tan-suat';
import { isoLuc, maNgauNhien, msTuIso } from '../tien-ich';

const kiemUrl = taoBoKiemUrl(wasm);

// Khôi phục chờ người thứ hai tối đa 24 giờ; mỗi người tối đa 3 yêu cầu chờ (chống dồn yêu cầu che mất yêu cầu thật).
export const HAN_CHO_DUYET_MS = 24 * 60 * 60 * 1000;
const CHO_DUYET_TOI_DA = 3;

const dung = async (n: NguPhien, sql: string, ...ts: unknown[]) => (await n.db.prepare(`SELECT (${sql}) AS v`).bind(...ts).first<{ v: number }>())?.v === 1;

// Quyền + tư cách người phát hành, kèm rào chắn để tư cách còn nguyên lúc ghi.
async function nguoiPhat(n: NguPhien, hd: 'danh_ba.phat_hanh' | 'danh_ba.dong_bang'): Promise<void> {
  if (!duoc(n.tk.vai_tro, hd)) loi(403, 'khong-du-quyen');
  if (!n.env.KY && hd === 'danh_ba.phat_hanh') loi(503, 'ky-chua-bat');
  await capNhatCoHaiNguoi(n.db, n.bay);
  if (!(await nguoiPhatHanh(n.db)).has(n.tk.tai_khoan_id)) loi(403, 'khong-phai-nguoi-phat-hanh');
  n.rao.push(...raoChan(n.db, LA_NGUOI_PHAT_HANH, n.tk.tai_khoan_id));
}

// Trần toàn hệ (ADR-0019 mục 2.3). Vượt ⇒ 429; chỉ lượt đầu tiên vượt trong giờ ghi kiểm toán (kẻ dò không làm phình chuỗi).
async function trongTran(n: NguPhien, loai: 'phat_hanh' | 'khoi_phuc'): Promise<void> {
  const dk = dkDuoiTran(loai, n.bay, false);
  if (await dung(n, dk.sql, ...dk.ts)) {
    n.rao.push(...raoChan(n.db, dk.sql, ...dk.ts));
    return;
  }
  const kq = await vuotTran(n.db, { nhom: `tran-${loai}`, tran: 0, cuaSoGiay: 3600 }, ['he-thong'], n.bay);
  if (kq.lanDau) await ghi(n, n.ai, 'tan_suat.vuot', `nhom:${loai}`, []);
  loi(429, 'qua-tran');
}

function bamHop(v: unknown): string {
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) return loi(400, 'bam');
  return v;
}

// Gửi MÃ yêu cầu cho Worker ký (không gửi nội dung). Kết quả của Worker ký trả nguyên mã lỗi cho giao diện.
async function goiKy(n: NguPhien, id: string): Promise<KetQua> {
  const ky = n.env.KY;
  if (!ky) return loi(503, 'ky-chua-bat');
  const res = await ky.fetch('https://ky.noi-bo/phat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ yeu_cau_id: id }) });
  type TraLoi = { so?: number; loi?: string; canh_bao?: string };
  const j: TraLoi = await res.json<TraLoi>().catch(() => ({ loi: 'ky-tra-loi-hong' }));
  if (res.ok && typeof j.so === 'number') return { res: json({ so: j.so, yeu_cau: id, ...(j.canh_bao ? { canh_bao: j.canh_bao } : {}) }), ma: 'ok' };
  return { res: json({ loi: j.loi ?? 'ky-that-bai', yeu_cau: id }, res.ok ? 502 : res.status), ma: j.loi ?? 'ky-that-bai' };
}

// Cho sổ khớp với bản THẬT đang phục vụ trên R2 trước khi xét phát hành/khôi phục; trả số của bản đó (null = chưa có bản nào).
async function doiSoat(n: NguPhien): Promise<number | null> {
  const r = await n.env.KY?.fetch('https://ky.noi-bo/doi-soat', { method: 'POST' });
  if (!r?.ok) return loi(502, 'ky-that-bai');
  return (await r.json<{ so: number | null }>()).so;
}

// ---------- Xem trước + khác biệt ----------

interface KhacBiet {
  them: string[];
  sua: string[];
  xoa: string[];
  // Tên mục bị xoá (theo khoá) lấy từ bản đang phục vụ: nháp không còn mục đó nên giao diện không tự tra được.
  ten_xoa: Record<string, string>;
  doi_mien: { khoa: string; cu: string; moi: string }[];
}

const mien = (u: unknown) => {
  try {
    return new URL(String(u)).host;
  } catch {
    return '';
  }
};

// So theo nội dung, không theo thứ tự khoá (bản trên R2 là JSON chuẩn hoá, khoá đã sắp).
const chuan = (o: MucPhat) => JSON.stringify(o, Object.keys(o).sort());

function khacBiet(cu: NoiDung | null, moi: NoiDung): KhacBiet {
  const truoc = new Map((cu?.muc ?? []).map((m) => [m.khoa, m]));
  const kq: KhacBiet = { them: [], sua: [], xoa: [], ten_xoa: {}, doi_mien: [] };
  for (const m of moi.muc) {
    const c = truoc.get(m.khoa);
    truoc.delete(m.khoa);
    if (!c) kq.them.push(m.khoa);
    else if (chuan(c) !== chuan(m)) kq.sua.push(m.khoa);
    if (c && mien(c.url) !== mien(m.url)) kq.doi_mien.push({ khoa: m.khoa, cu: mien(c.url), moi: mien(m.url) });
  }
  kq.xoa = [...truoc.keys()];
  kq.ten_xoa = Object.fromEntries([...truoc].map(([k, m]) => [k, m.ten]));
  return kq;
}

async function docTuKy(n: NguPhien, duong: string): Promise<(NoiDung & { so: number }) | null> {
  if (!n.env.KY) return null;
  const res = await n.env.KY.fetch(`https://ky.noi-bo/${duong}`);
  if (res.status === 404) return null;
  if (!res.ok) return loi(502, 'ky-that-bai');
  return res.json<NoiDung & { so: number }>();
}

// Xem một bản cũ trước khi khôi phục/duyệt khôi phục: nội dung, khác biệt so với bản đang phục vụ, kết quả bộ kiểm HIỆN HÀNH.
async function xemBan(n: NguPhien, so: number): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.xem')) return loi(403, 'khong-du-quyen');
  if (!n.env.KY) return loi(503, 'ky-chua-bat');
  const dong = await n.db.prepare('SELECT trang_thai, hong FROM ban_phat WHERE so = ?').bind(so).first<{ trang_thai: string; hong: number }>();
  if (!dong) return loi(404, 'khong-co');
  const [ban, hien] = await Promise.all([docTuKy(n, `ban/${String(so)}`), docTuKy(n, 'hien-hanh')]);
  if (!ban) return loi(404, 'khong-co');
  const nd = { nhom: ban.nhom, muc: ban.muc };
  return { res: json({ so, trang_thai: dong.trang_thai, hong: dong.hong === 1, noi_dung: nd, loi: kiemNoiDung(nd, kiemUrl), hien_hanh_so: hien?.so ?? null, khac_biet: khacBiet(hien, nd) }), ma: 'ok' };
}

async function xemTruoc(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.xem')) return loi(403, 'khong-du-quyen');
  const { nd } = await docNhap(n.db);
  const loiNd = kiemNoiDung(nd, kiemUrl);
  let quaLon = false;
  try {
    dungJson({ so: 1, phatLuc: '2000-01-01T00:00:00Z', nhom: nd.nhom as unknown as Record<string, unknown>[], muc: nd.muc as unknown as Record<string, unknown>[] });
  } catch (e) {
    if (!(e instanceof LoiDinhDang)) throw e;
    quaLon = true;
  }
  const [hien, hai, dongBang, nguoiSua, an] = await Promise.all([
    docTuKy(n, 'hien-hanh'),
    dung(n, SQL_HAI_NGUOI),
    dung(n, SQL_DONG_BANG),
    n.db.prepare('SELECT tai_khoan_id FROM dm_nguoi_sua').all<{ tai_khoan_id: string }>(),
    n.db.prepare('SELECT khoa, ten, url, sua_luc FROM dm_muc WHERE xoa_luc IS NULL AND an = 1 ORDER BY sua_luc DESC, id').all(),
  ]);
  const bam = await bamNoiDung(nd);
  const [trungHong, conNguoi] = await Promise.all([
    n.db.prepare('SELECT MAX(so) AS so FROM ban_phat WHERE hong = 1 AND bam = ?').bind(bam).first<{ so: number | null }>(),
    dung(n, `EXISTS (SELECT 1 FROM (${SQL_NGUOI_PHAT_HANH}) p WHERE p.id NOT IN (SELECT tai_khoan_id FROM dm_nguoi_sua)
      AND NOT ((${SQL_NHAP_CHUA_DUYET}) AND p.id IN (SELECT id FROM tai_khoan WHERE vai_tro = 'chu')))`),
  ]);
  const toiDaSua = nguoiSua.results.some((x) => x.tai_khoan_id === n.tk.tai_khoan_id);
  return {
    res: json({
      bam,
      noi_dung: nd,
      loi: loiNd,
      qua_lon: quaLon,
      // Mục ẩn không vào bản phát nhưng nằm trong nháp: người phát phải thấy (bỏ ẩn sau này là nội dung đó lên thẳng).
      muc_an: an.results,
      hien_hanh_so: hien?.so ?? null,
      khac_biet: khacBiet(hien, nd),
      hai_nguoi: hai,
      dong_bang: dongBang,
      // Giao diện báo trước "bạn đã sửa nháp, cần người khác phát hành" thay vì để người dùng bấm rồi mới bị từ chối.
      toi_da_sua: toiDaSua,
      // Nháp trùng nội dung một bản đã đánh dấu hỏng (vd. vừa bị rút mà chưa sửa nháp).
      trung_ban_hong: trungHong?.so ?? null,
      // Luật hai người mà mọi người phát hành đều đã sửa nháp ⇒ không ai phát được, cần thêm người phát hành.
      con_nguoi_phat_duoc: !hai || conNguoi,
    }),
    ma: 'ok',
  };
}

async function dsBanPhat(n: NguPhien): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.xem')) return loi(403, 'khong-du-quyen');
  const [ban, cho] = await Promise.all([
    n.db
      .prepare(
        `SELECT b.so, b.loai, b.trang_thai, b.so_goc, b.tu_duyet, b.hong, b.ly_do, b.phat_luc, p.ten AS phat_boi, d.ten AS duyet_boi
         FROM ban_phat b LEFT JOIN tai_khoan p ON p.id = b.phat_boi LEFT JOIN tai_khoan d ON d.id = b.duyet_boi ORDER BY b.so DESC LIMIT 100`,
      )
      .all(),
    n.db
      .prepare(
        `SELECT y.id, y.so_goc, y.ly_do, y.tao_luc, p.ten AS phat_boi FROM yeu_cau_phat y LEFT JOIN tai_khoan p ON p.id = y.phat_boi
         WHERE y.trang_thai = 'cho_duyet' AND y.tao_luc > ? ORDER BY y.tao_luc DESC LIMIT 100`,
      )
      .bind(isoLuc(n.bay - HAN_CHO_DUYET_MS))
      .all(),
  ]);
  return { res: json({ ban_phat: ban.results, cho_duyet: cho.results }), ma: 'ok' };
}

// ---------- Phát hành nháp ----------

async function phatHanh(n: NguPhien): Promise<KetQua> {
  await nguoiPhat(n, 'danh_ba.phat_hanh');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const bam = bamHop(than['bam']);
  // Bắt buộc nói rõ bản đang phục vụ có hỏng không (bản này thay để sửa lỗi): bản hỏng không ai đưa lại một mình được.
  const truocHong = than['ban_truoc_hong'];
  if (typeof truocHong !== 'boolean') return loi(400, 'ban-truoc-hong');
  // Khai báo trên gắn với ĐÚNG bản người bấm đã thấy ở xem trước: có bản khác lên chen giữa ⇒ từ chối, không đánh dấu nhầm bản.
  const thay = than['hien_hanh_so'];
  if (thay !== null && (typeof thay !== 'number' || !Number.isSafeInteger(thay))) return loi(400, 'hien-hanh-so');
  // Chưa có bản nào đang phục vụ thì không có gì để khai hỏng (vd. tệp R2 vừa bị xoá tay: đánh dấu bản cũ qua `ban-phat/{so}/hong`).
  if (truocHong && thay === null) return loi(400, 'ban-truoc-hong');
  if (await dung(n, SQL_DONG_BANG)) return loi(409, 'dong-bang');
  // Số lớn nhất trong sổ chỉ dùng để phát hiện bản khác chen vào, KHÔNG so với số trên R2: runbook rút bản bằng tay có thể để R2 ở số cũ hơn sổ.
  // Đọc sổ giữa hai lần hỏi R2 (R2 luôn được ghi trước sổ): bản chen vào trước lúc đọc sổ thì lần hỏi thứ hai thấy ngay.
  await doiSoat(n);
  const soCuoi = (await n.db.prepare("SELECT IFNULL(MAX(so), 0) AS m FROM ban_phat WHERE trang_thai = 'da_phat'").first<{ m: number }>())?.m ?? 0;
  if ((await doiSoat(n)) !== thay) return loi(409, 'ban-hien-hanh-da-doi');
  const hai = await dung(n, SQL_HAI_NGUOI);
  const { nd } = await docNhap(n.db);
  // Lời duyệt gắn với băm nháp người bấm đã xem: nháp đổi sau khi xem ⇒ từ chối.
  if ((await bamNoiDung(nd)) !== bam) return loi(409, 'nhap-da-doi');
  if (kiemNoiDung(nd, kiemUrl).length > 0) return loi(422, 'noi-dung');
  const me = n.tk.tai_khoan_id;
  if (hai) {
    // Luật hai người: người bấm phát hành không được là người đã sửa nháp kể từ bản phát trước.
    if (await n.db.prepare('SELECT 1 AS c FROM dm_nguoi_sua WHERE tai_khoan_id = ?').bind(me).first()) return loi(403, 'tu-sua-tu-phat');
    if (n.tk.vai_tro === 'chu' && (await dung(n, SQL_NHAP_CHUA_DUYET))) return loi(403, 'nhap-can-nguoi-khac');
  }
  await trongTran(n, 'phat_hanh');
  await kiemHanhDong(n, than['bam_hanh_dong'], 'danh_ba.phat_hanh', 'nhap', { bam, ban_truoc_hong: truocHong ? '1' : '0', hien_hanh_so: String(thay ?? '') });
  n.rao.push(...raoChan(n.db, "(SELECT IFNULL(MAX(so), 0) FROM ban_phat WHERE trang_thai = 'da_phat') = ?", soCuoi));
  // Rào chắn: không bị đóng băng, luật hai người không đổi, (khi hai người) vẫn chưa sửa nháp - tất cả xét lại trong giao dịch ghi.
  n.rao.push(...raoChan(n.db, `NOT (${SQL_DONG_BANG}) AND (${SQL_HAI_NGUOI}) = ?`, hai ? 1 : 0));
  if (hai) n.rao.push(...raoChan(n.db, 'NOT EXISTS (SELECT 1 FROM dm_nguoi_sua WHERE tai_khoan_id = ?)', me));
  const id = maNgauNhien(12);
  const luc = isoLuc(n.bay);
  await ghi(
    n,
    n.ai,
    'danh_ba.phat_hanh',
    `yeu_cau:${id}`,
    [
      n.db
        .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, phat_boi, tu_duyet, ly_do, tao_luc, san_luc, trang_thai) VALUES (?, 'phat_hanh', ?, ?, ?, ?, ?, ?, 'san_sang')")
        .bind(id, bam, me, hai ? 0 : 1, ly, luc, luc),
      ...(truocHong ? [n.db.prepare("UPDATE ban_phat SET hong = 1 WHERE so = ? AND trang_thai = 'da_phat'").bind(thay)] : []),
    ],
    { lyDo: ly, sau: { bam, tu_duyet: !hai, ban_truoc_hong: truocHong, hien_hanh_so: thay } },
  );
  return goiKy(n, id);
}

// ---------- Khôi phục phiên bản cũ (phát lại nội dung cũ với số MỚI) ----------

async function khoiPhuc(n: NguPhien): Promise<KetQua> {
  await nguoiPhat(n, 'danh_ba.phat_hanh');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const soGoc = than['so_goc'];
  if (typeof soGoc !== 'number' || !Number.isSafeInteger(soGoc) || soGoc < 1) return loi(400, 'so-goc');
  const soPhucVu = await doiSoat(n);
  const goc = await n.db.prepare("SELECT bam FROM ban_phat WHERE so = ? AND trang_thai = 'da_phat'").bind(soGoc).first<{ bam: string }>();
  if (!goc) return loi(404, 'khong-co');
  const { hienHanh } = await haiBanCuoi(n.db);
  // Cả sổ lẫn kho phát phải cùng là bản này: kho mất tệp hoặc bị ghi đè bằng bản khác thì phải khôi phục được về chính bản sổ đang coi là hiện hành.
  if (hienHanh?.so === soGoc && soPhucVu === soGoc) return loi(409, 'dang-phuc-vu');
  const me = n.tk.tai_khoan_id;
  const hai = await dung(n, SQL_HAI_NGUOI);
  // Một mình: khi chưa có luật hai người, hoặc rút bản PHÁT HÀNH đang phục vụ về ĐÚNG bản liền trước do người KHÁC duyệt (cả khi đóng băng).
  // Sổ lệch kho phát thì Worker ký không cho rút một mình: rơi thẳng sang đề nghị cho người thứ hai.
  const motMinh = !hai || (soPhucVu === hienHanh?.so && (await dung(n, SQL_KHOI_PHUC_MOT_MINH, soGoc, me)));
  await kiemHanhDong(n, than['bam_hanh_dong'], 'danh_ba.khoi_phuc', `ban:${String(soGoc)}`, {});
  n.rao.push(...raoChan(n.db, `(${SQL_HAI_NGUOI}) = ?`, hai ? 1 : 0));
  const id = maNgauNhien(12);
  const luc = isoLuc(n.bay);
  if (motMinh) {
    await trongTran(n, 'khoi_phuc');
    if (hai) n.rao.push(...raoChan(n.db, SQL_KHOI_PHUC_MOT_MINH, soGoc, me));
    await ghi(
      n,
      n.ai,
      'danh_ba.khoi_phuc',
      `yeu_cau:${id}`,
      [
          n.db
          .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, so_goc, phat_boi, tu_duyet, ly_do, tao_luc, san_luc, trang_thai) VALUES (?, 'khoi_phuc', ?, ?, ?, ?, ?, ?, ?, 'san_sang')")
          .bind(id, goc.bam, soGoc, me, hai ? 0 : 1, ly, luc, luc),
      ],
      { lyDo: ly, sau: { so_goc: soGoc, tu_duyet: !hai } },
    );
    return goiKy(n, id);
  }
  const dangCho = `(SELECT COUNT(*) FROM yeu_cau_phat WHERE phat_boi = ? AND trang_thai = 'cho_duyet' AND tao_luc > ?) < ${String(CHO_DUYET_TOI_DA)}`;
  const moc = isoLuc(n.bay - HAN_CHO_DUYET_MS);
  if (!(await dung(n, dangCho, me, moc))) return loi(409, 'qua-nhieu-yeu-cau-cho');
  n.rao.push(...raoChan(n.db, dangCho, me, moc));
  await ghi(
    n,
    n.ai,
    'danh_ba.khoi_phuc.de_nghi',
    `yeu_cau:${id}`,
    [
      n.db
        .prepare("INSERT INTO yeu_cau_phat (id, loai, bam, so_goc, phat_boi, tu_duyet, ly_do, tao_luc, trang_thai) VALUES (?, 'khoi_phuc', ?, ?, ?, 0, ?, ?, 'cho_duyet')")
        .bind(id, goc.bam, soGoc, me, ly, luc),
    ],
    { lyDo: ly, sau: { so_goc: soGoc } },
  );
  return { res: json({ yeu_cau: id, cho_duyet: true }, 202), ma: 'cho-duyet' };
}

// Đánh dấu một bản là hỏng: khôi phục về nó luôn cần hai người, không có đường bỏ dấu. Một người làm được, nên kẻ chiếm một tài khoản cũng
// chặn được đường rút một mình (ADR-0019 mục 2.3) ⇒ đường nhạy + băm gắn đúng số bản.
async function danhDauHong(n: NguPhien, so: number): Promise<KetQua> {
  await nguoiPhat(n, 'danh_ba.phat_hanh');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const b = await n.db.prepare("SELECT hong FROM ban_phat WHERE so = ? AND trang_thai = 'da_phat'").bind(so).first<{ hong: number }>();
  if (!b) return loi(404, 'khong-co');
  if (b.hong === 1) return loi(409, 'da-danh-dau');
  await kiemHanhDong(n, than['bam_hanh_dong'], 'danh_ba.ban_hong', `ban:${String(so)}`, {});
  await ghi(n, n.ai, 'danh_ba.ban_hong', `ban:${String(so)}`, [n.db.prepare('UPDATE ban_phat SET hong = 1 WHERE so = ?').bind(so)], { lyDo: ly, truoc: { hong: 0 }, sau: { hong: 1 } });
  return { res: json({ ok: true }), ma: 'ok' };
}

interface YeuCauCho {
  id: string;
  so_goc: number;
  phat_boi: string;
  tao_luc: string;
  trang_thai: string;
}

async function yeuCauCho(n: NguPhien, id: string): Promise<YeuCauCho> {
  const r = await n.db.prepare("SELECT id, so_goc, phat_boi, tao_luc, trang_thai FROM yeu_cau_phat WHERE id = ? AND loai = 'khoi_phuc'").bind(id).first<YeuCauCho>();
  if (!r) return loi(404, 'khong-co');
  if (r.trang_thai !== 'cho_duyet') return loi(409, 'trang-thai');
  if (n.bay >= msTuIso(r.tao_luc) + HAN_CHO_DUYET_MS) return loi(409, 'yeu-cau-het-han');
  return r;
}

// Người phát hành THỨ HAI duyệt khôi phục ⇒ ký ngay (bộ kiểm URL hiện hành chạy lại ở Worker ký).
async function duyetKhoiPhuc(n: NguPhien, id: string): Promise<KetQua> {
  await nguoiPhat(n, 'danh_ba.phat_hanh');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const yc = await yeuCauCho(n, id);
  if (yc.phat_boi === n.tk.tai_khoan_id) return loi(403, 'tu-duyet');
  await trongTran(n, 'khoi_phuc');
  await kiemHanhDong(n, than['bam_hanh_dong'], 'danh_ba.duyet', id, { so_goc: String(yc.so_goc) });
  n.rao.push(...raoChan(n.db, "(SELECT trang_thai FROM yeu_cau_phat WHERE id = ?) = 'cho_duyet'", id));
  await ghi(
    n,
    n.ai,
    'danh_ba.khoi_phuc.duyet',
    `yeu_cau:${id}`,
    [n.db.prepare("UPDATE yeu_cau_phat SET duyet_boi = ?, trang_thai = 'san_sang', san_luc = ? WHERE id = ?").bind(n.tk.tai_khoan_id, isoLuc(n.bay), id)],
    { lyDo: ly, sau: { so_goc: yc.so_goc } },
  );
  return goiKy(n, id);
}

// Huỷ yêu cầu chờ: chính người yêu cầu hoặc bất kỳ người phát hành nào.
async function huyYeuCau(n: NguPhien, id: string): Promise<KetQua> {
  if (!duoc(n.tk.vai_tro, 'danh_ba.phat_hanh')) return loi(403, 'khong-du-quyen');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  const yc = await yeuCauCho(n, id);
  await kiemHanhDong(n, than['bam_hanh_dong'], 'danh_ba.huy_yeu_cau', id, { so_goc: String(yc.so_goc) });
  if (yc.phat_boi !== n.tk.tai_khoan_id) {
    if (!(await nguoiPhatHanh(n.db)).has(n.tk.tai_khoan_id)) return loi(403, 'khong-du-quyen');
    n.rao.push(...raoChan(n.db, LA_NGUOI_PHAT_HANH, n.tk.tai_khoan_id));
  }
  n.rao.push(...raoChan(n.db, "(SELECT trang_thai FROM yeu_cau_phat WHERE id = ?) = 'cho_duyet'", id));
  await ghi(n, n.ai, 'danh_ba.khoi_phuc.huy', `yeu_cau:${id}`, [n.db.prepare("UPDATE yeu_cau_phat SET trang_thai = 'huy', ket_qua = 'huy-tay' WHERE id = ?").bind(id)], { lyDo: ly });
  return { res: json({ ok: true }), ma: 'ok' };
}

// ---------- Đóng băng khẩn cấp ----------
// Bất kỳ người phát hành nào, không cần duyệt (vẫn đường nhạy + băm hành động): bật cờ, huỷ yêu cầu phát hành nội dung mới còn treo.
// Từ QT2b không còn phiên riêng để thu hồi: nghi bị chiếm thì thu hồi phiên Access ở bảng điều khiển (runbook) + khoá tài khoản. Khôi phục vẫn làm được. Gỡ: api.ts `goDongBang` (người phát hành khác duyệt).
async function dongBang(n: NguPhien): Promise<KetQua> {
  await nguoiPhat(n, 'danh_ba.dong_bang');
  const than = docThan(n);
  const ly = lyDo(than['ly_do']);
  if (await dung(n, SQL_DONG_BANG)) return loi(409, 'da-dong-bang');
  await kiemHanhDong(n, than['bam_hanh_dong'], 'danh_ba.dong_bang', 'he-thong', {});
  const luc = isoLuc(n.bay);
  await ghi(
    n,
    n.ai,
    'danh_ba.dong_bang',
    'co:dong_bang',
    [
      n.db.prepare("INSERT INTO co_he_thong (khoa, gia_tri, sua_luc) VALUES ('dong_bang', '1', ?) ON CONFLICT (khoa) DO UPDATE SET gia_tri = '1', sua_luc = excluded.sua_luc").bind(luc),
      n.db.prepare("UPDATE yeu_cau_phat SET trang_thai = 'huy', ket_qua = 'dong-bang' WHERE loai = 'phat_hanh' AND trang_thai IN ('san_sang', 'dang_ky')"),
      // Đề nghị gỡ của lần đóng băng TRƯỚC không dùng được cho lần này (đề nghị còn gắn mốc đóng băng - api.ts).
      n.db.prepare("UPDATE de_nghi SET trang_thai = 'huy' WHERE hanh_dong = 'he_thong.go_dong_bang' AND trang_thai IN ('cho_duyet', 'da_duyet')"),
    ],
    { lyDo: ly, truoc: { gia_tri: '0' }, sau: { gia_tri: '1' } },
  );
  return { res: json({ ok: true }), ma: 'ok' };
}

const ID = '([A-Za-z0-9_-]{16})';

export const DUONG_PHAT_HANH: readonly DuongPhien[] = [
  ['GET', /^\/api\/danh-ba\/xem-truoc$/, (n) => xemTruoc(n)],
  ['GET', /^\/api\/danh-ba\/ban-phat$/, (n) => dsBanPhat(n)],
  ['GET', /^\/api\/danh-ba\/ban-phat\/([1-9]\d{0,14})$/, (n, m) => xemBan(n, Number(m[1]))],
  ['POST', /^\/api\/danh-ba\/ban-phat\/([1-9]\d{0,14})\/hong$/, (n, m) => danhDauHong(n, Number(m[1])), 'nhay'],
  ['POST', /^\/api\/danh-ba\/phat-hanh$/, (n) => phatHanh(n), 'nhay'],
  ['POST', /^\/api\/danh-ba\/khoi-phuc$/, (n) => khoiPhuc(n), 'nhay'],
  ['POST', new RegExp(`^/api/danh-ba/yeu-cau/${ID}/duyet$`), (n, m) => duyetKhoiPhuc(n, m[1] ?? ''), 'nhay'],
  ['POST', new RegExp(`^/api/danh-ba/yeu-cau/${ID}/huy$`), (n, m) => huyYeuCau(n, m[1] ?? ''), 'nhay'],
  ['POST', /^\/api\/danh-ba\/dong-bang$/, (n) => dongBang(n), 'nhay'],
];
