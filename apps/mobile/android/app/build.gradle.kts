plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val uploadKeystore = providers.environmentVariable("EHSON_ANDROID_KEYSTORE").orNull
val uploadStorePassword = providers.environmentVariable("EHSON_ANDROID_STORE_PASSWORD").orNull
val uploadKeyAlias = providers.environmentVariable("EHSON_ANDROID_KEY_ALIAS").orNull
val uploadKeyPassword = providers.environmentVariable("EHSON_ANDROID_KEY_PASSWORD").orNull
val signingValues = listOf(uploadKeystore, uploadStorePassword, uploadKeyAlias, uploadKeyPassword)
val hasUploadKey = signingValues.any { it != null }
require(!hasUploadKey || signingValues.none { it.isNullOrBlank() }) {
    "Set all four EHSON_ANDROID signing variables. See docs/release-signing.md."
}

android {
    namespace = "uz.ehson.mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "uz.ehson.mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasUploadKey) {
            create("upload") {
                storeFile = uploadKeystore?.let { file(it) }
                storePassword = uploadStorePassword
                keyAlias = uploadKeyAlias
                keyPassword = uploadKeyPassword
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("upload")
            proguardFiles("proguard-rules.pro")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
    constraints {
        // These releases bring the matching 16 KB-aligned native dependency.
        implementation("com.google.mlkit:pose-detection:18.0.0-beta5")
        implementation("com.google.mlkit:pose-detection-accurate:18.0.0-beta5")
    }
}

flutter {
    source = "../.."
}
