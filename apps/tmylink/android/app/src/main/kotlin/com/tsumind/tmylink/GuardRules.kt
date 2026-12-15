package com.tsumind.tmylink

import java.security.MessageDigest

/** Quy tắc thuần của tự kiểm bản chính thức (APP_INTEGRITY.md 2.3) - test JVM ở `src/test`. */
object GuardRules {
    /** Danh sách vân tay ghim lúc dựng: SHA-256 hex thường, 64 ký tự, cách nhau bằng dấu phẩy; mục sai khuôn bị bỏ. */
    fun parsePins(raw: String): Set<String> =
        raw.split(',').map { it.trim().lowercase() }.filter { Regex("^[0-9a-f]{64}$").matches(it) }.toSet()

    fun sha256Hex(cert: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(cert).joinToString("") { "%02x".format(it) }

    /**
     * `null` = không kiểm (bản debug, hoặc kênh chưa có vân tay ghim - vd. `play` trước khi có khoá Play App Signing) ⇒ KHÔNG
     * khoá nhầm. `true` = mọi chứng thư ký hiện hành đều nằm trong danh sách ghim. `false` = không đọc được chứng thư hoặc có
     * chứng thư lạ (gói bị ký lại).
     */
    fun official(signers: List<ByteArray>, pins: Set<String>, debug: Boolean): Boolean? = when {
        debug || pins.isEmpty() -> null
        signers.isEmpty() -> false
        else -> signers.all { sha256Hex(it) in pins }
    }

    /**
     * Như [official] nhưng nhận hàm đọc chứng thư: đọc ném ngoại lệ (vd. `SecurityException` của `PackageManager`) ⇒ coi như không
     * đọc được ⇒ `false` khi đã ghim (đóng an toàn, APP_INTEGRITY.md 2.3) - không để ngoại lệ thành `PlatformException` mà Dart bỏ qua.
     */
    fun officialReading(read: () -> List<ByteArray>, pins: Set<String>, debug: Boolean): Boolean? {
        if (debug || pins.isEmpty()) return null
        val signers = try {
            read()
        } catch (e: Exception) {
            emptyList()
        }
        return official(signers, pins, debug)
    }
}
