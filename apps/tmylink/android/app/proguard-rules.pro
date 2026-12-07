# Tsu Tmy LINK - quy tắc R8 (APP_INTEGRITY.md 5.2; ADR-0012 mục 2.5). Dự án OPEN: chỉ thu gọn, không làm rối thêm.
# Lõi Rust gọi qua dart:ffi (không JNI) ⇒ không cần giữ lớp Java nào cho flutter_rust_bridge. Lớp khai trong manifest
# (InstallResultReceiver) R8 tự giữ.
# Thư viện Play Core tham chiếu lớp tuỳ chọn không có trong bản dựng.
-dontwarn com.google.android.play.core.**
