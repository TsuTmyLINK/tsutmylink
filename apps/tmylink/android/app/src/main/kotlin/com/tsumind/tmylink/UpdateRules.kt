package com.tsumind.tmylink

import java.security.MessageDigest

/** Quy tắc thuần của cập nhật một chạm Android (ADR-0012 mục 2.3) - test JVM ở `src/test`, không cần thiết bị. */
object UpdateRules {
    /** Đích tải: máy có `arm64-v8a` và tiến trình đang chạy 64-bit ⇒ `arm64`; còn lại (32-bit, giả lập x86_64) ⇒ `universal`. */
    fun pickArch(supportedAbis: List<String>, is64Bit: Boolean): String =
        if (is64Bit && supportedAbis.contains("arm64-v8a")) "arm64" else "universal"

    /** Tập chứng thư ký của tệp APK trùng tập của app đang chạy (so SHA-256 của chứng thư; rỗng ⇒ không trùng). */
    fun sameSigners(archive: List<ByteArray>, installed: List<ByteArray>): Boolean {
        if (archive.isEmpty() || installed.isEmpty()) return false
        val digest = { b: ByteArray -> MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) } }
        return archive.map(digest).toSet() == installed.map(digest).toSet()
    }

    /** Gói tải về hợp lệ để cài: cùng tên gói, `versionCode` lớn hơn bản đang chạy (chống hạ cấp lần hai), cùng khoá ký. */
    fun acceptable(
        archivePackage: String?,
        archiveVersionCode: Long,
        ownPackage: String,
        ownVersionCode: Long,
        signersMatch: Boolean,
    ): String? = when {
        archivePackage != ownPackage -> "update.mismatch"
        archiveVersionCode <= ownVersionCode -> "update.not_newer"
        !signersMatch -> "update.mismatch"
        else -> null
    }

    /**
     * Thời gian (ms) app ở trước mặt mà phiên cài chưa có kết quả thì coi là kẹt. Hệ điều hành đã hỏi xác nhận ([confirmRequested]) ⇒ người
     * dùng có thể vừa đồng ý và máy chậm đang quét/cài thật, nên chờ lâu hơn để không huỷ nhầm.
     */
    fun stuckTimeoutMs(confirmRequested: Boolean): Long = if (confirmRequested) 3 * 60 * 1000L else 60 * 1000L

    /** Cửa sổ thời gian (ms) sau khi cài xong mà app còn được tự mở lại. */
    const val RELAUNCH_WINDOW_MS = 5 * 60 * 1000L

    /**
     * Có tự mở lại app sau khi cập nhật không (APP_INTEGRITY.md 2.7.2, HD-0214). Chỉ khi chính app là bên cài (cập nhật một chạm -
     * KHÔNG khi cài qua adb/cửa hàng/người dùng tự mở APK), lần cập nhật vừa xảy ra trong [RELAUNCH_WINDOW_MS] (đồng hồ lùi ⇒ không),
     * và chưa mở lại cho đúng lần cập nhật này ([handledUpdateTime] = `lastUpdateTime` đã xử lý - đúng một lần, không vòng lặp).
     */
    fun shouldRelaunch(
        installer: String?,
        ownPackage: String,
        lastUpdateTime: Long,
        now: Long,
        handledUpdateTime: Long,
    ): Boolean = installer == ownPackage &&
        lastUpdateTime > 0 &&
        now - lastUpdateTime in 0..RELAUNCH_WINDOW_MS &&
        handledUpdateTime != lastUpdateTime
}
