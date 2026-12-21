# Đặc tả API đơn vị (ADR-0022)

| Tệp | Nội dung | Ai dùng |
| --- | --- | --- |
| `dong-bo.md` | Mô hình dữ liệu, kích hoạt + phiên, lệnh, kéo thay đổi, thu hồi, WebSocket, nhắc + đôn đốc, tệp, mã lỗi, giới hạn tần suất | Máy chủ (`server/`, TT1), lõi app `tmylink-sync` (TT3) |
| `openapi.yaml` | Điểm cuối HTTP và lược đồ thân | Test hợp đồng máy chủ, sinh kiểu |
| `quyen.json` | Ma trận quyền: vai trò, điều kiện, quyền xem, hành động được phép | **Nguồn duy nhất** của bộ kiểm quyền ở máy chủ và bộ test tổ hợp (TT2) |

Đổi giao thức theo hướng không tương thích ⇒ tăng `v`, máy chủ nhận song song `v` cũ trong ít nhất một chu kỳ phát hành app. Đổi quyền ⇒ sửa
`quyen.json` + THREAT_MODEL nếu nới quyền; nới quyền cần rà độc lập. Sơ đồ dữ liệu cá nhân: `docs/DATA_MAP.md`.
