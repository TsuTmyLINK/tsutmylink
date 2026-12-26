// Tab "Đơn vị" (TT2 mốc B, phiếu BG-0024 mục 2.9): danh sách đơn vị, tổng quan (bộ phận, tài khoản, thiết bị, mã chờ), sửa cơ cấu, lệnh tài
// khoản, cấp mã kích hoạt (mã 12 ký tự + QR, hiện MỘT lần), gắn quản trị viên (chu), khôi phục từ bản sao lưu đã giải mã (chu), nhật ký đơn vị.
// Chỉ dựng DOM bằng API an toàn; QR vẽ bằng SVG dựng từ ma trận điểm (không innerHTML, chạy dưới CSP hiện có). Máy chủ là nơi quyết quyền.
import { encode } from 'uqr';
import { bang, baoChua, baoO, chu, dauKhoi, duO, el, hangO, hopThoai, nhanTt, nut, nutDong, oTich, them, thongDiepLoi, trong, truong, type O, type SacThai } from './dom';
import { datDiaChi, diaChi } from './dia-chi';
import { BAN_TOI_DA, docTomTat } from './ban-sao-luu';
import { NGAY_LE_TOI_DA, docNgayLe, hienNgayLe } from './ngay-le';
import { goi, goiNhay, goiNhayTep, hoiLyDoNhay } from './goi-api';
import { noiDungKhoiPhuc, noiDungLenh, noiDungTao, type KhoiTaoGui } from '../worker/lenh-don-vi';

export const VAI_TRO_DV: Readonly<Record<string, string>> = {
  quan_tri: 'Quản trị đơn vị',
  lanh_dao: 'Lãnh đạo',
  truong_bo_phan: 'Trưởng bộ phận',
  van_thu: 'Văn thư',
  cong_chuc: 'Công chức',
};
const TRANG_THAI: Readonly<Record<string, string>> = { hoat_dong: 'Hoạt động', khoa: 'Đã khoá', thu_hoi: 'Đã thu hồi' };
// Lời khai của máy lúc kích hoạt (máy chủ không kiểm được) ⇒ ghi rõ "máy báo".
const noiGiuKhoa = (x: unknown): string => (x === 1 ? 'Máy báo khoá nằm trong chip bảo mật' : x === 0 ? 'Máy báo khoá lưu bằng phần mềm' : 'Không rõ nơi giữ khoá');
const NEN_TANG: Readonly<Record<string, string>> = { windows: 'Windows', android: 'Android' };

interface BoPhan {
  id: string;
  ten: string;
  da_xoa: number;
}
interface MucTk {
  tai_khoan: O;
  thiet_bi: O[];
  ma_cho: { het_han: number }[];
}
interface TongQuan {
  don_vi: { id: string; ten: string; cau_hinh_nhac: string; version: number };
  bo_phan: BoPhan[];
  tai_khoan: MucTk[];
  tep?: { so: number; co: number; tran: number };
  gan?: O[];
  // Chỉ chủ hệ thống nhận được.
  vong_doi?: { kho_ngung_luc: number | null; ngung_luc?: number | null; xoa_tu?: number | null; trao_luc?: number | null; xoa_luc?: number | null };
}

export interface BoiCanh {
  laChu: boolean;
  taiLai: (thongBao?: string) => Promise<void>;
}

// Đơn vị và phần đang mở nằm ở địa chỉ trang (`#/don-vi/<mã>/<phần>`): vẽ lại, F5, nút Quay lại đều đúng chỗ.
type Phan = 'tai-khoan' | 'co-cau' | 'van-hanh' | 'nhat-ky';
const PHAN: readonly (readonly [Phan, string])[] = [['tai-khoan', 'Tài khoản và thiết bị'], ['co-cau', 'Bộ phận và lịch nhắc'], ['van-hanh', 'Vận hành'], ['nhat-ky', 'Nhật ký']];

const ngayMs = (v: unknown) => (typeof v === 'number' && v > 0 ? new Date(v).toLocaleString('vi-VN') : '');

// Giờ và phút là đủ cho hạn mã, lần vào gần nhất; nhật ký mới cần tới giây.
const ngayPhut = (v: unknown) => (typeof v === 'number' && v > 0 ? new Date(v).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');
const ngayGon = (v: unknown) => (typeof v === 'number' && v > 0 ? new Date(v).toLocaleDateString('vi-VN') : '');
const hop = (tieuDe: string, ...noiDung: Node[]): HTMLDialogElement => hopThoai(tieuDe, '', ...noiDung);

// ---------- QR ----------

// Ma trận điểm ⇒ SVG (một path), viền trắng 4 ô theo chuẩn. Dựng bằng createElementNS: không chuỗi HTML.
export function veQr(noiDung: string, kichThuoc = 240): SVGSVGElement {
  const { data } = encode(noiDung, { ecc: 'M', border: 0 });
  const n = data.length;
  const vien = 4;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${String(n + 2 * vien)} ${String(n + 2 * vien)}`);
  svg.setAttribute('width', String(kichThuoc));
  svg.setAttribute('height', String(kichThuoc));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Mã QR kích hoạt');
  svg.setAttribute('shape-rendering', 'crispEdges');
  const nen = document.createElementNS(ns, 'rect');
  nen.setAttribute('width', '100%');
  nen.setAttribute('height', '100%');
  nen.setAttribute('fill', '#fff');
  svg.appendChild(nen);
  let d = '';
  data.forEach((hang, y) => {
    hang.forEach((den, x) => {
      if (den) d += `M${String(x + vien)} ${String(y + vien)}h1v1h-1z`;
    });
  });
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  p.setAttribute('fill', '#000');
  svg.appendChild(p);
  return svg;
}

function hienMa(ten: string, ma: { ma: string; het_han: number; lien_ket: string }): void {
  const h = hop(
    `Mã kích hoạt cho ${ten}`,
    el('p', { role: 'alert' }, 'Mã chỉ hiện MỘT lần. Đưa trực tiếp cho người dùng (quét QR trên thiết bị hoặc gõ mã). Không gửi qua kênh công khai.'),
    el('p', { class: 'ma-kich-hoat' }, ma.ma),
    el('div', { class: 'qr' }, veQr(ma.lien_ket)),
    el('p', {}, `Hết hạn: ${ngayPhut(ma.het_han)}`),
  );
  them(h, el('div', { class: 'hang chan-hop' }, nutDong(h, 'Đã giao mã, đóng')));
}

// ---------- Lệnh ----------

// Thao tác đã làm ở máy chủ đơn vị nhưng dòng kiểm toán của trang chưa ghi được: báo rõ, KHÔNG bấm lại (sẽ tạo trùng).
function kiemKiemToan(j: O): void {
  if (j['kiem_toan'] !== false) return;
  const h = hop('Đã làm nhưng chưa ghi nhật ký', el('p', { role: 'alert' }, 'Thao tác ĐÃ thực hiện nhưng nhật ký kiểm toán của trang chưa ghi được. Đừng bấm lại. Ghi lại việc vừa làm và báo người vận hành (nhật ký của đơn vị vẫn có dòng này).'));
  them(h, el('div', { class: 'hang chan-hop' }, nutDong(h, 'Đã hiểu')));
}

async function lenh(dv: string, l: Record<string, unknown>, tieuDe: string): Promise<O | null> {
  const ly = await hoiLyDoNhay(tieuDe);
  if (!ly) return null;
  const r = await goiNhay(`/api/don-vi/${dv}/lenh`, { lenh: l, ly_do: ly }, { loai: 'don_vi.lenh', doi_tuong: dv, noi_dung: noiDungLenh(l) });
  kiemKiemToan(r.j);
  return r.j;
}

function chonBoPhan(bp: BoPhan[], hienTai: unknown): HTMLSelectElement {
  const s = el('select', {}, el('option', { value: '' }, '(không thuộc bộ phận)'));
  for (const b of bp.filter((x) => !x.da_xoa)) them(s, el('option', { value: b.id, ...(b.id === hienTai ? { selected: true } : {}) }, b.ten));
  return s;
}

function chonVaiTro(laChu: boolean, hienTai: unknown): HTMLSelectElement {
  const s = el('select', {});
  // Chỉ chủ hệ thống cấp vai trò Quản trị đơn vị (máy chủ đơn vị kiểm lại theo quyen.json).
  for (const [v, nhan] of Object.entries(VAI_TRO_DV)) if (laChu || v !== 'quan_tri' || hienTai === 'quan_tri') them(s, el('option', { value: v, ...(v === hienTai ? { selected: true } : {}) }, nhan));
  return s;
}

function chonPhuTrach(bp: BoPhan[], hienTai: unknown): { o: HTMLElement; gia: () => string[]; toan: () => boolean } {
  const co = Array.isArray(hienTai) ? (hienTai as unknown[]) : [];
  const hop = bp.filter((x) => !x.da_xoa).map((b) => ({ b, o: el('input', { type: 'checkbox', value: b.id, ...(co.includes(b.id) ? { checked: true } : {}) }) }));
  // Lãnh đạo không có bộ phận phụ trách = thấy TOÀN đơn vị (quyen.json lanh_dao_pham_vi): phải chọn rõ, quên tích không được thành quyền Chủ tịch.
  const toan = el('input', { type: 'checkbox', ...(hienTai !== undefined && co.length === 0 ? { checked: true } : {}) });
  return {
    o: el(
      'fieldset',
      {},
      el('legend', {}, 'Phạm vi của Lãnh đạo'),
      oTich('Toàn đơn vị (như Chủ tịch)', toan),
      ...hop.map(({ b, o }) => oTich(`Phụ trách ${b.ten}`, o)),
    ),
    gia: () => hop.filter(({ o }) => o.checked).map(({ b }) => b.id),
    toan: () => toan.checked,
  };
}

// Biểu mẫu thông tin tài khoản (tạo mới hoặc sửa). `hienTai` = null ⇒ tạo mới.
function bieuMauTk(tq: TongQuan, bc: BoiCanh, hienTai: O | null): HTMLDialogElement {
  const hoTen = el('input', { maxlength: '200', value: chu(hienTai?.['ho_ten']) });
  const chucVu = el('input', { maxlength: '200', value: chu(hienTai?.['chuc_vu']) });
  const boPhan = chonBoPhan(tq.bo_phan, hienTai?.['bo_phan']);
  const vai = chonVaiTro(bc.laChu, hienTai?.['vai_tro'] ?? 'cong_chuc');
  const pt = chonPhuTrach(tq.bo_phan, hienTai?.['vai_tro'] === 'lanh_dao' ? (hienTai['phu_trach'] ?? []) : undefined);
  const loiPv = el('p', { role: 'alert', class: 'loi' });
  const dv = tq.don_vi.id;
  const h = hop(
    hienTai ? `Sửa ${chu(hienTai['ho_ten'])}` : 'Thêm tài khoản',
    el('div', { class: 'bieu-mau' }, truong('Họ tên', hoTen), truong('Chức vụ', chucVu), truong('Bộ phận', boPhan), truong('Vai trò', vai), pt.o),
  );
  // Phạm vi chỉ có nghĩa với Lãnh đạo.
  const theoVai = () => {
    pt.o.hidden = vai.value !== 'lanh_dao';
  };
  vai.addEventListener('change', theoVai);
  theoVai();
  them(
    h,
    el(
      'div',
      { class: 'hang chan-hop' },
      loiPv,
      nutDong(h, 'Huỷ'),
      nut(hienTai ? 'Lưu' : 'Tạo tài khoản', async () => {
        if (!duO([hoTen, 'Nhập họ tên.'])) return;
        if (vai.value === 'lanh_dao' && pt.toan() === pt.gia().length > 0) {
          loiPv.textContent = 'Lãnh đạo: chọn "Toàn đơn vị" hoặc ít nhất một bộ phận phụ trách, không chọn cả hai.';
          return;
        }
        loiPv.textContent = '';
        // Hộp chỉ đóng khi máy chủ đã làm xong: huỷ hoặc lỗi thì nội dung vừa nhập còn nguyên.
        const tt = { ho_ten: hoTen.value.trim(), chuc_vu: chucVu.value.trim(), bo_phan: boPhan.value || null, vai_tro: vai.value, phu_trach: pt.gia() };
        const phamVi = vai.value === 'lanh_dao' && pt.toan() ? ' - thấy TOÀN BỘ văn bản của đơn vị' : '';
        if (hienTai) {
          // Chỉ gửi trường đã đổi (máy chủ từ chối lệnh sửa rỗng).
          const thay: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(tt)) if (JSON.stringify(v) !== JSON.stringify(hienTai[k] ?? (k === 'phu_trach' ? [] : k === 'bo_phan' ? null : ''))) thay[k] = v;
          if (Object.keys(thay).length === 0) {
            baoChua('Chưa có gì thay đổi để lưu.');
            return;
          }
          if ((await lenh(dv, { loai: 'sua_tai_khoan', id: chu(hienTai['id']), thay }, `Sửa tài khoản ${chu(hienTai['ho_ten'])}${phamVi}`)) === null) return;
          h.close();
          await bc.taiLai('Đã sửa tài khoản.');
        } else {
          if ((await lenh(dv, { loai: 'tao_tai_khoan', ...tt }, `Tạo tài khoản ${tt.ho_ten} (${VAI_TRO_DV[tt.vai_tro] ?? tt.vai_tro})${phamVi}`)) === null) return;
          h.close();
          await bc.taiLai('Đã tạo tài khoản. Bấm "Cấp mã" để kích hoạt thiết bị đầu tiên.');
        }
      }, 'chinh'),
    ),
  );
  return h;
}

// ---------- Các phần của một đơn vị ----------

function phanBoPhan(tq: TongQuan, bc: BoiCanh): HTMLElement {
  const dv = tq.don_vi.id;
  const soNguoi = (id: string) => tq.tai_khoan.filter((t) => t.tai_khoan['bo_phan'] === id).length;
  // `b` = null ⇒ thêm mới.
  const moHop = (b: BoPhan | null): Promise<void> => {
    const o = el('input', { maxlength: '200', value: b?.ten ?? '' });
    const h = hop(b ? 'Đổi tên bộ phận' : 'Thêm bộ phận', el('div', { class: 'bieu-mau' }, truong('Tên bộ phận', o)));
    them(h, el('div', { class: 'hang chan-hop' }, nutDong(h, 'Huỷ'), nut(b ? 'Lưu tên' : 'Thêm', async () => {
      if (!duO([o, 'Nhập tên bộ phận.'])) return;
      kiemKiemToan((await goi('POST', `/api/don-vi/${dv}/co-cau`, b ? { thao_tac: 'doi_ten', id: b.id, ten: o.value } : { thao_tac: 'them', ten: o.value })).j);
      h.close();
      await bc.taiLai(b ? 'Đã đổi tên bộ phận.' : 'Đã thêm bộ phận.');
    }, 'chinh')));
    return Promise.resolve();
  };
  const song = tq.bo_phan.filter((b) => !b.da_xoa);
  return el(
    'section',
    {},
    dauKhoi('Bộ phận', nut('Thêm bộ phận', () => moHop(null))),
    song.length === 0
      ? trong('Đơn vị chưa có bộ phận nào.')
      : bang(
          'Bộ phận',
          ['Tên', 'Số người', ''],
          song.map((b) => [
            b.ten,
            String(soNguoi(b.id)),
            el(
              'div',
              { class: 'hang' },
              nut('Đổi tên', () => moHop(b)),
              // Còn người thì máy chủ từ chối xoá ⇒ không hiện nút.
              ...(soNguoi(b.id) > 0
                ? []
                : [
                    nut('Xoá', async () => {
                      kiemKiemToan((await goi('POST', `/api/don-vi/${dv}/co-cau`, { thao_tac: 'xoa', id: b.id })).j);
                      await bc.taiLai('Đã xoá bộ phận.');
                    }, true),
                  ]),
            ),
          ]),
        ),
  );
}

const THU = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'];

// Lịch nhắc việc: máy chủ trả cấu hình đang có hiệu lực; lưu là thay trọn cấu hình.
function phanNhac(tq: TongQuan, bc: BoiCanh): HTMLElement {
  const ch = JSON.parse(tq.don_vi.cau_hinh_nhac) as { truoc_ngay: number[]; gio: string; qua_han: string; ngay_nghi: number[]; ngay_le: string[]; tong_hop_lanh_dao: boolean };
  const o = (chon: boolean) => el('input', { type: 'checkbox', ...(chon ? { checked: true } : {}) });
  const gio = el('input', { type: 'time', value: ch.gio, required: true });
  const truoc = [3, 1].map((n) => ({ n, o: o(ch.truoc_ngay.includes(n)) }));
  const quaHan = o(ch.qua_han === 'moi_ngay_lam_viec');
  const tongHop = o(ch.tong_hop_lanh_dao);
  const nghi = THU.map((ten, i) => ({ ten, n: i + 1, o: o(ch.ngay_nghi.includes(i + 1)) }));
  const le = el('textarea', { rows: '6' }, hienNgayLe(ch.ngay_le));
  return el(
    'section',
    {},
    el('h2', {}, 'Lịch nhắc việc'),
    el('p', {}, 'Áp dụng cho cả đơn vị, giờ Việt Nam. Ngày nghỉ và ngày lễ không gửi nhắc: mốc rơi vào ngày đó được nhắc sớm vào ngày làm việc liền trước. Văn bản đến hạn luôn được nhắc.'),
    truong('Giờ nhắc', gio),
    el(
      'fieldset',
      {},
      el('legend', {}, 'Nhắc khi'),
      ...truoc.map((t) => oTich(`Còn ${String(t.n)} ngày`, t.o)),
      oTich('Quá hạn (mỗi ngày làm việc)', quaHan),
      oTich('Gửi lãnh đạo bản tổng hợp khi có văn bản quá hạn', tongHop),
    ),
    el('fieldset', {}, el('legend', {}, 'Ngày nghỉ trong tuần'), ...nghi.map((t) => oTich(t.ten, t.o))),
    truong('Ngày lễ', le, 'Mỗi dòng một ngày hoặc một khoảng, vd. 02/09/2027 hoặc 05/02/2027 - 11/02/2027.'),
    nut('Lưu lịch nhắc', async () => {
      const ngayLe = docNgayLe(le.value);
      const ngayNghi = nghi.filter((t) => t.o.checked).map((t) => t.n);
      if (ngayLe.sai !== null) baoO(le, `Chưa lưu. Ngày lễ không đọc được: "${ngayLe.sai}". Ghi dạng ngày/tháng/năm.`);
      else if (ngayLe.ngay.length > NGAY_LE_TOI_DA) baoO(le, `Chưa lưu. Tối đa ${String(NGAY_LE_TOI_DA)} ngày lễ, bỏ bớt các năm đã qua.`);
      else if (ngayNghi.length === THU.length) baoChua('Chưa lưu. Phải có ít nhất một ngày làm việc trong tuần.');
      else if (gio.value === '') baoO(gio, 'Chưa lưu. Cần nhập giờ nhắc.');
      else {
        const than = {
          version: tq.don_vi.version,
          truoc_ngay: truoc.filter((t) => t.o.checked).map((t) => t.n),
          gio: gio.value.slice(0, 5),
          qua_han: quaHan.checked ? 'moi_ngay_lam_viec' : 'khong',
          ngay_nghi: ngayNghi,
          ngay_le: ngayLe.ngay,
          tong_hop_lanh_dao: tongHop.checked,
        };
        kiemKiemToan((await goi('POST', `/api/don-vi/${tq.don_vi.id}/nhac`, than)).j);
        await bc.taiLai('Đã lưu lịch nhắc.');
      }
    }, 'chinh'),
  );
}

const MIB = 1024 * 1024;
const dungLuong = (b: number) =>
  b >= 1024 * MIB ? `${(b / (1024 * MIB)).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} GiB` : `${(b / MIB).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} MiB`;

// Tệp đính kèm: đã dùng trên trần (ADR-0022 mục 2.8). Từ 80% nói rõ cách giải phóng.
function phanTep(t: { so: number; co: number; tran: number }): HTMLElement {
  return el(
    'section',
    {},
    el('h2', {}, 'Tệp đính kèm'),
    el('p', {}, `${t.so.toLocaleString('vi-VN')} tệp · đã dùng ${dungLuong(t.co)} trên ${dungLuong(t.tran)} (${String(Math.round((t.co / t.tran) * 100))}%). Tệp đã xoá còn tính 30 ngày.`),
    ...(t.co >= t.tran * 0.8 ? [el('p', { role: 'status' }, 'Sắp hết chỗ: văn thư hoặc lãnh đạo xoá bớt tệp không cần, chỗ trống trở lại sau 30 ngày.')] : []),
  );
}

function phanTaiKhoan(tq: TongQuan, bc: BoiCanh): HTMLElement {
  const dv = tq.don_vi.id;
  const tenBp = (id: unknown) => tq.bo_phan.find((b) => b.id === id)?.ten ?? '';
  const dong = tq.tai_khoan.map((m) => {
    const t = m.tai_khoan;
    const id = chu(t['id']);
    const ten = chu(t['ho_ten']);
    const khoa = t['trang_thai'] === 'khoa';
    const daXoa = typeof t['xoa_luc'] === 'number';
    const thietBi = m.thiet_bi.length
      ? el(
          'ul',
          { class: 'the thiet-bi' },
          ...m.thiet_bi.map((b) =>
            el(
              'li',
              {},
              el('span', {}, `${chu(b['ten'])} · ${NEN_TANG[chu(b['nen_tang'])] ?? chu(b['nen_tang'])} `, b['trang_thai'] === 'hoat_dong' ? null : nhanTt(TRANG_THAI[chu(b['trang_thai'])] ?? chu(b['trang_thai']))),
              el('small', {}, `${noiGiuKhoa(b['khoa_phan_cung'])} · Kích hoạt ${ngayPhut(b['tao_luc'])}${b['dang_nhap_luc'] ? ` · vào gần nhất ${ngayPhut(b['dang_nhap_luc'])}` : ''}`),
              ...(b['trang_thai'] === 'hoat_dong'
                ? [
                    nut(
                      'Thu hồi',
                      async () => {
                        if ((await lenh(dv, { loai: 'thu_hoi_thiet_bi', id: chu(b['id']) }, `Thu hồi thiết bị "${chu(b['ten'])}" của ${ten} (thiết bị xoá dữ liệu đệm ở lần kết nối kế)`)) === null) return;
                        await bc.taiLai('Đã thu hồi thiết bị.');
                      },
                      true,
                    ),
                  ]
                : []),
            ),
          ),
        )
      : 'Chưa có';
    const maCho = m.ma_cho.length ? el('p', { class: 'phu' }, `Có mã chờ, hết hạn ${ngayPhut(m.ma_cho[0]?.het_han)}`) : '';
    return [
      // Mã đầy đủ: Nhật ký chỉ ghi mã, người vận hành đối chiếu ở đây.
      el('div', {}, el('strong', {}, ten), chu(t['chuc_vu']) === '' ? null : el('span', { class: 'dong-phu' }, chu(t['chuc_vu'])), el('small', { class: 'ma-nho' }, `Mã ${id}`)),
      tenBp(t['bo_phan']),
      VAI_TRO_DV[chu(t['vai_tro'])] ?? chu(t['vai_tro']),
      daXoa ? nhanTt(`Đã xoá ${ngayGon(t['xoa_luc'])}`) : nhanTt(TRANG_THAI[chu(t['trang_thai'])] ?? chu(t['trang_thai']), khoa ? 'nguy' : 'tot'),
      thietBi,
      daXoa ? '' : el(
        'div',
        { class: 'hang' },
        ...(maCho === '' ? [] : [maCho]),
        ...(khoa
          ? []
          : [
              nut('Cấp mã', async () => {
                const r = await lenh(dv, { loai: 'cap_ma_kich_hoat', id }, `Cấp mã kích hoạt thiết bị cho ${ten} (mã cũ chưa dùng bị huỷ)`);
                if (r === null) return;
                // Hiện mã TRƯỚC khi tải lại: tải lại lỗi (mạng, hết phiên) không được làm mất mã chỉ hiện một lần.
                const ma = r['ma'] as { ma: string; het_han: number; lien_ket: string } | undefined;
                if (ma) hienMa(ten, ma);
                await bc.taiLai('Đã cấp mã.');
              }),
            ]),
        nut('Sửa', () => {
          bieuMauTk(tq, bc, t);
          return Promise.resolve();
        }),
        nut(
          khoa ? 'Mở khoá' : 'Khoá',
          async () => {
            if ((await lenh(dv, { loai: 'khoa_tai_khoan', id, khoa: !khoa }, `${khoa ? 'Mở khoá' : 'Khoá'} tài khoản ${ten}${khoa ? '' : ' (mọi thiết bị mất phiên ngay)'}`)) === null) return;
            await bc.taiLai(khoa ? 'Đã mở khoá.' : 'Đã khoá tài khoản.');
          },
          !khoa,
        ),
        // Chỉ hiện sau khi đã khoá: máy chủ cũng đòi như vậy.
        ...(khoa
          ? [
              nut(
                'Xoá',
                async () => {
                  const viec = `Xoá tài khoản ${ten}: bỏ họ tên, chức vụ và tên máy, KHÔNG hoàn tác được. Văn bản của người này còn nguyên nhưng hiện "Tài khoản đã xoá"; việc đang dở nên giao cho người khác trước`;
                  if ((await lenh(dv, { loai: 'xoa_tai_khoan', id }, viec)) === null) return;
                  await bc.taiLai('Đã xoá tài khoản.');
                },
                true,
              ),
            ]
          : []),
      ),
    ];
  });
  return el(
    'section',
    {},
    dauKhoi(
      'Tài khoản và thiết bị',
      nut('Thêm tài khoản', () => {
        bieuMauTk(tq, bc, null);
        return Promise.resolve();
      }, 'chinh'),
    ),
    dong.length === 0 ? trong('Đơn vị chưa có tài khoản nào.') : bang('Tài khoản của đơn vị', ['Họ tên', 'Bộ phận', 'Vai trò', 'Trạng thái', 'Thiết bị', ''], dong),
  );
}

async function phanGan(tq: TongQuan, bc: BoiCanh): Promise<HTMLElement> {
  const dv = tq.don_vi.id;
  const ds = (await goi('GET', '/api/tai-khoan')).j['tai_khoan'] as O[];
  const trang = ds.filter((t) => t['vai_tro'] === 'quan_tri' && t['trang_thai'] === 'hoat_dong' && !t['xoa_luc']);
  const qtDv = tq.tai_khoan.map((m) => m.tai_khoan).filter((t) => t['vai_tro'] === 'quan_tri' && t['trang_thai'] === 'hoat_dong');
  const chonTrang = el('select', {}, ...trang.map((t) => el('option', { value: chu(t['id']) }, `${chu(t['ten'])} · ${chu(t['email'])}`)));
  const chonDv = el('select', {}, ...qtDv.map((t) => el('option', { value: chu(t['id']) }, chu(t['ho_ten']))));
  const tenDv = (id: unknown) => chu(tq.tai_khoan.find((m) => m.tai_khoan['id'] === id)?.tai_khoan['ho_ten']);
  return el(
    'section',
    {},
    el('h2', {}, 'Quản trị viên được gắn'),
    el('p', {}, 'Quản trị viên của trang chỉ thao tác được đơn vị đã gắn, với tư cách tài khoản quản trị của chính đơn vị đó (nhật ký đơn vị ghi theo tài khoản này).'),
    bang(
      'Quản trị viên được gắn',
      ['Tài khoản trang', 'Tài khoản đơn vị', ''],
      (tq.gan ?? []).map((g) => [
        `${chu(g['ten'])} · ${chu(g['email'])}`,
        tenDv(g['tai_khoan_don_vi']) || chu(g['tai_khoan_don_vi']),
        nut(
          'Gỡ',
          async () => {
            const tk = chu(g['tai_khoan']);
            const ly = await hoiLyDoNhay(`Gỡ gắn ${chu(g['email'])} khỏi ${tq.don_vi.ten}`);
            if (!ly) return;
            await goiNhay('/api/gan-don-vi/go', { tai_khoan: tk, don_vi: dv, ly_do: ly }, { loai: 'don_vi.go_gan', doi_tuong: dv, noi_dung: { tai_khoan: tk } });
            await bc.taiLai('Đã gỡ gắn.');
          },
          true,
        ),
      ]),
    ),
    trang.length && qtDv.length
      ? hangO(
          truong('Tài khoản trang', chonTrang),
          truong('Tài khoản đơn vị', chonDv),
          nut('Gắn', async () => {
            const tk = chonTrang.value;
            const tkdv = chonDv.value;
            const ly = await hoiLyDoNhay(`Gắn ${chonTrang.selectedOptions[0]?.textContent ?? tk} làm quản trị ${tq.don_vi.ten} (tư cách ${chonDv.selectedOptions[0]?.textContent ?? tkdv})`);
            if (!ly) return;
            await goiNhay('/api/gan-don-vi', { tai_khoan: tk, don_vi: dv, tai_khoan_don_vi: tkdv, ly_do: ly }, { loai: 'don_vi.gan', doi_tuong: dv, noi_dung: { tai_khoan: tk, tai_khoan_don_vi: tkdv } });
            await bc.taiLai('Đã gắn.');
          }),
        )
      : el('p', {}, 'Cần một tài khoản trang vai trò Quản trị viên đang hoạt động và một tài khoản Quản trị đơn vị đang hoạt động.'),
  );
}

function phanKhoiPhuc(tq: TongQuan, bc: BoiCanh): HTMLElement {
  const dv = tq.don_vi.id;
  const tep = el('input', { type: 'file', accept: '.gz,application/gzip' });
  const chuyen = el('input', { type: 'checkbox' });
  return el(
    'section',
    {},
    el('h2', {}, 'Khôi phục từ bản sao lưu'),
    el(
      'p',
      {},
      'Giải mã bản sao lưu bằng khoá age TRÊN MÁY của bạn (khoá riêng không lên máy chủ), rồi chọn tệp .ndjson.gz đã giải mã (tối đa 95 MiB, không cần giải nén). Máy chủ chỉ nhận bản khớp một lượt sao lưu đã ghi nhận. Không đánh dấu "chuyển" thì bản khôi phục nằm riêng để đối chiếu.',
    ),
    truong('Tệp sao lưu đã giải mã', tep, 'Đuôi .ndjson.gz, tối đa 95 MiB.'),
    oTich('Chuyển đơn vị sang bản khôi phục (giữ khoá/thu hồi hiện tại)', chuyen),
    nut(
      'Khôi phục',
      async () => {
        const f = tep.files?.[0];
        if (!f) {
          baoO(tep, 'Chưa chọn tệp.');
          return;
        }
        if (f.size > BAN_TOI_DA) {
          baoO(tep, 'Tệp quá 95 MiB.');
          return;
        }
        const ban = await docTomTat(f);
        if (ban === null) {
          baoO(tep, 'Tệp không phải bản sao lưu đã giải mã (chạy age -d trước, giữ nguyên đuôi .gz).');
          return;
        }
        if (ban.don_vi !== dv) {
          baoO(tep, 'Bản sao lưu này của đơn vị khác.');
          return;
        }
        const bam = ban.bam;
        const c = chuyen.checked;
        const ly = await hoiLyDoNhay(`Khôi phục ${tq.don_vi.ten} từ bản ngày ${ngayMs(ban.luc)} (${bam.slice(0, 12)}…)${c ? ' VÀ chuyển đơn vị sang bản này' : ' (chưa chuyển)'}`);
        if (!ly) return;
        const r = await goiNhayTep(`/api/don-vi/${dv}/khoi-phuc`, f, { bam, chuyen: c, ly_do: ly }, { loai: 'don_vi.khoi_phuc', doi_tuong: dv, noi_dung: noiDungKhoiPhuc(bam, c) });
        kiemKiemToan(r.j);
        if (r.j['dang_do'] === true) {
          await bc.taiLai(`Chưa xong: đã nạp ${chu(r.j['da_nap'])} dòng, hết phần ghi miễn phí của hôm nay. Đơn vị chưa thay đổi gì. Từ ${ngayMs(r.j['tiep_luc'])}, chọn lại đúng tệp này rồi bấm Khôi phục để nạp tiếp (trong vòng 3 ngày).${c ? ' Việc đơn vị làm sau ngày sao lưu, kể cả trong lúc chờ, sẽ không có trong bản khôi phục: báo đơn vị tạm ngừng nhập.' : ''}`);
          return;
        }
        const thieu = (r.j['tai_khoan_thieu'] as string[] | undefined) ?? [];
        const sl = r.j['so_lieu'] as O | null;
        const soMay = Number(r.j['so_may_can_ma'] ?? 0);
        const soLieu = sl
          ? ` Bản này có ${chu(sl['van_ban'])} văn bản, ${chu(sl['tai_khoan'])} tài khoản, ${chu(sl['tep'])} tệp, nhật ký tới ${ngayMs(sl['nhat_ky_cuoi'])}${sl['chuoi_toan_ven'] === true ? '' : '. CHUỖI NHẬT KÝ BỊ HỎNG'}.`
          : '';
        await bc.taiLai(`Đã khôi phục vào ${chu(r.j['do_ten'])}${r.j['da_chuyen'] ? ', đã chuyển' : ''}.${thieu.length ? ` ${String(thieu.length)} tài khoản tạo sau mốc sao lưu cần tạo lại.` : ''}${soLieu}${soMay > 0 && r.j['thu_hoi_het'] !== true ? ` ${String(soMay)} máy phải kích hoạt lại: rà quyền rồi cấp mã mới.` : ''}${r.j['thu_hoi_het'] === true ? ' Dữ liệu cũ đã mất nên mọi thiết bị bị thu hồi. Rà lại quyền từng tài khoản (người bị khoá, hạ quyền hoặc tạo sau ngày sao lưu) rồi mới cấp mã kích hoạt mới.' : ''}`);
      },
      true,
    ),
  );
}

// ---------- Ngừng sử dụng (chủ hệ thống) ----------

function phanNgung(tq: TongQuan, bc: BoiCanh): HTMLElement {
  const dv = tq.don_vi.id;
  const v = tq.vong_doi;
  const gui = async (duong: string, loai: string, cau: string, xong: string, them: Record<string, string> = {}): Promise<void> => {
    const ly = await hoiLyDoNhay(cau);
    if (!ly) return;
    const r = await goiNhay(`/api/don-vi/${dv}/${duong}`, { ...them, ly_do: ly }, { loai, doi_tuong: dv, noi_dung: them });
    kiemKiemToan(r.j);
    await bc.taiLai(xong);
  };
  const tieuDe = el('h2', {}, 'Ngừng sử dụng');
  const khoNgung = (v?.kho_ngung_luc ?? null) !== null;
  const dsNgung = (v?.ngung_luc ?? null) !== null;
  const nutMoLai = nut('Mở lại đơn vị', () => gui('mo-lai', 'don_vi.mo_lai', `Mở lại ${tq.don_vi.ten}. Mọi người phải kích hoạt lại máy bằng mã mới`, 'Đã mở lại. Cấp mã kích hoạt cho từng người và gắn lại quản trị viên.'));
  // Hai lúc ngừng lệch nhau (hai người bấm cùng lúc): máy chủ không bao giờ tự xoá ⇒ coi như chưa xong, bấm lại.
  if (khoNgung && dsNgung && (v?.kho_ngung_luc === v?.ngung_luc || v?.xoa_luc)) {
    const daTrao = (v?.trao_luc ?? null) !== null;
    // Lượt xoá chạy lúc 02:30 mỗi ngày.
    const khiNao = (v?.xoa_tu ?? 0) <= Date.now() ? 'trong lượt 02:30 sáng kế tiếp' : `sau ${ngayMs(v?.xoa_tu)}`;
    return el(
      'section',
      {},
      tieuDe,
      el('p', {}, `ĐÃ NGỪNG từ ${ngayMs(v?.ngung_luc)}. Không máy nào vào được đơn vị này; máy chủ vẫn sao lưu hằng ngày.`),
      v?.xoa_luc
        ? el('p', {}, 'Máy chủ đang xoá dữ liệu, không mở lại được nữa.')
        : el('p', {}, daTrao ? `Đã trao bản xuất ngày ${ngayMs(v?.trao_luc)}. Dữ liệu và tệp trên máy chủ tự xoá ${khiNao}; bản sao lưu mã hoá hết hạn trong 30 ngày sau đó.` : `Chưa xác nhận đã trao bản xuất dữ liệu: máy chủ sẽ KHÔNG tự xoá, kể cả khi đã đủ 90 ngày (${ngayMs(v?.xoa_tu)}).`),
      el(
        'div',
        { class: 'hang' },
        ...(v?.xoa_luc ? [] : [nutMoLai]),
        ...(v?.xoa_luc || daTrao
          ? []
          : [nut('Xác nhận đã trao bản xuất', () => gui('trao', 'don_vi.trao', `Xác nhận ${tq.don_vi.ten} đã nhận và mở được bản xuất dữ liệu. Dữ liệu trên máy chủ sẽ bị xoá ${khiNao}`, 'Đã ghi nhận.', { ngung_luc: String(v?.ngung_luc) }), true)]),
      ),
    );
  }
  const ten = el('input', { maxlength: '200', autocomplete: 'off' });
  return el(
    'section',
    { class: 'khan-cap' },
    tieuDe,
    ...(khoNgung || dsNgung ? [el('p', {}, 'Lần ngừng hoặc mở lại trước chưa xong. Bấm lại một trong hai nút dưới đây để làm nốt.'), nutMoLai] : []),
    el('p', {}, 'Mọi máy của đơn vị bị đẩy ra ngay và TỰ XOÁ dữ liệu trên máy, kể cả việc chưa gửi: nhắc mọi người mở app cho đồng bộ xong trước đã. Giữ dữ liệu trên máy chủ ít nhất 90 ngày và mở lại được; sau đó, khi đã xác nhận trao bản xuất, dữ liệu trên máy chủ bị xoá.'),
    el('p', {}, 'Bản xuất dữ liệu để trao cho đơn vị lập được từ sáng hôm sau ngày ngừng (sổ tay hạ tầng, mục 5a).'),
    truong('Gõ lại tên đơn vị để ngừng', ten, `Đúng từng chữ: ${tq.don_vi.ten}`),
    nut(
      'Ngừng sử dụng đơn vị',
      async () => {
        const go = ten.value.normalize('NFC').trim();
        if (go !== tq.don_vi.ten.trim()) {
          baoO(ten, 'Chưa ngừng: tên gõ lại chưa khớp tên đơn vị.');
          return;
        }
        await gui('ngung', 'don_vi.ngung', `NGỪNG sử dụng ${tq.don_vi.ten}: mọi máy của đơn vị xoá dữ liệu ngay`, 'Đã ngừng đơn vị.', { ten: go });
      },
      true,
    ),
  );
}

const NHAT_KY_TRANG = 100;

function phanNhatKy(tq: TongQuan): HTMLElement {
  // Người đã xoá cùng mang một tên thay ⇒ kèm đuôi mã để phân biệt.
  const ten = new Map(tq.tai_khoan.map(({ tai_khoan: t }) => [chu(t['id']), typeof t['xoa_luc'] === 'number' ? `${chu(t['ho_ten'])} (${chu(t['id']).slice(-6)})` : chu(t['ho_ten'])]));
  const chon = el('select', {}, el('option', { value: '' }, 'Mọi người'), ...Array.from(ten, ([id, t]) => el('option', { value: id }, t)));
  const noi = el('div', {});
  // Dòng mới nhất trước; `truoc` = seq nhỏ nhất đang hiện.
  const tai = async (truoc: number, nguoi: string): Promise<void> => {
    const r = await goi('GET', `/api/don-vi/${tq.don_vi.id}/nhat-ky?truoc=${String(truoc)}&nguoi=${encodeURIComponent(nguoi)}&gioi_han=${String(NHAT_KY_TRANG)}`);
    const ds = r.j['nhat_ky'] as O[];
    const cuoi = Number(ds.at(-1)?.['seq'] ?? 0);
    noi.replaceChildren(
      ds.length === 0
        ? trong('Không có dòng nào.')
        : bang('Nhật ký đơn vị', ['#', 'Lúc', 'Người', 'Hành động', 'Đối tượng', 'Kết quả'], ds.map((d) => [chu(d['seq']), ngayMs(d['luc']), ten.get(chu(d['nguoi'])) ?? chu(d['nguoi']), chu(d['hanh_dong']), chu(d['doi_tuong']), chu(d['ket_qua'])])),
      ...(ds.length === NHAT_KY_TRANG && cuoi > 1 ? [nut('Xem dòng cũ hơn', () => tai(cuoi, nguoi))] : []),
    );
  };
  return el('section', {}, el('h2', {}, 'Nhật ký đơn vị'), hangO(truong('Người thực hiện', chon), nut('Xem dòng mới nhất', () => tai(0, chon.value))), noi);
}

async function phanMotDonVi(dv: string, bc: BoiCanh): Promise<HTMLElement[]> {
  const tq = (await goi('GET', `/api/don-vi/${dv}`)).j as unknown as TongQuan;
  const daNgung = bc.laChu && (tq.vong_doi?.ngung_luc ?? null) !== null;
  // Đã ngừng: máy chủ từ chối mọi lệnh sửa ⇒ chỉ còn mục ngừng sử dụng và nhật ký.
  const ds = PHAN.filter(([p]) => (daNgung ? p === 'van-hanh' || p === 'nhat-ky' : p !== 'van-hanh' || bc.laChu || tq.tep !== undefined));
  const phan = ds.find(([p]) => p === diaChi()[2])?.[0] ?? ds[0]?.[0] ?? 'nhat-ky';
  const muc = el(
    'nav',
    { class: 'phan-dv', 'aria-label': 'Các phần của đơn vị' },
    ...ds.map(([p, nhan]) => {
      const b = nut(nhan, async () => {
        datDiaChi(['don-vi', dv, p]);
        await bc.taiLai();
        document.querySelector<HTMLElement>('.phan-dv [aria-current="page"]')?.focus();
      });
      if (p === phan) b.setAttribute('aria-current', 'page');
      return b;
    }),
  );
  const dau = el(
    'div',
    { class: 'dau-dv' },
    nut('← Danh sách đơn vị', async () => {
      datDiaChi(['don-vi']);
      await bc.taiLai();
    }),
    el('h2', {}, tq.don_vi.ten),
    daNgung ? nhanTt('Đã ngừng', 'nguy') : null,
  );
  switch (phan) {
    case 'tai-khoan':
      return [dau, muc, phanTaiKhoan(tq, bc)];
    case 'co-cau':
      return [dau, muc, el('div', { class: 'hai-cot' }, phanBoPhan(tq, bc), phanNhac(tq, bc))];
    case 'van-hanh':
      return [dau, muc, ...(tq.tep ? [phanTep(tq.tep)] : []), ...(!bc.laChu ? [] : daNgung ? [phanNgung(tq, bc)] : [await phanGan(tq, bc), el('div', { class: 'hai-cot' }, phanKhoiPhuc(tq, bc), phanNgung(tq, bc))])];
    case 'nhat-ky':
      return [dau, muc, phanNhatKy(tq)];
  }
}

// ---------- Danh sách + tạo đơn vị ----------

function moTaoDonVi(bc: BoiCanh): void {
  const ten = el('input', { maxlength: '200' });
  const bp = el('textarea', { rows: '4' });
  const hoTen = el('input', { maxlength: '200' });
  const chucVu = el('input', { maxlength: '200' });
  const h = hop(
    'Tạo đơn vị',
    el(
      'div',
      { class: 'bieu-mau' },
      truong('Tên đơn vị', ten),
      truong('Bộ phận', bp, 'Mỗi dòng một tên. Bỏ trống cũng được, thêm sau.'),
      el('fieldset', {}, el('legend', {}, 'Người quản trị của đơn vị'), truong('Họ tên', hoTen), truong('Chức vụ', chucVu, 'Có thể để trống.')),
    ),
  );
  const nutTao =
    nut('Tạo đơn vị', async () => {
      if (!duO([ten, 'Nhập tên đơn vị.'], [hoTen, 'Nhập họ tên quản trị đơn vị.'])) return;
      const k: KhoiTaoGui = {
        ten: ten.value.trim(),
        bo_phan: bp.value
          .split('\n')
          .map((s) => s.trim())
          .filter((s) => s !== ''),
        quan_tri: { ho_ten: hoTen.value.trim(), chuc_vu: chucVu.value.trim() },
      };
      if (new Set(k.bo_phan).size !== k.bo_phan.length) {
        baoO(bp, 'Có tên bộ phận bị trùng, mỗi dòng một tên khác nhau.');
        return;
      }
      if (k.bo_phan.length > 100) {
        baoO(bp, 'Tối đa 100 bộ phận.');
        return;
      }
      if (k.bo_phan.some((s) => s.length > 200)) {
        baoO(bp, 'Mỗi tên bộ phận tối đa 200 ký tự.');
        return;
      }
      const ly = await hoiLyDoNhay(`Tạo đơn vị ${k.ten} (${String(k.bo_phan.length)} bộ phận, quản trị: ${k.quan_tri.ho_ten})`);
      if (!ly) return;
      const r = await goiNhay('/api/don-vi', { ...k, ly_do: ly }, { loai: 'don_vi.tao', doi_tuong: 'moi', noi_dung: noiDungTao(k) });
      kiemKiemToan(r.j);
      h.close();
      datDiaChi(['don-vi', chu(r.j['id'])]);
      await bc.taiLai(`Đã tạo đơn vị ${k.ten}. Bấm "Cấp mã" ở dòng quản trị đơn vị để kích hoạt máy đầu tiên.`);
      window.scrollTo(0, 0);
    }, 'chinh');
  them(h, el('div', { class: 'hang chan-hop' }, nutDong(h, 'Huỷ'), nutTao));
}

function trangThaiDv(d: O): [string, SacThai] {
  const co = (k: string) => typeof d[k] === 'number';
  if (co('xoa_xong_luc')) return [`Đã xoá ${ngayGon(d['xoa_xong_luc'])}`, 'thuong'];
  if (co('xoa_luc')) return ['Đang xoá dữ liệu', 'nguy'];
  if (co('ngung_luc')) return [`Đã ngừng ${ngayGon(d['ngung_luc'])}`, 'nguy'];
  return chu(d['ten']) === '' ? ['Không đọc được', 'chu-y'] : ['Đang dùng', 'tot'];
}

export async function phanDonVi(bc: BoiCanh): Promise<HTMLElement> {
  const dvMo = diaChi()[0] === 'don-vi' ? diaChi()[1] : undefined;
  if (dvMo !== undefined) {
    try {
      return el('div', {}, ...(await phanMotDonVi(dvMo, bc)));
    } catch (e) {
      // Giữ nguyên địa chỉ: mất mạng thoáng qua không được đẩy người dùng khỏi đơn vị đang làm.
      return el(
        'section',
        {},
        el('h2', {}, 'Chưa mở được đơn vị này'),
        el('p', { role: 'alert' }, thongDiepLoi(e)),
        el(
          'div',
          { class: 'hang' },
          nut('← Danh sách đơn vị', async () => {
            datDiaChi(['don-vi']);
            await bc.taiLai();
          }),
          nut('Thử lại', () => bc.taiLai(), 'chinh'),
        ),
      );
    }
  }
  const ds = (await goi('GET', '/api/don-vi')).j['don_vi'] as O[];
  const mo = (d: O) => {
    const b = nut('Mở', async () => {
      datDiaChi(['don-vi', chu(d['id'])]);
      await bc.taiLai();
    });
    b.setAttribute('aria-label', `Mở ${chu(d['ten']) || chu(d['id'])}`);
    return b;
  };
  const tao = (): HTMLButtonElement =>
    nut('Tạo đơn vị', () => {
      moTaoDonVi(bc);
      return Promise.resolve();
    }, 'chinh');
  return el(
    'section',
    {},
    dauKhoi(bc.laChu ? 'Mọi đơn vị' : 'Đơn vị bạn quản trị', ...(bc.laChu ? [tao()] : [])),
    ds.length === 0
      ? trong(bc.laChu ? 'Chưa có đơn vị nào. Bấm "Tạo đơn vị" để bắt đầu.' : 'Bạn chưa được gắn với đơn vị nào. Nhờ Chủ hệ thống gắn.')
      : bang(
          'Danh sách đơn vị',
          ['Tên đơn vị', 'Trạng thái', ...(bc.laChu ? ['Ngày tạo'] : []), 'Mã', ''],
          ds.map((d) => [
            el('strong', {}, chu(d['ten']) || (typeof d['xoa_xong_luc'] === 'number' ? '(đã xoá tên)' : '(tài khoản đơn vị đã khoá)')),
            nhanTt(...trangThaiDv(d)),
            ...(bc.laChu ? [ngayGon(d['tao_luc'])] : []),
            el('span', { class: 'ma-nho' }, chu(d['id'])),
            typeof d['xoa_xong_luc'] === 'number' ? '' : mo(d),
          ]),
        ),
  );
}
