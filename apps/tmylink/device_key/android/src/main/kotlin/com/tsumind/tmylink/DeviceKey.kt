package com.tsumind.tmylink

import android.app.KeyguardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.UserNotAuthenticatedException
import androidx.annotation.RequiresApi
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.security.InvalidKeyException
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.KeyStoreException
import java.security.PrivateKey
import java.security.ProviderException
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Kênh `com.tsumind.tmylink/device_key` (TT4, ADR-0022 mục 2.4, THREAT_MODEL T53): khoá thiết bị ES256 của chế độ Đơn vị
 * trong Android Keystore. Khoá riêng sinh trong kho (StrongBox nếu máy có, không thì TEE), KHÔNG xuất được, không bao giờ
 * qua kênh: Dart chỉ nhận SPKI DER và chữ ký DER (lõi Rust đổi sang thô `r || s`).
 *
 * Ràng buộc khoá:
 * - Bắt buộc màn khoá an toàn (`isDeviceSecure`) - không có ⇒ `device_key.no_lock_screen`.
 * - `setUnlockedDeviceRequired` (API 28+): không ký được khi máy đang khoá ⇒ `device_key.locked` (lỗi tạm).
 * - Xác thực người dùng có thời hạn [DeviceKeyRules.AUTH_SECONDS] (mở khoá máy bằng mật khẩu/PIN/hình vẽ hoặc sinh trắc
 *   mạnh làm mới): đồng bộ ký thách thức mỗi ~8 phút nên không thể đòi xác thực mỗi lần ký. Quá hạn ⇒
 *   `device_key.auth_required` (app hỏi xác thực rồi ký lại). Đổi màn khoá ⇒ khoá vô hiệu ⇒ `device_key.invalidated`
 *   (kích hoạt lại).
 *
 * Mọi thao tác kho khoá chạy trên một luồng nền (StrongBox sinh khoá mất vài giây), kết quả trả về luồng chính.
 */
class DeviceKey(context: Context) {
    private val app = context.applicationContext
    private val main = Handler(Looper.getMainLooper())

    fun handle(call: MethodCall, result: MethodChannel.Result) {
        val alias = call.argument<String>("alias")
        if (alias == null || !DeviceKeyRules.validAlias(alias)) {
            result.error("device_key.bad_name", "tên khoá sai khuôn", null)
            return
        }
        when (call.method) {
            "create" -> run(result) { create(alias) }
            "sign" -> {
                val data = call.argument<ByteArray>("data")
                if (data == null) {
                    result.error("device_key.bad_input", "thiếu dữ liệu ký", null)
                    return
                }
                run(result) { sign(alias, data) }
            }
            "publicKey" -> run(result) { keyStore().getCertificate(alias)?.publicKey?.encoded }
            "delete" -> run(result) {
                keyStore().deleteEntry(alias)
                null
            }
            else -> result.notImplemented()
        }
    }

    private fun run(result: MethodChannel.Result, work: () -> Any?) {
        worker.execute {
            try {
                val value = work()
                main.post { result.success(value) }
            } catch (e: DeviceKeyError) {
                main.post { result.error(e.code, e.message, null) }
            } catch (e: KeyPermanentlyInvalidatedException) {
                main.post { result.error("device_key.invalidated", "khoá vô hiệu (đổi màn khoá)", null) }
            } catch (e: InvalidKeyException) {
                // Máy đang khoá màn hình (`setUnlockedDeviceRequired`) KHÁC quá hạn xác thực: mở khoá máy là ký lại được, không
                // bắt người dùng xác thực thêm.
                val code = DeviceKeyRules.refusedCode(
                    deviceLocked = deviceLocked(),
                    notAuthenticated = e is UserNotAuthenticatedException,
                )
                main.post { result.error(code, e.javaClass.simpleName, null) }
            } catch (e: Exception) {
                // Chỉ tên lớp lỗi - không có dữ liệu người dùng.
                // Có máy ném SignatureException/ProviderException thay vì InvalidKeyException khi màn hình đang khoá.
                val code = DeviceKeyRules.refusedCode(deviceLocked = deviceLocked(), notAuthenticated = false)
                main.post { result.error(code, e.javaClass.simpleName, null) }
            }
        }
    }

    private fun deviceLocked(): Boolean =
        (app.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceLocked

    private fun keyStore(): KeyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

    private fun create(alias: String): Map<String, Any> {
        val keyguard = app.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        if (!keyguard.isDeviceSecure) throw DeviceKeyError("device_key.no_lock_screen", "máy chưa đặt màn khoá")
        // Kích hoạt lại luôn dùng khoá mới.
        keyStore().deleteEntry(alias)
        val usedStrongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            app.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE) &&
            tryStrongBox(alias)
        if (!usedStrongBox) generate(alias, strongBox = false)
        val ks = keyStore()
        val spki = ks.getCertificate(alias)?.publicKey?.encoded
            ?: throw DeviceKeyError("device_key.os", "không đọc được khoá công khai")
        return mapOf(
            "publicKeySpki" to spki,
            "hardware" to insideSecureHardware(ks.getKey(alias, null) as PrivateKey),
            "strongBox" to usedStrongBox,
            "deviceName" to DeviceKeyRules.deviceName(Build.MANUFACTURER, Build.MODEL),
        )
    }

    // Máy khai có StrongBox nhưng không sinh được khoá EC (vài đời máy ném StrongBoxUnavailableException, có máy ném
    // ProviderException/KeyStoreException) ⇒ xoá khoá dở rồi lùi TEE.
    @RequiresApi(Build.VERSION_CODES.P)
    private fun tryStrongBox(alias: String): Boolean = try {
        generate(alias, strongBox = true)
        true
    } catch (e: StrongBoxUnavailableException) {
        keyStore().deleteEntry(alias)
        false
    } catch (e: ProviderException) {
        keyStore().deleteEntry(alias)
        false
    } catch (e: KeyStoreException) {
        keyStore().deleteEntry(alias)
        false
    }

    private fun generate(alias: String, strongBox: Boolean) {
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setUserAuthenticationRequired(true)
            .apply {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    setUserAuthenticationParameters(
                        DeviceKeyRules.AUTH_SECONDS,
                        KeyProperties.AUTH_DEVICE_CREDENTIAL or KeyProperties.AUTH_BIOMETRIC_STRONG,
                    )
                } else {
                    @Suppress("DEPRECATION")
                    setUserAuthenticationValidityDurationSeconds(DeviceKeyRules.AUTH_SECONDS)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    setUnlockedDeviceRequired(true)
                    setIsStrongBoxBacked(strongBox)
                }
            }
            .build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE).apply {
            initialize(spec)
            generateKeyPair()
        }
    }

    private fun insideSecureHardware(key: PrivateKey): Boolean {
        val info = KeyFactory.getInstance(key.algorithm, KEYSTORE).getKeySpec(key, KeyInfo::class.java)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            info.securityLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT ||
                info.securityLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX
        } else {
            @Suppress("DEPRECATION")
            info.isInsideSecureHardware
        }
    }

    private fun sign(alias: String, data: ByteArray): ByteArray {
        val key = keyStore().getKey(alias, null) as? PrivateKey
            ?: throw DeviceKeyError("device_key.missing", "không có khoá thiết bị")
        return Signature.getInstance("SHA256withECDSA").run {
            initSign(key)
            update(data)
            sign()
        }
    }

    private class DeviceKeyError(val code: String, message: String) : Exception(message)

    companion object {
        const val CHANNEL = "com.tsumind.tmylink/device_key"
        private const val KEYSTORE = "AndroidKeyStore"

        // Một luồng nền dùng chung cho mọi instance (activity tạo lại không sinh thêm luồng); thao tác kho khoá tuần tự.
        private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    }
}
