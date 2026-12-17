// Tiện ích DOM dùng chung cho các màn quản trị: chỉ dựng DOM bằng API an toàn (textContent, không innerHTML).
import { LoiGoi } from './goi-api';

export type O = Record<string, unknown>;

const THONG_BAO: Readonly<Record<string, string>> = {
  'chua-dang-nhap': 'Phiên đã hết, hãy đăng nhập lại.',
  'khong-du-quyen': 'Bạn không có quyền làm việc này.',
  'qua-nhieu-lan': 'Thử quá nhiều lần, hãy đợi vài phút.',
  'xac-thuc-that-bai': 'Xác minh passkey không thành công.',
  'lien-ket-khong-hop-le': 'Liên kết không hợp lệ, đã dùng, hết hạn, hoặc không dành cho email đang đăng nhập Access.',
  'ly-do': 'Cần ghi lý do (3-500 ký tự).',
  'email-da-co': 'Email này đã có tài khoản.',
  'passkey-cuoi': 'Không thu hồi được passkey cuối cùng của bạn.',
  'chua-du-24-gio': 'Đề nghị chỉ thực hiện được sau 24 giờ kể từ lúc tạo.',
  'de-nghi-het-han': 'Đề nghị đã quá 7 ngày, hãy tạo lại.',
  'nguoi-duyet-het-hieu-luc': 'Người duyệt không còn quyền phát hành, hãy tạo lại đề nghị.',
  'chua-du-hai-nguoi': 'Cần ít nhất hai người phát hành (mỗi người ≥ 2 passkey) mới bật được, và bạn phải là một trong số đó.',
  'de-nghi-da-co': 'Bạn đã có một đề nghị giống hệt đang chờ.',
  'xung-dot': 'Dữ liệu vừa thay đổi, hãy tải lại rồi thử lại.',
  'can-xac-thuc-hanh-dong': 'Cần xác nhận lại bằng passkey cho đúng thao tác này.',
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
};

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

export function thongDiepLoi(e: unknown): string {
  const ma = e instanceof LoiGoi ? e.ma : '';
  return THONG_BAO[ma] ?? (e instanceof Error && e.name === 'NotAllowedError' ? 'Đã huỷ hoặc hết thời gian xác minh passkey.' : `Lỗi: ${ma || 'không rõ'}`);
}

export function baoLoi(e: unknown): void {
  const tb = document.getElementById('thong-bao');
  if (tb) tb.textContent = thongDiepLoi(e);
  if (e instanceof LoiGoi && e.ma === 'chua-dang-nhap') khiHetPhien();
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

