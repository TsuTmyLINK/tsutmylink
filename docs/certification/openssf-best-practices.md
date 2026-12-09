# C1 - OpenSSF Best Practices (bestpractices.dev) - hồ sơ soạn sẵn

> Soạn 09/12/2026 (P11 M7) theo bộ quy ước `docs/CERTIFICATION.md` C1 + ADR-0012. Repo thuộc tài khoản khách `TsuTmyLINK` ⇒ CHƯA nộp;
> nộp chỉ khi chủ dự án ủy quyền cho đúng repo này (ADR-0012 mục 2.5).

## 0. Điểm chặn: giấy phép

Tiêu chí `floss_license` (MUST ở mức `passing`) đòi phần mềm phát hành theo giấy phép FLOSS. `LICENSE` của repo là **độc quyền** (mã
công khai để kiểm chứng, không cấp quyền sao chép/sửa/phân phối) ⇒ **không đạt `passing`** dù mọi tiêu chí khác đạt. Cùng lý do C6
(SignPath Foundation) đã "không áp dụng". Lựa chọn của chủ dự án:

1. Giữ giấy phép độc quyền ⇒ C1 **không áp dụng**; vẫn giữ C2 (Scorecard) làm bằng chứng công khai về chuỗi cung ứng.
2. Đổi sang giấy phép OSI (vd. GPL-3.0/MPL-2.0) ⇒ mở được C1 và C6 SignPath; là quyết định kinh doanh, cần ADR.

## 1. Đối chiếu tiêu chí `passing` (khi điểm chặn được gỡ)

| Nhóm | Tiêu chí | Trạng thái | Bằng chứng |
| --- | --- | --- | --- |
| Basics | `description_good`, `interact`, `contribution` | Một phần | README mô tả + website; CHƯA có `CONTRIBUTING.md` (cách đóng góp, yêu cầu PR) |
| Basics | `floss_license`, `license_location` | **Không đạt** / Đạt | Mục 0 / `LICENSE` ở gốc |
| Basics | `documentation_basics`, `documentation_interface` | Đạt | `site/src/pages/huong-dan.astro`, `docs/GOI_CAU_HINH.md` |
| Basics | `sites_https`, `discussion`, `english` | Một phần | HTTPS: đạt (website + GitHub). Thảo luận: GitHub Issues. `english`: tài liệu chỉ tiếng Việt (ADR-0021) - cần đoạn tiếng Anh tối thiểu ở README/SECURITY để người báo lỗi quốc tế |
| Change control | `repo_public`, `repo_track`, `repo_interim`, `repo_distributed` | Đạt | GitHub công khai, git |
| Change control | `version_unique`, `version_semver`/lịch, `version_tags`, `release_notes` | Đạt | Phiên bản `YY.M.DDNN` (ADR-0012 mục 2.2), tag + ghi chú Release |
| Reporting | `report_process`, `report_tracker`, `report_responses` | Một phần | Issues bật; CHƯA có mẫu Issue báo lỗi (`.github/ISSUE_TEMPLATE/`) |
| Reporting | `vulnerability_report_process`, `_private`, `_response` | Đạt | `SECURITY.md` (Security Advisories riêng tư, phản hồi 72 giờ) |
| Quality | `build`, `build_common_tools`, `build_floss_tools` | Đạt | Cargo, Flutter, Gradle, Astro - CI `rust.yml`, `flutter.yml`, `website.yml` |
| Quality | `test`, `test_invocation`, `test_most`, `test_continuous_integration` | Đạt | `cargo test`, `flutter test`, CI mỗi PR; phủ lõi Rust >= 85 % (PLAN mục 4) |
| Quality | `test_policy`, `tests_are_added`, `tests_documented_added` | Một phần | Thực tế có (mỗi PR thêm test); CHƯA viết thành chính sách trong `CONTRIBUTING.md` |
| Quality | `warnings`, `warnings_fixed`, `warnings_strict` | Đạt | `clippy -D warnings`, `flutter analyze --fatal-infos` |
| Security | `know_secure_design`, `know_common_errors` | Đạt | `docs/THREAT_MODEL.md`, `docs/security/` |
| Security | `crypto_published`, `crypto_floss`, `crypto_keylength`, `crypto_working`, `crypto_weaknesses`, `crypto_pfs`, `crypto_password_storage`, `crypto_random` | Đạt | SQLCipher v4, XChaCha20-Poly1305 + Argon2id, Ed25519, TLS 1.3 rustls, PIN Argon2id, CSPRNG hệ điều hành (`docs/security/masvs-l2.md` CRYPTO) |
| Security | `delivery_mitm`, `delivery_unsigned` | Đạt | HTTPS; bản kê + gói ký Ed25519, APK ký + vân tay công bố, attestation |
| Security | `vulnerabilities_fixed_60_days`, `vulnerabilities_critical_fixed` | Đạt | `cargo deny`/`audit` sạch, Dependabot; RUSTSEC gần nhất sửa trong ngày (rà sâu 09/12) |
| Security | `no_leaked_credentials` | Đạt | gitleaks (binary ghim sha256), tsuguard, khoá chỉ ở Environment `release` |
| Analysis | `static_analysis`, `static_analysis_common_vulnerabilities`, `static_analysis_fixed`, `static_analysis_often` | Đạt | CodeQL (default setup), clippy, zizmor/actionlint cho workflow |
| Analysis | `dynamic_analysis`, `dynamic_analysis_unsafe`, `dynamic_analysis_enable_assertions`, `dynamic_analysis_fixed` | Đạt | Fuzz 5 đích (cargo-fuzz, CI theo lịch + P11 30 phút/đích), lõi `forbid(unsafe_code)` |

## 2. Việc cần làm trước khi nộp (nếu chọn phương án 2 ở mục 0)

- `CONTRIBUTING.md` (cách đóng góp, chính sách test, DCO/CLA theo `LEGAL_COMPLIANCE.md` mục 5).
- Mẫu Issue báo lỗi `.github/ISSUE_TEMPLATE/bao-loi.yml`.
- Đoạn tiếng Anh tối thiểu ở README/SECURITY (ngoại lệ ADR-0021 cho tài liệu dự án, không phải giao diện sản phẩm - cần chủ dự án duyệt).
