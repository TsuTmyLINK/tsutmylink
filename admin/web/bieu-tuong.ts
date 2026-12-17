// Biểu tượng Material (tập con tự phục vụ, web/font/README.md). Tên nhóm khớp `group_icons.dart` của app; tên lạ ⇒ thư mục, như app.
import { el } from './dom';

const MA: Readonly<Record<string, string>> = {
  local_hospital: '\u{f17e}',
  gavel: '\u{f0c0}',
  apartment: '\u{ee7a}',
  fact_check: '\u{f045}',
  key: '\u{f0624}',
  account_balance: '\u{ee32}',
  agriculture: '\u{ee54}',
  school: '\u{f33c}',
  payments: '\u{f266}',
  badge: '\u{eeb8}',
  public: '\u{f2d4}',
  shield: '\u{f379}',
  description: '\u{efae}',
  groups: '\u{f0db}',
  home_work: '\u{f109}',
  map: '\u{f1ae}',
  folder: '\u{f091}',
  dashboard: '\u{efa1}',
  publish: '\u{f2d5}',
  manage_accounts: '\u{f1ac}',
  history: '\u{f102}',
  contacts: '\u{ef7e}',
};

// Chỉ trang trí: luôn đứng cạnh chữ nên ẩn với trình đọc màn hình.
export const bieuTuong = (ten: string): HTMLElement => el('span', { class: 'bt', 'aria-hidden': 'true' }, MA[ten] ?? MA['folder'] ?? '');

// Tên dùng được cho nhóm danh bạ (gợi ý trong biểu mẫu nhóm).
export const TEN_BIEU_TUONG_NHOM: readonly string[] = ['local_hospital', 'gavel', 'apartment', 'fact_check', 'key', 'account_balance', 'agriculture', 'school', 'payments', 'badge', 'public', 'shield', 'description', 'groups', 'home_work', 'map', 'folder'];
