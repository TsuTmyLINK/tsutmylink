package com.tsumind.tmylink

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File

/**
 * Cập nhật một chạm kênh `github` (ADR-0012 mục 2.3): APK đã được lõi Rust tải + kiểm (mô tả gói ký Ed25519, SHA-256) và kiểm lại
 * ngay trước khi gọi `install`. Ở đây: so tên gói/`versionCode`/chứng thư ký với app đang chạy ⇒ phiên `PackageInstaller`.
 * Kết quả trả về Dart chỉ khi KHÔNG cài (huỷ/lỗi); cài xong hệ điều hành dừng tiến trình.
 */
class UpdateBridge(private val activity: Activity) {
    fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "arch" -> result.success(UpdateRules.pickArch(Build.SUPPORTED_ABIS.toList(), Process.is64Bit()))
            "install" -> install(call.argument<String>("path"), result)
            else -> result.notImplemented()
        }
    }

    /** Trả `true` khi đã xử lý kết quả của màn cho phép cài ứng dụng. */
    fun onActivityResult(requestCode: Int, @Suppress("UNUSED_PARAMETER") resultCode: Int = 0): Boolean {
        if (requestCode != PERMISSION_REQUEST) return false
        val (path, result) = waitingPermission ?: return true
        waitingPermission = null
        if (activity.packageManager.canRequestPackageInstalls()) {
            install(path, result)
        } else {
            result.error("update.permission", "chưa cho phép cài ứng dụng", null)
        }
        return true
    }

    private fun install(path: String?, result: MethodChannel.Result) {
        val file = path?.let(::File)
        val cache = File(activity.cacheDir, "update").canonicalFile
        if (file == null || !file.isFile || file.canonicalFile.parentFile != cache) {
            result.error("update.io", "không thấy gói", null)
            return
        }
        if (!activity.packageManager.canRequestPackageInstalls()) {
            // Giới hạn nền tảng: người dùng cho phép một lần ở màn cài đặt của hệ điều hành, quay lại thì cài tiếp.
            waitingPermission = file.path to result
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
            @Suppress("DEPRECATION")
            activity.startActivityForResult(intent, PERMISSION_REQUEST)
            return
        }
        val reject = check(file)
        if (reject != null) {
            result.error(reject, "gói không hợp lệ", null)
            return
        }
        try {
            commit(file, result)
        } catch (e: Exception) {
            pendingResult = null
            result.error("update.io", "không mở được phiên cài đặt", null)
        }
    }

    private fun check(file: File): String? {
        val pm = activity.packageManager
        val own = packageInfo(pm, activity.packageName, null) ?: return "update.io"
        val archive = packageInfo(pm, activity.packageName, file) ?: return "update.mismatch"
        return UpdateRules.acceptable(
            archive.packageName,
            versionCode(archive),
            activity.packageName,
            versionCode(own),
            UpdateRules.sameSigners(signers(archive), signers(own)),
        )
    }

    private fun commit(file: File, result: MethodChannel.Result) {
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(activity.packageName)
            setSize(file.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            if (Build.VERSION.SDK_INT >= 34) setPackageSource(PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            s.openWrite("base.apk", 0, file.length()).use { out ->
                file.inputStream().use { it.copyTo(out) }
                s.fsync(out)
            }
            pendingResult = result
            val intent = Intent(activity, InstallResultReceiver::class.java).setPackage(activity.packageName)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            s.commit(PendingIntent.getBroadcast(activity, id, intent, flags).intentSender)
        }
    }

    private companion object {
        const val PERMISSION_REQUEST = 4128
        var waitingPermission: Pair<String, MethodChannel.Result>? = null
    }
}

/** Kết quả phiên cài: cần xác nhận ⇒ mở màn của hệ điều hành; lỗi/huỷ ⇒ báo Dart (bản đang chạy giữ nguyên). */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = if (Build.VERSION.SDK_INT >= 33) {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                } else {
                    intent.getParcelableExtra(Intent.EXTRA_INTENT)
                }
                confirm?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)?.let(context::startActivity)
            }
            PackageInstaller.STATUS_SUCCESS -> finish(null)
            PackageInstaller.STATUS_FAILURE_ABORTED -> finish("update.cancelled")
            PackageInstaller.STATUS_FAILURE_STORAGE -> finish("update.io")
            else -> finish("update.mismatch")
        }
    }

    private fun finish(code: String?) {
        val r = pendingResult ?: return
        pendingResult = null
        if (code == null) r.success(true) else r.error(code, "không cài", null)
    }
}

internal var pendingResult: MethodChannel.Result? = null

private fun packageInfo(pm: PackageManager, own: String, file: File?): PackageInfo? {
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else {
        @Suppress("DEPRECATION")
        PackageManager.GET_SIGNATURES
    }
    return try {
        if (file == null) {
            pm.getPackageInfo(own, flags)
        } else {
            pm.getPackageArchiveInfo(file.path, flags)
        }
    } catch (e: Exception) {
        null
    }
}

private fun versionCode(p: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else {
        @Suppress("DEPRECATION")
        p.versionCode.toLong()
    }

private fun signers(p: PackageInfo): List<ByteArray> {
    if (Build.VERSION.SDK_INT >= 28) {
        val s = p.signingInfo ?: return emptyList()
        val certs = if (s.hasMultipleSigners()) s.apkContentsSigners else s.signingCertificateHistory
        // Lịch sử xoay khoá: so chứng thư hiện hành (phần tử cuối) - khoá ký không xoay (D-06).
        return if (s.hasMultipleSigners()) certs.map { it.toByteArray() } else listOfNotNull(certs?.lastOrNull()?.toByteArray())
    }
    @Suppress("DEPRECATION")
    return p.signatures?.map { it.toByteArray() } ?: emptyList()
}
