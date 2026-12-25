# Phát hành Windows - Tsu Tmy LINK

> P8 M6. Chuẩn: `VERSIONING.md` 2.2, `PACKAGING.md` 3-7, `DISTRIBUTION_TRUST.md` 1.1 + 2, `APP_INTEGRITY.md` 8.1, ADR-0009 bộ quy ước
> (Windows chỉ **x64**). Nguồn khai báo duy nhất: `packaging/package.json`.

## 1. Tệp phát hành

| Tệp | Là gì | Lên Release |
| --- | --- | --- |
| `tsutmylink_<V>_windows-x64-setup.exe` | NSIS 3, cài **theo người dùng** vào `%LOCALAPPDATA%\Programs\Tsu Tmy LINK`, không UAC, `/S` im lặng (winget `nullsoft`, scope `user`) | có |
| `tsutmylink_<V>_windows-x64-portable.zip` | thư mục Release giải nén chạy ngay (Scoop) | có |
| `tsutmylink_<V>_windows-x64.msix` | gói Store **chưa ký** (dựng `TMY_CHANNEL=msstore`) - artifact `store-msix` 30 ngày | KHÔNG |
| `tsutmylink_<V>_sbom.cdx.json` | SBOM CycloneDX | có |
| `SHA256SUMS.txt` + `.sigstore.json`, `tsutmylink_<V>_provenance.intoto.jsonl` | băm + chữ ký keyless, chứng thực SLSA | có |

Thông tin phiên bản `tmylink.exe` và bộ cài: `CompanyName` `TsuMIND`, `ProductName` `Tsu Tmy LINK`, `FileVersion`/`ProductVersion` =
`YY.M.DDNN.0` (chuỗi, giữ số 0 đầu: `26.12.0201.0`; phần số `26.12.201.0`). MSIX `Version` = phần số (lược đồ AppxManifest cấm số 0 đầu).
`packaging/windows/build.ps1` kiểm trên `.exe` thật, sai là dừng. Manifest app `asInvoker` (không khai `requestedExecutionLevel`).

Gỡ cài đặt KHÔNG xoá dữ liệu người dùng ở `%APPDATA%\TsuMIND\Tsu Tmy LINK` (ADR-0008 bộ quy ước); `test-install.ps1` kiểm điều này.

## 2. Cổng tự động

- Mỗi PR chạm app/`packaging/`: job "Windows" của `flutter.yml` dựng đúng `version:` của `pubspec.yaml`, chạy `build.ps1` (kể cả MSIX
  thử để `makeappx` kiểm manifest) rồi `test-install.ps1`: cài im lặng → có tệp + khoá `HKCU\...\Uninstall\TsuTmyLINK` đúng phiên bản
  → app đã cài chạy 20 giây không thoát → gỡ im lặng sạch (khoá, lối tắt, tệp) → dữ liệu người dùng còn nguyên.
- Thẻ `v*`: `.github/workflows/release.yml` - thẻ phải bằng `version:` của `pubspec.yaml` → gọi lại `ci.yml`, `rust.yml`,
  `flutter.yml` làm cổng → dựng hai kênh → đóng gói + kiểm cài thật → SBOM, `SHA256SUMS.txt`, Sigstore, attestation → **Release nháp**.

## 3. Các bước phát hành (chủ dự án duyệt - workflow phát hành là tệp nhạy cảm)

1. Nâng `version:` trong `apps/tmylink/pubspec.yaml` (`YY.M.DDNN+<versionCode>`, versionCode = YY·10⁶ + M·10⁴ + DDNN - ADR-0012 mục 2.2, `release.yml` kiểm) và `appVersion` mặc định trong
   `apps/tmylink/lib/src/app_version.dart` (test `update_gate_test` bắt lệch), gộp vào `main`.
2. Gắn thẻ trên `main`: `git tag -s vYY.M.DDNN && git push origin vYY.M.DDNN` (bản thử: `vYY.M.DDNN-beta.N` ⇒ Pre-release).
3. Chờ workflow "Phát hành" xanh; tải bộ cài về máy Windows sạch, cài/chạy/gỡ thử; quét VirusTotal (`DISTRIBUTION_TRUST.md` 3).
4. Đọc ghi chú phát hành rồi **công bố** Release (bỏ nháp). Chỉ SAU đó: phiếu WEB/bản kê chung nâng `latest` của kênh `github`
   (`APP_INTEGRITY.md` 8.1), rồi winget/Scoop (P8 M7).

## 4. Chưa có / giới hạn (nói thật)

- **Không ký Authenticode** (chủ dự án chốt 04/12/2026: giấy phép độc quyền + chi phí 0 ⇒ C6 `không áp dụng`,
  `docs/certification/ky-ma-windows.md`): SmartScreen có thể hỏi; ghi chú phát hành nói rõ, kèm cách kiểm SHA-256 + Sigstore +
  attestation. Chữ ký Windows đến từ Microsoft Store (Store ký lại MSIX). Nếu sau này đủ điều kiện ký ⇒ thêm bước ký TRƯỚC
  `SHA256SUMS` (bí mật ở Environment có người duyệt).
- MSIX: `publisher` trong `packaging/package.json` là mã nhà phát hành TsuMIND trên Partner Center; `identityName` chốt khi giữ tên app,
  chỉ giữ tên khi sắp nộp (tên giữ chỗ hết hiệu lực sau 3 tháng).
- Giấy phép: độc quyền TsuMIND (`LICENSE`, chủ dự án chốt 04/12/2026); winget/Scoop hiện "Proprietary".

## 5. Kiểm chứng tệp tải về (cho người dùng)

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
cosign verify-blob SHA256SUMS.txt --bundle SHA256SUMS.txt.sigstore.json \
  --certificate-identity-regexp '^https://github.com/TsuTmyLINK/tsutmylink/.github/workflows/release.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
gh attestation verify tsutmylink_<V>_windows-x64-setup.exe --repo TsuTmyLINK/tsutmylink
```
