package com.tsumind.tmylink

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceKeyRulesTest {
    @Test
    fun tenKhoaHopLe() {
        assertTrue(DeviceKeyRules.validAlias("tmylink.unit_device_key.v1"))
        for (sai in listOf("", "co dau cach", "a/b", "khóa", "x".repeat(65))) {
            assertFalse(sai, DeviceKeyRules.validAlias(sai))
        }
    }

    @Test
    fun tenMay() {
        assertEquals("Samsung SM-A546E", DeviceKeyRules.deviceName("samsung", "SM-A546E"))
        // Kiểu đã có hãng ở đầu ⇒ không lặp.
        assertEquals("Xiaomi 14", DeviceKeyRules.deviceName("Xiaomi", "Xiaomi 14"))
        assertEquals("Pixel 9", DeviceKeyRules.deviceName("", " Pixel  9 "))
        assertEquals("Android", DeviceKeyRules.deviceName(null, null))
        assertEquals("Hãng AB", DeviceKeyRules.deviceName("Hãng", "A\u0000B"))
        assertEquals(64, DeviceKeyRules.deviceName("X", "y".repeat(200)).length)
    }

    @Test
    fun mayDangKhoaKhongPhaiHetHanXacThuc() {
        assertEquals("device_key.locked", DeviceKeyRules.refusedCode(deviceLocked = true, notAuthenticated = true))
        assertEquals("device_key.locked", DeviceKeyRules.refusedCode(deviceLocked = true, notAuthenticated = false))
        assertEquals("device_key.auth_required", DeviceKeyRules.refusedCode(deviceLocked = false, notAuthenticated = true))
        assertEquals("device_key.os", DeviceKeyRules.refusedCode(deviceLocked = false, notAuthenticated = false))
    }

    @Test
    fun hanXacThucMotBuoiLamViec() {
        assertEquals(14_400, DeviceKeyRules.AUTH_SECONDS)
    }

    @Test
    fun lienKetKichHoat() {
        assertTrue(DeviceKeyRules.isActivationLink("https://tmylink.tsumind.com/kich-hoat#ABCD-EFGH-JKMN"))
        assertTrue(DeviceKeyRules.isActivationLink("https://tmylink.tsumind.com/kich-hoat/#ABCDEFGHJKMN"))
        for (sai in listOf(
            "https://tmylink.tsumind.com/kich-hoat",
            "https://tmylink.tsumind.com/kich-hoat?x=1#ABC",
            "https://tmylink.tsumind.com.evil.vn/kich-hoat#ABC",
            "https://user@tmylink.tsumind.com/kich-hoat#ABC",
            "https://tmylink.tsumind.com:444/kich-hoat#ABC",
            "http://tmylink.tsumind.com/kich-hoat#ABC",
            "https://tmylink.tsumind.com/kich-hoat#<script>",
        )) {
            assertFalse(sai, DeviceKeyRules.isActivationLink(sai))
        }
    }
}
