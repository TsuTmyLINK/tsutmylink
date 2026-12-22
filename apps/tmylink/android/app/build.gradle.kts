import java.util.Base64

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "com.tsumind.tmylink"
    // flutter_local_notifications 23 + androidx.core 1.19 đòi biên dịch với API 37 (checkDebugAarMetadata). Chỉ đổi
    // compileSdk; targetSdk vẫn theo Flutter nên hành vi lúc chạy không đổi.
    compileSdk = 37
    ndkVersion = flutter.ndkVersion

    compileOptions {
        // flutter_local_notifications (nhắc việc) dùng java.time qua desugaring.
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.tsumind.tmylink"
        minSdk = 26 // Keystore + local_auth ổn định; đồng bộ hệ TsuMIND (tsuscan)
        targetSdk = flutter.targetSdkVersion
        // versionCode = số sau `+` của pubspec (`YY·10⁶ + M·10⁴ + DD·10² + NN`, ADR-0012 mục 2.2). KHÔNG dùng --split-per-abi
        // (Flutter cộng 1000 × ABI ⇒ bản arm64 và universal lệch mã) - release.yml dựng riêng từng tệp.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        // Chế độ Đơn vị (TT4) CHỈ ở bản dựng `--dart-define=TMY_UNIT=staging` (chờ phiếu XD-0088): App Link `kich-hoat` bật theo
        // cùng cờ để bản phát hành không nhận liên kết mà app chưa xử lý. Flutter truyền dart-define cho Gradle dạng base64.
        manifestPlaceholders["unitLinkEnabled"] = (dartDefines()["TMY_UNIT"] == "staging").toString()
    }

    // Kênh phát hành (ADR-0012 mục 2.1): `github` (APK, PackageInstaller, quyền REQUEST_INSTALL_PACKAGES chỉ ở src/github) và `play`
    // (AAB, In-App Updates). Cùng applicationId; khoá ký khác nhau ⇒ không cập nhật chéo.
    flavorDimensions += "kenh"
    productFlavors {
        // Vân tay SHA-256 chứng thư ký ghim lúc dựng cho tự kiểm bản chính thức (APP_INTEGRITY.md 2.3, P11). `play`: để trống tới
        // Phase `⏰ Play Console` (thêm vân tay khoá Play App Signing) ⇒ không kiểm, không khoá nhầm.
        create("github") {
            dimension = "kenh"
            val pin = rootProject.file("../../../data/android/apk-signing-cert.sha256").readText().trim()
            // Sai khuôn ⇒ dựng đỏ (không lặng lẽ thành "không kiểm").
            require(Regex("^[0-9a-f]{64}(,[0-9a-f]{64})*$").matches(pin)) { "data/android/apk-signing-cert.sha256 sai khuôn" }
            buildConfigField("String", "SIGNING_CERT_SHA256", "\"$pin\"")
        }
        create("play") {
            dimension = "kenh"
            buildConfigField("String", "SIGNING_CERT_SHA256", "\"\"")
        }
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        release {
            // Gradle (và mọi plugin/mã dựng bên thứ ba) KHÔNG bao giờ thấy khoá phát hành (ADR-0012 mục 2.6): bản dựng ký khoá debug,
            // job `ky-cap-nhat` của release.yml ký lại bằng apksigner/jarsigner trong Environment `release` rồi đối chiếu vân tay ghim.
            signingConfig = signingConfigs.getByName("debug")
            // Gia cố bản phát hành (APP_INTEGRITY.md 5.2, dự án OPEN ⇒ R8 thường, không full mode/làm rối).
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    testOptions { unitTests.isReturnDefaultValues = true }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
    // KN-0057: local_auth_android 2.3.x kéo biometric 1.1.0, trên API <= 28 dùng FingerprintManagerCompat - từ androidx.core 1.18
    // chỉ còn bản rỗng ⇒ "chưa cài sinh trắc" dù đã đăng ký vân tay. Giữ tới khi plugin tự kéo biometric >= 1.4.0.
    implementation("androidx.biometric:biometric:1.4.0")
    // In-App Updates CHỈ ở bản Play (ADR-0012 mục 2.4); bản GitHub không có mã đóng của Google.
    "playImplementation"("com.google.android.play:app-update:2.1.0")
    testImplementation("junit:junit:4.13.2")
}

// Đọc `--dart-define` (thuộc tính `dart-defines`: các cặp `KHOA=giatri` mã base64, ngăn bằng dấu phẩy).
fun dartDefines(): Map<String, String> =
    (project.findProperty("dart-defines") as String?).orEmpty()
        .split(",")
        .mapNotNull { runCatching { String(Base64.getDecoder().decode(it), Charsets.UTF_8) }.getOrNull() }
        .mapNotNull { it.split("=", limit = 2).takeIf { p -> p.size == 2 }?.let { p -> p[0] to p[1] } }
        .toMap()
