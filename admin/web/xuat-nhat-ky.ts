// Xuất nhật ký kiểm toán (QT5): hàm thuần, không DOM, không mạng.
import { nhanHanhDong, nhanLyDo, nhanMa, type TenTheoMa } from './nhan-kiem-toan';

export interface DongNhatKy {
  id: number;
  luc: string;
  ai: string;
  hanh_dong: string;
  doi_tuong: string;
  ly_do: string | null;
  truoc: string | null;
  sau: string | null;
  bam_truoc: string;
  bam: string;
}

// Ô CSV: bọc nháy kép; chữ mở đầu có thể thành công thức trong Excel (kể cả sau khoảng trắng) thì thêm dấu nháy đơn.
export function oCsv(v: string): string {
  // Excel dùng dấu `;` làm dấu tách (máy đặt vùng Việt Nam) có thể cắt một ô thành nhiều ô ⇒ chặn cả sau dấu tách và xuống dòng.
  const antoan = v.replace(/(^|[;,\t\r\n])([\s\u00a0"]*)(?=[=+\-@|%\uff1d\uff0b\uff0d\uff20])/g, "$1'$2");
  return `"${antoan.replace(/"/g, '""')}"`;
}

const COT = ['STT', 'Lúc', 'Ai', 'Hành động', 'Đối tượng', 'Lý do', 'Trước', 'Sau', 'Mã người', 'Mã hành động', 'Mã đối tượng'];

// CSV cho người đọc: nhãn tiếng Việt kèm mã gốc. BOM để Excel nhận đúng UTF-8.
export function csvNhatKy(dong: readonly DongNhatKy[], ten: TenTheoMa): string {
  const hang = dong.map((d) => [
    String(d.id), d.luc, nhanMa(d.ai, ten), nhanHanhDong(d.hanh_dong).nhan, nhanMa(d.doi_tuong, ten), nhanLyDo(d.ly_do ?? ''), d.truoc ?? '', d.sau ?? '', d.ai, d.hanh_dong, d.doi_tuong,
  ]);
  return `\ufeff${[COT, ...hang].map((h) => h.map(oCsv).join(',')).join('\r\n')}\r\n`;
}

// JSON nguyên văn theo thứ tự id tăng: kiểm lại được chuỗi băm bằng `node scripts/kiem-nhat-ky.mjs <tệp>`.
export function jsonNhatKy(dong: readonly DongNhatKy[], xuatLuc: string): string {
  const kiem = Array.from(dong).sort((a, b) => a.id - b.id);
  return `${JSON.stringify({ loai: 'tsutmylink-nhat-ky', phien_ban: 1, xuat_luc: xuatLuc, dong: kiem }, null, 1)}\n`;
}

// Ngày `YYYY-MM-DD` người dùng chọn (giờ Việt Nam, không đổi giờ mùa) ⇒ mốc UTC đầu ngày đó, cộng `themNgay`.
export function mocNgay(ngay: string, themNgay = 0): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ngay)) return '';
  const ms = Date.parse(`${ngay}T00:00:00+07:00`);
  return Number.isNaN(ms) ? '' : new Date(ms + themNgay * 86400_000).toISOString();
}
