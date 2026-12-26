// Đăng nhập lại mà KHÔNG rời trang (CN1, phiếu BG-0028): Access đòi đăng nhập ⇒ mở trang xác nhận ở THẺ MỚI, thẻ này đứng nguyên nên biểu mẫu, tệp
// đã chọn, lý do đã gõ còn đủ mà không phải cất dữ liệu cá nhân ở đâu. Thẻ mới xong thì báo về qua BroadcastChannel; quay lại thẻ này cũng tự kiểm.
import { el, them, thongDiepLoi } from './dom';

export const TRANG_XONG = '/da-dang-nhap';
const KENH = 'tmy-dang-nhap-lai';

// Thẻ mới sau khi đăng nhập xong: báo thẻ cũ rồi thử tự đóng (trình duyệt không cho thì người dùng đóng tay).
export function trangXong(goc: HTMLElement): void {
  goc.replaceChildren(el('h1', {}, 'Đã đăng nhập lại'), el('p', {}, 'Đóng thẻ này và quay lại thẻ đang làm việc. Nội dung bạn đã nhập còn nguyên ở đó.'), el('p', {}, el('a', { href: '/' }, 'Mở trang quản trị ở thẻ này')));
  const k = new BroadcastChannel(KENH);
  k.postMessage('xong');
  k.close();
  window.close();
}

export interface YeuCauDangNhap {
  cau: string;
  lienKet: string;
  // true ⇒ đã đăng nhập đủ mới. Ném lỗi ⇒ hiện câu lỗi trong hộp, hộp không đóng.
  kiem: () => Promise<boolean>;
  // Thao tác đã bấm gửi nhưng bị đòi đăng nhập: không tự gửi lại, người dùng bấm nút này.
  nutGui?: string;
}

let dangMo: { lienKet: string; ket: Promise<boolean> } | null = null;

// true ⇒ đã đăng nhập lại (và đã bấm gửi, nếu có `nutGui`); false ⇒ người dùng huỷ.
export function hoiDangNhapLai(y: YeuCauDangNhap): Promise<boolean> {
  // Nhiều yêu cầu ĐỌC cùng lúc gặp phiên hết hạn ⇒ chung một hộp. Yêu cầu gửi thì mỗi cái một hộp vì mỗi cái phải được bấm riêng.
  if (y.nutGui !== undefined) return moHop(y);
  if (dangMo?.lienKet === y.lienKet) return dangMo.ket;
  const ket = moHop(y).finally(() => {
    dangMo = null;
  });
  dangMo = { lienKet: y.lienKet, ket };
  return ket;
}

function moHop(y: YeuCauDangNhap): Promise<boolean> {
  return new Promise((xong) => {
    const tinh = el('p', { role: 'status', 'aria-live': 'polite' });
    const mo = el('a', { href: y.lienKet, target: '_blank', rel: 'noopener', class: 'nut chinh' }, 'Đăng nhập lại (mở thẻ mới)');
    const tiep = el('button', { type: 'button' }, 'Tôi đã đăng nhập xong');
    const huy = el('button', { type: 'button' }, 'Huỷ');
    const hang = el('div', { class: 'hang chan-hop' }, huy, tiep, mo);
    const hop = el('dialog', { 'aria-label': 'Cần đăng nhập lại' }, el('h2', {}, 'Cần đăng nhập lại'), el('p', {}, `${y.cau} Nội dung bạn đã nhập được giữ nguyên ở thẻ này.`), tinh, hang);
    let dangKiem = false;
    let daDangNhap = false;
    let dat = false;
    const kiem = async (tuBam: boolean): Promise<void> => {
      if (dangKiem || daDangNhap) return;
      dangKiem = true;
      try {
        if (await y.kiem()) {
          daDangNhap = true;
          if (y.nutGui === undefined) {
            dat = true;
            hop.close();
            return;
          }
          tinh.textContent = 'Đã đăng nhập lại. Thao tác CHƯA được gửi: bấm nút bên dưới để gửi.';
          const gui = el('button', { type: 'button', class: 'chinh' }, y.nutGui);
          gui.addEventListener('click', () => {
            dat = true;
            hop.close();
          });
          hang.replaceChildren(huy, gui);
          gui.focus();
        } else if (tuBam) tinh.textContent = 'Chưa thấy lần đăng nhập mới. Bấm "Đăng nhập lại", hoàn tất ở thẻ mới rồi quay lại đây.';
      } catch (e) {
        tinh.textContent = thongDiepLoi(e);
      } finally {
        dangKiem = false;
      }
    };
    const khiVe = () => {
      if (document.visibilityState === 'visible') void kiem(false);
    };
    const kenh = new BroadcastChannel(KENH);
    kenh.onmessage = () => void kiem(false);
    window.addEventListener('focus', khiVe);
    document.addEventListener('visibilitychange', khiVe);
    tiep.addEventListener('click', () => void kiem(true));
    huy.addEventListener('click', () => {
      hop.close();
    });
    hop.addEventListener('close', () => {
      kenh.close();
      window.removeEventListener('focus', khiVe);
      document.removeEventListener('visibilitychange', khiVe);
      hop.remove();
      xong(dat);
    });
    them(document.body, hop);
    hop.showModal();
    mo.focus();
  });
}
