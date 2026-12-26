// Trang quản trị (QT2 + QT2b, ADR-0020): đăng nhập do Cloudflare Access đảm nhiệm (không passkey/liên kết mời); tài khoản của tôi, quản lý
// tài khoản (email + vai trò), phiên Access, đề nghị, nhật ký.
// Chỉ dựng DOM bằng API an toàn (textContent, không innerHTML); không tài nguyên ngoài (CSP script-src 'self').
// Máy chủ là nơi quyết quyền (L4): ẩn nút ở đây chỉ để gọn giao diện, không phải lớp bảo vệ.
import { phanDanhBa } from './danh-ba';
import { phanDonVi } from './don-vi';
import { phanPhatHanh } from './phat-hanh';
import { bang, chu, dauKhoi, duO, hangO, hopThoai, ngay, nhanTt, nutDong, baoLoi, baoXong, datKhiHetPhien, el, nut, them, trong, truong, type O } from './dom';
import { datDiaChi, diaChi } from './dia-chi';
import { TRANG_XONG, trangXong } from './dang-nhap-lai';
import { datNguoiDangXem, goi, goiNhay, hoiLyDoNhay, LoiGoi } from './goi-api';
import { bieuTuong } from './bieu-tuong';
import { phanKiemToan } from './nhat-ky';
import { phanTongQuan } from './tong-quan';

const goc = document.getElementById('goc') as HTMLElement;
const dai = document.getElementById('dai-thu') as HTMLElement;
const tren = document.getElementById('tren') as HTMLElement;
const ben = document.getElementById('ben') as HTMLElement;

// Chế độ sáng/tối theo hệ thống (token bộ chung chọn theo `data-theme`).
const toiHeThong = window.matchMedia('(prefers-color-scheme: dark)');
const datChuDe = () => {
  document.documentElement.dataset['theme'] = toiHeThong.matches ? 'dark' : 'light';
};
datChuDe();
toiHeThong.addEventListener('change', datChuDe);

const TEN_TRANG = 'Quản trị Tmy LINK';
function datMoiTruong(mt: string): void {
  const thu = mt !== 'production';
  dai.hidden = !thu;
  document.title = thu ? `[THỬ] ${TEN_TRANG}` : TEN_TRANG;
}

const VAI_TRO: Readonly<Record<string, string>> = { chu: 'Chủ hệ thống', quan_tri: 'Quản trị viên', bien_tap: 'Biên tập viên', giam_sat: 'Giám sát' };
const TRANG_THAI: Readonly<Record<string, string>> = { cho_kich_hoat: 'Chờ kích hoạt', hoat_dong: 'Hoạt động', khoa: 'Đã khoá' };

function khung(...noiDung: Node[]): void {
  tren.hidden = true;
  ben.hidden = true;
  goc.replaceChildren(el('h1', {}, TEN_TRANG), el('p', { id: 'thong-bao', role: 'status', 'aria-live': 'polite' }), ...noiDung);
}

// ---------- Bị từ chối (đã qua Access nhưng chưa có vai trò / bị khoá) ----------

const LY_DO_TU_CHOI: Readonly<Record<string, string>> = {
  'chua-duoc-cap-vai-tro': 'Email Cloudflare Access của bạn chưa được cấp vai trò trên trang này. Nhờ quản trị viên thêm email ở mục Tài khoản.',
  'tai-khoan-khoa': 'Tài khoản của bạn đang bị khoá hoặc chưa được mở. Liên hệ quản trị viên.',
};

function trangTuChoi(ma: string): void {
  khung(el('h2', {}, 'Chưa vào được'), el('p', {}, LY_DO_TU_CHOI[ma] ?? 'Truy cập bị từ chối.'), el('p', {}, el('a', { href: '/cdn-cgi/access/logout' }, 'Đăng xuất khỏi Cloudflare Access')));
}

// ---------- Sau đăng nhập ----------

interface Toi {
  tai_khoan: { id: string; email: string; ten: string; vai_tro: string };
  la_nguoi_phat_hanh: boolean;
  che_do_hai_nguoi: boolean;
  moi_truong: string;
}

function phanCuaToi(toi: Toi): HTMLElement {
  const tk = toi.tai_khoan;
  return el(
    'section',
    {},
    el('h2', {}, 'Tài khoản của tôi'),
    el('p', {}, `${tk.ten} · ${tk.email} · ${VAI_TRO[tk.vai_tro] ?? tk.vai_tro}`),
    el('p', {}, toi.la_nguoi_phat_hanh ? 'Bạn là người phát hành danh bạ.' : '', toi.che_do_hai_nguoi ? ' Chế độ hai người đang bật.' : ''),
    el(
      'p',
      {},
      'Đăng nhập do Cloudflare Access đảm nhiệm. Thao tác nhạy (phát hành, tài khoản, đề nghị) hỏi đăng nhập lại nếu lần xác nhận gần nhất đã quá 15 phút.',
    ),
  );
}

async function ketQuaGiam(r: { status: number; j: O }, xong: string): Promise<void> {
  // Báo SAU khi vẽ lại: vẽ lại thay cả dải thông báo.
  await moTrang();
  baoXong(r.status === 202 ? 'Đã tạo đề nghị, chờ người phát hành khác duyệt và đủ 24 giờ.' : xong);
}

// Vai trò người đang đăng nhập cấp được (máy chủ kiểm lại).
const vaiCapDuoc = (toi: Toi): string[] => (toi.tai_khoan.vai_tro === 'chu' ? ['quan_tri', 'bien_tap', 'giam_sat'] : ['bien_tap', 'giam_sat']);
const chonVai = (toi: Toi, hienTai: unknown): HTMLSelectElement =>
  el('select', {}, ...vaiCapDuoc(toi).map((v) => el('option', { value: v, ...(v === hienTai ? { selected: true } : {}) }, VAI_TRO[v] ?? v)));

// Sửa một tài khoản: tên, email, vai trò - mỗi phần một nút lưu vì mỗi phần là một thao tác riêng ở máy chủ.
async function moChiTiet(toi: Toi, dong: O): Promise<void> {
  const id = chu(dong['id']);
  const t = (await goi('GET', `/api/tai-khoan/${id}`)).j['tai_khoan'] as O;
  const ten = el('input', { value: chu(t['ten']), maxlength: '80' });
  const email = el('input', { type: 'email', value: chu(t['email']), maxlength: '254' });
  const vai = chonVai(toi, dong['vai_tro']);
  // Hộp chỉ đóng khi máy chủ đã làm xong: huỷ hoặc lỗi thì báo ngay trong hộp, nội dung vừa nhập còn nguyên.
  const hop = hopThoai(
    `Sửa ${chu(t['ten'])}`,
    '',
    el(
      'div',
      { class: 'bieu-mau' },
      hangO(
        truong('Tên', ten),
        nut('Lưu tên', async () => {
          if (!duO([ten, 'Nhập tên.'])) return;
          const kq = await goi('POST', `/api/tai-khoan/${id}`, { ten: ten.value });
          hop.close();
          await ketQuaGiam(kq, 'Đã đổi tên.');
        }),
      ),
      hangO(
        truong('Email', email, 'Đổi ở đây xong nhớ đổi cả trong policy Cloudflare Access.'),
        nut('Đổi email', async () => {
          if (!duO([email, 'Nhập email.'])) return;
          const moi = email.value.trim().toLowerCase();
          const ly = await hoiLyDoNhay(`Đổi email ${chu(t['email'])} thành ${moi} (nhớ đổi cả trong policy Access)`);
          if (!ly) return;
          const kq = await goiNhay(`/api/tai-khoan/${id}/email`, { email: moi, ly_do: ly }, { loai: 'tai_khoan.doi_email', doi_tuong: id, noi_dung: { email: moi } });
          hop.close();
          await ketQuaGiam(kq, 'Đã đổi email.');
        }),
      ),
      hangO(
        truong('Vai trò', vai),
        nut('Đổi vai trò', async () => {
          const vaiMoi = vai.value;
          const ly = await hoiLyDoNhay(`Đổi vai trò ${chu(t['email'])} thành ${VAI_TRO[vaiMoi] ?? vaiMoi}`);
          if (!ly) return;
          const kq = await goiNhay(`/api/tai-khoan/${id}/vai-tro`, { vai_tro: vaiMoi, ly_do: ly }, { loai: 'tai_khoan.doi_vai_tro', doi_tuong: id, noi_dung: { vai_tro: vaiMoi } });
          hop.close();
          await ketQuaGiam(kq, 'Đã đổi vai trò.');
        }),
      ),
    ),
  );
  them(hop, el('div', { class: 'hang chan-hop' }, nutDong(hop)));
}

function moThemNguoi(toi: Toi): void {
  const email = el('input', { type: 'email', maxlength: '254' });
  const ten = el('input', { maxlength: '80' });
  const vai = chonVai(toi, undefined);
  const hop = hopThoai('Thêm người', '', el('div', { class: 'bieu-mau' }, truong('Email', email, 'Thêm email này vào policy của CẢ HAI ứng dụng Cloudflare Access (thường và thao tác nhạy). Người đó bật xác minh 2 bước cho hộp thư.'), truong('Tên hiển thị', ten), truong('Vai trò', vai)));
  them(
    hop,
    el(
      'div',
      { class: 'hang chan-hop' },
      nutDong(hop, 'Huỷ'),
      nut('Thêm', async () => {
        if (!duO([email, 'Nhập email.'], [ten, 'Nhập tên hiển thị.'])) return;
        const e = email.value.trim().toLowerCase();
        const v = vai.value;
        const ly = await hoiLyDoNhay(`Thêm ${e} (${VAI_TRO[v] ?? v})`);
        if (!ly) return;
        const kq = await goiNhay('/api/tai-khoan', { email: e, ten: ten.value, vai_tro: v, ly_do: ly }, { loai: 'tai_khoan.moi', doi_tuong: 'moi', noi_dung: { email: e, vai_tro: v } });
        hop.close();
        await moTrang();
        baoXong(kq.status === 202 ? 'Đã thêm ở trạng thái khoá; cần người phát hành khác duyệt mở khoá (luật hai người).' : 'Đã thêm, có hiệu lực ngay. Nhớ thêm email vào policy Access.');
      }, 'chinh'),
    ),
  );
}

async function phanTaiKhoan(toi: Toi): Promise<HTMLElement> {
  const r = await goi('GET', '/api/tai-khoan');
  const ds = r.j['tai_khoan'] as O[];
  const thaoTac = (t: O): HTMLElement => {
    const id = chu(t['id']);
    const hanhDong = (nhan: string, duong: string, loai: string, xong: string, nguy = false) =>
      nut(
        nhan,
        async () => {
          const ly = await hoiLyDoNhay(`${nhan}: ${chu(t['email'])}`);
          if (!ly) return;
          await ketQuaGiam(await goiNhay(`/api/tai-khoan/${id}/${duong}`, { ly_do: ly }, { loai, doi_tuong: id, noi_dung: {} }), xong);
        },
        nguy,
      );
    const o = el('div', { class: 'hang' });
    if (t['xoa_luc']) {
      them(o, hanhDong('Khôi phục', 'khoi-phuc', 'tai_khoan.khoi_phuc', 'Đã khôi phục.'));
      return o;
    }
    them(
      o,
      nut('Sửa', () => moChiTiet(toi, t)),
      t['trang_thai'] === 'hoat_dong' ? hanhDong('Khoá', 'khoa', 'tai_khoan.khoa', 'Đã khoá. Nhớ thu hồi phiên Access của người này ở Cloudflare.', true) : hanhDong('Mở khoá', 'mo-khoa', 'tai_khoan.mo_khoa', 'Đã mở khoá.'),
      hanhDong('Xoá', 'xoa', 'tai_khoan.xoa', 'Đã xoá (có thể khôi phục).', true),
    );
    return o;
  };
  return el(
    'section',
    {},
    dauKhoi(
      'Người dùng trang quản trị',
      nut('Thêm người', () => {
        moThemNguoi(toi);
        return Promise.resolve();
      }, 'chinh'),
    ),
    bang(
      'Danh sách tài khoản',
      ['Tên', 'Vai trò', 'Trạng thái', 'Vào gần nhất', ''],
      ds.map((t) => [
        el('div', {}, el('strong', {}, chu(t['ten'])), el('span', { class: 'dong-phu' }, chu(t['email']))),
        el('div', {}, VAI_TRO[chu(t['vai_tro'])] ?? chu(t['vai_tro']), t['la_nguoi_phat_hanh'] === true ? el('span', { class: 'dong-phu' }, 'Người phát hành') : null),
        t['xoa_luc'] ? nhanTt('Đã xoá') : nhanTt(TRANG_THAI[chu(t['trang_thai'])] ?? chu(t['trang_thai']), t['trang_thai'] === 'hoat_dong' ? 'tot' : t['trang_thai'] === 'khoa' ? 'nguy' : 'chu-y'),
        ngay(t['thay_luc']),
        t['id'] === toi.tai_khoan.id ? el('span', { class: 'phu' }, 'Bạn') : thaoTac(t),
      ]),
    ),
  );
}

const HANH_DONG: Readonly<Record<string, string>> = {
  'tai_khoan.khoa': 'Khoá tài khoản',
  'tai_khoan.xoa': 'Xoá tài khoản',
  'tai_khoan.doi_vai_tro': 'Đổi vai trò',
  'tai_khoan.mo_khoa': 'Mở khoá tài khoản',
  'tai_khoan.khoi_phuc': 'Khôi phục tài khoản',
  'tai_khoan.doi_email': 'Đổi email',
  'he_thong.tat_hai_nguoi': 'Tắt chế độ hai người',
  'he_thong.go_dong_bang': 'Gỡ đóng băng danh bạ',
};

// Nói đủ mình đang duyệt gì: thao tác, đích, nội dung mới.
function moTaDeNghi(d: O): string {
  const nd = d['noi_dung'] as Record<string, string>;
  const phan = [HANH_DONG[chu(d['hanh_dong'])] ?? chu(d['hanh_dong'])];
  if (d['doi_tuong_ten']) phan.push(chu(d['doi_tuong_ten']));
  if (nd['vai_tro']) phan.push(`thành ${VAI_TRO[nd['vai_tro']] ?? nd['vai_tro']}`);
  if (nd['email']) phan.push(`thành ${nd['email']}`);
  return phan.join(' · ');
}

async function phanDeNghi(toi: Toi): Promise<HTMLElement> {
  const r = await goi('GET', '/api/de-nghi');
  const ds = r.j['de_nghi'] as O[];
  return el(
    'section',
    {},
    dauKhoi(
      'Đề nghị chờ duyệt',
      nut(toi.che_do_hai_nguoi ? 'Đề nghị tắt chế độ hai người' : 'Bật chế độ hai người', async () => {
        const ly = await hoiLyDoNhay(toi.che_do_hai_nguoi ? 'Đề nghị tắt chế độ hai người' : 'Bật chế độ hai người');
        if (!ly) return;
        const loai = toi.che_do_hai_nguoi ? 'he_thong.tat_hai_nguoi' : 'he_thong.bat_hai_nguoi';
        await ketQuaGiam(await goiNhay(`/api/he-thong/hai-nguoi/${toi.che_do_hai_nguoi ? 'tat' : 'bat'}`, { ly_do: ly }, { loai, doi_tuong: 'co:hai_nguoi', noi_dung: {} }), 'Đã bật chế độ hai người.');
      }),
    ),
    el('p', {}, 'Chế độ hai người: ', nhanTt(toi.che_do_hai_nguoi ? 'Đang bật' : 'Đang tắt', toi.che_do_hai_nguoi ? 'tot' : 'chu-y'), ' Khi bật, việc nhạy cần người phát hành thứ hai duyệt.'),
    ds.length === 0
      ? trong('Không có đề nghị nào.')
      : bang(
          'Đề nghị chờ duyệt',
          ['Thao tác', 'Người đề nghị', 'Lý do', 'Trạng thái', 'Làm được từ', 'Hết hạn', ''],
          ds.map((d) => {
            const id = chu(d['id']);
            // Băm gắn đúng đề nghị đang hiện (loại, đích, nội dung nguyên văn) - worker/api.ts `ndDeNghi`.
            const nd = { hanh_dong: chu(d['hanh_dong']), doi_tuong: chu(d['doi_tuong']), noi_dung: chu(d['noi_dung_goc']), van_tay_dich: chu(d['van_tay_dich']) };
            const nutDs = el('div', { class: 'hang' });
            if (d['trang_thai'] === 'cho_duyet' && d['boi'] !== toi.tai_khoan.id && d['doi_tuong'] !== toi.tai_khoan.id)
              them(nutDs, 
                nut('Duyệt', async () => {
                  const ly = await hoiLyDoNhay(`Duyệt: ${moTaDeNghi(d)}`);
                  if (!ly) return;
                  await goiNhay(`/api/de-nghi/${id}/duyet`, { ly_do: ly }, { loai: 'de_nghi.duyet', doi_tuong: id, noi_dung: nd });
                  await moTrang();
                  baoXong('Đã duyệt đề nghị.');
                }),
              );
            if (d['trang_thai'] === 'da_duyet' && d['boi'] === toi.tai_khoan.id)
              them(nutDs, nut('Thực hiện', async () => {
                await ketQuaGiam(await goiNhay(`/api/de-nghi/${id}/thuc-hien`, {}, { loai: 'de_nghi.thuc_hien', doi_tuong: id, noi_dung: nd }), 'Đã thực hiện.');
              }));
            if (d['boi'] === toi.tai_khoan.id || d['doi_tuong'] !== toi.tai_khoan.id) them(nutDs,
              nut('Huỷ', async () => {
                await goiNhay(`/api/de-nghi/${id}/huy`, {}, { loai: 'de_nghi.huy', doi_tuong: id, noi_dung: nd });
                await moTrang();
                baoXong('Đã huỷ đề nghị.');
              }),
            );
            return [moTaDeNghi(d), chu(d['boi_ten']), chu(d['ly_do']), d['trang_thai'] === 'da_duyet' ? nhanTt('Đã duyệt', 'tot') : nhanTt('Chờ duyệt', 'chu-y'), ngay(d['thuc_hien_tu']), ngay(d['het_han']), nutDs];
          }),
        ),
  );
}

type Tab = 'tong-quan' | 'don-vi' | 'danh-ba' | 'phat-hanh' | 'tai-khoan' | 'nhat-ky';
const BIEU_TUONG_TAB: Readonly<Record<Tab, string>> = { 'tong-quan': 'dashboard', 'don-vi': 'apartment', 'danh-ba': 'contacts', 'phat-hanh': 'publish', 'tai-khoan': 'manage_accounts', 'nhat-ky': 'history' };
let tabHienTai: Tab = 'tong-quan';

function chonTab(t: Tab): void {
  datDiaChi([t]);
  window.scrollTo(0, 0);
  void moTrang();
}

// Lượt vẽ mới nhất: câu trả lời của lượt cũ (bấm tab liên tiếp) không được đè lên tab đang mở.
let luotVe = 0;

async function noiDungTab(tab: Tab, toi: Toi): Promise<HTMLElement[]> {
  const vai = toi.tai_khoan.vai_tro;
  switch (tab) {
    case 'tong-quan':
      return [await phanTongQuan({ xemDeNghi: vai === 'chu' || vai === 'quan_tri', xemNhatKy: vai !== 'bien_tap', moTab: chonTab })];
    case 'don-vi':
      return [
        await phanDonVi({
          laChu: vai === 'chu',
          taiLai: async (thongBao) => {
            await moTrang();
            if (thongBao) baoXong(thongBao);
          },
        }),
      ];
    case 'danh-ba':
      return [await phanDanhBa(vai !== 'giam_sat')];
    case 'phat-hanh':
      return [
        await phanPhatHanh({
          nguoiPhatHanh: toi.la_nguoi_phat_hanh,
          taiLai: async (thongBao) => {
            await moTrang();
            baoXong(thongBao);
          },
          daDongBang: () => {
            void moTrang().then(() => {
              baoXong('Đã đóng băng danh bạ. Nếu nghi tài khoản bị chiếm: khoá tài khoản đó và thu hồi phiên Access ở Cloudflare.');
            });
          },
        }),
      ];
    case 'tai-khoan':
      return [phanCuaToi(toi), ...(vai === 'chu' || vai === 'quan_tri' ? [await phanTaiKhoan(toi), await phanDeNghi(toi)] : [])];
    case 'nhat-ky':
      return [await phanKiemToan(['chu', 'giam_sat'].includes(toi.tai_khoan.vai_tro))];
  }
}

function thanhTab(ds: [Tab, string][], chon: (t: Tab) => void): HTMLElement {
  const nutDs = ds.map(([t, nhan]) =>
    el('button', { type: 'button', role: 'tab', id: `tab-${t}`, 'aria-controls': 'noi-dung-tab', 'aria-selected': String(t === tabHienTai), tabindex: t === tabHienTai ? '0' : '-1', onclick: () => { chon(t); } }, bieuTuong(BIEU_TUONG_TAB[t]), nhan),
  );
  const thanh = el('div', { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Các phần quản trị', class: 'tab' }, ...nutDs);
  thanh.addEventListener('keydown', (e) => {
    const buoc = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const t = ds[(ds.findIndex(([x]) => x === tabHienTai) + buoc + ds.length) % ds.length];
    if (buoc !== 0 && t) chon(t[0]);
  });
  return thanh;
}

async function moTrang(): Promise<void> {
  const luot = ++luotVe;
  let toi: Toi;
  try {
    const r = await goi('GET', '/api/toi');
    toi = r.j as unknown as Toi;
    datNguoiDangXem(toi.tai_khoan.id);
  } catch (e) {
    if (luot !== luotVe) return;
    if (e instanceof LoiGoi && e.status === 403) {
      trangTuChoi(e.ma);
      return;
    }
    khung(el('p', {}, 'Không tải được trang. Thử tải lại.'));
    return;
  }
  const ds: [Tab, string][] = [
    ['tong-quan', 'Tổng quan'],
    ...(toi.tai_khoan.vai_tro === 'chu' || toi.tai_khoan.vai_tro === 'quan_tri' ? [['don-vi', 'Đơn vị'] as [Tab, string]] : []),
    ['danh-ba', 'Danh bạ'],
    ['phat-hanh', 'Phát hành'],
    ['tai-khoan', 'Tài khoản'],
  ];
  if (toi.tai_khoan.vai_tro !== 'bien_tap') ds.push(['nhat-ky', 'Nhật ký']);
  // Địa chỉ lạ hoặc phần không có quyền ⇒ về Tổng quan, sửa luôn địa chỉ cho khớp.
  tabHienTai = ds.find(([t]) => t === diaChi()[0])?.[0] ?? 'tong-quan';
  if (diaChi()[0] !== tabHienTai) datDiaChi([tabHienTai], true);
  const tab = tabHienTai;
  let loiTai: unknown = null;
  const phan = await noiDungTab(tab, toi).catch((e: unknown) => {
    loiTai = e;
    return [el('p', { role: 'alert' }, 'Không tải được phần này. Các tab khác vẫn dùng được; bấm lại tab để thử lại.')];
  });
  if (luot !== luotVe) return;
  const giuFocus = document.activeElement?.getAttribute('role') === 'tab';
  // Đăng xuất = đăng xuất Cloudflare Access (không còn phiên riêng của trang).
  const ra = el('a', { href: '/cdn-cgi/access/logout' }, 'Đăng xuất');
  datMoiTruong(toi.moi_truong);
  tren.replaceChildren(
    el('span', { class: 'thuong-hieu' }, TEN_TRANG),
    el('span', { class: 'moi-truong' }, toi.moi_truong === 'production' ? 'Chính thức' : 'Thử nghiệm'),
    el('span', { class: 'nguoi' }, `${toi.tai_khoan.ten} · ${toi.tai_khoan.email} · ${VAI_TRO[toi.tai_khoan.vai_tro] ?? toi.tai_khoan.vai_tro}`),
    ra,
  );
  ben.replaceChildren(thanhTab(ds, chonTab));
  tren.hidden = false;
  ben.hidden = false;
  goc.replaceChildren(
    el('h1', {}, ds.find(([t]) => t === tab)?.[1] ?? TEN_TRANG),
    el('p', { id: 'thong-bao', role: 'status', 'aria-live': 'polite' }),
    el('div', { role: 'tabpanel', id: 'noi-dung-tab', 'aria-labelledby': `tab-${tab}` }, ...phan),
  );
  if (giuFocus) document.getElementById(`tab-${tab}`)?.focus();
  if (loiTai !== null) baoLoi(loiTai);
}

datKhiHetPhien(() => void moTrang());
window.addEventListener('popstate', () => void moTrang());
if (location.pathname === TRANG_XONG) trangXong(goc);
else void moTrang();
