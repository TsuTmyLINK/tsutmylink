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
  'dang-chuyen-xac-nhan': 'Đang chuyển sang đăng nhập lại cho thao tác nhạy...',
  'dang-chuyen-dang-nhap': 'Phiên đã hết, đang tải lại trang...',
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
    const o = el('textarea', { rows: '3', maxlength: '500', required: true, 'aria-label': 'Lý do' });
    const hop = el('dialog', { 'aria-labelledby': 'tieu-de-hop' }, el('h2', { id: 'tieu-de-hop' }, tieuDe), el('label', {}, 'Lý do (ghi vĩnh viễn vào nhật ký, không gõ họ tên cán bộ)', o));
    const huy = el('button', { type: 'button', onclick: () => { hop.close(''); } }, 'Huỷ');
    const dongY = el('button', { type: 'button', class: 'chinh', onclick: () => { hop.close(o.value.trim().length >= 3 ? 'ok' : ''); } }, 'Xác nhận');
    them(hop, el('div', { class: 'hang' }, huy, dongY));
    hop.addEventListener('close', () => {
      hop.remove();
      xong(hop.returnValue === 'ok' ? o.value.trim() : null);
    });
    them(document.body, hop);
    hop.showModal();
    o.focus();
  });
}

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
    {},
    el('thead', {}, el('tr', {}, ...dau.map((d) => el('th', { scope: 'col' }, d)))),
    el('tbody', {}, ...dong.map((d) => el('tr', {}, ...d.map((o) => el('td', {}, o))))),
  );
  return el('div', { class: 'cuon', role: 'region', 'aria-label': ten, tabindex: '0' }, b);
}

export const thongDiepMa = (ma: string): string => THONG_BAO[ma] ?? `Lỗi: ${ma || 'không rõ'}`;

export const thongDiepLoi = (e: unknown): string => thongDiepMa(e instanceof LoiGoi ? e.ma : '');

export function baoLoi(e: unknown): void {
  const tb = document.getElementById('thong-bao');
  if (tb) tb.textContent = thongDiepLoi(e);
  if (e instanceof LoiGoi && (e.ma === 'chua-duoc-cap-vai-tro' || e.ma === 'tai-khoan-khoa')) khiHetPhien();
}

export function baoXong(s: string): void {
  const tb = document.getElementById('thong-bao');
  if (tb) tb.textContent = s;
}

export function nut(nhan: string, viec: () => Promise<void>, nguyHiem = false): HTMLButtonElement {
  const b = el('button', { type: 'button', ...(nguyHiem ? { class: 'nguy-hiem' } : {}) }, nhan);
  b.addEventListener('click', () => {
    b.disabled = true;
    viec()
      .catch(baoLoi)
      .finally(() => {
        b.disabled = false;
      });
  });
  return b;
}

