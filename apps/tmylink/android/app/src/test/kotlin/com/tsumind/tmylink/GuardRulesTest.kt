package com.tsumind.tmylink

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GuardRulesTest {
    private val cert = byteArrayOf(1, 2, 3)
    private val khac = byteArrayOf(9, 9)
    private val pin = GuardRules.sha256Hex(cert)

    @Test
    fun docVanTayGhim() {
        assertEquals(setOf(pin), GuardRules.parsePins(" ${pin.uppercase()} ,khong-phai-van-tay,, "))
        assertTrue(GuardRules.parsePins("").isEmpty())
        assertTrue(GuardRules.parsePins("abc").isEmpty())
    }

    @Test
    fun khongKiemKhiDebugHoacChuaGhim() {
        assertNull(GuardRules.official(listOf(khac), setOf(pin), debug = true))
        assertNull(GuardRules.official(listOf(khac), emptySet(), debug = false))
    }

    @Test
    fun banChinhThucVaBanKyLai() {
        assertEquals(true, GuardRules.official(listOf(cert), setOf(pin), debug = false))
        assertFalse(GuardRules.official(listOf(khac), setOf(pin), debug = false)!!)
        // Nhiều người ký: một chứng thư khac là đủ coi là không chính thức.
        assertFalse(GuardRules.official(listOf(cert, khac), setOf(pin), debug = false)!!)
        // Không đọc được chứng thư ⇒ không chính thức (không coi là "không kiểm").
        assertFalse(GuardRules.official(emptyList(), setOf(pin), debug = false)!!)
    }

    @Test
    fun docChungThuLoiThiDongAnToan() {
        val loi: () -> List<ByteArray> = { throw SecurityException("giả lập PackageManager từ chối") }
        assertFalse(GuardRules.officialReading(loi, setOf(pin), debug = false)!!)
        assertNull(GuardRules.officialReading(loi, emptySet(), debug = false))
        assertNull(GuardRules.officialReading(loi, setOf(pin), debug = true))
        assertEquals(true, GuardRules.officialReading({ listOf(cert) }, setOf(pin), debug = false))
    }
}
