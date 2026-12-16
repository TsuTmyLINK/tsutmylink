// Header an toàn cho mọi phản hồi (ADR-0019 mục 2.8: CSP không tài nguyên bên thứ ba, HSTS, noindex).
export const TIEU_DE_AN_TOAN: Readonly<Record<string, string>> = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), microphone=(), payment=(), usb=()',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};

// CSP chặt cho trang HTML: không inline, không nguồn ngoài. `connect-src 'self'` = chỉ gọi API cùng tên miền.
export const CSP_TRANG =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; " +
  "manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests";

// CSP cho phản hồi không phải trang (JSON, lỗi): cấm mọi thứ.
export const CSP_KHONG_TRANG = "default-src 'none'; frame-ancestors 'none'";
