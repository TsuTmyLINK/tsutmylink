package com.tsumind.tmylink

import android.app.Activity
import android.content.Context
import android.view.WindowManager
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * Kênh `com.tsumind.tmylink/guard` (P11):
 * - `FLAG_SECURE` (MASVS PLATFORM-3): BẬT mặc định (chủ dự án chốt 09/12/2026) - chặn chụp/ghi màn hình và che ảnh xem trước
 *   trong danh sách app gần đây. Người dùng tắt được ở Cài đặt (Dart đòi PIN khi có khoá app). Lựa chọn lưu ở
 *   SharedPreferences riêng để đặt cờ NGAY ở `onCreate` (trước khung hình đầu); xoá dữ liệu ⇒ về mặc định an toàn.
 * - Tự kiểm chứng thư ký (APP_INTEGRITY.md 2.3): so với vân tay ghim lúc dựng (`BuildConfig.SIGNING_CERT_SHA256`).
 */
class GuardBridge(private val activity: Activity) {
    private val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun captureAllowed(): Boolean = prefs.getBoolean(KEY_ALLOW_CAPTURE, false)

    fun apply() {
        if (captureAllowed()) {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "captureAllowed" -> result.success(captureAllowed())
            "setCaptureAllowed" -> {
                val allow = call.argument<Boolean>("allow") ?: false
                // `commit` (đồng bộ): báo thành công chỉ khi đã ghi xong.
                if (!prefs.edit().putBoolean(KEY_ALLOW_CAPTURE, allow).commit()) {
                    result.error("guard.io", "không lưu được", null)
                    return
                }
                apply()
                result.success(true)
            }
            "official" -> {
                val own = packageInfo(activity.packageManager, activity.packageName, null)
                result.success(
                    GuardRules.official(
                        own?.let { signers(it) } ?: emptyList(),
                        GuardRules.parsePins(BuildConfig.SIGNING_CERT_SHA256),
                        BuildConfig.DEBUG,
                    ),
                )
            }
            else -> result.notImplemented()
        }
    }

    private companion object {
        const val PREFS = "tmylink_guard"
        const val KEY_ALLOW_CAPTURE = "allow_capture"
    }
}
