package com.tsumind.tmylink

import android.app.Activity
import android.content.Intent
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// local_auth (sinh trắc học) cần FragmentActivity.
class MainActivity : FlutterFragmentActivity() {
    private var pending: MethodChannel.Result? = null
    private var pendingBytes: ByteArray? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Xuất sổ văn bản (P5): người dùng chọn nơi lưu qua Storage Access Framework; không cần quyền bộ nhớ.
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.tsumind.tmylink/save_file")
            .setMethodCallHandler { call, result ->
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
                @Suppress("DEPRECATION")
                startActivityForResult(intent, SAVE_REQUEST)
            }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != SAVE_REQUEST) return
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

    private companion object {
        const val SAVE_REQUEST = 4127
    }
}
