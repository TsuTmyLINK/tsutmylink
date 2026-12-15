package com.tsumind.tmylink

import android.app.Activity
import android.app.ActivityOptions
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.util.concurrent.Executors

/**
 * Cập nhật một chạm kênh `github` (ADR-0012 mục 2.3): APK đã được lõi Rust tải + kiểm (mô tả gói ký Ed25519, SHA-256) và kiểm lại
 * ngay trước khi gọi `install`. Ở đây: so tên gói/`versionCode`/chứng thư ký với app đang chạy ⇒ phiên `PackageInstaller`.
 * Kết quả trả về Dart chỉ khi KHÔNG cài (huỷ/lỗi); cài xong hệ điều hành dừng tiến trình.
 */
class UpdateBridge(private val activity: Activity) {
    private val giveUp = Runnable(::giveUpStuckSession)
    private var armedAt = 0L

    init {
        // Gắn vào khi activity đang chạy thì nhận lại ngay các sự kiện tới trạng thái hiện tại.
        (activity as LifecycleOwner).lifecycle.addObserver(
            LifecycleEventObserver { _, event ->
                when (event) {
                    Lifecycle.Event.ON_RESUME -> {
                        active = this
                        commitWaiting()
                        armGiveUp()
                    }
                    Lifecycle.Event.ON_PAUSE -> {
                        if (active === this) active = null
                        main.removeCallbacks(giveUp)
                    }
                    else -> Unit
                }
            },
        )
    }

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "arch" -> result.success(UpdateRules.pickArch(Build.SUPPORTED_ABIS.toList(), Process.is64Bit()))
            "install" -> {
                // Một lượt cài một lúc: bấm hai lần/activity dựng lại không được ghi đè Result đang chờ (Dart sẽ treo).
                if (pendingResult != null || waitingPermission != null) {
                    result.error("update.busy", "đang cài", null)
                } else {
                    install(call.argument<String>("path"), result)
                }
            }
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
        // Đọc gói (~50 MB) + ghi phiên cài ngoài luồng giao diện (tránh ANR); trả kết quả về luồng chính.
        pendingResult = result
        io.execute {
            val reject = try {
                check(file) ?: run {
                    val id = prepare(file)
                    main.post {
                        pendingSession = id
                        waitingCommit = id
                        // Bridge đang ở trước mặt có thể là bridge khác (activity dựng lại lúc đang chép gói).
                        active?.commitWaiting()
                    }
                    null
                }
            } catch (e: Exception) {
                "update.io"
            }
            if (reject != null) main.post { finishInstall(null, reject) }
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

    /** Chép gói vào phiên cài của hệ điều hành (từ đây tệp trong bộ đệm không còn ảnh hưởng); chưa `commit`. */
    private fun prepare(file: File): Int {
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(activity.packageName)
            setSize(file.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            if (Build.VERSION.SDK_INT >= 34) setPackageSource(PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE)
        }
        // Mỗi lúc chỉ một lượt cài ⇒ phiên còn sót (app bị dừng khi đang chờ) là rác ~50 MB, bỏ trước khi tạo phiên mới.
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        val id = installer.createSession(params)
        try {
            installer.openSession(id).use { s ->
                s.openWrite("base.apk", 0, file.length()).use { out ->
                    file.inputStream().use { it.copyTo(out) }
                    s.fsync(out)
                }
            }
        } catch (e: Exception) {
            runCatching { installer.abandonSession(id) }
            throw e
        }
        return id
    }

    /**
     * Chỉ `commit` khi app đang ở trước mặt người dùng: màn xác nhận cài là activity, app ở nền (người dùng sang app khác lúc tải) thì
     * Android chặn im lặng và lượt cài treo mãi. App ở nền ⇒ chờ tới lần quay lại (`ON_RESUME`). Chạy trên luồng chính.
     */
    private fun commitWaiting() {
        val id = waitingCommit ?: return
        waitingCommit = null
        try {
            commit(id)
            armGiveUp()
        } catch (e: Exception) {
            runCatching { activity.packageManager.packageInstaller.abandonSession(id) }
            finishInstall(id, "update.io")
        }
    }

    /** Tính giờ lại từ đầu mỗi lần app quay lại hoặc vừa `commit`. */
    private fun armGiveUp() {
        main.removeCallbacks(giveUp)
        armedAt = SystemClock.elapsedRealtime()
        main.postDelayed(giveUp, UpdateRules.stuckTimeoutMs(confirmRequested = false))
    }

    /**
     * Lưới an toàn: app ở trước mặt liên tục quá [UpdateRules.stuckTimeoutMs] mà phiên vẫn chưa có kết quả (màn xác nhận bị chặn hoặc bị
     * bỏ dở) ⇒ bỏ phiên, báo Dart để người dùng bấm lại. Thường thì màn xác nhận hiện làm app tạm dừng nên không tính giờ (trừ chia màn hình).
     */
    private fun giveUpStuckSession() {
        val id = pendingSession ?: return
        val left = UpdateRules.stuckTimeoutMs(confirmRequested == id) - (SystemClock.elapsedRealtime() - armedAt)
        if (left > 0) {
            main.postDelayed(giveUp, left)
            return
        }
        waitingCommit = null
        runCatching { activity.packageManager.packageInstaller.abandonSession(id) }
        finishInstall(id, "update.cancelled")
    }

    private fun commit(id: Int) {
        activity.packageManager.packageInstaller.openSession(id).use { s ->
            // Kết quả phiên cài gửi tới ACTIVITY trung chuyển (không phải broadcast): cài xong, hệ điều hành gửi kết quả vào tiến trình
            // của bản MỚI ⇒ tự mở lại app (APP_INTEGRITY.md 2.7.2, HD-0214). Android 15+ chặn lượt mở này vì tiến trình mới chưa có
            // cửa sổ (BAL_BLOCK, LO-0041) ⇒ `PackageReplacedReceiver` hiện thông báo "chạm để mở lại".
            val intent = Intent(activity, InstallResultActivity::class.java)
                .setPackage(activity.packageName)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            s.commit(PendingIntent.getActivity(activity, id, intent, flags, creatorOptions()).intentSender)
        }
    }

    /**
     * Hệ điều hành gửi `PendingIntent` mà không cho mượn quyền mở màn hình, và app nhắm Android 15+ mặc định cũng không cho ⇒ phải cho
     * phép rõ ràng phía bên tạo, nếu không màn xác nhận cài bị chặn im lặng kể cả khi app đang mở (LO-0041). An toàn: intent chỉ đích
     * danh [InstallResultActivity] không export của chính app.
     */
    private fun creatorOptions(): Bundle? {
        if (Build.VERSION.SDK_INT < 34) return null
        @Suppress("DEPRECATION")
        return ActivityOptions.makeBasic()
            .setPendingIntentCreatorBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED)
            .toBundle()
    }

    private companion object {
        const val PERMISSION_REQUEST = 4128

        var active: UpdateBridge? = null // bridge của activity đang RESUMED

        /** Phiên đã chép xong gói, chờ app ở trước mặt để `commit` (chỉ luồng chính). */
        var waitingCommit: Int? = null
        var waitingPermission: Pair<String, MethodChannel.Result>? = null
        val io = Executors.newSingleThreadExecutor()
        val main = Handler(Looper.getMainLooper())
    }
}

/** Đích nhận kết quả phiên cài (từ bản sau 26.12.1201): trong suốt, xử lý rồi đóng ngay. */
class InstallResultActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleInstallStatus(this, intent)
        finish()
    }
}

/** Đích kết quả của phiên cài do bản CŨ (<= 26.12.1201) mở - giữ để lần cập nhật từ bản cũ vẫn được xử lý/mở lại. */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = handleInstallStatus(context, intent)
}

/**
 * Dự phòng: hệ điều hành báo gói của chính app vừa được thay ⇒ nếu đúng là cập nhật một chạm thì hiện thông báo "chạm để mở lại"
 * (`Relaunch`). KHÔNG mở activity từ đây: Android 10+ chặn im lặng (LO-0041).
 */
class PackageReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Relaunch.notifyIfSelfUpdated(context)
    }
}

/** Kết quả phiên cài: cần xác nhận ⇒ mở màn của hệ điều hành; xong ⇒ mở lại app; lỗi/huỷ ⇒ báo Dart (bản đang chạy giữ nguyên). */
private fun handleInstallStatus(context: Context, intent: Intent) {
    val session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    // Cài xong: tiến trình cũ đã bị dừng, đây là tiến trình của bản mới (`pendingSession` đã mất) ⇒ không so phiên; `Relaunch` tự kiểm
    // bên cài là chính app + vừa cập nhật. Component không export nên chỉ PendingIntent của chính app (hệ thống gửi) tới được đây.
    if (status == PackageInstaller.STATUS_SUCCESS) {
        Relaunch.openIfSelfUpdated(context, "install-status")
        finishInstall(session, null)
        return
    }
    // Chỉ nhận kết quả của đúng phiên app vừa mở.
    if (session != pendingSession) return
    when (status) {
        PackageInstaller.STATUS_PENDING_USER_ACTION -> {
            confirmRequested = session
            @Suppress("DEPRECATION")
            val confirm = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
            } else {
                intent.getParcelableExtra(Intent.EXTRA_INTENT)
            }
            // Chống chuyển hướng intent: chỉ mở màn xác nhận cài của hệ điều hành, bỏ mọi cờ cấp quyền URI.
            if (confirm == null || confirm.action != CONFIRM_INSTALL) {
                finishInstall(session, "update.io")
                return
            }
            confirm.flags = (confirm.flags and GRANT_FLAGS.inv()) or Intent.FLAG_ACTIVITY_NEW_TASK
            try {
                context.startActivity(confirm)
            } catch (e: Exception) {
                finishInstall(session, "update.io")
            }
        }
        PackageInstaller.STATUS_FAILURE_ABORTED -> finishInstall(session, "update.cancelled")
        PackageInstaller.STATUS_FAILURE_STORAGE -> finishInstall(session, "update.io")
        else -> finishInstall(session, "update.mismatch")
    }
}

private const val CONFIRM_INSTALL = "android.content.pm.action.CONFIRM_INSTALL"
private const val GRANT_FLAGS = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION

/** Kết quả đang chờ của lượt cài (một lượt một lúc) + mã phiên `PackageInstaller` của nó. */
internal var pendingResult: MethodChannel.Result? = null
@Volatile internal var pendingSession: Int? = null

// Phiên mà hệ điều hành đã đòi người dùng xác nhận.
internal var confirmRequested: Int? = null

/** Trả kết quả đúng một lần; `session` null = lỗi trước khi mở phiên. Chạy trên luồng chính. */
internal fun finishInstall(session: Int?, code: String?) {
    if (session != null && session != pendingSession) return
    val r = pendingResult ?: return
    pendingResult = null
    pendingSession = null
    if (code == null) r.success(true) else r.error(code, "không cài", null)
}
