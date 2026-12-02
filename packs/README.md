# Gói cấu hình đơn vị (`.tmypack`)

Đặc tả: [`docs/GOI_CAU_HINH.md`](../docs/GOI_CAU_HINH.md). Quyết định: ADR-0005.

| Tệp | Nội dung |
| --- | --- |
| `an-giang-nui-cam.json` | Nguồn gói MẪU: danh bạ lấy từ trang link cũ của xã Núi Cấm (không link trang tính, không nhóm Zalo) |
| `an-giang-nui-cam.tmypack` | Gói đã ký, vân tay khoá `4BB6-77B9-8F22-5F27-F832-4069-D609-9DCC`, hiệu lực 365 ngày từ 02/12/2026 |

Ký lại sau khi sửa nguồn (tăng `serial` trước):

```bash
cargo run -p tmylink-cli --release -- pack sign --key <tệp khoá ngoài repo> \
  --in packs/an-giang-nui-cam.json --out packs/an-giang-nui-cam.tmypack --valid-days 365
```

Khoá ký KHÔNG BAO GIỜ vào repo. Đơn vị dùng thật tự tạo khoá (`tmylink-cli pack keygen`) và ký gói của mình.
