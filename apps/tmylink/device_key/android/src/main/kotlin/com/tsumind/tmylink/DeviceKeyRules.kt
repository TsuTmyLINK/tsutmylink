package com.tsumind.tmylink

/** Quy tắc thuần (kiểm được trên JVM) của [DeviceKey]. */
object DeviceKeyRules {
    /**
     * Thời hạn xác thực của khoá thiết bị (giây): 4 giờ - một buổi làm việc. Mở khoá máy làm mới hạn; quá hạn mà máy vẫn mở
     * (hiếm, màn hình thường tự tắt) ⇒ app hỏi xác thực lại. THREAT_MODEL T53.
     */
    const val AUTH_SECONDS = 4 * 3600

    /** Giống `tmylink-khoa::kiem_ten`: `A-Z a-z 0-9 . _ -`, 1-64 ký tự. */
    fun validAlias(alias: String): Boolean =
        alias.length in 1..64 && alias.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it in "._-" }

    // Mã lỗi khi kho khoá từ chối ký: máy đang khoá (tạm thời) xét trước quá hạn xác thực.
    fun refusedCode(deviceLocked: Boolean, notAuthenticated: Boolean): String = when {
        deviceLocked -> "device_key.locked"
        notAuthenticated -> "device_key.auth_required"
        else -> "device_key.os"
    }

    /** Tên máy gửi máy chủ khi kích hoạt: "Hãng Kiểu" (bỏ hãng lặp ở đầu kiểu), chỉ ký tự in được, tối đa 64 ký tự. */
    fun deviceName(manufacturer: String?, model: String?): String {
        val hang = manufacturer.orEmpty().trim().replaceFirstChar { it.uppercase() }
        val kieu = model.orEmpty().trim()
        val ten = if (hang.isEmpty() || kieu.startsWith(hang, ignoreCase = true)) kieu else "$hang $kieu"
        val sach = ten.filter { !it.isISOControl() }.replace(Regex("\\s+"), " ").trim()
        return sach.take(64).ifEmpty { "Android" }
    }

    // Liên kết `https://tmylink.tsumind.com/kich-hoat[/]#...` (không truy vấn, không cổng, không thông tin đăng nhập).
    private const val ACTIVATION_URL = "https://tmylink.tsumind.com/kich-hoat"
    private val activationLink = Regex("^" + Regex.escape(ACTIVATION_URL) + "/?#[A-Za-z0-9 -]{1,64}$")

    fun isActivationLink(link: String): Boolean = link.length <= 256 && activationLink.matches(link)
}
