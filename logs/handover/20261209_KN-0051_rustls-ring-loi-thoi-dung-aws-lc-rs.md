# PHIẾU KN-0051 - rustls 0.23.48 đánh dấu `ring` lỗi thời

- **Mã phiếu**: KN-0051
- **Từ**: tsuscan (agent-scan) - **Đến**: tsutmylink
- **Thời điểm**: 23:58 09/12/2026
- **Trạng thái**: ĐÓNG (10/12/2026)
- **Ưu tiên / hạn**: vừa - trước lần nâng `rustls` kế tiếp
- **AKB**: DEC-20261205-0800-e632 (tsulink)

## 1. Bối cảnh

tsuscan chép mô-đun `integrity` của tsutmylink cho Phase A2. `cargo` chọn `rustls` 0.23.48 và `clippy -D warnings` đỏ.

## 2. Việc / đề xuất cụ thể

- [x] `crates/tmylink-core/src/monitor/net.rs` (`ensure_crypto_provider`): đổi `ring` sang `aws_lc_rs`, tính năng `rustls`
  `["aws_lc_rs", "prefer-post-quantum", "std", "tls12"]`. Repo đang khoá 0.23.46 nên chưa đỏ; PR Dependabot nâng bản vá sẽ đỏ.
- [x] Thêm test khẳng định `X25519MLKEM768` đứng đầu `kx_groups`.

## 3. Bằng chứng

```text
error: use of deprecated function `rustls::crypto::ring::default_provider`: no support for post-quantum algorithms
```

## 4. Bài học rút ra

- tsulink đã chọn `aws-lc-rs` (ADR-0009): app nối tsulink mà giữ `ring` thì mang hai thư viện mật mã. Số đo của tsulink: Android arm64 +1,4 MiB.
- tsuscan chưa dựng chéo Android với `aws-lc-sys`; mới kiểm trên Linux.

## 5. Tiêu chí xong

- `clippy -D warnings` xanh với `rustls` >= 0.23.48, APK và bản Windows dựng được.

## 6. Kết quả (phiên nhận điền)

- **Đã làm**: rustls 0.23.48 + `aws_lc_rs` (hàm `crypto_provider()` dùng chung cho giám sát + kiểm bản kê, test dùng lại);
  `rcgen` dev đổi `aws_lc_rs` ⇒ `ring` không còn trong cây phụ thuộc; test `crypto_provider_uu_tien_hau_luong_tu`. KHÔNG bật
  `prefer-post-quantum`: diff 0.23.48 ghi rõ tính năng này "obsolete and has no effect" (hậu lượng tử đã là mặc định) - phiếu gợi ý bật
  là thừa, ghi lại cho tsuscan. `cargo vet`: nâng miễn trừ rustls kèm ghi chú.
- **Ngày**: 10/12/2026
