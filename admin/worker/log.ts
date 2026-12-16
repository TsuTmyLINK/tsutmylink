// Log có cấu trúc, KHÔNG chứa bí mật hay dữ liệu cá nhân (ADR-0019 mục 2.8): không email, không IP, không token, không nội dung thân yêu cầu.
// Chỉ ghi các trường trong danh sách trắng dưới đây; trường khác bị bỏ.
const TRUONG_CHO_PHEP = new Set(['su_kien', 'ma', 'duong', 'phuong_thuc', 'trang_thai', 'ms', 'moi_truong']);

export type TruongLog = Record<string, string | number | boolean>;

export function ghiLog(muc: 'info' | 'warn' | 'error', truong: TruongLog, ra: (s: string) => void = console.log): void {
  const sach: TruongLog = {};
  for (const [k, v] of Object.entries(truong)) if (TRUONG_CHO_PHEP.has(k)) sach[k] = v;
  ra(JSON.stringify({ muc, ...sach }));
}
