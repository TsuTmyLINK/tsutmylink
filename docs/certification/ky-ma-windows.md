# C6 - Ký mã Windows (SignPath Foundation) - Tsu Tmy LINK

> `CERTIFICATION.md` C6 (chỉ SignPath Foundation, 0 đồng) + `DISTRIBUTION_TRUST.md` mục 1.1. Lập 04/12/2026 (P8 M7).
> Trạng thái: **chưa** - chưa đủ điều kiện SignPath. Không thay bằng chứng thư có phí (Certum, OV/EV): `không áp dụng: có phí
> (nguyên tắc chi phí 0)`.

## 1. Điều kiện SignPath Foundation và tình trạng

| Điều kiện | Tình trạng | Việc |
| --- | --- | --- |
| Giấy phép OSI, không thành phần đóng | **Chưa** - repo chưa có `LICENSE` (`packaging/package.json` ghi tạm `LicenseRef-TsuMIND-Proprietary`) | 👤 chọn giấy phép (việc 👤 trong `logs/STATE.md`) |
| Repo công khai, mã nguồn đầy đủ dựng được | Đạt - `TsuTmyLINK/tsutmylink` Public, CI dựng từ mã | - |
| Dựng trên CI từ thẻ, tái lập được | Đạt - `release.yml` (thẻ `v*`, Flutter ghim tag + commit, action ghim SHA) | - |
| Mọi thành viên có quyền ghi bật MFA | 👤 kiểm trong cài đặt tổ chức `TsuTmyLINK` (Require 2FA) | 👤 |
| Trang chính sách ký mã công khai | Chưa - soạn khi nộp đơn (mẫu tsucwico `packaging/signpath/`) | agent |
| Uy tín dự án (ngưỡng hệ: `~/projects/logs/handover/20261113-02_ke-hoach-uy-tin-he-sinh-thai.md` mục 5) | Chưa có bản phát hành | sau M8 |

## 2. Trong khi chưa ký (đang áp dụng)

- Ghi chú phát hành và trang Tải về nói thật: tệp chưa ký Authenticode, SmartScreen có thể hỏi; hướng dẫn đối chiếu `SHA256SUMS.txt`
  (ký Sigstore) + `gh attestation verify`; KHÔNG hướng dẫn tắt SmartScreen/Defender (`DISTRIBUTION_TRUST.md` 1.1 điểm 3).
- Kênh chính không cần chữ ký của tsumind: Microsoft Store (Store ký lại MSIX, C4); winget/Scoop ghim SHA-256 (C5).
- Bị gắn cờ nhầm ⇒ C7 (WDSI) theo `STORE_SUBMISSION.md` 4.4.

## 3. Khi đủ điều kiện

Bước ký Authenticode (RFC 3161) chèn vào `release.yml` TRƯỚC bước `SHA256SUMS`, bí mật trong Environment có người duyệt; `release.yml`
là tệp nhạy cảm ⇒ PR riêng, chủ dự án duyệt. Ký cả `-setup.exe`, `tmylink.exe` trong bản portable và trình gỡ cài.
