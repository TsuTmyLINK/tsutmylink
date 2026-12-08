# ADR-0013 - Agent là người duyệt Environment `release` (tự phát hành theo ADR-0022 bộ quy ước)

- **Trạng thái**: Chấp nhận (08/12/2026, chủ dự án chốt trực tiếp trong phiên P9 M7: "Agent sửa Environment rồi tự duyệt")
- **Phase**: P9 M7 (`docs/PLAN.md`); liên quan ADR-0011, ADR-0012, phiếu XD-0030 (bộ quy ước `13.60.0`)
- **Chuẩn**: ADR-0022 + ADR-0024 bộ quy ước, `SECURITY_BASELINE.md` mục 12.4

## 1. Bối cảnh

Environment `release` giữ khoá ký cập nhật `TMYLINK_UPDATER_KEY` và khoá APK `TMYLINK_APK_*`. Trước 08/12/2026: người duyệt duy nhất là
`nguyentrangtinhsu`, bật `prevent_self_review`, chính sách triển khai chỉ thẻ `v*`. ADR-0022 bộ quy ước cho agent tự duyệt Environment qua
`duyet-moi-truong.py`, nhưng công cụ duyệt bằng tài khoản agent `tsumind-tsudev` - vốn không có trong danh sách người duyệt và cũng là người
đẩy thẻ. Lượt `v26.12.0801` (run 48003659740) vì thế treo ở `current_user_can_approve: false`. ADR-0022 mục 2.2 để việc sửa người duyệt
Environment ngoài ủy quyền của agent ⇒ chủ dự án chốt.

## 2. Quyết định

- Người duyệt `release`: `nguyentrangtinhsu` + `tsumind-tsudev`; `prevent_self_review: false`; giữ chính sách chỉ thẻ `v*`, `wait_timer: 0`.
- Agent CHỈ duyệt qua `~/.claude/hooks/duyet-moi-truong.py` (thẻ trỏ commit thuộc `main` có PR đã Approve, workflow không đổi, bắt buộc
  `--ra-doc-lap` của subagent opus vì là Environment ký). Không duyệt bằng giao diện web hay API trần.
- Release vẫn là NHÁP do `release.yml` tạo; công bố là bước riêng.

## 3. Hệ quả

- Bỏ lớp người duyệt độc lập trước khoá ký; thay bằng rào chắn tất định của công cụ + rà độc lập opus + Release nháp + SBOM/SLSA/Sigstore.
- Rủi ro: tài khoản `tsumind-tsudev` bị chiếm ⇒ kẻ tấn công vẫn phải đưa commit vào `main` qua PR có Approve (ruleset) mới ký được.
  Bổ sung 09/12/2026 (rà sâu HD-0061): trước ngày này ruleset `main-bao-ve` thực tế đòi 0 Approve và cho `OrganizationAdmin` bypass
  `always` - giả định trên chưa được máy chủ thi hành. Chủ dự án chốt và tự chạy siết: `required_approving_review_count: 1`,
  `bypass_actors: []` (kiểm lại bằng `gh-ra-quet.sh`: đạt RQ1). Sự cố khẩn cần đẩy `main` ⇒ chủ dự án tạm sửa ruleset, không bypass.
- **Đường lùi**: bật lại `prevent_self_review` hoặc gỡ `tsumind-tsudev` khỏi người duyệt (Settings ⇒ Environments ⇒ `release`) - tắt ủy quyền
  ngay, không cần sửa mã.
