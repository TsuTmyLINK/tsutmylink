package com.tsumind.tmylink

import android.app.Activity
import android.content.ActivityNotFoundException
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import java.io.File
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// local_auth (sinh trắc học) cần FragmentActivity.
class MainActivity : FlutterFragmentActivity() {
    private var pending: MethodChannel.Result? = null
    private var pendingBytes: ByteArray? = null
    // Hộp xác nhận màn khoá đang mở (khoá thiết bị hết hạn xác thực - `device_key.auth_required`).
    private var pendingAuth: MethodChannel.Result? = null
    private var authCancel: CancellationSignal? = null
    private var multicast: WifiManager.MulticastLock? = null
    private val update by lazy { UpdateBridge(this) }
    private val guard by lazy { GuardBridge(this) }
    private val deviceKey by lazy { DeviceKey(this) }
    private val files by lazy { FileBridge(this) }
    // Liên kết kích hoạt chưa giao cho Dart (TT4) + kênh để báo liên kết mới khi app đang chạy.
    private var unitLink: String? = null
    private var unitLinkChannel: MethodChannel? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // FLAG_SECURE trước khung hình đầu (P11, MASVS PLATFORM-3).
        guard.apply()
        // Đã mở ⇒ lần cập nhật hiện tại không cần tự mở lại nữa (APP_INTEGRITY.md 2.7.2, `Relaunch`).
        Relaunch.markHandled(this)
        takeUnitLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (takeUnitLink(intent)) unitLinkChannel?.invokeMethod("onLink", null)
    }

    // Chỉ nhận đúng liên kết kích hoạt (bí danh `.UnitActivationLink`); mã trong `#...` do lõi Rust kiểm khuôn.
    private fun takeUnitLink(intent: Intent?): Boolean {
        val link = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString ?: return false
        if (!DeviceKeyRules.isActivationLink(link)) return false
        unitLink = link
        return true
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Đồng bộ thiết bị (P7): Android lọc gói multicast khi không có khoá ⇒ không nghe được lời rao TsuLink. Chỉ giữ
        // khoá khi màn "Đồng bộ thiết bị" mở (L4); rời màn hoặc huỷ activity ⇒ nhả.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/link")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "acquireMulticast" -> {
                        if (multicast == null) {
                            val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                            multicast = wifi.createMulticastLock("tmylink-tsulink").apply {
                                setReferenceCounted(false)
                                acquire()
                            }
                        }
                        result.success(true)
                    }
                    "releaseMulticast" -> {
                        releaseMulticast()
                        result.success(true)
                    }
                    else -> result.notImplemented()
                }
            }
        // Modal cập nhật/không chính thức (APP_INTEGRITY v2.8.0 mục 2.2, HD-0207): Quay lại chỉ đưa app xuống nền, không giữ
        // người dùng trong app và không đóng hẳn (mở lại vẫn thấy modal).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/window")
            .setMethodCallHandler { call, result ->
                if (call.method == "moveToBack") {
                    moveTaskToBack(true)
                    result.success(null)
                } else {
                    result.notImplemented()
                }
            }
        // Cập nhật một chạm (P9, ADR-0012): mỗi flavor có `UpdateBridge` riêng - `github` cài APK bằng PackageInstaller,
        // `play` dùng In-App Updates.
        // Tạo cầu ngay (không đợi lời gọi đầu) để nó theo dõi vòng đời activity từ đầu.
        val bridge = update
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/update")
            .setMethodCallHandler { call, result -> bridge.handle(call, result) }
        // Chống chụp màn hình + tự kiểm bản chính thức (P11).
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/guard")
            .setMethodCallHandler { call, result -> guard.handle(call, result) }
        // Khoá thiết bị chế độ Đơn vị (TT4, THREAT_MODEL T53): Android Keystore, khoá riêng không rời kho. Kênh do `DeviceKeyPlugin` đăng ký
        // (cả engine nền); ở đây THAY bộ xử lý (sau `super`) để thêm `authenticate` - việc duy nhất cần activity.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, DeviceKey.CHANNEL)
            .setMethodCallHandler { call, result ->
                if (call.method == "authenticate") {
                    confirmCredential(call.argument<String>("title"), call.argument<String>("reason"), result)
                } else {
                    deviceKey.handle(call, result)
                }
            }
        unitLinkChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/unit_link").apply {
            setMethodCallHandler { call, result ->
                if (call.method == "take") {
                    result.success(unitLink)
                    unitLink = null
                } else {
                    result.notImplemented()
                }
            }
        }
        // Chọn tệp đính kèm theo luồng (TT6): đọc cỡ trước khi chép.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/tep")
            .setMethodCallHandler { call, result -> files.handle(call, result) }
        // Xuất sổ văn bản (P5): người dùng chọn nơi lưu qua Storage Access Framework; không cần quyền bộ nhớ.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/save_file")
            .setMethodCallHandler { call, result ->
                if (call.method == "open") {
                    result.success(openAttachment(call.argument<String>("path"), call.argument<String>("mime")))
                    return@setMethodCallHandler
                }
                if (call.method != "save") {
                    result.notImplemented()
                    return@setMethodCallHandler
                }
                if (pending != null) {
                    result.error("busy", "đang lưu tệp khác", null)
                    return@setMethodCallHandler
                }
                val name = call.argument<String>("name") ?: "so-van-ban"
                val mime = call.argument<String>("mime") ?: "application/octet-stream"
                pendingBytes = call.argument<ByteArray>("bytes")
                pending = result
                val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = mime
                    putExtra(Intent.EXTRA_TITLE, name)
                }
                try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, RequestCode.SAVE_FILE.code)
                } catch (e: ActivityNotFoundException) {
                    cancelSave()
                }
            }
    }

    /** Không mở được hộp lưu, hoặc activity bị huỷ khi hộp đang mở ⇒ trả lỗi: không để Dart chờ mãi, lần sau vẫn lưu được. */
    private fun cancelSave() {
        val result = pending ?: return
        pending = null
        pendingBytes = null
        result.error("unwritable", "không mở được nơi lưu", null)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (update.onActivityResult(requestCode, resultCode)) return
        if (files.onActivityResult(requestCode, resultCode, data)) return
        if (requestCode == RequestCode.AUTH.code) {
            finishAuth(resultCode == Activity.RESULT_OK)
            return
        }
        if (requestCode != RequestCode.SAVE_FILE.code) return
        val result = pending ?: return
        val bytes = pendingBytes
        pending = null
        pendingBytes = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null || bytes == null) {
            result.success(false)
            return
        }
        try {
            contentResolver.openOutputStream(uri, "wt")?.use { it.write(bytes) }
                ?: throw IllegalStateException("không mở được nơi lưu")
            result.success(true)
        } catch (e: Exception) {
            result.error("unwritable", "không ghi được tệp", null)
        }
    }

    // Mở bản tạm của tệp đính kèm bằng app khác (ADR-0016): chỉ tệp nằm trong `cache/tmylink-xem/`, cấp quyền ĐỌC tạm
    // qua FileProvider (không export, không quyền ghi). Không có app nào mở được ⇒ `false`.
    private fun openAttachment(path: String?, mime: String?): Boolean {
        if (path == null) return false
        val root = File(cacheDir, "tmylink-xem").canonicalFile
        val file = File(path).canonicalFile
        if (!file.path.startsWith(root.path + File.separator) || !file.isFile) return false
        return try {
            val uri = FileProvider.getUriForFile(this, "$packageName.tep", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mime ?: "application/octet-stream")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            // Gọi thẳng (không qua chooser): không có app nào mở được ⇒ ActivityNotFoundException ⇒ Dart báo `open.failed`.
            startActivity(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    // Xác nhận người dùng (TT4) để làm mới hạn xác thực của khoá thiết bị (`DeviceKeyRules.AUTH_SECONDS`). Hệ điều hành
    // nhận mật khẩu/sinh trắc - app không thấy, không giữ. `true` ⇒ đã xác nhận.
    // - API 30+: khoá đặt `AUTH_DEVICE_CREDENTIAL | AUTH_BIOMETRIC_STRONG` ⇒ BiometricPrompt CHỈ nhận đúng hai kiểu đó (hộp
    //   xác nhận màn khoá cũ nhận cả sinh trắc lớp yếu, vd. mở khoá khuôn mặt lớp 2, mà không làm mới hạn của khoá).
    // - API 26-29: khoá dùng `setUserAuthenticationValidityDurationSeconds` ⇒ xác nhận mật khẩu/PIN/hình vẽ qua Keyguard.
    // Dart ký thử sau khi xác nhận nên kiểu xác thực không đủ vẫn bị phát hiện, không lặp vô hạn.
    private fun confirmCredential(title: String?, reason: String?, result: MethodChannel.Result) {
        if (pendingAuth != null) {
            result.error("device_key.busy", "đang hỏi xác thực", null)
            return
        }
        val keyguard = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        if (!keyguard.isDeviceSecure) {
            result.error("device_key.no_lock_screen", "máy chưa đặt màn khoá", null)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            promptStrong(title?.takeIf { it.isNotBlank() } ?: "Xác thực", reason, result)
            return
        }
        @Suppress("DEPRECATION")
        val intent = keyguard.createConfirmDeviceCredentialIntent(title, reason)
        if (intent == null) {
            result.error("device_key.no_lock_screen", "máy chưa đặt màn khoá", null)
            return
        }
        pendingAuth = result
        @Suppress("DEPRECATION")
        startActivityForResult(intent, RequestCode.AUTH.code)
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun promptStrong(title: String, reason: String?, result: MethodChannel.Result) {
        val prompt = BiometricPrompt.Builder(this)
            .setTitle(title)
            .apply { if (!reason.isNullOrBlank()) setDescription(reason) }
            .setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL,
            )
            .build()
        val cancel = CancellationSignal()
        pendingAuth = result
        authCancel = cancel
        prompt.authenticate(
            cancel,
            mainExecutor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(r: BiometricPrompt.AuthenticationResult) = finishAuth(true)

                // Huỷ, hết lượt thử, bị huỷ do Activity đóng. (`onAuthenticationFailed` chỉ là một lần thử sai - hộp còn mở.)
                override fun onAuthenticationError(code: Int, message: CharSequence) = finishAuth(false)
            },
        )
    }

    private fun finishAuth(ok: Boolean) {
        val auth = pendingAuth ?: return
        pendingAuth = null
        authCancel = null
        auth.success(ok)
    }

    private fun releaseMulticast() {
        multicast?.let { if (it.isHeld) it.release() }
        multicast = null
    }

    override fun onDestroy() {
        // Activity dựng lại khi hộp xác thực đang mở ⇒ trả `false`, không để Dart chờ mãi.
        authCancel?.cancel()
        finishAuth(false)
        files.cancel()
        cancelSave()
        releaseMulticast()
        super.onDestroy()
    }
}
