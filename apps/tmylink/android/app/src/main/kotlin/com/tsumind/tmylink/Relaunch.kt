package com.tsumind.tmylink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log

/**
 * Tự mở lại app sau khi cập nhật một chạm (APP_INTEGRITY.md 2.7.2, HD-0214). Cài xong, hệ điều hành dừng tiến trình cũ; tiến trình
 * của bản mới được đánh thức bởi kết quả phiên cài (`InstallResultActivity`, hoặc `InstallResultReceiver` cho phiên do bản cũ mở) ⇒
 * [openIfSelfUpdated], và bởi `MY_PACKAGE_REPLACED` ⇒ [notifyIfSelfUpdated]. Nhiều đường cùng lúc là chủ ý: Android 15+ chặn im lặng
 * lệnh mở activity vì tiến trình mới chưa có cửa sổ (BAL_BLOCK, LO-0041), khi đó thông báo "chạm để mở lại" là đường còn lại.
 * `MainActivity` mở thật mới gọi [markHandled]: chặn các lần sau cho đúng lần cập nhật đó (đúng một lần) và gỡ thông báo.
 *
 * Màn hình/biểu mẫu đang dùng được Dart lưu TRƯỚC khi cài (`SettingsStore.saveResumeTab`, nháp sổ văn bản) và đọc lại khi mở.
 * Lỗi chỉ ghi nhật ký cục bộ (logcat, không gửi mạng - ADR-0008); người dùng vẫn mở tay bình thường.
 */
object Relaunch {
    private const val TAG = "TmyLinkUpdate"
    private const val PREFS = "tmylink_update"
    private const val KEY_HANDLED = "handled_update_time"
    private const val CHANNEL = "tmylink_update"

    /** Nhãn riêng ⇒ không trùng thông báo nhắc việc của flutter_local_notifications (không dùng nhãn). */
    private const val NOTIFICATION_TAG = "tmylink_update"
    private const val NOTIFICATION_ID = 1

    fun openIfSelfUpdated(context: Context, source: String) {
        val app = context.applicationContext
        if (!isPending(app)) return
        try {
            app.startActivity(openIntent(app))
            // Lệnh mở có thể bị hệ điều hành chặn mà không báo lỗi ⇒ chưa đánh dấu đã xử lý ở đây.
            Log.i(TAG, "yêu cầu mở lại sau cập nhật: $source")
        } catch (e: Exception) {
            Log.w(TAG, "không mở lại được ($source): ${e.javaClass.simpleName}")
        }
    }

    /**
     * Thông báo "Đã cập nhật - chạm để mở lại", cùng luật với [openIfSelfUpdated]. Người dùng chưa cho phép thông báo (Android 13+) thì
     * hệ điều hành bỏ qua; app không hỏi thêm quyền, người dùng mở tay bình thường.
     */
    fun notifyIfSelfUpdated(context: Context) {
        val app = context.applicationContext
        if (!isPending(app)) return
        val manager = app.getSystemService(NotificationManager::class.java) ?: return
        try {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, app.getString(R.string.update_channel), NotificationManager.IMPORTANCE_HIGH),
            )
            val open = PendingIntent.getActivity(
                app,
                0,
                openIntent(app),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            manager.notify(
                NOTIFICATION_TAG,
                NOTIFICATION_ID,
                Notification.Builder(app, CHANNEL)
                    .setSmallIcon(R.drawable.ic_update_done)
                    .setContentTitle(app.getString(R.string.update_done_title))
                    .setContentText(app.getString(R.string.update_done_text))
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build(),
            )
        } catch (e: Exception) {
            Log.w(TAG, "không hiện được thông báo đã cập nhật: ${e.javaClass.simpleName}")
        }
    }

    /** Cùng dạng với intent của màn hình chính (MAIN + LAUNCHER + lớp) ⇒ chạm biểu tượng sau đó về đúng task, không chồng activity. */
    private fun openIntent(app: Context) = Intent(Intent.ACTION_MAIN)
        .addCategory(Intent.CATEGORY_LAUNCHER)
        .setClass(app, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)

    private fun isPending(app: Context): Boolean {
        val (installer, lastUpdate) = installState(app) ?: return false
        val handled = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_HANDLED, 0)
        return UpdateRules.shouldRelaunch(installer, app.packageName, lastUpdate, System.currentTimeMillis(), handled)
    }

    /**
     * Gọi khi `MainActivity` tạo xong: lần cập nhật hiện tại coi như đã mở lại (kể cả khi người dùng tự bấm biểu tượng) ⇒ gỡ thông báo.
     */
    fun markHandled(context: Context) {
        val app = context.applicationContext
        app.getSystemService(NotificationManager::class.java)?.cancel(NOTIFICATION_TAG, NOTIFICATION_ID)
        val (_, lastUpdate) = installState(app) ?: return
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getLong(KEY_HANDLED, 0) != lastUpdate) prefs.edit().putLong(KEY_HANDLED, lastUpdate).apply()
    }

    private fun installState(app: Context): Pair<String?, Long>? = try {
        val pm = app.packageManager
        val info = if (Build.VERSION.SDK_INT >= 33) {
            pm.getPackageInfo(app.packageName, PackageManager.PackageInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(app.packageName, 0)
        }
        val installer = if (Build.VERSION.SDK_INT >= 30) {
            pm.getInstallSourceInfo(app.packageName).installingPackageName
        } else {
            @Suppress("DEPRECATION")
            pm.getInstallerPackageName(app.packageName)
        }
        installer to info.lastUpdateTime
    } catch (e: Exception) {
        Log.w(TAG, "không đọc được trạng thái cài: ${e.javaClass.simpleName}")
        null
    }
}
