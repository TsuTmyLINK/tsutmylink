package com.tsumind.tmylink

import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import java.io.File

// Đọc thông tin gói + chứng thư ký - dùng chung cho cập nhật một chạm (`src/github`, ADR-0012) và tự kiểm bản chính thức
// (`GuardBridge`, APP_INTEGRITY.md 2.3).

internal fun packageInfo(pm: PackageManager, own: String, file: File?): PackageInfo? {
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else {
        @Suppress("DEPRECATION")
        PackageManager.GET_SIGNATURES
    }
    return try {
        if (file == null) {
            pm.getPackageInfo(own, flags)
        } else {
            pm.getPackageArchiveInfo(file.path, flags)
        }
    } catch (e: Exception) {
        null
    }
}

internal fun versionCode(p: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else {
        @Suppress("DEPRECATION")
        p.versionCode.toLong()
    }

internal fun signers(p: PackageInfo): List<ByteArray> {
    if (Build.VERSION.SDK_INT >= 28) {
        val s = p.signingInfo ?: return emptyList()
        val certs = if (s.hasMultipleSigners()) s.apkContentsSigners else s.signingCertificateHistory
        // Lịch sử xoay khoá: so chứng thư hiện hành (phần tử cuối) - khoá ký không xoay (D-06).
        return if (s.hasMultipleSigners()) certs.map { it.toByteArray() } else listOfNotNull(certs?.lastOrNull()?.toByteArray())
    }
    @Suppress("DEPRECATION")
    return p.signatures?.map { it.toByteArray() } ?: emptyList()
}
