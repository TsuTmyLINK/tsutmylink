package com.tsumind.tmylink

import java.io.File

/**
 * Luật thuần (không gọi Android) của kênh tệp theo luồng (ADR-0021 mục 2.4) - tách ra để test bằng JVM.
 */
object FileRules {
    /** Thư mục con của `cache/` nhận bản chép của tệp người dùng chọn (xoá khi dùng xong, khi mở app, khi khoá app). */
    const val PICK_DIR = "tmylink-nhan"

    /** Thư mục con của `cache/` app ghi bản sao lưu tạm trước khi chép tới nơi người dùng chọn. */
    const val SAVE_DIR = "tmylink-sao-luu"

    /** Đuôi (chữ thường, không dấu chấm) của tên hiển thị; không có ⇒ chuỗi rỗng. */
    fun extensionOf(name: String): String {
        val dot = name.lastIndexOf('.')
        if (dot <= 0 || dot == name.length - 1) return ""
        return name.substring(dot + 1).lowercase()
    }

    /** Trần cỡ của một tệp theo đuôi: có trong [byExt] thì lấy trần đó, không thì [max]; trần riêng không vượt [max]. */
    fun limitFor(name: String, max: Long, byExt: Map<String, Long>): Long {
        val own = byExt[extensionOf(name)] ?: return max
        return minOf(own, max)
    }

    /**
     * Quyết định TRƯỚC khi đọc nội dung: cỡ do nhà cung cấp báo (`OpenableColumns.SIZE`) vượt trần ⇒ từ chối. Không
     * biết cỡ (`null`/âm) ⇒ cho chép nhưng đếm byte và dừng khi vượt trần ([exceeds]).
     */
    fun rejectBeforeRead(reported: Long?, limit: Long): Boolean = reported != null && reported > limit

    /** Đã chép [copied] byte - vượt trần thì dừng ngay, xoá bản chép dở. */
    fun exceeds(copied: Long, limit: Long): Boolean = copied > limit

    /** [file] nằm trong [root] (đã chuẩn hoá đường dẫn, chặn `..` và liên kết). */
    fun isInside(root: File, file: File): Boolean {
        val r = root.canonicalFile.path + File.separator
        return file.canonicalFile.path.startsWith(r)
    }

    /**
     * Tên lưu bản chép: giữ đuôi (để lõi đối chiếu loại tệp) nhưng phần tên là ngẫu nhiên - tên hiển thị do nhà cung cấp
     * khác đặt, không dùng làm đường dẫn. Đuôi chỉ nhận chữ/số ASCII, tối đa 8 ký tự.
     */
    fun storedName(displayName: String, token: String): String {
        val ext = extensionOf(displayName)
        val safe = ext.length in 1..8 && ext.all { it in 'a'..'z' || it in '0'..'9' }
        return if (safe) "$token.$ext" else token
    }
}
