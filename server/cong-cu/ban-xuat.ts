// Bản xuất trao cho đơn vị khi ngừng sử dụng (thoả thuận Điều 5; docs/PLAN.md N4). Chạy trên máy người vận hành, KHÔNG nằm trong Worker.
// Vào: bản sao lưu đã giải mã age (còn nén gzip) + tệp mã hoá trên R2 + KEK. Ra: một tệp ZIP mã hoá AES-256 (mở bằng 7-Zip) gồm trang HTML xem khi không
// có mạng, CSV từng bảng, tệp gốc và bảng kê SHA-256. Bản rõ không chạm đĩa. Tên tệp trong ZIP không mã hoá được ⇒ chỉ dùng tên trung tính (tep/0001.pdf).
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { type Reader, TextReader, TextWriter, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { BamBan, type DauBan, type O, docBan, dongBang, dongO } from '../src/ban-sao-luu';
import { type BocDek, docKek, moBocDek } from '../src/khoa-du-lieu';
import { LUOC_DO } from '../src/luoc-do';
import { giaiMaTep } from '../src/ma-hoa-tep';

type Dong = Record<string, O>;

export interface NguonXuat {
  // Bản sao lưu đã giải mã age.
  banSaoLuu: ReadableStream<Uint8Array>;
  // Băm nội dung ghi ở D1 lúc sao lưu.
  bam: string;
  donVi: string;
  kek: string;
  taiTep: (khoaR2: string) => Promise<ReadableStream<Uint8Array>>;
  matKhau: string;
  luc: number;
  // Đơn vị chưa ngừng: dữ liệu còn đổi, gói chỉ để thử.
  thu: boolean;
}

export interface KetQuaXuat {
  van_ban: number;
  tep: number;
  co_tep: number;
}

// Danh sách CHO PHÉP: bảng hoặc cột mới thêm vào lược đồ không tự lọt ra. Bỏ hẳn: khoá dữ liệu, khoá và địa chỉ đánh thức của thiết bị, bộ đếm, nhật
// ký đồng bộ.
export const COT_XUAT: Readonly<Record<string, readonly string[]>> = {
  don_vi: ['id', 'ten', 'cau_hinh_nhac'],
  bo_phan: ['id', 'ten', 'thu_tu', 'da_xoa'],
  tai_khoan: ['id', 'ho_ten', 'chuc_vu', 'bo_phan', 'vai_tro', 'phu_trach', 'trang_thai', 'xoa_luc'],
  thiet_bi: ['id', 'tai_khoan', 'ten', 'nen_tang', 'trang_thai', 'tao_luc', 'dang_nhap_luc'],
  van_ban: [
    ...['id', 'chieu', 'so_ky_hieu', 'ngay_ban_hanh', 'ngay_den', 'co_quan_ban_hanh', 'trich_yeu', 'do_khan', 'ghi_chu_so', 'bo_phan_chu_tri', 'nguoi_chu_tri'],
    ...['bo_phan_phoi_hop', 'nguoi_phoi_hop', 'lanh_dao_chi_dao', 'y_kien_chi_dao', 'han_xu_ly', 'ket_qua_du_kien', 'chia_se', 'trang_thai'],
    ...['tien_do_phan_tram', 'ghi_chu_tien_do', 'ngay_hoan_thanh', 'ket_qua', 'tao_luc', 'nguoi_tao', 'xoa_luc', 'nguoi_xoa'],
  ],
  gia_han: ['id', 'van_ban', 'nguoi_de_nghi', 'han_de_nghi', 'ly_do', 'trang_thai', 'nguoi_duyet'],
  nhac: ['id', 'van_ban', 'nguoi_nhan', 'moc', 'ngay', 'da_toi', 'da_xem'],
  don_doc: ['id', 'van_ban', 'nguoi_gui', 'nguoi_nhan', 'loi_nhan', 'gui_luc', 'toi_luc', 'xem_luc', 'phan_hoi', 'phan_hoi_luc'],
  tep: ['id', 'van_ban', 'ten', 'mime', 'co', 'sha256', 'nguoi_tai_len', 'tai_len_luc', 'da_xoa', 'xoa_luc', 'nguoi_xoa'],
  lich_su: ['van_ban', 'version', 'luc', 'nguoi', 'lenh', 'doi'],
  nhat_ky: ['seq', 'luc', 'nguoi', 'thiet_bi', 'hanh_dong', 'doi_tuong', 'ket_qua', 'bam_truoc', 'bam_sau', 'bam_chuoi'],
};

// Phần của bản sao lưu CỐ Ý không trao. Bảng hay cột mới không có ở đây cũng không có ở COT_XUAT ⇒ test trượt, buộc phải quyết định.
export const BO_CHU_Y: Readonly<Record<string, '*' | readonly string[]>> = {
  bo_dem: '*',
  khoa_du_lieu: '*',
  thay_doi: '*',
  neo_kiem_toan: '*',
  lenh_da_ap: '*',
  don_vi: ['version', 'seq'],
  bo_phan: ['version', 'seq'],
  tai_khoan: ['version', 'seq', 'quyen_seq'],
  thiet_bi: ['version', 'seq', 'khoa_cong_khai', 'danh_thuc', 'khoa_phan_cung'],
  van_ban: ['version', 'seq'],
  gia_han: ['version', 'seq'],
  nhac: ['version', 'seq'],
  don_doc: ['version', 'seq'],
  tep: ['version', 'seq', 'khoa_r2'],
};

const NHAN: Readonly<Record<string, string>> = {
  chieu: 'Chiều',
  so_ky_hieu: 'Số, ký hiệu',
  ngay_ban_hanh: 'Ngày ban hành',
  ngay_den: 'Ngày đến',
  co_quan_ban_hanh: 'Cơ quan ban hành',
  trich_yeu: 'Trích yếu',
  do_khan: 'Độ khẩn',
  ghi_chu_so: 'Ghi chú sổ',
  bo_phan_chu_tri: 'Bộ phận chủ trì',
  nguoi_chu_tri: 'Người chủ trì',
  bo_phan_phoi_hop: 'Bộ phận phối hợp',
  nguoi_phoi_hop: 'Người phối hợp',
  lanh_dao_chi_dao: 'Lãnh đạo chỉ đạo',
  y_kien_chi_dao: 'Ý kiến chỉ đạo',
  han_xu_ly: 'Hạn xử lý',
  ket_qua_du_kien: 'Kết quả dự kiến',
  chia_se: 'Chia sẻ',
  trang_thai: 'Trạng thái',
  tien_do_phan_tram: 'Tiến độ (%)',
  ghi_chu_tien_do: 'Ghi chú tiến độ',
  ngay_hoan_thanh: 'Ngày hoàn thành',
  ket_qua: 'Kết quả',
  tao_luc: 'Tạo lúc',
  nguoi_tao: 'Người tạo',
  xoa_luc: 'Bỏ vào thùng rác lúc',
  nguoi_xoa: 'Người bỏ vào thùng rác',
};

const GIA_TRI: Readonly<Record<string, string>> = {
  den: 'Đến',
  di: 'Đi',
  moi: 'Mới',
  dang_xu_ly: 'Đang xử lý',
  hoan_thanh: 'Hoàn thành',
  huy: 'Huỷ',
  cho: 'Chờ duyệt',
  dong_y: 'Đồng ý',
  tu_choi: 'Từ chối',
  quan_tri: 'Quản trị',
  lanh_dao: 'Lãnh đạo',
  truong_bo_phan: 'Trưởng bộ phận',
  van_thu: 'Văn thư',
  cong_chuc: 'Công chức',
  hoat_dong: 'Hoạt động',
  khoa: 'Khoá',
};
const KHAN = ['Thường', 'Khẩn', 'Hoả tốc'];

const chu = (x: O | undefined): string => (x === null || x === undefined ? '' : String(x));
export const thoat = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);
const gio = (x: O | undefined): string => (typeof x === 'number' ? new Date(x).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '');

// Ô bắt đầu bằng = + - @ bị Excel chạy như công thức ⇒ thêm dấu nháy đơn (ghi rõ trong DOC-TRUOC.txt). Cả sau `;`, tab, xuống dòng: máy đặt dấu tách khác dấu
// phẩy sẽ cắt ô ở đó. Trang HTML giữ nguyên văn.
export function oCsv(x: O | undefined): string {
  if (typeof x === 'number') return String(x);
  const s = chu(x).replace(/(^|[;\t\r\n])((?:"|[^\S\t\r\n])*)(?=[=+\-@])/g, "$1$2'");
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

const duoi = (ten: string): string => /\.([a-z0-9]{1,5})$/i.exec(ten)?.[1]?.toLowerCase() ?? 'bin';
const so4 = (n: number): string => String(n).padStart(4, '0');

const KIEU_DANG = [
  'body{font:16px/1.5 system-ui,sans-serif;margin:24px auto;max-width:1100px;padding:0 16px;color:#111}',
  'table{border-collapse:collapse;width:100%;margin:12px 0}',
  'th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}',
  'th{background:#eef}td{white-space:pre-wrap}a{color:#0645ad}',
].join('');

function trang(tieuDe: string, than: string): string {
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`;
  const dau = `<meta charset="utf-8">${csp}<meta name="viewport" content="width=device-width"><title>${thoat(tieuDe)}</title><style>${KIEU_DANG}</style>`;
  return `<!doctype html><html lang="vi"><head>${dau}</head><body><h1>${thoat(tieuDe)}</h1>${than}</body></html>\n`;
}

// `o`: mỗi ô là HTML đã thoát.
function bangHtml(dau: readonly string[], o: readonly (readonly string[])[]): string {
  if (o.length === 0) return '<p>Không có.</p>';
  const hang = o.map((d) => `<tr>${d.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${dau.map((d) => `<th>${thoat(d)}</th>`).join('')}</tr></thead><tbody>${hang}</tbody></table>`;
}

interface NoiDung {
  dau: DauBan;
  bang: Map<string, Dong[]>;
  // Hai thứ chỉ để mở tệp, không vào bản xuất.
  boc: BocDek | null;
  khoaR2: Map<string, string>;
}

// Đọc trọn bản sao lưu, kiểm băm và đúng đơn vị; chỉ giữ cột được phép.
async function docHet(n: NguonXuat): Promise<NoiDung> {
  let dau: DauBan | null = null;
  let bam: BamBan | null = null;
  let het = '';
  let ten = '';
  let cot: string[] = [];
  let boc: BocDek | null = null;
  const khoaR2 = new Map<string, string>();
  const daCo = new Set<string>();
  const bang = new Map<string, Dong[]>(Object.keys(COT_XUAT).map((t) => [t, []]));
  for await (const d of docBan(n.banSaoLuu)) {
    if (het !== '') throw new Error('bản sao lưu còn dữ liệu sau dòng cuối');
    if (d.loai === 'dau') {
      if (dau !== null) throw new Error('bản sao lưu có hai dòng đầu');
      dau = d.dau;
      // Lệch lược đồ thì có thể có bảng, cột mà mã này không biết ⇒ gói thiếu mà không ai hay.
      if (dau.luoc_do !== LUOC_DO.length)
        throw new Error(`bản sao lưu lược đồ ${String(dau.luoc_do)}, công cụ biết lược đồ ${String(LUOC_DO.length)}: cập nhật mã trên máy (git pull), hoặc chờ lượt sao lưu 02:30 kế tiếp`);
      bam = new BamBan(d.dau.luoc_do);
      continue;
    }
    if (bam === null) throw new Error('bản sao lưu thiếu dòng đầu');
    if (d.loai === 'het') {
      het = d.bam;
      if (bam.xong() !== het) throw new Error('bản sao lưu sai băm');
    } else if (d.loai === 'bang') {
      bam.them(dongBang(d.ten, d.cot));
      ten = d.ten;
      cot = d.cot;
      daCo.add(ten);
      const thieu = (COT_XUAT[ten] ?? []).filter((c) => !d.cot.includes(c));
      if (thieu.length > 0) throw new Error(`bản sao lưu thiếu cột ${ten}.${thieu.join(', ')}`);
    } else {
      bam.them(dongO(d.o));
      const x: Dong = Object.fromEntries(cot.map((c, i) => [c, d.o[i] ?? null]));
      if (ten === 'khoa_du_lieu') boc = { kek: Number(x['kek']), boc: chu(x['boc']) };
      if (ten === 'tep' && typeof x['khoa_r2'] === 'string') khoaR2.set(chu(x['id']), x['khoa_r2']);
      const giu = COT_XUAT[ten];
      if (giu !== undefined) bang.get(ten)?.push(Object.fromEntries(giu.map((c) => [c, x[c] ?? null])));
    }
  }
  if (dau === null || het === '') throw new Error('bản sao lưu bị cụt');
  const thieuBang = Object.keys(COT_XUAT).filter((t) => !daCo.has(t));
  if (thieuBang.length > 0) throw new Error(`bản sao lưu thiếu bảng ${thieuBang.join(', ')}`);
  if (dau.don_vi !== n.donVi || het !== n.bam) throw new Error('bản sao lưu không phải bản đã ghi nhận của đơn vị này');
  return { dau, bang, boc, khoaR2 };
}

// Lỗi ở bất kỳ bước nào (thiếu tệp, sai băm, sai khoá) ⇒ ném; bên gọi PHẢI bỏ phần đã ghi ở `ra`.
export async function taoBanXuat(n: NguonXuat, ra: WritableStream<Uint8Array>): Promise<KetQuaXuat> {
  if (n.matKhau.length < 20) throw new Error('mật khẩu quá ngắn');
  const { dau, bang, boc, khoaR2 } = await docHet(n);
  const lay = (t: string): Dong[] => bang.get(t) ?? [];
  const tenDv = chu(lay('don_vi')[0]?.['ten']);
  const ten = new Map<string, string>();
  for (const t of lay('tai_khoan')) ten.set(chu(t['id']), chu(t['ho_ten']) || '(tài khoản đã xoá)');
  for (const b of lay('bo_phan')) ten.set(chu(b['id']), chu(b['ten']));
  const goiTen = (x: O | undefined): string => ten.get(chu(x)) ?? chu(x);

  const zip = new ZipWriter(ra, { password: n.matKhau, encryptionStrength: 3, useWebWorkers: false, zip64: true });
  const ke: string[] = [];
  const themChu = async (duong: string, s: string): Promise<void> => {
    ke.push(`${bytesToHex(sha256(new TextEncoder().encode(s)))}  ${duong}`);
    await zip.add(duong, new TextReader(s));
  };

  // ---------- tệp gốc: giải mã, kiểm cỡ và băm trong lúc nén ----------
  const tepCon = lay('tep').filter((t) => t['da_xoa'] === 0);
  const duongTep = new Map<string, string>();
  let coTep = 0;
  if (tepCon.length > 0) {
    if (boc === null) throw new Error('có tệp mà bản sao lưu không có khoá dữ liệu');
    const dek = await crypto.subtle.importKey('raw', await moBocDek(docKek(n.kek), n.donVi, boc), 'HKDF', false, ['deriveKey']);
    for (const [i, t] of tepCon.entries()) {
      const id = chu(t['id']);
      const kr = khoaR2.get(id);
      if (kr === undefined) throw new Error(`tệp ${id} không còn đối tượng lưu trữ`);
      const nhan = { don_vi: n.donVi, id, sha256: chu(t['sha256']), co: Number(t['co']) };
      const h = sha256.create();
      let co = 0;
      const khoi = giaiMaTep(dek, nhan, await n.taiTep(kr));
      const ro = new ReadableStream<Uint8Array>({
        async pull(c) {
          const k = await khoi.next();
          if (k.done === true) {
            c.close();
            return;
          }
          h.update(k.value);
          co += k.value.length;
          c.enqueue(k.value);
        },
      });
      const duong = `tep/${so4(i + 1)}.${duoi(chu(t['ten']))}`;
      await zip.add(duong, ro, { level: 0 });
      if (co !== nhan.co || bytesToHex(h.digest()) !== nhan.sha256) throw new Error(`tệp ${id} sai băm`);
      ke.push(`${nhan.sha256}  ${duong}`);
      duongTep.set(id, duong);
      coTep += co;
    }
  }

  // ---------- CSV ----------
  for (const [t, cot] of Object.entries(COT_XUAT)) {
    const laTep = t === 'tep';
    const dauCsv = laTep ? cot.concat('duong_dan') : cot;
    const dong = lay(t).map((d) => {
      const o = cot.map((c) => oCsv(d[c]));
      if (laTep) o.push(duongTep.get(chu(d['id'])) ?? '');
      return o.join(',');
    });
    await themChu(`csv/${t}.csv`, `\uFEFF${[dauCsv.join(',')].concat(dong).join('\r\n')}\r\n`);
  }

  // ---------- HTML ----------
  const theoVb = (t: string): Map<string, Dong[]> => Map.groupBy(lay(t), (d) => chu(d['van_ban']));
  const [tepVb, ghVb, ddVb, lsVb] = [theoVb('tep'), theoVb('gia_han'), theoVb('don_doc'), theoVb('lich_su')];
  const giaTri = (c: string, x: O | undefined): string => {
    if (x === null || x === undefined || x === '' || x === '[]') return '';
    if (c === 'do_khan') return KHAN[Number(x)] ?? chu(x);
    if (c.endsWith('_luc') && typeof x === 'number') return gio(x);
    if (c === 'chieu' || c === 'trang_thai') return GIA_TRI[chu(x)] ?? chu(x);
    if (c === 'bo_phan_phoi_hop' || c === 'nguoi_phoi_hop' || c === 'chia_se') {
      const a: unknown = JSON.parse(chu(x));
      if (Array.isArray(a) && a.every((y) => typeof y === 'string')) return a.map(goiTen).join(', ');
    }
    return goiTen(x);
  };
  const doiHtml = (x: O | undefined): string => {
    const mot = (c: string, v: unknown): string => {
      const o: O = v === undefined || v === null ? null : typeof v === 'string' || typeof v === 'number' ? v : JSON.stringify(v);
      return giaTri(c, o) || '(trống)';
    };
    const o = JSON.parse(chu(x) || '{}') as Record<string, unknown>;
    return Object.entries(o)
      .map(([c, v]) => thoat(`${NHAN[c] ?? c}: ${Array.isArray(v) && v.length === 2 ? `${mot(c, v[0])} → ${mot(c, v[1])}` : mot(c, v)}`))
      .join('<br>');
  };

  const vb = lay('van_ban').toSorted((a, b) => Number(a['tao_luc']) - Number(b['tao_luc']));
  const trangVb = (v: Dong): string => {
    const id = chu(v['id']);
    const muc = (COT_XUAT['van_ban'] ?? []).filter((c) => c !== 'id' && giaTri(c, v[c]) !== '').map((c) => [thoat(NHAN[c] ?? c), thoat(giaTri(c, v[c]))]);
    const tep = (tepVb.get(id) ?? []).map((t) => {
      const d = duongTep.get(chu(t['id']));
      const tenT = thoat(chu(t['ten']));
      const nhan = d === undefined ? `${tenT} (đã xoá)` : `<a href="../${d}">${tenT}</a>`;
      return [nhan].concat([chu(t['co']), goiTen(t['nguoi_tai_len']), gio(t['tai_len_luc']), chu(t['sha256'])].map(thoat));
    });
    const giaHan = (ghVb.get(id) ?? []).map((g) =>
      [goiTen(g['nguoi_de_nghi']), chu(g['han_de_nghi']), chu(g['ly_do']), giaTri('trang_thai', g['trang_thai']), goiTen(g['nguoi_duyet'])].map(thoat),
    );
    const donDoc = (ddVb.get(id) ?? []).map((g) =>
      [goiTen(g['nguoi_gui']), goiTen(g['nguoi_nhan']), chu(g['loi_nhan']), gio(g['gui_luc']), gio(g['xem_luc']), chu(g['phan_hoi'])].map(thoat),
    );
    const lichSu = (lsVb.get(id) ?? []).map((l) => [thoat(gio(l['luc'])), thoat(goiTen(l['nguoi'])), doiHtml(l['doi'])]);
    const than = [
      '<p><a href="../index.html">← Danh sách</a></p>',
      bangHtml(['Mục', 'Nội dung'], muc),
      '<h2>Tệp đính kèm</h2>',
      bangHtml(['Tên', 'Cỡ (byte)', 'Người tải lên', 'Lúc', 'SHA-256'], tep),
      '<h2>Gia hạn</h2>',
      bangHtml(['Người đề nghị', 'Hạn đề nghị', 'Lý do', 'Trạng thái', 'Người duyệt'], giaHan),
      '<h2>Đôn đốc</h2>',
      bangHtml(['Người gửi', 'Người nhận', 'Lời nhắn', 'Gửi lúc', 'Xem lúc', 'Phản hồi'], donDoc),
      '<h2>Lịch sử sửa</h2>',
      bangHtml(['Lúc', 'Người sửa', 'Nội dung đổi'], lichSu),
    ];
    return trang(chu(v['so_ky_hieu']) || chu(v['trich_yeu']).slice(0, 80), than.join(''));
  };
  const hangDs: Record<string, string[][]> = { den: [], di: [] };
  for (const [i, v] of vb.entries()) {
    const duong = `van-ban/${so4(i + 1)}.html`;
    await themChu(duong, trangVb(v));
    const soTep = (tepVb.get(chu(v['id'])) ?? []).filter((t) => t['da_xoa'] === 0).length;
    const tt = `${giaTri('trang_thai', v['trang_thai'])}${v['xoa_luc'] === null ? '' : ' (trong thùng rác)'}`;
    const o = [chu(v['ngay_ban_hanh']), chu(v['co_quan_ban_hanh']), chu(v['trich_yeu']), goiTen(v['nguoi_chu_tri']), chu(v['han_xu_ly']), tt, String(soTep)];
    hangDs[chu(v['chieu'])]?.push([`<a href="${duong}">${thoat(chu(v['so_ky_hieu']) || '(không số)')}</a>`].concat(o.map(thoat)));
  }
  const dauDs = ['Số, ký hiệu', 'Ngày ban hành', 'Cơ quan', 'Trích yếu', 'Người chủ trì', 'Hạn', 'Trạng thái', 'Tệp'];
  const boPhan = lay('bo_phan').map((b) => [thoat(chu(b['ten'])), b['da_xoa'] === 1 ? 'Đã xoá' : '']);
  const taiKhoan = lay('tai_khoan').map((t) =>
    [goiTen(t['id']), chu(t['chuc_vu']), goiTen(t['bo_phan']), GIA_TRI[chu(t['vai_tro'])] ?? '', GIA_TRI[chu(t['trang_thai'])] ?? ''].map(thoat),
  );
  const chinh = [
    `<p>Dữ liệu tính đến ${thoat(gio(dau.luc))} (giờ Việt Nam). Nhấn Ctrl+F để tìm. Bảng dữ liệu cho Excel ở thư mục csv.</p>`,
    '<h2>Văn bản đến</h2>',
    bangHtml(dauDs, hangDs['den'] ?? []),
    '<h2>Văn bản đi</h2>',
    bangHtml(dauDs, hangDs['di'] ?? []),
    '<h2>Bộ phận</h2>',
    bangHtml(['Tên', 'Ghi chú'], boPhan),
    '<h2>Tài khoản</h2>',
    bangHtml(['Họ tên', 'Chức vụ', 'Bộ phận', 'Vai trò', 'Trạng thái'], taiKhoan),
  ];
  await themChu('index.html', trang(`${n.thu ? 'BẢN THỬ, KHÔNG TRAO: ' : ''}${tenDv} - bản xuất dữ liệu`, chinh.join('')));

  const docTruoc = [
    ...(n.thu ? ['*** BẢN THỬ, KHÔNG TRAO: lập khi đơn vị còn đang dùng, thiếu các thay đổi sau đó. ***', ''] : []),
    `BẢN XUẤT DỮ LIỆU: ${tenDv}`,
    `Dữ liệu tính đến: ${gio(dau.luc)}. Lập lúc: ${gio(n.luc)} (giờ Việt Nam).`,
    '',
    '1. Giải nén TOÀN BỘ ra một thư mục rồi mở index.html bằng trình duyệt. Không cần mạng, không cần phần mềm Tsu Tmy LINK.',
    '2. csv/: từng bảng dữ liệu. Mở trong Excel bằng Data > From Text/CSV, chọn dấu phân cách là dấu phẩy.',
    '   Chữ đứng ở đầu ô hoặc đầu dòng mà bắt đầu bằng = + - @ được thêm dấu nháy đơn để Excel không chạy như công thức; nguyên văn xem ở trang HTML.',
    '   Cột có đuôi "_luc" và cột "luc" là mili giây tính từ 01/01/1970 (UTC).',
    '3. tep/: tệp đính kèm gốc, giữ nguyên từng byte. Tên thật xem ở trang của văn bản hoặc cột "ten" trong csv/tep.csv.',
    '4. BANG-KE-SHA256.txt: mã kiểm SHA-256 của mọi tệp trong gói.',
    '5. Không gồm: tệp đã xoá, khoá mã hoá, khoá thiết bị.',
    '6. Gói chứa dữ liệu cá nhân và công việc của đơn vị: cất nơi an toàn, không gửi mật khẩu cùng chỗ với gói.',
    '',
  ];
  await themChu('DOC-TRUOC.txt', docTruoc.join('\r\n'));
  await zip.add('BANG-KE-SHA256.txt', new TextReader(`${ke.join('\n')}\n`));
  await zip.close();
  return { van_ban: vb.length, tep: tepCon.length, co_tep: coTep };
}

// Mở lại gói vừa ghi bằng mật khẩu và so từng tệp với bảng kê. Bắt buộc trước khi trao: xác nhận trao rồi thì bản trên máy chủ sẽ bị xoá.
export async function kiemBanXuat(goi: Reader<unknown>, matKhau: string): Promise<number> {
  const zip = new ZipReader(goi, { password: matKhau, useWebWorkers: false });
  try {
    const ds = await zip.getEntries();
    const ke = new Map<string, string>();
    const that = new Map<string, string>();
    for (const e of ds) {
      if (e.directory || !e.encrypted) throw new Error(`gói có mục không mã hoá: ${e.filename}`);
      if (e.filename === 'BANG-KE-SHA256.txt') {
        for (const d of (await e.getData(new TextWriter())).split('\n')) if (d !== '') ke.set(d.slice(66), d.slice(0, 64));
        continue;
      }
      const h = sha256.create();
      await e.getData(new WritableStream<Uint8Array>({ write: (k: Uint8Array) => void h.update(k) }));
      if (that.has(e.filename)) throw new Error(`gói có hai mục trùng tên: ${e.filename}`);
      that.set(e.filename, bytesToHex(h.digest()));
    }
    if (ke.size === 0 || ke.size !== that.size) throw new Error('gói không khớp bảng kê');
    for (const [ten, bam] of that) if (ke.get(ten) !== bam) throw new Error(`gói có tệp sai băm: ${ten}`);
    return that.size;
  } finally {
    await zip.close();
  }
}
