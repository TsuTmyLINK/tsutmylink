package com.tsumind.tmylink

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateRulesTest {
    @Test
    fun chonDichTheoAbiVaTienTrinh() {
        assertEquals("arm64", UpdateRules.pickArch(listOf("arm64-v8a", "armeabi-v7a"), true))
        assertEquals("universal", UpdateRules.pickArch(listOf("arm64-v8a", "armeabi-v7a"), false))
        assertEquals("universal", UpdateRules.pickArch(listOf("armeabi-v7a"), false))
        assertEquals("universal", UpdateRules.pickArch(listOf("x86_64"), true))
    }

    @Test
    fun soChungThuKy() {
        val a = byteArrayOf(1, 2, 3)
        val b = byteArrayOf(9)
        assertTrue(UpdateRules.sameSigners(listOf(a), listOf(a.copyOf())))
        assertFalse(UpdateRules.sameSigners(listOf(a), listOf(b)))
        assertFalse(UpdateRules.sameSigners(emptyList(), listOf(a)))
        assertFalse(UpdateRules.sameSigners(listOf(a, b), listOf(a)))
    }

    @Test
    fun chiNhanGoiCungTenMoiHonCungKhoa() {
        val p = "com.tsumind.tmylink"
        assertNull(UpdateRules.acceptable(p, 26121001, p, 26120401, true))
        assertEquals("update.mismatch", UpdateRules.acceptable("com.khac", 26121001, p, 26120401, true))
        assertEquals("update.not_newer", UpdateRules.acceptable(p, 26120401, p, 26120401, true))
        assertEquals("update.mismatch", UpdateRules.acceptable(p, 26121001, p, 26120401, false))
        assertEquals("update.mismatch", UpdateRules.acceptable(null, 26121001, p, 26120401, true))
    }

    @Test
    fun tuMoLaiChiKhiChinhAppCapNhatDungMotLan() {
        val p = "com.tsumind.tmylink"
        val t = 1_800_000_000_000L
        assertTrue(UpdateRules.shouldRelaunch(p, p, t, t + 3_000, 0))
        // Bên cài khác: adb, Google Play, trình cài của hệ điều hành (người dùng tự mở APK), không rõ.
        assertFalse(UpdateRules.shouldRelaunch("com.android.shell", p, t, t + 3_000, 0))
        assertFalse(UpdateRules.shouldRelaunch("com.android.vending", p, t, t + 3_000, 0))
        assertFalse(UpdateRules.shouldRelaunch("com.google.android.packageinstaller", p, t, t + 3_000, 0))
        assertFalse(UpdateRules.shouldRelaunch(null, p, t, t + 3_000, 0))
        // Quá cửa sổ, đồng hồ lùi, chưa từng cập nhật.
        assertFalse(UpdateRules.shouldRelaunch(p, p, t, t + UpdateRules.RELAUNCH_WINDOW_MS + 1, 0))
        assertFalse(UpdateRules.shouldRelaunch(p, p, t, t - 1, 0))
        assertFalse(UpdateRules.shouldRelaunch(p, p, 0, 3_000, 0))
        // Đã mở lại cho đúng lần cập nhật này ⇒ không mở lần hai; lần cập nhật sau thì mở.
        assertFalse(UpdateRules.shouldRelaunch(p, p, t, t + 3_000, t))
        assertTrue(UpdateRules.shouldRelaunch(p, p, t + 10, t + 3_000, t))
    }

    @Test
    fun phienDaHoiXacNhanThiChoLauHonTruocKhiBo() {
        assertTrue(UpdateRules.stuckTimeoutMs(false) == 60_000L)
        assertTrue(UpdateRules.stuckTimeoutMs(true) >= 3 * UpdateRules.stuckTimeoutMs(false))
    }
}
