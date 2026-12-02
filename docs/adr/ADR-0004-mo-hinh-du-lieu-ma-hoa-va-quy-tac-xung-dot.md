# ADR-0004 - Mô hình dữ liệu, mã hoá khi lưu, tìm kiếm và quy tắc xung đột (lõi `tmylink-core`)

- **Trạng thái**: Chấp nhận - 02/12/2026 (Phase P2)
- **Bối cảnh liên quan**: ADR-0001 mục 2.3-2.4, `docs/THREAT_MODEL.md` T1/T9/T13/T14, `docs/PLAN.md` mục 4,
  `.standards/docs/LOCAL_SYNC.md` mục 4, `.standards/docs/SEARCH_AND_FILTER.md` mục 3-4, `.standards/docs/DATA_TABLE.md` mục 2

## 1. Bối cảnh

P2 dựng lõi dữ liệu dùng chung cho app trên mọi nền tảng: lược đồ v1, mã hoá khi lưu (PLAN ghi "SQLCipher, khoá
256-bit từ kho khoá nền tảng"), đồng bộ LWW theo HLC + bia mộ, tìm kiếm tiếng Việt có/không dấu, và chứng minh ngân
sách hiệu năng ở 10.000 văn bản.

## 2. Mã hoá khi lưu

| Phương án | Ưu | Nhược | Kết luận |
| --- | --- | --- | --- |
| `rusqlite` `bundled-sqlcipher-vendored-openssl` | SQLCipher gốc | Dựng OpenSSL cho Android/Windows nặng và chậm, thêm bề mặt C lớn | Loại |
| **SQLite3MultipleCiphers (SQLite3MC) chỉ bật lược đồ SQLCipher v4** | Không cần OpenSSL; bản vá `libsqlite3-sys` đã chạy ở Tsu Scan (ADR-0009 của tsuscan); định dạng tệp là SQLCipher 4 (AES-256-CBC + HMAC-SHA512 từng trang) nên công cụ SQLCipher mở được bằng khoá thô khi cần cứu dữ liệu | Phải áp lại bản vá khi nâng rusqlite | **Chọn** |
| SQLite3MC ChaCha20-Poly1305 (như tsuscan) | Nhanh trên ARM không có AES | Lệch cam kết "SQLCipher AES-256" trong PLAN/THREAT_MODEL, không mở được bằng công cụ SQLCipher | Loại |

Chi tiết đã chốt (đổi bất kỳ điểm nào = định dạng mới + ADR mới + migration mở-giải-mã-mã-hoá-lại):

1. Bản vá `third_party/libsqlite3-sys` (`TMYLINK.md`): `CODEC_TYPE_SQLCIPHER`, mọi thuật toán khác tắt,
   `SQLITE_TEMP_STORE=3` (bảng tạm chỉ trong RAM), `SQLITE_SECURE_DELETE=1`, `SQLITE_DQS=0`, tắt nạp extension.
2. Mở kho: `PRAGMA cipher='sqlcipher'; PRAGMA legacy=4;` rồi `PRAGMA key = 'x''<64 hex>'''` - **khoá thô 256 bit, bỏ
   qua KDF** (khoá đã ngẫu nhiên đủ 256 bit; PBKDF2 256.000 vòng chỉ làm chậm khởi động mà không thêm an toàn).
   Đọc thử `sqlite_schema`: sai khoá / tệp không mã hoá / tệp rác ⇒ `Error::WrongKeyOrNotDatabase`, không tạo đè.
   Kiểm `PRAGMA cipher = 'sqlcipher'` sau khi mở.
3. Khoá `DbKey` 32 byte: sinh bằng nguồn ngẫu nhiên hệ điều hành, xoá về 0 khi bỏ, `Debug` không in giá trị, chuỗi
   PRAGMA dùng `Zeroizing`. Nguồn khoá qua trait `KeyProvider::load_or_create` - bản thật (DPAPI/CNG, Android
   Keystore, Secret Service, Keychain) làm ở P4; P2 chỉ có `MemoryKeyProvider` cho test/bench/công cụ.
4. WAL bật; tệp `-wal` cũng được SQLite3MC mã hoá (test `store_encryption` khẳng định không thấy bản rõ, tên bảng hay
   chuỗi `SQLite format 3` trong mọi tệp của kho, cả khi kho đang mở).
5. `PRAGMA cache_size = -32768` (32 MiB trang đã giải mã trong RAM của tiến trình). Đo: với bộ đệm mặc định 2 MiB, lọc
   10.000 văn bản mất 150 ms vì mỗi truy vấn giải mã lại trang; với 32 MiB còn < 10 ms. Bản rõ trong RAM tiến trình
   nằm ngoài phạm vi T1 (mất máy đang khoá); khoá app (P4) đóng kho khi rời lâu.

Rủi ro tồn đọng: chưa kiểm chéo tệp bằng SQLCipher CLI độc lập (máy agent không có) - làm ở P11. Chuỗi SQL chứa khoá đi
qua bộ nhớ của SQLite (không xoá về 0 được từ phía Rust).

## 3. Lược đồ v1 (`crates/tmylink-core/migrations/0001_initial.sql`)

- Bảng đồng bộ: `units` (đơn vị), `groups` (nhóm), `systems` (hệ thống), `documents` (văn bản), `reminders` (nhắc
  việc), `notes` (ghi chú), `settings` (cài đặt, `id` = khoá `[a-z0-9._-]{1,64}`). Cột chung: `seq INTEGER PRIMARY
  KEY` (rowid ổn định cho FTS5, không đổi khi VACUUM), `id` UUIDv7, `hlc`, `deleted`, `created_ms`, `updated_ms`.
  Bảng `STRICT`, ràng buộc `CHECK` cho enum/0-1/độ ưu tiên.
- `meta` (không đồng bộ): mã nút thiết bị, HLC cuối, migration đã chạy. `audit_log`: nhật ký thao tác (T9) - HLC,
  thiết bị, bảng, id, `create|update|delete`, thời điểm; **không nội dung** (T14).
- **Không khoá ngoại SQL**: khi đồng bộ bản ghi con có thể tới trước cha. Lõi kiểm tham chiếu khi ghi cục bộ
  (`Error::BrokenReference`, kể cả trỏ tới bản ghi đã xoá); tham chiếu gãy do đồng bộ thì giao diện coi là "không nhóm".
- Văn bản chỉ lưu thông tin quản lý (số, ngày, cơ quan, trích yếu, người/bộ phận xử lý, hạn, trạng thái, độ ưu tiên);
  "quá hạn" không lưu mà tính từ `due_on` + ngày hôm nay do giao diện truyền (lõi không phụ thuộc múi giờ). Ngày dạng
  `YYYY-MM-DD` (`CivilDate`, kiểm năm nhuận) để so sánh chuỗi đúng thứ tự.
- Mọi chuỗi chuẩn hoá NFC khi ghi; giới hạn độ dài theo cột (tên 200, trích yếu/ghi chú 4.000, URL 2.048 ký tự).
  URL hệ thống chỉ `https://`, không thông tin đăng nhập trong URL (T8 - lớp đầu; P4 kiểm lại khi mở).
- Migration: danh sách có phiên bản, mỗi bước một giao dịch, ghi `PRAGMA user_version`; tệp do bản mới hơn tạo ⇒
  `Error::SchemaTooNew`, không hạ cấp. Tệp migration đã phát hành không sửa.
- API có kiểu: `Store::{insert, insert_many, update, delete, get, list}` theo trait `Content` (tên trường serde trùng
  khai báo cột - có test), `query_documents` (lọc đến/đi, trạng thái, người xử lý, khoảng hạn, quá hạn; sắp theo hạn
  - không hạn xếp cuối -, ngày ban hành, số, lần sửa, độ liên quan; phân trang cỡ `{10, 20, 50, 100, 200}`),
  `search_systems` (`Ctrl+K`, mục ghim trước). Lỗi có kiểu + `Error::code()` ổn định để giao diện dịch.

## 4. Đồng bộ: LWW theo HLC + bia mộ

1. **HLC** 36 ký tự `<ms 12 hex>-<đếm 6 hex>-<nút 16 hex>`: so sánh chuỗi = so sánh `(ms, đếm, nút)`, nên `ORDER BY
   hlc` và chỉ mục dùng thẳng. Mã nút 64 bit ngẫu nhiên tạo khi tạo kho. HLC cuối lưu trong `meta` ở cùng giao dịch
   với mỗi lần ghi ⇒ giờ máy bị chỉnh lùi vẫn không cấp dấu nhỏ hơn.
2. **Quy tắc xung đột theo bản ghi**: thay đổi mang trạng thái đầy đủ của bản ghi; HLC lớn hơn thắng (thiết bị khác
   nhau không bao giờ trùng HLC vì mã nút nằm trong dấu). Không gộp theo trường ở v1 (một người dùng, ít sửa đồng thời;
   gộp theo trường xem lại nếu mở đồng bộ nhiều người - PLAN mục 5).
3. **Bia mộ**: xoá giữ `id` + `hlc` + `deleted = 1`, **xoá trắng nội dung ngay** và gỡ khỏi FTS. Bia mộ mới hơn
   thắng bản sửa cũ hơn, bản sửa cũ tới muộn không làm sống lại. Chưa dọn bia mộ ở v1 (chỉ vài byte/bản ghi); dọn
   theo hạn cần biết mọi thiết bị đã thấy - quyết ở P7.
4. **Áp thay đổi** (`apply_changes`): kiểm toàn bộ lô trước khi ghi (HLC, id UUID/khoá cài đặt, đủ và đúng cột, kiểu,
   enum, ngày, URL `https`, độ dài); một thay đổi hỏng ⇒ huỷ cả lô; tối đa 5.000 thay đổi/lô; lặp lại không tạo bản
   sao. Đồng hồ thiết bị gửi lệch > 1 giờ về tương lai ⇒ `Error::ClockDrift`, cả lô bị từ chối (giao diện nhắc chỉnh
   giờ) - chặn một thiết bị giờ sai "khoá" bản ghi mãi mãi.
5. **Nhật ký thao tác** đồng bộ bằng hợp (chỉ thêm, trùng HLC bỏ qua); kiểm thiết bị trong dòng nhật ký trùng mã nút
   trong HLC.
6. Truyền tải (TsuLink, mTLS, ghép đôi QR) và bắt tay `schema_version` thuộc P7.
7. Khôi phục bản sao lưu lên máy khác sẽ mang theo mã nút cũ - P7 tạo mã nút mới khi khôi phục `.tsubak`.

## 5. Tìm kiếm tiếng Việt

- Một module `text` (chuẩn mục 3.2): NFC → chữ thường → bỏ dấu (xử lý riêng `đ/Đ`) → gộp khoảng trắng → bỏ dấu câu.
  Test đủ 144 nguyên âm (12 × 6 thanh × hoa/thường) ở cả dạng dựng sẵn và tổ hợp, cùng `đ/Đ`.
- FTS5 **không lưu nội dung** (`content=''`, `contentless_delete=1`), `rowid = seq`; mỗi bản ghi lập chỉ mục cả từ có
  dấu và từ không dấu (mục 3.1 bước 4); chỉ mục tiền tố 1-3 ký tự. Truy vấn gõ **không dấu** khớp mọi cách viết, gõ
  **có dấu** khớp đúng dấu; mọi từ khớp tiền tố (gõ tới đâu ra tới đó); từ chỉ gồm chữ/số nên không chèn được cú pháp
  FTS5. Dưới 2 ký tự chữ/số (`MIN_QUERY_LENGTH`) không lọc theo chữ.
- Chỉ mục cập nhật trong cùng giao dịch với bản ghi (ghi cục bộ và nhận đồng bộ). Bản rõ của chỉ mục nằm trong tệp đã
  mã hoá.
- `text::highlight` trả khoảng byte trên **chuỗi gốc** để tô sáng (mục 4), đúng cả khi gõ không dấu và văn bản dạng NFD.
- **Lệch chuẩn đã biết**: mục 3.3 yêu cầu tách từ tiếng Việt theo nghĩa; lõi tách theo âm tiết + khớp mọi âm tiết (VÀ),
  đủ cho số ký hiệu, tên người, cụm trích yếu. Chưa có bộ tách từ Rust chạy ngoại tuyến đủ nhẹ; xem lại ở P11.

## 6. Hiệu năng (đo 02/12/2026, máy phát triển WSL2, release, 10.000 văn bản giả)

| Thao tác | Ngân sách | Đo được (tệ nhất / trung vị trong 20 lần) |
| --- | --- | --- |
| Tìm (`ho`, `ho tro`, `hỗ trợ kinh phí`, `nguyen van`, `giay phep xay dung`, `1/gia`) | < 50 ms | 8-19 ms / 5-10 ms |
| Lọc + sắp + phân trang (3 bộ lọc × 4 cách sắp × trang đầu/cuối) | < 100 ms | đạt (test khẳng định) |
| Ghi một văn bản | < 100 ms | 1,5 ms |
| Mở kho 10.000 văn bản (khoá thô, không KDF) | phần của 1,5 s khởi động | 1,4 ms |
| Nhập 10.000 văn bản một lô (`insert_many`) | - | 2,5 s |

Kiểm lại trên Android tầm trung ở P9/P12. Test `tests/budget.rs` (release, `--ignored`) chạy trong CI job `rust`;
bench `criterion` ở `benches/store.rs`.

## 7. Hệ quả

- Tốt: một lõi kiểm dữ liệu cho cả ghi cục bộ và đồng bộ; mất máy không lộ dữ liệu khi kho đóng; tìm kiếm tiếng Việt
  đúng chuẩn và nhanh dư ngân sách.
- Phải giữ: nâng `rusqlite` ⇒ làm theo `third_party/libsqlite3-sys/TMYLINK.md`; thêm cột/bảng ⇒ migration mới + cập
  nhật `Entity::columns` + struct (test khớp tên trường sẽ báo); đổi định dạng HLC/khoá/cipher ⇒ ADR mới.
