# C5 - winget-pkgs / Scoop - Tsu Tmy LINK

> `CERTIFICATION.md` C5 (0 đồng, agent/CI) + `PACKAGING.md` v1.4.0. Giá trị lấy từ [`docs/store/IDENTITY.md`](../store/IDENTITY.md).
> Lập 04/12/2026 (P8 M7). Trạng thái: **chưa** - kênh chỉ công bố SAU bản phát hành đầu (M8) và sau khi 👤 duyệt mã winget.

## 1. Nguồn và cách sinh manifest

- Nguồn duy nhất: [`packaging/package.json`](../../packaging/package.json) (`winget`, `name`, `assets`, `release.repo`).
- Bộ sinh: [`packaging/tools/sinh_manifest.py`](../../packaging/tools/sinh_manifest.py) - chỉ thư viện chuẩn Python, SHA-256 tính từ
  CHÍNH tệp đã đóng gói (không chép tay, `PACKAGING.md` 4 điểm 2). Không commit sẵn manifest (hash cũ/giả là bẫy - bài học tsuswico).
- Test: `python3 -I -m unittest discover -s packaging/tools -p 'test_*.py'` (job `Quy ước` của `ci.yml`): đủ 4 tệp winget đúng thư mục
  `manifests/t/tsumind/TmyLINK/<V>/`, hash thật, `nullsoft` + `Scope: user` + `ProductCode`, `checkver` Scoop bắt được tên tệp thật,
  bản thử `-beta/-rc` và thiếu tệp bị từ chối.
- Job Windows của `flutter.yml` chạy bộ sinh trên tệp vừa đóng gói mỗi PR (tên tệp khớp `package.json`).
- `release.yml` (bản ổn định) đính kèm `tsutmylink_<V>_winget-manifest.zip` + `tsutmylink_<V>_scoop.json` vào Release nháp, nằm trong
  `SHA256SUMS.txt` và chứng thực SLSA. Repo này KHÔNG giữ token ghi vào winget-pkgs/scoop-bucket (`PACKAGING.md` 3.1).

## 2. winget

| Trường | Giá trị |
| --- | --- |
| `PackageIdentifier` | `tsumind.TmyLINK` - chốt, chủ dự án duyệt 04/12/2026 (đã gộp vào winget-pkgs thì không bao giờ đổi) |
| `InstallerType` / `Scope` | `nullsoft` / `user` (cài `%LOCALAPPDATA%\Programs\Tsu Tmy LINK`, không cần quản trị) |
| `ProductCode` | `TsuTmyLINK` (khoá `HKCU\...\Uninstall\TsuTmyLINK` do NSIS ghi) |
| `MinimumOSVersion` | `10.0.19041.0` |
| `License` | `Proprietary` (`LicenseRef-TsuMIND-Proprietary`, `LICENSE` độc quyền - chốt 04/12/2026) |
| `DefaultLocale` | `vi-VN` (chỉ tiếng Việt - ADR-0021; bản `26.12.0401` đã nộp còn `en-US`, từ bản kế bỏ) |
| Lệnh người dùng (khi đã gộp) | `winget install --id tsumind.TmyLINK -e` |

Nộp lần đầu (sau M8, 👤 đã duyệt mã): tải `tsutmylink_<V>_winget-manifest.zip` từ Release, trên Windows chạy
`winget validate --manifest manifests\t\tsumind\TmyLINK\<V>` rồi `winget install --manifest ...` (bật `winget settings --enable
LocalManifestFiles`), sau đó mở PR vào `microsoft/winget-pkgs` từ fork của tài khoản đóng gói (`komac submit` hoặc
`wingetcreate submit`). Kiểm đã gộp: `curl -s -o /dev/null -w '%{http_code}' https://api.github.com/repos/microsoft/winget-pkgs/contents/manifests/t/tsumind/TmyLINK`
(404 = chưa, 200 = có). Bản sau: `komac update tsumind.TmyLINK --version <V> --urls <url setup>` hoặc nộp lại manifest đính kèm.

## 3. Scoop (`tsumind-org/scoop-bucket`)

| Trường | Giá trị |
| --- | --- |
| Tên gói | `tsutmylink` (chốt, chủ dự án duyệt 04/12/2026) |
| Tệp | `tsutmylink_<V>_windows-x64-portable.zip` (thư mục Release ở gốc zip), `bin: tmylink.exe`, lối tắt `Tsu Tmy LINK` |
| Dữ liệu | `%APPDATA%\TsuMIND\Tsu Tmy LINK` - ngoài thư mục Scoop nên không cần `persist`, `scoop update` không mất dữ liệu |
| `checkver` / `autoupdate` | API `releases/latest` của `TsuTmyLINK/tsutmylink`; hash lấy từ `SHA256SUMS.txt` của Release |
| Lệnh người dùng | `scoop bucket add tsumind https://github.com/tsumind-org/scoop-bucket` rồi `scoop install tsumind/tsutmylink` |

Đưa vào bucket: phiếu `LO`/`HD` tới repo `scoop-bucket` kèm `tsutmylink_<V>_scoop.json` của bản đầu (phiên scoop-bucket thêm
`bucket/tsutmylink.json`, sinh lại `catalog.json`, excavator cài thử). Gửi SAU M8.

## 4. Checklist công bố (`PACKAGING.md` mục 9)

- [x] `packaging/package.json` hợp lệ, tên gói đúng mục 2 (chủ dự án duyệt 04/12/2026)
- [x] Manifest ghim SHA-256, sinh tự động (bộ sinh + test, P8 M7)
- [x] `SHA256SUMS.txt` + chứng thực build có trên Release (M8, `v26.12.0401` công bố 04/12/2026; `sha256sum -c` + `gh attestation verify` đạt)
- [ ] `winget validate` + cài thật từ manifest cục bộ trên Windows sạch; gỡ sạch `winget uninstall --id tsumind.TmyLINK` - validate
      ĐẠT 04/12/2026 (winget 1.30; bộ sinh chỉ ghi `Moniker` ở locale mặc định - zip đính kèm `v26.12.0401` sinh trước bản sửa ⇒ nộp bằng
      manifest sinh lại). Dòng `$schema` đầu tệp bật lại 04/12/2026 sau khi bộ quy ước 13.23.1 miễn URL schema winget trong cổng egress
      (KN-0004; bộ sinh viết URL nguyên văn trong bảng `WINGET_SCHEMA_URL`). Cài thật từ manifest: chưa
- [ ] Gói có trong `catalog.json` của bucket; website sinh lệnh từ danh mục lúc build (phiếu WEB, `PACKAGING.md` 8.1)
- [ ] Lệnh trên website chép ra chạy được nguyên văn trên máy sạch
- [ ] Bản cũ mở lên thấy yêu cầu cập nhật (đã có test P8 M4) và bản kê chỉ nâng `latest` sau khi kênh có bản
