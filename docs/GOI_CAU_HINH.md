# Đặc tả gói cấu hình đơn vị `.tmypack` - phiên bản 1

> Quyết định và lý do: `docs/adr/ADR-0005-goi-cau-hinh-ky-ed25519-va-giam-sat-truy-cap.md`. Mã:
> `crates/tmylink-core/src/pack.rs` (định dạng), `pack_store.rs` (cài vào kho), `crates/tmylink-cli` (công cụ ký).
> Từ khoá `MUST`/`MUST NOT` theo RFC 2119.

## 1. Mục đích

Lãnh đạo/văn thư một đơn vị phát hành **bộ danh bạ chuẩn** (đơn vị, nhóm, hệ thống + URL). Cán bộ nhập gói vào app;
app kiểm chữ ký trước khi tin bất kỳ URL nào. Người có tệp gói nhưng không có khoá ký KHÔNG đổi được một ký tự nào.

## 2. Tệp trên đĩa (phong bì)

Tệp UTF-8, đuôi `.tmypack`, tối đa **1 MiB** (bộ đọc kiểm kích thước TRƯỚC khi phân tích). Nội dung là một đối tượng
JSON có ĐÚNG 6 trường (thiếu, thừa hoặc trùng trường ⇒ từ chối):

```json
{
  "format": "tmypack",
  "version": 1,
  "alg": "Ed25519",
  "key": "<khoá công khai ký gói, 32 byte, base64url không đệm>",
  "payload": "<nội dung chuẩn hoá, base64url không đệm>",
  "sig": "<chữ ký Ed25519 64 byte, base64url không đệm>"
}
```

- `format` MUST là `tmypack`; `version` MUST là số `1`; `alg` MUST là `Ed25519` (phân biệt hoa thường). Giá trị khác
  ⇒ `pack.unsupported` (không "đoán", không hạ cấp).
- Thông điệp được ký: `"tmypack/v1/Ed25519\n"` (19 byte ASCII, tách miền) nối ngay sau là các byte `payload` đã giải mã.
- Kiểm chữ ký bằng `verify_strict` (RFC 8032 + chặn chữ ký không chuẩn tắc và khoá bậc nhỏ). Khoá yếu ⇒ `pack.bad_key`.
- Nội dung chỉ được phân tích SAU khi chữ ký đúng.

## 3. Nội dung (`payload`) - JSON chuẩn hoá

Dạng chuẩn hoá của v1: các trường theo **đúng thứ tự trong bảng dưới**, không khoảng trắng ngoài chuỗi, chuỗi chỉ thoát
ký tự bắt buộc (`"`, `\`, ký tự điều khiển), ký tự ngoài ASCII ghi thẳng UTF-8, số nguyên thập phân không dấu `+`/số 0
đầu. Bộ đọc phân tích rồi tuần tự hoá lại; khác byte ⇒ `pack.not_canonical`. Vì vậy mỗi nội dung có đúng một dạng ký.
Trường lạ ở bất kỳ cấp nào ⇒ `pack.malformed`.

| Trường | Kiểu | Ràng buộc |
| --- | --- | --- |
| `pack_id` | chuỗi | `[a-z0-9][a-z0-9.-]{2,63}`, không `..`, không kết thúc bằng `.`/`-`; gợi ý tên miền đảo `vn.<tỉnh>.<xã>` |
| `serial` | số | 1 ... 2^53-1, **tăng nghiêm ngặt** mỗi lần phát hành |
| `issued_ms` | số | mili giây Unix, > 0 |
| `expires_ms` | số | `issued_ms < expires_ms <= issued_ms + 400 ngày` |
| `publisher` | chuỗi | 1-200 ký tự, tên đơn vị/người phát hành hiển thị cho người dùng |
| `signers` | mảng chuỗi | 1-3 khoá công khai (base64url 43 ký tự), không trùng: khoá được phép ký **bản kế tiếp** (mục 5) |
| `unit` | đối tượng | `name` (1-200), `code` (0-100, mã ĐVHC), `province` (0-100) |
| `groups` | mảng | tối đa 200; mỗi phần tử `key` (`[a-z0-9-]{1,64}`, duy nhất), `name` (1-200), `icon` (0-100) |
| `systems` | mảng | tối đa 2.000; mỗi phần tử theo bảng dưới |

Phần tử `systems` (thứ tự trường: `key`, `group`, `name`, `url`, `description`, `sso`, `monitor`, `monitor_hosts`):

| Trường | Kiểu | Ràng buộc |
| --- | --- | --- |
| `key` | chuỗi | `[a-z0-9-]{1,64}`, duy nhất trong gói |
| `group` | chuỗi hoặc `null` | khoá một nhóm có trong `groups` |
| `name` | chuỗi | 1-200 |
| `url` | chuỗi | `https://<máy chủ>`, không thông tin đăng nhập, không khoảng trắng/ký tự điều khiển, <= 2.048 |
| `description` | chuỗi | 0-4.000 |
| `sso` | bool | đăng nhập qua SSO tỉnh |
| `monitor` | bool | gợi ý bật giám sát khi cài **lần đầu** (sau đó người dùng quyết) |
| `monitor_hosts` | mảng chuỗi | tối đa 8 tên máy chủ chữ thường (>= 2 nhãn, không IP thuần số) giám sát được theo khi chuyển hướng |

Mọi chuỗi hiển thị MUST ở dạng Unicode NFC và MUST NOT chứa ký tự điều khiển (dạng ký = dạng lưu, không có hai chuỗi
trông giống nhau mà khác byte).

## 4. Cài vào thiết bị

Thứ tự kiểm (lỗi đầu tiên dừng, không ghi gì):

1. Đọc + kiểm chữ ký + ràng buộc (mục 2-3).
2. `issued_ms > bây giờ + 24 giờ` ⇒ `pack.not_yet_valid`; `expires_ms <= bây giờ` ⇒ `pack.expired`.
3. Chưa cài `pack_id` này ⇒ **lần đầu**: app hiện vân tay khoá ký (16 byte đầu SHA-256 của khoá, hex hoa, 8 nhóm
   `XXXX-XXXX-...`); người dùng đối chiếu với công văn/thông báo của đơn vị rồi xác nhận. Lõi chỉ cài khi chuỗi xác nhận
   khớp vân tay (`pack.fingerprint_mismatch`). Khoá được ghim là danh sách `signers` của gói.
4. Đã cài: khoá ký MUST thuộc `signers` đã ghim (`pack.untrusted_key`); `serial` nhỏ hơn bản đã cài ⇒ `pack.rollback`;
   bằng nhau mà SHA-256 payload khác ⇒ `pack.equivocation`; bằng nhau và trùng ⇒ không làm gì.
5. Áp nội dung trong MỘT giao dịch: mã bản ghi tất định UUIDv8 = 16 byte đầu SHA-256 của
   `len||"tmypack/v1/id" || len||pack_id || len||loại || len||key` (`len` = độ dài 8 byte big-endian; loại `unit` với key
   rỗng, `group`, `system`). Hai thiết bị cài cùng gói tạo cùng mã ⇒ đồng bộ không sinh bản trùng.
   - Gói quản lý: tên, mã, tỉnh của đơn vị; tên, biểu tượng, thứ tự của nhóm; nhóm, tên, URL, mô tả, SSO, thứ tự,
     `monitor_hosts` của hệ thống.
   - Người dùng giữ: ghim, bật/tắt giám sát (sau lần đầu), ghi chú đơn vị. Mục người dùng đã xoá (ẩn) không hiện lại
     khi cập nhật; chỉ hiện lại khi gỡ rồi cài lại gói.
   - Mục có ở bản trước nhưng không còn trong bản mới ⇒ xoá (bia mộ).
   - Mỗi thay đổi ghi nhật ký thao tác như sửa tay.
6. Trạng thái tin cậy (`packs`: khoá ghim, serial, digest, hạn) là **của riêng thiết bị**, không đồng bộ.

Gói đã cài hết hạn: mục vẫn giữ, giao diện nhắc "gói đã hết hạn - xin bản mới từ đơn vị".

## 5. Xoay khoá và thu hồi khoá

- **Xoay khoá định kỳ / đổi người giữ khoá**: phát hành bản N ký bằng khoá cũ với `signers = [cũ, mới]`, sau đó bản N+1 ký
  bằng khoá mới với `signers = [mới]`. Thiết bị phải nhận bản N trước bản N+1 (bỏ lỡ bản N ⇒ `pack.untrusted_key`; đơn vị
  nên giữ bản N trên trang phát hành tới khi bản N+1 hết hạn).
- **Thu hồi khoá bị lộ khi còn khoá dự phòng**: đơn vị nên luôn có 2 khoá trong `signers` (một khoá cất ngoại tuyến).
  Lộ khoá A ⇒ ký bản mới bằng khoá B với `signers` bỏ A và thêm khoá dự phòng mới; serial nhảy vượt mọi serial kẻ gian có
  thể đã phát hành.
- **Mất/lộ khoá duy nhất**: không có cách nào an toàn để app tự tin khoá mới. Đơn vị thông báo bằng văn bản; người dùng
  **gỡ gói** rồi cài gói mới và đối chiếu vân tay mới (như lần đầu).

## 6. Công cụ `tmylink-cli`

```bash
tmylink-cli pack keygen --out ~/khoa-don-vi.pem      # PEM PKCS#8, quyền 600, không ghi đè; in khoá công khai + vân tay
tmylink-cli pack pubkey --key ~/khoa-don-vi.pem
tmylink-cli pack sign --key ~/khoa-don-vi.pem --in goi.json --out goi.tmypack --valid-days 365
age -d khoa-don-vi.pem.age | tmylink-cli pack sign --key - --in goi.json --out goi.tmypack   # khoá cất mã hoá
tmylink-cli pack verify goi.tmypack --fingerprint 4BB6-77B9-...   # mã thoát 0 đạt, 1 từ chối, 2 lỗi lệnh/tệp
tmylink-cli pack inspect goi.tmypack --payload
```

`sign` nhận JSON nội dung viết tay (định dạng tuỳ ý), tự chuẩn hoá trước khi ký, rồi đọc lại tệp vừa ký để kiểm.
Khoá ký MUST NOT nằm trong repo hay thư mục đồng bộ đám mây; cất bản mã hoá (`age -p`) trên USB ngoại tuyến.

## 7. Gói mẫu

`packs/an-giang-nui-cam.tmypack` (nguồn `packs/an-giang-nui-cam.json`): danh bạ lấy từ trang link cũ của xã Núi Cấm,
**không** có link trang tính và nhóm Zalo. Ký bằng khoá mẫu vân tay `4BB6-77B9-8F22-5F27-F832-4069-D609-9DCC` (khoá giữ
ngoài repo). Đây là gói MẪU để thử và trình diễn; đơn vị dùng thật tự tạo khoá và ký gói của mình.

## 8. Phiên bản sau

Đổi bất kỳ điểm nào ở mục 2-3 (trường, thứ tự, thuật toán, tách miền) ⇒ `version: 2` + ADR mới. Bộ đọc v1 từ chối
`version` khác 1 - không có chế độ tương thích ngầm.
