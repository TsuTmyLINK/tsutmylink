# Báo cáo P11 - Gia cố bảo mật + pháp lý (09/12/2026)

> Nhánh `phase-p11/gia-co-bao-mat`. Tiêu chí nghiệm thu: `docs/PLAN.md` Phase P11. Hồ sơ chi tiết: `THREAT_MODEL.md` (bản 11),
> `masvs-l2.md`, `asvs-l2.md`, `phap-ly.md`, `docs/certification/openssf-best-practices.md`.

## 1. Kết quả theo tiêu chí

| Tiêu chí | Kết quả | Bằng chứng |
| --- | --- | --- |
| Rà THREAT_MODEL theo mã thật | Đạt | Bản 11: đối chiếu hằng số/cấu hình trong mã, thêm T29, đóng 2 rủi ro Android tồn đọng |
| OWASP ASVS L2 (phần áp dụng) | Đạt | `asvs-l2.md` - 12 chương áp dụng Đạt, 5 chương không áp dụng có lý do |
| OWASP MASVS L2 | Đạt (trước: PLATFORM-3 CHƯA ĐẠT) | `masvs-l2.md`; `FLAG_SECURE` mặc định (M1) |
| Fuzz dài | Đạt | Mục 3 |
| `cargo vet` / `deny` sạch | Đạt | `cargo vet --locked`: 64 crate có kiểm định công khai, 293 miễn trừ mốc ban đầu; `cargo deny` advisories/bans/licenses/sources ok; `cargo audit` 0 lỗ hổng (1 cảnh báo crate bị yank, đã cho phép) |
| Chính sách + điều khoản theo luật 2025 | Đạt bản nháp - chờ 👤 O5 | `privacy.astro`, `terms.astro`, `phap-ly.md` (căn cứ Luật 91/2025, NĐ 356/2025 thay NĐ 13/2023, Luật ANM 116/2025) |

## 2. Thay đổi mã

- **M1 `FLAG_SECURE`** (Android): đặt ở `MainActivity.onCreate` trước khung hình đầu (`GuardBridge.kt`); công tắc "Cho phép chụp màn hình"
  ở Cài đặt > Bảo mật - cho phép qua hộp cảnh báo + PIN hiện tại khi có khoá app; chặn lại không hỏi. Lựa chọn ở SharedPreferences riêng,
  xoá ⇒ về chặn. Test: `device_guard_test.dart` (5 ca).
- **M2 "Phiên bản không chính thức"** (Android kênh `github`): so SHA-256 chứng thư ký hiện hành với vân tay ghim
  `data/android/apk-signing-cert.sha256` (đưa vào `BuildConfig` lúc dựng, sai khuôn ⇒ dựng đỏ). Khác ⇒ modal khoá nguyên văn
  `APP_INTEGRITY.md` 2.3, hai nút **Tải bản chính thức** / **Xuất dữ liệu**. Không kiểm (không khoá): bản debug, kênh `play` tới khi có vân
  tay Play App Signing, Windows (không ký Authenticode - C6). Test: `GuardRulesTest.kt` (JVM), `device_guard_test.dart`.
- **CI fuzz**: job lịch chạy 5 đích × 600 s tuần tự trong `timeout-minutes: 40` ⇒ luôn bị huỷ (lượt 07/12 `cancelled` sau 40 phút) - fuzz
  dài trên CI chưa từng hoàn thành. Nay mỗi đích một job (matrix), có bước đối chiếu danh sách đích.
- **CI chuỗi cung ứng**: `cargo vet --locked` (binary ghim SHA-256); `scorecard.yml` (C2, action ghim SHA, quyền tối thiểu).
- **Kiểm chéo SQLCipher**: SQLCipher 4.12.0 (Zetetic, độc lập với SQLite3MC) mở kho do lõi ghi - `cipher_compatibility=4`,
  `cipher_integrity_check` sạch, sai khoá bị từ chối (`scripts/kiem-cheo-sqlcipher.py`, test `write_sample_for_external_sqlcipher`).

## 3. Fuzz dài tại máy (cargo-fuzz 0.13.2, nightly-2026-12-02, 30 phút/đích)

| Đích | Lượt | Kết quả |
| --- | --- | --- |
| `pack_read` | 8.456.155 | Không lỗi |
| `pack_payload` | 266.496 (lượt 2, `-timeout=30`) | Lượt 2 không lỗi. Lượt 1: một `timeout` 12 s ở lượt thứ ~292.000 khi máy quá tải (load 12-16 trên 3 lõi, chạy chung phiên khác); chạy lại đầu vào đó: 0,29 s (đầu vào rỗng 0,13-0,19 s) ⇒ dương tính giả do tải máy, không phải đầu vào làm chậm |
| `table_read` | 120.813 | Không lỗi (chậm do mỗi lượt dựng XLSX/CSV) |
| `backup_parse` | 2.054.873 | Không lỗi |
| `manifest_verify` | 1.448.368 | Không lỗi |

Rà độc lập (subagent opus, làn C): **ĐẠT**, không mục chặn; 2 điểm "nên sửa/ghi chú" đã sửa (công tắc chụp màn hình vô hiệu khi đọc
trạng thái lỗi; Gradle nhận danh sách vân tay ghim).

## 4. Việc cần chủ dự án 👤

1. **O5** - duyệt câu chữ `privacy`/`terms` bản 09/12 (website tự công bố khi gộp `main`; nội dung chỉ làm chính xác hơn bản đang chạy).
2. **C1 OpenSSF Best Practices** - bị chặn bởi giấy phép độc quyền (tiêu chí `floss_license`): giữ giấy phép ⇒ C1 không áp dụng; hoặc đổi
   giấy phép OSI (ADR).
3. **`cargo vet` với Dependabot**: PR nâng crate chưa có kiểm định sẽ đỏ ở bước vet ⇒ không tự gộp tới khi agent xem diff
   (`cargo vet diff`) rồi `certify` hoặc thêm miễn trừ có lý do trong cùng PR. Đây là chủ đích (nâng tư thế bảo mật), làm chậm tự gộp.

## 5. Rủi ro còn lại

- Tự kiểm chữ ký chống người dùng bị lừa cài APK sửa đổi, không chống kẻ tấn công quyết tâm (kẻ ký lại sửa được cả mã kiểm) - T29.
- Người dùng cho phép chụp màn hình ⇒ ảnh nằm ngoài vùng mã hoá (cảnh báo trong hộp xác nhận + trang Quyền riêng tư).
- 293 crate còn miễn trừ `cargo vet` - giảm dần khi các nguồn kiểm định công khai phủ thêm hoặc khi tự kiểm định.
- Phần Kotlin (M1, M2) chưa dựng/chạy trên máy (máy quá tải); cổng là job Android của CI + kiểm trên điện thoại thật ở P12.
