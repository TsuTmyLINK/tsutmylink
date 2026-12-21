package com.tsumind.tmylink

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FileRulesTest {
    @Test
    fun duoi_va_tran_theo_loai() {
        assertEquals("pdf", FileRules.extensionOf("Công văn.PDF"))
        assertEquals("", FileRules.extensionOf(".an"))
        assertEquals("", FileRules.extensionOf("khong-duoi"))
        val byExt = mapOf("png" to 10L, "pdf" to 500L)
        assertEquals(10L, FileRules.limitFor("a.png", 100L, byExt))
        assertEquals(100L, FileRules.limitFor("a.pdf", 100L, byExt), "trần riêng không vượt trần chung")
        assertEquals(100L, FileRules.limitFor("a.docx", 100L, byExt))
    }

    @Test
    fun tu_choi_truoc_khi_doc() {
        assertTrue(FileRules.rejectBeforeRead(101L, 100L))
        assertFalse(FileRules.rejectBeforeRead(100L, 100L))
        assertFalse(FileRules.rejectBeforeRead(null, 100L), "không biết cỡ ⇒ chép có đếm")
        assertTrue(FileRules.exceeds(101L, 100L))
        assertFalse(FileRules.exceeds(100L, 100L))
    }

    @Test
    fun ten_luu_khong_dung_ten_hien_thi() {
        assertEquals("abc.pdf", FileRules.storedName("../../x/Công văn.pdf", "abc"))
        assertEquals("abc", FileRules.storedName("a.tar/../x", "abc"))
        assertEquals("abc", FileRules.storedName("a.quadaithatlam", "abc"))
        assertEquals("abc", FileRules.storedName("khong-duoi", "abc"))
    }

    @Test
    fun chi_nhan_tep_trong_thu_muc() {
        val root = Files.createTempDirectory("tmylink").toFile()
        val dir = File(root, FileRules.SAVE_DIR).apply { mkdirs() }
        val inside = File(dir, "a.tsubak").apply { writeText("x") }
        val outside = File(root, "b.tsubak").apply { writeText("x") }
        assertTrue(FileRules.isInside(dir, inside))
        assertFalse(FileRules.isInside(dir, outside))
        assertFalse(FileRules.isInside(dir, File(dir, "../b.tsubak")))
        root.deleteRecursively()
    }

    private fun assertEquals(expected: Any?, actual: Any?, message: String) = org.junit.Assert.assertEquals(message, expected, actual)

    private fun assertFalse(cond: Boolean, message: String) = org.junit.Assert.assertFalse(message, cond)
}
