package com.tsumind.tmylink

/**
 * Mã `startActivityForResult` của MỌI kênh, cả `UpdateBridge` riêng của bản `github` và `play`. Khai ở một chỗ, mã suy từ thứ tự ⇒ hai kênh
 * không thể trùng mã rồi nuốt kết quả của nhau.
 */
enum class RequestCode {
    SAVE_FILE,
    UPDATE_PERMISSION,
    PLAY_UPDATE,
    AUTH,
    PICK_FILE,
    ;

    val code: Int get() = FIRST + ordinal

    companion object {
        const val FIRST = 4127
    }
}
