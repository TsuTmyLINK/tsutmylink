// Tab Tổng quan (QT3c): chỉ ĐỌC, gom tình trạng từ các API sẵn có; mọi thao tác làm ở tab tương ứng.
import { bieuTuong } from './bieu-tuong';
import { el, type O } from './dom';
import { goi } from './goi-api';

export type TabDich = 'danh-ba' | 'phat-hanh' | 'tai-khoan' | 'nhat-ky';

interface Quyen {
  xemDeNghi: boolean;
  xemNhatKy: boolean;
  moTab: (t: TabDich) => void;
}

type MucDo = 'tot' | 'chu-y' | 'nguy' | 'thuong';

const so = (v: unknown): number => (typeof v === 'number' ? v : 0);
const doDai = (v: unknown): number => (Array.isArray(v) ? v.length : 0);

function the(q: Quyen, bt: string, tieuDe: string, chinh: string, mucDo: MucDo, chiTiet: string[], dich: TabDich, nhanDich: string): HTMLElement {
  return el(
    'section',
    { class: `the-tq ${mucDo}` },
    el('h2', {}, bieuTuong(bt), tieuDe),
    el('p', { class: 'chinh' }, chinh),
    ...chiTiet.filter((s) => s !== '').map((s) => el('p', { class: 'phu' }, s)),
    el('button', { type: 'button', onclick: () => { q.moTab(dich); } }, nhanDich),
  );
}

// Một phần hỏng không kéo hỏng cả trang, nhưng phải nói rõ là chưa đọc được (không hiện như "không có gì").
async function doc(duong: string): Promise<O | null> {
  try {
    return (await goi('GET', duong)).j;
  } catch {
    return null;
  }
}

const KHONG_DOC = 'Chưa đọc được';

function theBanPhat(q: Quyen, x: O | null, b: O | null): HTMLElement {
  if (!x || !b) return the(q, 'public', 'Bản đang phát hành', KHONG_DOC, 'chu-y', ['Thử tải lại trang.'], 'phat-hanh', 'Mở Phát hành');
  const hien = x['hien_hanh_so'];
  const dong = ((b['ban_phat'] ?? []) as O[]).find((d) => d['so'] === hien);
  const dongBang = x['dong_bang'] === true;
  const hong = dong?.['hong'] === 1;
  const phat = typeof dong?.['phat_luc'] === 'string' ? `Phát lúc ${new Date(dong['phat_luc']).toLocaleString('vi-VN')}` : '';
  const nguoi = typeof dong?.['phat_boi'] === 'string' ? `Người phát hành: ${dong['phat_boi']}` : '';
  return the(
    q,
    'public',
    'Bản đang phát hành',
    typeof hien === 'number' ? `Bản số ${String(hien)}` : 'Chưa có bản nào',
    dongBang || hong ? 'nguy' : typeof hien === 'number' ? 'tot' : 'thuong',
    [dongBang ? 'ĐANG ĐÓNG BĂNG: không phát được nội dung mới.' : '', hong ? 'Bản này đã bị đánh dấu hỏng.' : '', phat, nguoi],
    'phat-hanh',
    'Mở Phát hành',
  );
}

function theNhap(q: Quyen, x: O | null): HTMLElement {
  if (!x) return the(q, 'contacts', 'Nháp danh bạ', KHONG_DOC, 'chu-y', ['Thử tải lại trang.'], 'danh-ba', 'Mở Danh bạ');
  const kb = (x['khac_biet'] ?? {}) as O;
  const nd = (x['noi_dung'] ?? {}) as O;
  const [t, s, g] = [doDai(kb['them']), doDai(kb['sua']), doDai(kb['xoa'])];
  const loi = doDai(x['loi']);
  return the(
    q,
    'contacts',
    'Nháp danh bạ',
    t + s + g === 0 ? 'Không có mục nào chờ phát hành' : `${String(t + s + g)} thay đổi chờ phát hành`,
    loi > 0 ? 'nguy' : t + s + g > 0 ? 'chu-y' : 'tot',
    [
      t + s + g > 0 ? `${String(t)} thêm, ${String(s)} sửa, ${String(g)} xoá` : '',
      loi > 0 ? `${String(loi)} lỗi nội dung cần sửa trước khi phát hành.` : '',
      `Nháp có ${String(doDai(nd['nhom']))} nhóm, ${String(doDai(nd['muc']))} mục hiển thị, ${String(doDai(x['muc_an']))} mục ẩn.`,
    ],
    'danh-ba',
    'Mở Danh bạ',
  );
}

function theCho(q: Quyen, b: O | null, d: O | null): HTMLElement {
  const thieu = !b || (q.xemDeNghi && !d);
  const kp = doDai(b?.['cho_duyet']);
  const dn = doDai(d?.['de_nghi']);
  return the(
    q,
    'fact_check',
    'Chờ xử lý',
    kp + dn > 0 ? `${String(kp + dn)} việc đang chờ` : thieu ? KHONG_DOC : 'Không có việc nào',
    kp + dn > 0 || thieu ? 'chu-y' : 'tot',
    [`Yêu cầu khôi phục bản cũ: ${b ? String(kp) : 'chưa đọc được'}`, q.xemDeNghi ? `Đề nghị về tài khoản và hệ thống: ${d ? String(dn) : 'chưa đọc được'}` : ''],
    dn > 0 ? 'tai-khoan' : 'phat-hanh',
    dn > 0 ? 'Xem đề nghị' : 'Mở Phát hành',
  );
}

function theNhatKy(q: Quyen, c: O | null): HTMLElement {
  const tot = c?.['ok'] === true;
  return the(
    q,
    'shield',
    'Nhật ký kiểm toán',
    !c ? KHONG_DOC : tot ? 'Chuỗi toàn vẹn' : 'CHUỖI BỊ HỎNG',
    !c ? 'chu-y' : tot ? 'tot' : 'nguy',
    [!c ? 'Thử tải lại trang.' : tot ? `Đã kiểm ${String(so(c['so_dong']))} dòng.` : `Hỏng tại dòng ${String(so(c['hong_tai']))}. Xem sổ tay sự cố.`],
    'nhat-ky',
    'Mở Nhật ký',
  );
}

const TEN_SU_KIEN: Readonly<Record<string, string>> = {
  'truy_cap.tu_choi': 'Lượt bị từ chối vào trang (tính theo người, theo ngày)',
  'tan_suat.vuot': 'Lượt vượt giới hạn thao tác',
  'danh_ba.ky.huy': 'Lượt phát không thành công',
  'danh_ba.ky.khong_ro': 'Lượt phát chưa rõ kết quả',
  'danh_ba.ky.ban_huy_tren_r2': 'Bản đã huỷ đang được phục vụ (có người ghi kho phát ngoài máy chủ ký)',
  'danh_ba.ky.doi_soat': 'Lượt sửa sổ theo bản đang phục vụ',
};

function theVanHanh(q: Quyen, v: O | null): HTMLElement {
  const ds = (v?.['su_kien'] ?? []) as O[];
  const nguy = ds.some((d) => ['danh_ba.ky.khong_ro', 'danh_ba.ky.doi_soat', 'danh_ba.ky.ban_huy_tren_r2'].includes(String(d['hanh_dong'])));
  return the(
    q,
    'manage_accounts',
    'Cảnh báo 7 ngày qua',
    !v ? KHONG_DOC : ds.length === 0 ? 'Không có cảnh báo' : `${String(ds.reduce((t, d) => t + so(d['so']), 0))} sự kiện cần xem`,
    nguy ? 'nguy' : !v || ds.length > 0 ? 'chu-y' : 'tot',
    [
      ...ds.map((d) => `${TEN_SU_KIEN[String(d['hanh_dong'])] ?? String(d['hanh_dong'])}: ${String(so(d['so']))}, gần nhất ${new Date(String(d['gan_nhat'])).toLocaleString('vi-VN')}`),
      'Đăng nhập hỏng ở bước Cloudflare xem tại Cloudflare Zero Trust › Logs › Access.',
    ],
    'nhat-ky',
    'Mở Nhật ký',
  );
}

export async function phanTongQuan(q: Quyen): Promise<HTMLElement> {
  const [x, b, d, c, v] = await Promise.all([
    doc('/api/danh-ba/xem-truoc'),
    doc('/api/danh-ba/ban-phat'),
    q.xemDeNghi ? doc('/api/de-nghi') : null,
    q.xemNhatKy ? doc('/api/kiem-toan/kiem-chuoi') : null,
    q.xemNhatKy ? doc('/api/van-hanh') : null,
  ]);
  return el('div', { class: 'luoi-tq' }, theBanPhat(q, x, b), theNhap(q, x), theCho(q, b, d), q.xemNhatKy ? theNhatKy(q, c) : null, q.xemNhatKy ? theVanHanh(q, v) : null);
}
