package com.tsumind.tmylink

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.SecureRandom

/**
 * Kênh tệp theo luồng (PLAN TT6 mốc C): thay `file_selector` cho tệp có thể lớn.
 *
 * - `pick`: hộp chọn của hệ thống (`ACTION_OPEN_DOCUMENT`); với mỗi tệp đọc cỡ bằng `OpenableColumns.SIZE` TRƯỚC khi
 *   đọc nội dung, vượt trần ⇒ lỗi `too_large` không đọc; đạt ⇒ chép theo luồng (khối 64 KiB, đếm byte) vào
 *   `cache/tmylink-nhan/<ngẫu nhiên>.<đuôi>` trên luồng nền, trả `[{name, path, size}]`. Dart đọc rồi xoá bản chép.
 * - `save`: người dùng chọn nơi lưu (`ACTION_CREATE_DOCUMENT`), chép theo luồng một tệp app đã ghi trong
 *   `cache/tmylink-sao-luu/` tới đó, xoá bản tạm.
 * - `purge`: xoá hai thư mục trên (khi mở app, khi khoá app).
 *
 * Không cần quyền bộ nhớ; không gửi dữ liệu đi đâu.
 */
class FileBridge(private val activity: Activity) {
    private var pending: MethodChannel.Result? = null
    private var pickLimit = 0L
    private var pickByExt: Map<String, Long> = emptyMap()
    private var saveSource: File? = null
    private val main = Handler(Looper.getMainLooper())

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "pick" -> pick(call, result)
            "save" -> save(call, result)
            "purge" -> {
                purge()
                result.success(true)
            }
            else -> result.notImplemented()
        }
    }

    private fun pick(call: MethodCall, result: MethodChannel.Result) {
        if (pending != null) {
            result.error("busy", "đang chọn/lưu tệp khác", null)
            return
        }
        val max = call.argument<Number>("max")?.toLong() ?: 0L
        if (max <= 0) {
            result.error("bad_args", "thiếu trần cỡ", null)
            return
        }
        pickLimit = max
        pickByExt = call.argument<Map<String, Number>>("maxByExt")?.mapValues { it.value.toLong() } ?: emptyMap()
        pending = result
        val mimes = call.argument<List<String>>("mimes") ?: emptyList()
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            if (mimes.isNotEmpty()) putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.argument<Boolean>("multiple") ?: false)
        }
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, PICK_REQUEST)
    }

    private fun save(call: MethodCall, result: MethodChannel.Result) {
        if (pending != null) {
            result.error("busy", "đang chọn/lưu tệp khác", null)
            return
        }
        val path = call.argument<String>("path")
        val src = path?.let { File(it) }
        if (src == null || !src.isFile || !FileRules.isInside(File(activity.cacheDir, FileRules.SAVE_DIR), src)) {
            result.error("bad_args", "tệp nguồn không hợp lệ", null)
            return
        }
        saveSource = src
        pending = result
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = call.argument<String>("mime") ?: "application/octet-stream"
            putExtra(Intent.EXTRA_TITLE, call.argument<String>("name") ?: "tmylink.tsubak")
        }
        @Suppress("DEPRECATION")
        activity.startActivityForResult(intent, SAVE_REQUEST)
    }

    /** Trả `true` nếu [requestCode] thuộc kênh này. */
    fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != PICK_REQUEST && requestCode != SAVE_REQUEST) return false
        val result = pending ?: return true
        pending = null
        if (requestCode == SAVE_REQUEST) {
            val src = saveSource
            saveSource = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null || src == null) {
                src?.delete()
                result.success(false)
                return true
            }
            background(result) {
                try {
                    src.inputStream().use { input ->
                        (activity.contentResolver.openOutputStream(uri, "wt")
                            ?: throw IllegalStateException("không mở được nơi lưu")).use { copy(input, it, Long.MAX_VALUE) }
                    }
                    true
                } finally {
                    src.delete()
                }
            }
            return true
        }
        if (resultCode != Activity.RESULT_OK || data == null) {
            result.success(emptyList<Map<String, Any>>())
            return true
        }
        val uris = buildList {
            val clip = data.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) add(clip.getItemAt(i).uri)
            } else {
                data.data?.let { add(it) }
            }
        }
        val limit = pickLimit
        val byExt = pickByExt
        background(result) {
            val copied = mutableListOf<Map<String, Any>>()
            try {
                uris.forEach { copied.add(copyIn(it, limit, byExt)) }
                copied.toList()
            } catch (e: Exception) {
                // Một tệp hỏng ⇒ cả lượt chọn hỏng: không để bản chép của các tệp trước nằm lại.
                copied.forEach { File(it["path"] as String).delete() }
                throw e
            }
        }
        return true
    }

    private fun copyIn(uri: Uri, max: Long, byExt: Map<String, Long>): Map<String, Any> {
        var name = "tep"
        var reported: Long? = null
        activity.contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
            null,
            null,
            null,
        )?.use { c ->
            if (c.moveToFirst()) {
                val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val s = c.getColumnIndex(OpenableColumns.SIZE)
                if (n >= 0 && !c.isNull(n)) name = c.getString(n)
                if (s >= 0 && !c.isNull(s)) reported = c.getLong(s).takeIf { it >= 0 }
            }
        }
        val limit = FileRules.limitFor(name, max, byExt)
        if (FileRules.rejectBeforeRead(reported, limit)) throw TooLarge(name)
        val dir = File(activity.cacheDir, FileRules.PICK_DIR).apply { mkdirs() }
        val out = File(dir, FileRules.storedName(name, token()))
        try {
            val input = activity.contentResolver.openInputStream(uri) ?: throw IllegalStateException("không mở được tệp")
            val size = input.use { i -> out.outputStream().use { o -> copy(i, o, limit) } }
            return mapOf("name" to name, "path" to out.path, "size" to size)
        } catch (e: TooLargeCopy) {
            out.delete()
            throw TooLarge(name)
        } catch (e: Exception) {
            out.delete()
            throw e
        }
    }

    /** Chép theo khối 64 KiB; vượt [limit] ⇒ [TooLargeCopy] (bên gọi xoá bản dở). Trả số byte đã chép. */
    private fun copy(input: InputStream, output: OutputStream, limit: Long): Long {
        val buf = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (FileRules.exceeds(total, limit)) throw TooLargeCopy()
            output.write(buf, 0, n)
        }
        output.flush()
        return total
    }

    private fun <T> background(result: MethodChannel.Result, work: () -> T) {
        Thread {
            try {
                val v = work()
                main.post { result.success(v) }
            } catch (e: TooLarge) {
                main.post { result.error("too_large", e.name, null) }
            } catch (e: Exception) {
                main.post { result.error("io", "không đọc/ghi được tệp", null) }
            }
        }.start()
    }

    private fun purge() {
        for (d in listOf(FileRules.PICK_DIR, FileRules.SAVE_DIR)) File(activity.cacheDir, d).deleteRecursively()
    }

    private fun token(): String {
        val b = ByteArray(12)
        SecureRandom().nextBytes(b)
        return b.joinToString("") { "%02x".format(it) }
    }

    private class TooLarge(val name: String) : Exception()

    private class TooLargeCopy : Exception()

    private companion object {
        const val PICK_REQUEST = 4128
        const val SAVE_REQUEST = 4129
    }
}
