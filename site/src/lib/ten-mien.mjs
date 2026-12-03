// Tên miền của website - CHỖ DUY NHẤT (cùng giá trị với `allow_open_in_browser` trong network-egress.json ở gốc repo).
export const TEN_MIEN = 'tsumind.com';
export const TRANG_CHU = `https://${TEN_MIEN}`;
// Viết đủ tên máy chủ để cổng check-network-egress.sh (bộ quy ước ADR-0008) đọc được; kiểm khớp TEN_MIEN ngay khi nạp.
export const HOST = 'tmylink.tsumind.com';
export const SITE = 'https://tmylink.tsumind.com';
if (HOST !== `tmylink.${TEN_MIEN}` || SITE !== `https://${HOST}`) throw new Error('ten-mien.mjs: HOST/SITE lệch TEN_MIEN');
