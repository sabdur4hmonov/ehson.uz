# Mobil relizni imzolash

Android va iOS paket identifikatori `uz.ehson.mobile`. Versiya va build raqami `apps/mobile/pubspec.yaml` da. Relizdagi `API_URL` O‘zbekistonda joylashgan HTTPS xizmat manzili bo‘lishi kerak. Sinovdagi hisoblar, mock to‘lovlar va namuna ma’lumotlariga tayanadigan ekranlar do‘konga yuboriladigan yig‘ilmadan chiqariladi.

## Android

Upload kalitini operator boshqaradigan shifrlangan joyda yarating. Mavjud ilovada avvaldagi upload kalitidan foydalaning. Google Play App Signing foydalanuvchi oladigan paketni alohida ilova kaliti bilan imzolaydi. [Flutter Android reliz yo‘riqnomasi](https://docs.flutter.dev/deployment/android) · [Android imzolash qo‘llanmasi](https://developer.android.com/studio/publish/app-signing)

CI yoki mahalliy shell’ga `EHSON_ANDROID_KEYSTORE`, `EHSON_ANDROID_STORE_PASSWORD`, `EHSON_ANDROID_KEY_ALIAS` va `EHSON_ANDROID_KEY_PASSWORD` ni himoyalangan muhit sozlamalari orqali bering. Gradle shu to‘rtta qiymatdan reliz imzosini tayyorlaydi. Kalit fayli va parollar repo tashqarisida saqlanadi. `EHSON_RELEASE_API_URL` reliz endpointini tanlaydigan mahalliy shell o‘zgaruvchisi.

```sh
cd apps/mobile
flutter pub get --enforce-lockfile
flutter build appbundle --release --dart-define=API_URL="$EHSON_RELEASE_API_URL"
jarsigner -verify build/app/outputs/bundle/release/app-release.aab
bundletool validate --bundle=build/app/outputs/bundle/release/app-release.aab
bundletool dump config --bundle=build/app/outputs/bundle/release/app-release.aab
flutter build apk --release --dart-define=API_URL="$EHSON_RELEASE_API_URL"
apksigner verify --print-certs build/app/outputs/flutter-apk/app-release.apk
zipalign -c -P 16 -v 4 build/app/outputs/flutter-apk/app-release.apk
```

JAR imzosini tekshirgach sertifikat SHA-256 barmoq izini upload kalitining kutilgan qiymati bilan solishtiring. AAB konfiguratsiyasi `PAGE_ALIGNMENT_16K` bo‘lishi kerak. APK zip alignment hamda ichidagi ELF kutubxonalarning LOAD segmentlarini tekshiring. Android’ning 16 KB ARM64 qurilmasida moslik rejimisiz ilovani ochib ko‘ring. [Android 16 KB mosligi](https://developer.android.com/guide/practices/page-sizes)

## iOS

macOS’da Flutter va Xcode orqali `apps/mobile/ios/Runner.xcworkspace` ni oching. `Runner` targetida tegishli Apple Developer jamoasi, Bundle ID va release signing sozlamasini tasdiqlang. CI ishlatilsa, taqsimlash sertifikati va profilni vaqtinchalik Keychain orqali bering. Release build uchun kamera, mikrofon va joylashuv izohlari ishlatiladigan funksiyalar bilan mosligini tekshiring.

```sh
cd apps/mobile
flutter pub get --enforce-lockfile
flutter build ipa --release --dart-define=API_URL="$EHSON_RELEASE_API_URL"
codesign --verify --deep --strict build/ios/archive/Runner.xcarchive/Products/Applications/Runner.app
```

Arxivdagi jamoa identifikatori, Bundle ID, profil va entitlementlarni Xcode Organizer orqali tekshiring. iPhone va iPad uchun kerakli lokalizatsiyalarning haqiqiy ekran tasvirlari tegishli qurilma yoki simulyatorda olinadi. [Flutter iOS reliz yo‘riqnomasi](https://docs.flutter.dev/deployment/ios) · [App Store ekran o‘lchamlari](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
