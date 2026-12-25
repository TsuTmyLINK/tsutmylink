// Nhãn tiếng Việt cho nhật ký kiểm toán (QT3c). CHỈ đổi phần hiển thị: giá trị lưu nằm trong chuỗi băm nên không đổi.
// Mã lạ ⇒ hiện nguyên mã (kèm chú thích ở giao diện), không bao giờ bỏ trống. Test quét mã nguồn để mã mới không thiếu nhãn.
export const NHAN_HANH_DONG: Readonly<Record<string, string>> = {
  'tai_khoan.tao_chu_dau_tien': 'Tạo tài khoản Chủ hệ thống',
  'tai_khoan.moi': 'Thêm tài khoản',
  'tai_khoan.sua': 'Đổi tên tài khoản',
  'tai_khoan.doi_email': 'Đổi email tài khoản',
  'tai_khoan.doi_vai_tro': 'Đổi vai trò',
  'tai_khoan.khoa': 'Khoá tài khoản',
  'tai_khoan.mo_khoa': 'Mở khoá tài khoản',
  'tai_khoan.xoa': 'Xoá tài khoản',
  'tai_khoan.khoi_phuc': 'Khôi phục tài khoản',
  'cua_khan_cap.mo_lai': 'Cửa khẩn cấp: mở lại Chủ hệ thống',
  'danh_ba.nhap_tu_goi': 'Nhập danh bạ từ gói cấu hình',
  'danh_ba.nhom.them': 'Thêm nhóm',
  'danh_ba.nhom.sua': 'Sửa nhóm',
  'danh_ba.nhom.xoa': 'Xoá nhóm',
  'danh_ba.nhom.khoi_phuc': 'Khôi phục nhóm',
  'danh_ba.nhom.vi_tri': 'Đổi thứ tự nhóm',
  'danh_ba.muc.them': 'Thêm mục',
  'danh_ba.muc.sua': 'Sửa mục',
  'danh_ba.muc.xoa': 'Xoá mục',
  'danh_ba.muc.khoi_phuc': 'Khôi phục mục',
  'danh_ba.muc.vi_tri': 'Đổi thứ tự mục',
  'danh_ba.phat_hanh': 'Phát hành danh bạ',
  'danh_ba.khoi_phuc': 'Khôi phục bản danh bạ cũ',
  'danh_ba.khoi_phuc.de_nghi': 'Yêu cầu khôi phục bản cũ',
  'danh_ba.khoi_phuc.duyet': 'Duyệt khôi phục bản cũ',
  'danh_ba.khoi_phuc.huy': 'Huỷ yêu cầu khôi phục',
  'danh_ba.ban_hong': 'Đánh dấu bản phát hỏng',
  'danh_ba.dong_bang': 'Đóng băng danh bạ',
  'danh_ba.ky.da_phat': 'Đã ký và phát bản mới',
  'danh_ba.ky.huy': 'Không phát được bản mới',
  'danh_ba.ky.khong_ro': 'Chưa rõ bản mới đã lên hay chưa',
  'danh_ba.ky.ban_huy_tren_r2': 'Bản đã huỷ đang được phục vụ',
  'danh_ba.ky.doi_soat': 'Đối soát sổ với bản đang phục vụ',
  'de_nghi.tao': 'Tạo đề nghị',
  'de_nghi.duyet': 'Duyệt đề nghị',
  'de_nghi.thuc_hien': 'Thực hiện đề nghị',
  'de_nghi.huy': 'Huỷ đề nghị',
  'he_thong.bat_hai_nguoi': 'Bật chế độ hai người',
  'he_thong.tat_hai_nguoi': 'Tắt chế độ hai người',
  'he_thong.go_dong_bang': 'Gỡ đóng băng danh bạ',
  'truy_cap.tu_choi': 'Từ chối truy cập',
  'tan_suat.vuot': 'Vượt giới hạn số lần thao tác',
  'don_vi.tao': 'Tạo đơn vị',
  'don_vi.co_cau': 'Sửa cơ cấu đơn vị',
  'don_vi.nhac': 'Sửa lịch nhắc việc của đơn vị',
  'don_vi.lenh.tao_tai_khoan': 'Tạo tài khoản trong đơn vị',
  'don_vi.lenh.sua_tai_khoan': 'Sửa tài khoản trong đơn vị',
  'don_vi.lenh.khoa_tai_khoan': 'Khoá/mở khoá tài khoản trong đơn vị',
  'don_vi.lenh.xoa_tai_khoan': 'Xoá tài khoản trong đơn vị (bỏ họ tên)',
  'don_vi.lenh.cap_ma_kich_hoat': 'Cấp mã kích hoạt thiết bị',
  'don_vi.lenh.thu_hoi_thiet_bi': 'Thu hồi thiết bị',
  'don_vi.khoi_phuc': 'Khôi phục đơn vị từ bản sao lưu',
  'don_vi.ngung': 'Ngừng sử dụng đơn vị',
  'don_vi.mo_lai': 'Mở lại đơn vị đã ngừng',
  'don_vi.trao': 'Xác nhận đã trao bản xuất dữ liệu cho đơn vị',
  'don_vi.gan': 'Gắn quản trị viên với đơn vị',
  'don_vi.go_gan': 'Gỡ gắn quản trị viên khỏi đơn vị',
};

// Tên hiện tại theo mã đầy đủ (`tk:<id>`, `nhom:<id>`, `muc:<id>`), do máy chủ trả kèm nhật ký.
export type TenTheoMa = Readonly<Record<string, string>>;

const CO_DINH: Readonly<Record<string, string>> = {
  'lenh-mot-lan': 'Lệnh quản trị một lần',
  'he-thong': 'Hệ thống',
  'worker-ky': 'Máy chủ ký',
  'danh-ba': 'Danh bạ hệ thống',
  'co:hai_nguoi': 'Chế độ hai người',
  'co:dong_bang': 'Trạng thái đóng băng',
  'nhom:api-ghi': 'Thao tác ghi',
  'nhom:api-doc': 'Thao tác xem',
  'nhom:phat_hanh': 'Lượt phát hành',
  'nhom:khoi_phuc': 'Lượt khôi phục',
};

const LOAI: Readonly<Record<string, string>> = { don_vi: 'Đơn vị', tk: 'Tài khoản', nhom: 'Nhóm', muc: 'Mục', de_nghi: 'Đề nghị', yeu_cau: 'Yêu cầu phát' };

const NHAN_LY_DO: Readonly<Record<string, string>> = { 'lenh-mot-lan': 'Chạy từ dòng lệnh', 'tu-bat': 'Tự bật khi đủ hai người phát hành', 'chua-duoc-cap-vai-tro': 'Chưa được cấp vai trò', 'tai-khoan-khoa': 'Tài khoản đang khoá' };

const tra = (bang: Readonly<Record<string, string>>, khoa: string): string | undefined => (Object.hasOwn(bang, khoa) ? bang[khoa] : undefined);

export function nhanHanhDong(ma: string): { nhan: string; la: boolean } {
  const nhan = tra(NHAN_HANH_DONG, ma);
  return nhan === undefined ? { nhan: ma, la: true } : { nhan, la: false };
}

// Người thực hiện và đối tượng dùng chung một kiểu mã.
export function nhanMa(ma: string, ten: TenTheoMa): string {
  const biet = tra(CO_DINH, ma) ?? tra(ten, ma);
  if (biet !== undefined) return biet;
  const m = /^([a-z_]+):(.+)$/.exec(ma);
  if (!m) return ma;
  const [, loai = '', id = ''] = m;
  if (loai === 'ban') return `Bản số ${id}`;
  if (loai === 'email') return id; // đã che bớt ở máy chủ
  const tenLoai = tra(LOAI, loai);
  return tenLoai === undefined ? ma : `${tenLoai} ${id.slice(0, 6)}…`;
}

export const nhanLyDo = (ly: string): string => tra(NHAN_LY_DO, ly) ?? ly;
