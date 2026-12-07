package com.tsumind.tmylink

import android.app.Activity
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.UpdateAvailability
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * Cập nhật một chạm kênh `play` (ADR-0012 mục 2.4): In-App Updates `IMMEDIATE` - màn của Google, app không tải gói. Thư viện chỉ nói
 * chuyện với app Play Store trên máy (E3 cửa hàng). Kết quả về Dart chỉ khi KHÔNG cập nhật (huỷ/chưa có bản/lỗi).
 */
class UpdateBridge(private val activity: Activity) {
    private val manager by lazy { AppUpdateManagerFactory.create(activity) }
    private var pending: MethodChannel.Result? = null

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "arch" -> result.success("play")
            "play" -> start(result)
            else -> result.notImplemented()
        }
    }

    fun onActivityResult(requestCode: Int, resultCode: Int = Activity.RESULT_OK): Boolean {
        if (requestCode != PLAY_REQUEST) return false
        val r = pending ?: return true
        pending = null
        if (resultCode == Activity.RESULT_OK) r.success(true) else r.error("update.cancelled", "không cập nhật", null)
        return true
    }

    private fun start(result: MethodChannel.Result) {
        manager.appUpdateInfo
            .addOnSuccessListener { info ->
                val ok = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
                    info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                if (!ok || !info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
                    // Bản kê đi trước Play vài giờ: chưa có bản trên cửa hàng ⇒ "đang chờ cửa hàng", không phải lỗi.
                    result.error("update.store_pending", "cửa hàng chưa có bản mới", null)
                    return@addOnSuccessListener
                }
                pending = result
                @Suppress("DEPRECATION")
                manager.startUpdateFlowForResult(info, activity, AppUpdateOptions.defaultOptions(AppUpdateType.IMMEDIATE), PLAY_REQUEST)
            }
            .addOnFailureListener { result.error("update.store", "không mở được cập nhật của cửa hàng", null) }
    }

    private companion object {
        const val PLAY_REQUEST = 4129
    }
}
