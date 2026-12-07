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
}
