// Tiện ích DOM dùng chung cho các màn quản trị: chỉ dựng DOM bằng API an toàn (textContent, không innerHTML).
import { LoiGoi } from './goi-api';

export type O = Record<string, unknown>;

const THONG_BAO: Readonly<Record<string, string>> = {
  'chua-duoc-cap-vai-tro': 'Email Cloudflare Access của bạn chưa được cấp vai trò trên trang này.',
  'tai-khoan-khoa': 'Tài khoản của bạn đang bị khoá.',
  'can-xac-thuc-lai': 'Thao tác này cần đăng nhập lại (quá 15 phút từ lần xác nhận trước).',
  'hanh-dong-da-doi': 'Nội dung vừa thay đổi sau khi bạn xem. Tải lại rồi làm lại.',
  'bam-hanh-dong': 'Thiếu thông tin xác nhận thao tác. Tải lại trang rồi làm lại.',
  'csrf': 'Yêu cầu bị chặn (không đúng nguồn). Tải lại trang.',
  'chua-dang-nhap-lai': 'CHƯA làm gì vì bạn chưa đăng nhập lại. Nội dung đã nhập còn nguyên, bấm lại khi sẵn sàng.',
  'nguoi-khac': 'Bạn vừa đăng nhập bằng tài khoản khác với tài khoản đang mở trang này. Chưa làm gì. Tải lại trang rồi làm lại.',
  'khong-ket-noi': 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
  'mat-mang': 'Mất kết nối giữa chừng, CHƯA RÕ máy chủ đã làm hay chưa. Tải lại trang xem kết quả trước khi bấm lại.',
  'tham-so': 'Bộ lọc không hợp lệ. Xem lại ngày đã nhập.',
  'khong-du-quyen': 'Bạn không có quyền làm việc này.',
  'qua-nhieu-lan': 'Thử quá nhiều lần, hãy đợi vài phút.',
  'ly-do': 'Cần ghi lý do (3-500 ký tự).',
  'email-da-co': 'Email này đã có tài khoản.',
  'chua-du-24-gio': 'Đề nghị chỉ thực hiện được sau 24 giờ kể từ lúc tạo.',
  'de-nghi-het-han': 'Đề nghị đã quá 7 ngày, hãy tạo lại.',
  'nguoi-duyet-het-hieu-luc': 'Người duyệt không còn quyền phát hành, hãy tạo lại đề nghị.',
  'chua-du-hai-nguoi': 'Cần ít nhất hai người phát hành mới bật được, và bạn phải là một trong số đó.',
  'dich-da-doi': 'Tài khoản đích đã đổi (email, vai trò hoặc trạng thái) từ lúc đề nghị. Huỷ đề nghị này rồi tạo lại nếu vẫn cần.',
  'de-nghi-cu': 'Đề nghị tạo trước khi đổi cách đăng nhập, hãy huỷ và tạo lại.',
  'de-nghi-da-co': 'Bạn đã có một đề nghị giống hệt đang chờ.',
  'xung-dot': 'Dữ liệu vừa thay đổi, hãy tải lại rồi thử lại.',
  'url-cu-phap': 'Địa chỉ không hợp lệ. Cần địa chỉ bắt đầu bằng https, không có tài khoản, ký tự lạ hay tên miền xn--.',
  'url-noi-bo': 'Địa chỉ trỏ vào mạng nội bộ hoặc là địa chỉ IP. Danh bạ công khai chỉ nhận tên miền công khai.',
  'url-bi-mat': 'Địa chỉ có vẻ chứa mã truy cập hoặc mật khẩu. Bỏ phần đó rồi lưu lại.',
  ten: 'Tên không hợp lệ (1-200 ký tự, một dòng).',
  'mo-ta': 'Mô tả không hợp lệ (tối đa 4000 ký tự, một dòng).',
  'tu-khoa': 'Tối đa 20 từ khoá, mỗi từ tối đa 60 ký tự.',
  'bieu-tuong': 'Tên biểu tượng chỉ gồm chữ thường, số và dấu gạch dưới.',
  'nhom-khong-co': 'Nhóm đã chọn không còn, hãy tải lại trang.',
  'nhom-con-muc': 'Nhóm còn mục. Chuyển hoặc xoá các mục trong nhóm trước.',
  'nhom-da-xoa': 'Nhóm của mục này đã bị xoá, hãy khôi phục nhóm trước.',
  'qua-nhieu-muc': 'Đã tới giới hạn số nhóm hoặc số mục.',
  'qua-tran-ngay': 'Tài khoản này đã sửa nháp quá nhiều trong hôm nay. Thử lại sau 7 giờ sáng mai; nếu không phải bạn làm, báo Chủ hệ thống khoá tài khoản.',
  'so-nhay-bat-thuong': 'Sổ bản phát có số tăng bất thường nên máy chủ ký dừng lại. Có thể sổ đã bị sửa: xem sổ tay khoá ký, mục 9.',
  'ky-chua-bat': 'Máy chủ ký chưa được bật ở môi trường này nên chưa phát hành hay khôi phục được.',
  'chua-bat': 'Chức năng này chưa được bật ở môi trường này.',
  'ky-that-bai': 'Máy chủ ký không trả lời được. Thử lại sau; xem lịch sử bản phát trước khi bấm lại.',
  'ky-tra-loi-hong': 'Máy chủ ký trả lời không đọc được. Xem lịch sử bản phát trước khi bấm lại.',
  'r2-khong-ro': 'Không rõ bản mới đã lên hay chưa. Xem lịch sử bản phát và nhật ký trước khi bấm lại.',
  'dong-bang': 'Danh bạ đang đóng băng, không phát được nội dung mới.',
  'da-dong-bang': 'Danh bạ đã đóng băng rồi.',
  'chua-dong-bang': 'Danh bạ không còn đóng băng.',
  'nhap-da-doi': 'Nháp vừa thay đổi sau khi bạn xem. Xem lại thay đổi rồi bấm phát hành.',
  'ban-hien-hanh-da-doi': 'Bản đang phục vụ vừa thay đổi sau khi bạn xem. Xem lại rồi trả lời lại câu hỏi bản hỏng.',
  'tu-sua-tu-phat': 'Bạn đã sửa nháp kể từ bản phát trước, nên cần một người phát hành khác bấm phát hành.',
  'nhap-can-nguoi-khac': 'Nháp được nhập bằng lệnh, cần một quản trị viên phát hành khác bấm phát hành bản này.',
  'noi-dung': 'Nội dung chưa đạt bộ kiểm, xem danh sách lỗi.',
  'qua-tran': 'Đã tới giới hạn số lượt phát trong giờ hoặc trong ngày. Thử lại sau.',
  'khong-phai-nguoi-phat-hanh': 'Cần là người phát hành (chủ hoặc quản trị viên) đang hoạt động.',
  'tu-duyet': 'Người tạo yêu cầu không tự duyệt được, cần người phát hành khác.',
  'yeu-cau-het-han': 'Yêu cầu khôi phục đã quá 24 giờ, hãy tạo lại.',
  'qua-nhieu-yeu-cau-cho': 'Bạn đang có 3 yêu cầu khôi phục chờ duyệt. Huỷ bớt rồi thử lại.',
  'dang-phuc-vu': 'Bản này đang phục vụ rồi.',
  'da-danh-dau': 'Bản này đã được đánh dấu hỏng.',
  'trang-thai': 'Yêu cầu này đã được xử lý hoặc đã huỷ. Tải lại để xem.',
  'can-nguoi-thu-hai': 'Việc này cần một người phát hành thứ hai.',
  'dieu-kien-da-doi': 'Điều kiện phát hành vừa thay đổi giữa chừng. Tải lại rồi thử lại.',
  'r2-doi': 'Có bản khác vừa lên trong lúc ký. Xem lịch sử rồi thử lại.',
  'chua-noi-api': 'Môi trường này chưa nối máy chủ đơn vị.',
  'loi-may-chu': 'Máy chủ đơn vị đang lỗi. Thử lại sau.',
  'chuyen-chua-ro':
    'CHƯA RÕ đơn vị đã chuyển sang bản khôi phục hay chưa. KHÔNG khôi phục lại ngay. Đợi 5 phút, tải lại trang, mở Nhật ký đơn vị: có dòng khoi_phuc_the_he mới trong khoảng 10 phút gần đây là đã chuyển xong.',
  'da-chuyen-luot-khac':
    'Một lượt khôi phục khác đang chuyển hoặc vừa chuyển đơn vị này. KHÔNG khôi phục lại: làm lại có thể mất việc mọi người vừa ghi. Đợi 5 phút, tải lại trang rồi xem Nhật ký đơn vị.',
  'da-ngung': 'Đơn vị đã ngừng sử dụng (hoặc đang bị xoá), không làm được việc này. Tải lại trang để xem.',
  'ten-khong-khop': 'Tên đơn vị gõ lại không khớp.',
  'tam-ngung': 'Đơn vị đang được khôi phục. Đợi khoảng 5 phút rồi tải lại trang.',
  'du-lieu-sai': 'Dữ liệu chưa hợp lệ, xem lại các trường đã nhập.',
  'truong-la': 'Dữ liệu có trường không được phép.',
  'khong-tim-thay': 'Không tìm thấy (có thể vừa bị xoá). Tải lại.',
  'trang-thai-sai': 'Trạng thái hiện tại không cho phép việc này (vd. bộ phận còn người, tài khoản đang khoá). Tải lại rồi xem lại.',
  'nguoi-khong-hop-le': 'Người hoặc bộ phận đã chọn không hợp lệ.',
  'qua-nhieu': 'Thao tác quá nhanh, đợi một lát rồi thử lại.',
  'bo-phan': 'Danh sách bộ phận không hợp lệ (tên 1-200 ký tự, không trùng, tối đa 100; tổng dữ liệu tối đa 16 KiB).',
  'ho-ten': 'Họ tên không hợp lệ (1-200 ký tự).',
  'chuc-vu': 'Chức vụ tối đa 200 ký tự.',
  'lenh': 'Lệnh không hợp lệ.',
  'ban': 'Tệp sao lưu không hợp lệ.',
  'tai-khoan': 'Tài khoản trang phải là Quản trị viên đang hoạt động.',
  'tai-khoan-don-vi': 'Tài khoản đơn vị phải là Quản trị đơn vị đang hoạt động.',
  'da-gan': 'Đã gắn rồi (hoặc tài khoản đơn vị này đã gắn với người khác).',
  'qua-lon': 'Dữ liệu gửi lên quá lớn.',
};

// Hộp thoại nhập lý do (thao tác nhạy luôn kèm lý do bằng chữ - L6).
export function hoiLyDo(tieuDe: string): Promise<string | null> {
  return new Promise((xong) => {
    const o = el('textarea', { rows: '3', maxlength: '500', 'aria-required': 'true' });
    const huy = el('button', { type: 'button', onclick: () => { hop.close(''); } }, 'Huỷ');
    const bieuMau = el(
      'form',
      { class: 'bieu-mau', novalidate: true },
      el('h2', { id: 'tieu-de-hop' }, tieuDe),
      truong('Lý do', o, 'Ít nhất 3 ký tự. Ghi vĩnh viễn vào nhật ký, không gõ họ tên cán bộ.'),
      el('div', { class: 'hang chan-hop' }, huy, el('button', { type: 'submit', class: 'chinh' }, 'Xác nhận')),
    );
    const hop = el('dialog', { 'aria-labelledby': 'tieu-de-hop' }, bieuMau);
    bieuMau.addEventListener('submit', (e) => {
      e.preventDefault();
      if (o.value.trim().length < 3) {
        baoO(o, 'Chưa gửi: lý do cần ít nhất 3 ký tự.');
        return;
      }
      hop.close('ok');
    });
    hop.addEventListener('close', () => {
      hop.remove();
      xong(hop.returnValue === 'ok' ? o.value.trim() : null);
    });
    them(document.body, hop);
    hop.showModal();
    o.focus();
  });
}

// ---------- Lỗi tại ô nhập ----------

type ONhap = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
let soLoi = 0;

// Câu lỗi ngay dưới ô, tự mất khi người dùng sửa ô đó.
export function baoO(o: ONhap, cau: string): void {
  const goiY = o.getAttribute('aria-describedby');
  const cu = document.getElementById(o.dataset['loi'] ?? '');
  if (o.getAttribute('aria-invalid') === 'true' && cu) cu.textContent = cau;
  else {
    const p = el('span', { class: 'loi loi-o', role: 'alert', id: `loi-o-${String(++soLoi)}` }, cau);
    o.parentNode?.insertBefore(p, o.nextSibling);
    o.setAttribute('aria-invalid', 'true');
    o.dataset['loi'] = p.id;
    o.setAttribute('aria-describedby', goiY === null ? p.id : `${p.id} ${goiY}`);
    const bo = () => {
      p.remove();
      o.removeAttribute('aria-invalid');
      delete o.dataset['loi'];
      if (goiY === null) o.removeAttribute('aria-describedby');
      else o.setAttribute('aria-describedby', goiY);
      o.removeEventListener('input', bo);
      o.removeEventListener('change', bo);
    };
    o.addEventListener('input', bo);
    o.addEventListener('change', bo);
  }
  o.focus();
}

// Mọi ô trống đều được báo; con trỏ về ô trống đầu tiên. true ⇒ đủ.
export function duO(...ds: [ONhap, string][]): boolean {
  const thieu = ds.filter(([o]) => o.value.trim() === '');
  for (const [o, cau] of thieu) baoO(o, cau);
  thieu[0]?.[0].focus();
  return thieu.length === 0;
}

// ---------- Bộ thành phần chung (CN3) ----------

let soO = 0;

// Ô nhập: nhãn ở trên, lỗi rồi gợi ý ở dưới. Mọi ô nhập chữ, ngày, lựa chọn của trang đi qua đây để thẳng hàng và cùng chiều cao.
export function truong(nhan: string, o: ONhap, goiY = ''): HTMLElement {
  if (o.id === '') o.id = `o-${String(++soO)}`;
  const g = goiY === '' ? null : el('small', { class: 'goi-y', id: `${o.id}-goi-y` }, goiY);
  if (g) o.setAttribute('aria-describedby', g.id);
  return el('div', { class: 'truong' }, el('label', { for: o.id }, nhan), o, g);
}

export const oTich = (nhan: string, o: HTMLInputElement): HTMLElement => el('label', { class: 'chon' }, o, el('span', {}, nhan));

// Các ô và nút trên cùng một hàng; hẹp thì xuống dòng.
export const hangO = (...con: Node[]): HTMLElement => el('div', { class: 'hang-o' }, ...con);

// Đầu một khối: tiêu đề bên trái, việc làm được bên phải.
export function dauKhoi(tieuDe: string, ...viec: Node[]): HTMLElement {
  return el('div', { class: 'dau-khoi' }, el('h2', {}, tieuDe), viec.length > 0 ? el('div', { class: 'hang' }, ...viec) : null);
}

export type SacThai = 'tot' | 'chu-y' | 'nguy' | 'thuong';
export const nhanTt = (cau: string, sac: SacThai = 'thuong'): HTMLElement => el('span', { class: `nhan-tt ${sac}` }, cau);

export const trong = (cau: string, ...viec: Node[]): HTMLElement => el('div', { class: 'trong' }, el('p', {}, cau), ...viec);

// Hộp thoại chung. Đang nhập dở mà bấm Esc thì hỏi lại, không mất nội dung vì lỡ tay.
export function hopThoai(tieuDe: string, lop: string, ...noiDung: Node[]): HTMLDialogElement {
  const h = el('dialog', { 'aria-label': tieuDe, ...(lop === '' ? {} : { class: lop }) }, el('h2', {}, tieuDe), ...noiDung);
  let daSua = false;
  h.addEventListener('input', () => {
    daSua = true;
  });
  h.addEventListener('cancel', (e) => {
    if (e.target === h && daSua && !confirm('Đóng và bỏ nội dung đang nhập?')) e.preventDefault();
  });
  h.addEventListener('close', () => {
    h.remove();
  });
  them(document.body, h);
  h.showModal();
  return h;
}

export const nutDong = (h: HTMLDialogElement, nhan = 'Đóng'): HTMLButtonElement => el('button', { type: 'button', onclick: () => { h.close(); } }, nhan);

let khiHetPhien: () => void = () => undefined;
export function datKhiHetPhien(viec: () => void): void {
  khiHetPhien = viec;
}

// `@cloudflare/workers-types` khai một `Element` toàn cục (HTMLRewriter) đè chữ ký `append` của DOM ⇒ dùng appendChild.
export function them(cha: Node, ...con: (Node | string)[]): void {
  for (const c of con) cha.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
}

export function el<K extends keyof HTMLElementTagNameMap>(the: K, thuocTinh: O = {}, ...con: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(the);
  for (const [k, v] of Object.entries(thuocTinh)) {
    if (k === 'onclick' && typeof v === 'function') e.addEventListener('click', v as EventListener);
    else if (typeof v === 'string') e.setAttribute(k, v);
    else if (v === true) e.setAttribute(k, '');
  }
  for (const c of con) if (c !== null) them(e, c);
  return e;
}

export const ngay = (s: unknown) => (typeof s === 'string' ? new Date(s).toLocaleString('vi-VN') : '');
export const chu = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

export function bang(ten: string, dau: string[], dong: (Node | string)[][]): HTMLElement {
  const b = el(
    'table',
    { role: 'table', 'aria-label': ten },
    el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, ...dau.map((d) => el('th', { scope: 'col', role: 'columnheader' }, d === '' ? el('span', { class: 'an-chu' }, 'Thao tác') : d)))),
    el('tbody', { role: 'rowgroup' }, ...dong.map((d) => el('tr', { role: 'row' }, ...d.map((o, i) => el('td', { role: 'cell', 'data-nhan': dau[i] ?? '', ...(o === '' ? { class: 'rong' } : {}) }, o))))),
  );
  return el('div', { class: 'cuon', role: 'region', 'aria-label': ten, tabindex: '0' }, b);
}

export const thongDiepMa = (ma: string): string => THONG_BAO[ma] ?? `Lỗi: ${ma || 'không rõ'}`;

export const thongDiepLoi = (e: unknown): string => thongDiepMa(e instanceof LoiGoi ? e.ma : '');

// Chỗ người dùng đang nhìn: hộp thoại đang mở trên cùng, không có thì dải thông báo (dính đầu màn hình khi cuộn).
function noiBao(): HTMLElement | null {
  const hop = Array.from(document.querySelectorAll<HTMLElement>('dialog[open]')).at(-1);
  if (!hop) return document.getElementById('thong-bao');
  const co = hop.querySelector<HTMLElement>('.bao-hop');
  if (co) return co;
  const p = el('p', { class: 'bao-hop', role: 'status', 'aria-live': 'polite' });
  // Hàng nút dính đáy hộp: câu báo phải nằm trong hàng đó, để dưới nó thì hộp dài che mất.
  const chan = hop.querySelector('.chan-hop');
  if (chan) chan.insertBefore(p, chan.firstChild);
  else them(hop, p);
  return p;
}

function ghiBao(tb: HTMLElement | null, s: string, loi: boolean): void {
  if (!tb) return;
  tb.textContent = s;
  tb.classList.toggle('la-loi', loi);
}

export function baoLoi(e: unknown): void {
  ghiBao(noiBao(), thongDiepLoi(e), true);
  if (e instanceof LoiGoi && (e.ma === 'chua-duoc-cap-vai-tro' || e.ma === 'tai-khoan-khoa')) khiHetPhien();
}

export function baoXong(s: string): void {
  ghiBao(document.getElementById('thong-bao'), s, false);
}

// Việc chưa làm được vì dữ liệu nhập (không gắn được vào một ô cụ thể).
export function baoChua(s: string): void {
  ghiBao(noiBao(), s, true);
}

const DANG_GUI = 'Đang gửi, vui lòng đợi...';

// Gọi khi bắt đầu gửi thao tác ghi; trả về hàm dọn (chỉ xoá đúng câu của mình).
export function hienDangGui(): () => void {
  const tb = noiBao();
  ghiBao(tb, DANG_GUI, false);
  return () => {
    if (tb?.textContent === DANG_GUI) tb.textContent = '';
  };
}

// `kieu`: true = nguy hiểm (đỏ), 'chinh' = việc chính của khối (mỗi khối tối đa một), bỏ trống = nút phụ.
export function nut(nhan: string, viec: () => Promise<void>, kieu: boolean | 'chinh' = false): HTMLButtonElement {
  const b = el('button', { type: 'button', ...(kieu === false ? {} : { class: kieu === true ? 'nguy-hiem' : 'chinh' }) }, nhan);
  b.addEventListener('click', () => {
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    viec()
      .catch(baoLoi)
      .finally(() => {
        b.disabled = false;
        b.removeAttribute('aria-busy');
      });
  });
  return b;
}

