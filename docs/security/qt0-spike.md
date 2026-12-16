# QT0 - Spike đo nền tảng cho trang quản trị (16/12/2026)

Phục vụ ADR-0019 mục 2.7 điểm 3. Không tạo tài nguyên nào trên Cloudflare; đo cục bộ rồi đối chiếu hạn mức trong tài liệu chính thức.

## 1. Hạn mức gói miễn phí (developers.cloudflare.com, đọc 16/12/2026)

| Hạng mục | Hạn |
| --- | --- |
| Workers: CPU mỗi request | 10 ms |
| Workers: request | 100.000/ngày |
| Workers: bộ nhớ mỗi isolate | 128 MB |
| D1: dòng đọc / dòng ghi | 5 triệu / 100.000 mỗi ngày |
| D1: cỡ một CSDL | 500 MB |
| D1: truy vấn mỗi lượt gọi Worker | 50 |
| D1: Time Travel | 7 ngày (vì vậy vẫn cần sao lưu mã hoá riêng) |

## 2. Argon2id

Máy đo: Intel Core i7-6600U 2,60 GHz, WSL2, Node 24.22.3 (V8 13.6, cùng engine với Workers), `hash-wasm` 4.12.0, `p=1`, 25 lượt mỗi cấu hình
sau một lượt làm nóng, đo CPU bằng `process.cpuUsage()`. Năm cấu hình tương đương theo OWASP Password Storage Cheat Sheet.

| m (KiB) | t | CPU min | p50 | p95 |
| ---: | ---: | ---: | ---: | ---: |
| 47104 | 1 | 208 ms | 286 ms | 597 ms |
| 19456 | 2 | 113 ms | 146 ms | 175 ms |
| 12288 | 3 | 101 ms | 124 ms | 152 ms |
| 9216 | 4 | 95 ms | 107 ms | 136 ms |
| 7168 | 5 | 82 ms | 97 ms | 126 ms |

**Kết luận: không đạt.** Lượt nhanh nhất của cấu hình rẻ nhất gấp 8 lần hạn 10 ms. Chênh lệch CPU giữa máy đo và máy của Cloudflare không
bù được một bậc độ lớn. Theo ADR-0037 L3: **bỏ mật khẩu, chỉ dùng passkey**, không hạ tham số băm.

## 3. Chi phí của đường passkey (cùng máy, WebCrypto, trung bình 300 lượt)

| Phép | CPU/lượt |
| --- | ---: |
| Kiểm chữ ký WebAuthn ES256 | 0,41 ms |
| Kiểm JWT của Access RS256 (khoá đã nạp) | 0,20 ms |
| Ký Ed25519 bản phát 256 KiB | 2,17 ms |
| SHA-256 dòng kiểm toán 2 KiB | 0,16 ms |

Vừa hạn 10 ms. Trần bản phát chốt 512 KiB; QT3 đo lại cả đường phát hành (kiểm lược đồ + ký) trên môi trường thử trước khi nghiệm thu.

## 4. D1: phiên + kiểm toán chuỗi băm

`miniflare` 4 (workerd + D1 cục bộ). Bảng `audit(seq INTEGER PRIMARY KEY, prev UNIQUE, body, hash UNIQUE)`; ghi lạc quan: đọc đầu chuỗi,
`INSERT`, đụng ràng buộc thì đọc lại và thử tiếp.

| Phép thử | Kết quả |
| --- | --- |
| 200 lượt ghi, 10 luồng đồng thời | Đủ 200 dòng, chuỗi liền, 0 rẽ nhánh; 594 lượt thử lại, nhiều nhất 9 lượt cho một dòng |
| `UPDATE` một dòng (trigger `BEFORE UPDATE`) | Bị chặn |
| `DELETE` một dòng (trigger `BEFORE DELETE`) | Bị chặn |
| `INSERT OR REPLACE` trùng `seq`, trùng `prev`, trùng `hash` (ba ca riêng; trigger `BEFORE INSERT` kiểm cả ba cột) | Bị chặn cả ba |
| Tra phiên theo khoá chính | 1 dòng đọc |

**Kết luận: đạt.** Ghi chú cho QT1/QT2:

- Phải có trigger `BEFORE INSERT` kiểm cả `seq`, `prev` và `hash`: với `recursive_triggers` tắt (mặc định SQLite), `OR REPLACE` xoá dòng cũ mà không chạy trigger `DELETE`.
- Giới hạn số lượt thử lại theo hạn 50 truy vấn mỗi lượt gọi (tối đa 10 lượt); hết lượt ⇒ từ chối cả thao tác, không làm thao tác mà thiếu kiểm toán.
- Thao tác và dòng kiểm toán của nó đi trong cùng một `db.batch()`.
- Số đo cục bộ không nói gì về độ trễ D1 thật; QT1 đo trên môi trường thử.

## 5. Nền tảng chốt

Cloudflare Workers + Static Assets (`run_worker_first`) + D1 + Access cho trang quản trị; một Worker ký riêng qua service binding; R2 gắn tên
miền riêng cho bản phát. Mục tiêu chi phí 0.

Chưa được spike này chứng minh, kiểm ở QT1/QT3 trên môi trường thử: R2 bật được trên tài khoản và số thao tác Class B do app hỏi định kỳ nằm
trong hạn miễn phí; binding Rate Limiting dùng được ở gói miễn phí (không được ⇒ đếm ở D1); CPU của lần nạp JWKS + `importKey` lúc isolate lạnh.
Passkey RS256 (Windows Hello) cùng phép kiểm với dòng JWT RS256 ở mục 3.
