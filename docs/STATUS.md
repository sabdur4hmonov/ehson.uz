# ehson.uz holati

## Tayyorlangan qismlar

| Bosqich | Ish |
| --- | --- |
| M1 | pnpm va Turborepo, qat’iy TypeScript, lint va formatlash sozlamalari, PostGIS/Redis/MinIO Compose, API va veb uchun env namunalari, GitHub Actions |
| M2 | Tiyin formati, kampaniya holatlari, komissiya qoidasi, ustuvorlik, zakot hisobi va ehson cheklovlari |
| M3 | NestJS va Swagger, Prisma sxemasi va boshlang‘ich migratsiya, ariza va komissiya oqimi, sinov to‘lovi, fond va oluvchilar, to‘lov tasdiqlari, hisobotlar, PostGIS so‘rovi, BullMQ vazifalari va seed |
| M4 | Flutter’da Android/iOS, uch til, oflayn namoz vaqti, qibla, bildirishnomalar, tasbeh, ehson lentasi, sinov to‘lovi, zakot va masjid xaritasi |
| M5 | Next.js ommaviy sahifalari va uch tilli boshqaruv paneli. Komissiya navbati, hujjatlar, ovozlar, hisobotlar, to‘lovlar, kataloglar va audit |
| M6 | Arizachi hujjat yuklashi, manfaatlar to‘qnashuvini tekshirish, kech kelgan to‘lovlarni ikki administrator bilan hal qilish, namoz taqvimi va shahar qidiruvi. Tekshiruvlar quyida. |
| M7 | grammY bot va Mini App, Telegram imzosini tekshirish, raqam orqali mavjud hisobni bog‘lash, e’lon va yakun xulosasini yuborish navbati |
| M8 | Jamoaviy xatm API, veb va mobil ekranlari hamda botdagi `/xatm` buyrug‘i |
| M9 | Yetim homiyligi, vasiy roziligi va profil tekshiruvi, oylik sinov obunasi, fond orqali so‘rovlar va choraklik hisobot, universitet kontrakti va universitetga to‘lov qoidasi |
| M10 | MyID bilan ko‘ngilli profili, mobil hisobotlar, GPS va server vaqti, to‘rtinchi bosqichga administrator tasdig‘i, xizmat daqiqalari va reyting. Hashar ro‘yxati va xaritasi, moderatsiya hamda shaxsiy PDF sertifikat. |
| M11 | Ramazon, fitr miqdori sozlamasi, qazo va namoz ketma-ketligi, Android bosh ekrani vidjeti, oylik sinov sadaqasi hamda oila va jamoa ehsonlari. |
| M12 | Ixtiyoriy namoz intizomi, qo‘lda tasdiqlash, mahalliy tanaffus, Android sinov buildidagi to‘liq ekran va ilova cheklovi, qurilmadagi rakat sanog‘i. iOS Screen Time huquqi kutilmoqda. |
| M13 | Bayroq ortidagi SOS sinovi, PostGIS radiusi, MyID va ishonchli kontaktlar, WebSocket va kiruvchi xabarlar, yopiq joylashuv hamda rasmlar, shikoyat bo‘yicha admin moderatsiyasi. |
| M14 | Kompaniya kabineti, yillik PDF, «Osilgan non», ovozli ariza sinovi, qon donorligi, natura yetkazishlari va meros hisoblagichi. |
| M15 | API, veb, admin va bot konteynerlari, Caddy TLS, PostGIS/S3 zaxiralash, monitoring, bog‘liqliklar auditi va mahalliy yuklama. [Server yo‘riqnomasi](deploy.md) · [Xavfsizlik tekshiruvi](security.md) |

## Tekshiruv holati

- pnpm 10.17.1 va Flutter stable 3.47.5 orqali bog‘liqliklar o‘rnatildi. `pnpm-lock.yaml` va `apps/mobile/pubspec.lock` yaratildi.
- PostGIS migratsiyalari va seed mahalliy bazada bajarildi. Redis va S3 xizmati ishga tushdi. `bucket-init` ikkala bucketni va ularning ruxsatlarini sozladi.
- TypeScript lint va ishlab chiqarish buildi o‘tdi. Umumiy domenning 9 ta testi hamda alohida PostGIS bazasidagi API e2e sinovi o‘tdi.
- `pnpm dev` bilan Swagger, kampaniya lentasi, masjid qidiruvi, ommaviy bosh sahifa va admin kirishi tekshirildi. Sinov administratori OTP orqali panelni ochdi. Sinov arizachisi yopiq S3 bucketiga imzolangan URL orqali namuna hujjatini yukladi va arizani yubordi.
- `flutter analyze` xatosiz yakunlandi va Flutter’ning 24 ta testi o‘tdi. Namoz eslatmasini bosganda mahalliy tasdiq yozilishi, pauza chegaralari va rakat hisobining sinov holatlari tekshirildi.
- Android vidjeti resurslari AAPT2 bilan birlashtirildi va Kotlin kodlari Android SDK hamda Flutter embedding sinflari bilan kompilyatsiya qilindi. Vidjetni qurilmada ko‘rish sinovi ochiq.
- Android sinov manifesti va Accessibility resurslari AAPT2’dan o‘tdi. Kotlin’dagi cheklov xizmati va Flutter kanali kompilyatsiya qilindi. Kamera, fon eslatmasi va cheklovni qurilmada tekshirish ochiq.
- M9 migratsiyasi mahalliy va test PostGIS bazalarida qo‘llandi. E2E sinovlari yopiq hujjatlar auditi, parallel homiylik so‘rovlari, hisobotlarga kirish va universitet to‘loviga ikki administrator tasdig‘ini tekshirdi.
- M10 migratsiyalari mahalliy va test PostGIS bazalariga qo‘llandi. Hashar sinovida bitta bo‘sh joyga parallel so‘rovlar, GPS masofasi, xizmat vaqti va sertifikatga kirish tekshirildi. Kirillcha PDF namunasining renderi ko‘rib chiqildi.
- M11 e2e sinovida oylik ehsonning parallel ishga tushganda bir marta yozilishi, oy oxiridagi sana, reja bekor qilinishi, guruhga ruxsat hamda zakot jamining alohida saqlanishi tekshirildi.
- M13 migratsiyasi mahalliy va test PostGIS bazalariga qo‘llandi. API sinovida MyID, hudud tashqarisidagi so‘rov, bir martalik WebSocket chiptasi, xavf xabarining auditoriyasi, masofa va ayol ko‘ngilli filtri, aniq koordinata va rasmga kirish, doimiy blok hamda o‘chirish tekshirildi. Ikki Flutter sinovi standart builddagi o‘chiq holat va tibbiy so‘rovning 103 qadamini tekshirdi.
- Kompaniya migratsiyasi mahalliy va test PostGIS bazalariga qo‘llandi. Sinov yil chegarasini Toshkent vaqti bilan, tasdiqlangan mablag‘ va zakotni alohida, PDF ruxsatini esa guruh egasi orqali tekshirdi. Ikki sahifali kirillcha namuna renderi ko‘rib chiqildi.
- «Osilgan non» migratsiyasi mahalliy va test bazalariga qo‘llandi. API sinovida butun mahsulot narxi, QR zaxirasiga parallel so‘rov, bir martalik skan, hamkor vakilining ruxsati va oylik to‘lovga ikki administrator tasdig‘i tekshirildi. Flutter tahlili va 24 ta testi o‘tdi. Kamera bilan jonli QR o‘qish sinovi ochiq.
- QR skaneri qo‘shilgan Android x86_64 debug APK yig‘ildi va emulyatorga o‘rnatildi. Ovozli ariza API sinovida foydalanuvchi roli, MyID, audio hajmi hamda sinov adapterining ishlab chiqarishda o‘chiqligi tekshirildi.
- Qon donorligi migratsiyasi mahalliy va test PostGIS bazalarida o‘tdi. Integratsiya sinovi vakil ruxsati, masofa, qon guruhi, parallel javoblar, tibbiy ko‘rik tasdig‘i va 60 kun chegarasini tekshirdi.
- Natura migratsiyasi mahalliy va test bazalarida o‘tdi. Sinovda fond doirasidagi moderatsiya, parallel miqdor band qilish, kodlar va joylarga kirish, bekor qilish, ko‘ngillini almashtirish hamda topshirish tekshirildi.
- Meros uchun 15 ta domen sinovi va API sinovi o‘tdi. Avl, radd, yaqin qarindoshlar ulushi va tiyingacha yig‘indi tekshirildi. API’da 17 ta, Flutter’da 24 ta sinov o‘tdi.
- Ajratilgan `ehson-prod-check` loyihasida API, veb, admin va bot konteynerlari yig‘ildi. Migratsiya, S3 ruxsatlari va API tayyorligi o‘tdi. Caddy ichki CA sertifikati bilan veb, admin, API, Swagger va yopiq hamda ochiq fayllarga kirish tekshirildi. PostGIS nazorat yozuvi va ikkala S3 nazorat fayli yangi bazaga va yopiq bucketlarga tiklandi.
- Yakuniy konteynerlar qayta yig‘ildi. Veb va admin HTTP tayyorlik tekshiruvlari o‘tdi. Caddy orqali ochiq S3 namuna fayli va vaqtinchalik imzoli yopiq fayl 200, imzosiz yopiq fayl 403 qaytardi.
- Grafana to‘rtta panelni yukladi. Prometheus API’dan metrikalar oldi, Caddy tashqaridan `/metrics` so‘roviga 404 qaytardi. Mahalliy TLS Sentry qabul qiluvchisi faqat belgilangan texnik hodisani oldi.
- `pnpm audit --audit-level moderate` ogohlantirishsiz yakunlandi. Alohida PostGIS bazasida 100 ta lenta so‘rovi va 40 ta yangi hamda 40 ta takroriy sinov webhooki xatosiz o‘tdi. Mahalliy sinovdagi p95 mos ravishda 595 ms, 855 ms va 136 ms. Yig‘im jami faqat 40 ta yangi to‘lovga oshdi.
- 21 ta API testi o‘tdi. NestJS ro‘yxatidagi yopiq HTTP marshrutlar anonim so‘rovni, rol bilan cheklangan marshrutlar ruxsatsiz rolni rad etdi. Parallel webhook sinovi yig‘imga faqat uchta noyob to‘lovni qo‘shdi va to‘rtinchisini fond uchun ajratilmagan holatda qoldirdi. Flutter tahlili va 24 ta testi o‘tdi. `flutter pub outdated` tekshirgan 151 paketda amaldagi ogohlantirish topilmadi.
- Do‘kon uchun o‘zbekcha va ruscha matnlar hamda Android emulyatoridan sakkizta 1080 × 1920 RGB PNG tasvir tayyorlandi. Bosh sahifa, namoz, namuna ehson lentasi va zakot hisoblagichi ko‘rib chiqildi. [Do‘kon materiallari](store/listing.md)
- Android AAB vaqtinchalik sinov kaliti bilan imzolandi va `jarsigner` hamda `bundletool` tekshiruvlaridan o‘tdi. AAB `PAGE_ALIGNMENT_16K` holatida. ARM64 va x86_64 kutubxonalarining ELF segmentlari hamda universal APK’ning ZIP joylashuvi 16 KB talabiga mos. APK imzosi `apksigner` bilan tekshirildi.
- Yakuniy reliz APK 16 KB x86_64 emulyatorida sovuq startdan bosh sahifani moslik rejimi ogohlantirishisiz ochdi. R8 hisobotida WorkManager ishlatadigan `WorkDatabase_Impl` konstruktori saqlangani tekshirildi. [Android R8 qo‘llanmasi](https://developer.android.com/topic/performance/app-optimization/full-mode)
- M1–M8 asosiy o‘zgarishlari `d74d28a` commitida saqlandi va `origin/main` ga yuborildi.
- `e20d307` GitHub’dan alohida katalogga klonlandi. Muzlatilgan lockfile bilan o‘rnatish, yangi PostGIS bazasida migratsiyalar va seed, `pnpm dev`, veb, admin, Swagger, masjid so‘rovi va botning mahalliy rejimi tekshirildi. Mavjud mahalliy Docker xizmatlari qayta ishlatildi.
- Disk joyi bo‘shatilgach Android emulyatori yuklandi. Loyiha diskidagi Gradle keshi bilan `flutter build apk --debug` yakunlandi va APK emulyatorga o‘rnatildi. Kotlin incremental kompilyatsiyasi kesh boshqa diskda bo‘lgan muhit uchun o‘chirilgan. [Kotlin hujjatlari](https://kotlinlang.org/docs/gradle-compilation-and-caches.html)
- 16 KB x86_64 emulyatori debug builddagi mahalliy kutubxonalar uchun moslik rejimini talab qildi. Ilova shu rejimda ochildi. Relizdan oldin paketdagi kutubxonalar va 16 KB qurilmada ishga tushish alohida tekshiriladi. [Android 16 KB qo‘llanmasi](https://developer.android.com/guide/practices/page-sizes)
- Android emulyatorida bosh sahifa, namoz jadvali, mahalliy API’dagi ehson lentasi va zakot sahifasi ochildi.

## Tumanlar qamrovi

Tanlovda 166 ta aholi punkti, jumladan avvalgi 14 ta hudud markazi bor. Qo‘shilgan nuqtalar va nom variantlari [GeoNames Uzbekistan](https://download.geonames.org/export/dump/UZ.zip) va [muqobil nomlar to‘plami](https://download.geonames.org/export/dump/alternatenames/UZ.zip) asosida tanlandi. GeoNames ma’lumotlari [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) litsenziyasida. Ayrim nomlar uch til uchun imloga moslandi. Tuman bo‘yicha taqqoslashda [Statistika qo‘mitasining tumanlar ro‘yxati](https://siat.stat.uz/data/307/), [davlat xizmatlari markazlari](https://gov.uz/oz/adliya/sections/view/2828) va [Paxtachi tumani ma’lumotnomasi](https://api-portal.gov.uz/uploads/194/2026/01/20/1ceccfe9-e283-e5a6-a4a4-4b8541ad85b1_media_.pdf) ishlatildi.

Markazi yoki aniq joyi tasdiqlanishi kerak bo‘lgan tumanlar orasida quyidagilar bor.

| Hudud | Ochiq qolgan tumanlar |
| --- | --- |
| Qoraqalpog‘iston | Bo‘zatov |
| Andijon | Bo‘ston, Jalaquduq |
| Buxoro | Peshku |
| Jizzax | Yangiobod |
| Qashqadaryo | Ko‘kdala |
| Sirdaryo | Guliston tumani, Mirzaobod, Oqoltin, Sardoba |
| Surxondaryo | Oltinsoy |
| Toshkent shahri | Shahar ichidagi tumanlar uchun alohida nuqtalar |

## Sinov adapterlari va TODO

- SMS, MyID, to‘lov va metall narxlari uchun mahalliy sinov adapterlari bor. Click, Payme, Uzum va Markaziy bank adapterlari integratsiyani kutmoqda. Ishlab chiqarish rejimida sinov adapterlari o‘chiriladi.
- Ijtimoiy reyestr tekshiruvi komissiya orqali qayd etiladi. Tashqi reyestr, OCR va dublikat tekshiruvi integratsiyalari kutilmoqda.
- Namoz hisobini rasmiy taqvimga moslashtirish, nisob standartini tasdiqlash, zikr materiallari ekspertizasi va rasmiy masjidlar ma’lumotlarini olish kutilmoqda. Oflayn namoz hisobiga [Adhan](https://pub.dev/packages/adhan) ishlatiladi.
- Xaritada hozir OSM qatlamlari ishlatiladi. Yandex MapKit adapteri kutilmoqda. Android va iOS qurilmalarida bildirishnoma, joylashuv va kompas sinovi ochiq.
- Ishlab chiqarishdan oldin O‘zbekistondagi DB va saqlash xizmati, TLS, zaxiralash va yopilish hisobotlari monitoringi kerak. Ommaga chiqadigan hisobot matni va fayllarini administrator e’lon qilishdan oldin tahrirlaydi va tekshiradi.

## Decisions

- Ariza va e’lon bitta `Campaign` yozuvi. Tekshirilgan e’lon va yig‘imga ochiq lenta alohida API so‘rovlaridan olinadi.
- Reyestr bosqichi `SKIPPED` bilan hujjatlar tekshiruviga o‘tadi. Tasdiqda har komissiya a’zosi bitta ovozga ega.
- Yopilish xulosasida tizimga kirgan ehsonchilar ID bo‘yicha sanaladi. Mehmon ehsonida har bir tasdiqlangan to‘lov bitta ehsonchi sifatida sanaladi.
- Metall og‘irligi milligrammgacha kiritiladi. Hisob kasr tiyinlarini pastga yaxlitlaydi. Mobil oflayn hisob 24 soatlik saqlangan narxlardan foydalanadi. Sinov buildi namunaviy narxlarni belgilab ko‘rsatadi.
- Mobil eslatmalar keyingi o‘n kunga rejalashtiriladi va ilova qayta ochilganda yangilanadi. Android belgilangan vaqtga yaqin yetkazishi mumkin. [Bildirishnoma paketi hujjatlari](https://pub.dev/documentation/flutter_local_notifications/latest/flutter_local_notifications/AndroidScheduleMode.html)
- Mahalliy Compose eski MinIO tasviri tarqatilishi to‘xtaganidan keyin S3 bilan mos Silo tasviriga o‘tdi. Redis host porti standartda `6380`; `REDIS_PORT` bilan o‘zgartiriladi. [Silo hujjatlari](https://github.com/pgsty/silo#quick-start)
- Kech tasdiqlangan to‘lov mablag‘i tushgan fond doirasida ajratiladi. Qaytarish hozir sinov to‘lovlarida mavjud. Birinchi administrator taklifni o‘zgartira oladi va ikkinchisi aynan shu taklifni tasdiqlaydi.
- Ruxsatli namoz taqvimi kelgach, shahar bo‘yicha burchak va daqiqa farqlari sozlanadi. Sinov jadvali faqat test papkasida. Quyosh chiqishi jadvalda bor, namoz eslatmalari ro‘yxatida besh namoz qoladi.
- Telegram kanalida yuborish natijasi noaniq bo‘lsa, holat `UNKNOWN` bo‘lib qoladi. Qayta yuborish tasdiqlangan tezlik cheklovida amalga oshadi. Hisob bog‘lash uchun bot faqat shaxsiy chatdagi o‘ziga tegishli kontaktni qabul qiladi.
- Xatmda ishtirokchilarning identifikatorlari ommaviy javobga kiritilmaydi. Tugallanish xabari faqat tegishli ishtirokchilarning veb yoki mobil xatm ekranida ko‘rinadi.
- Homiylik yozishmalari va hisobotlari tasdiqlangan mavzu va toifalardan tuziladi. Fond a’zoligini administrator boshqaradi. Oylik sinov obunasi fond hisob raqamini saqlaydi va to‘lov provayderining sinov adapteridan foydalanadi.
- Ko‘ngilli yuborgan aniq koordinata faqat belgilangan rollarga ko‘rinadi va ko‘rish auditga yoziladi. Xizmat daqiqalari va ixtiyoriy 1–5 baho mustaqil administrator tasdig‘idan keyin hisoblanadi.
- Hashar e’lonini tashkilotchidan boshqa administrator tasdiqlaydi. GPS kelish va yakunlashda tadbir joyidan 250 metr ichida bo‘lish tekshiriladi. Ishtirokchining koordinatasi bazaga yozilmaydi. Sertifikat faqat xizmat soati hisoblangan ishtirokchiga ochiladi.
- Ramazon boshlanishi va 29 yoki 30 kunlik davomiylik tasdiqlangan yillik taqvimdan sozlanadi. Ilova ulanish uzilganda oxirgi taqvimni ishlatadi. Taroveh eslatmasi xufton vaqtiga bog‘langan. Fitr miqdori va fond e’loni yillik sozlama orqali belgilanadi.
- Android vidjeti keyingi sakkiz kunning jadvalini qurilmada saqlaydi. Yangilash tizimning odatiy vidjet davri va yaqin namoz vaqtiga sozlangan noaniq alarm orqali amalga oshadi. [Android vidjetlari](https://developer.android.com/develop/ui/views/appwidgets/advanced)
- Oylik reja birinchi marta keyingi oyda ishga tushadi. Qisqa oyda oxirgi sana ishlatiladi va o‘tib ketgan oylar qayta hisoblanmaydi. Oylik to‘lov simulyatsiyasi ishlab chiqarish muhitida o‘chiq. Guruhda faqat ishtirokchilar jami mablag‘ni ko‘radi, taklif kodini guruh egasi oladi.
- Google Play’da Android 14+ to‘liq ekran ruxsati uchun ilovaning asosiy vazifasi va deklaratsiya tekshiriladi. Accessibility ishlatilsa, do‘kon deklaratsiyasi va ilovadagi aniq rozilik talab qilinadi. Ushbu ruxsatlar Android sinov manifestida. Release buildida oddiy bildirishnoma foydalanuvchi bosganda namoz ekranini ochadi. [Google Play ruxsatlari](https://support.google.com/googleplay/android-developer/answer/16558241) [AccessibilityService](https://support.google.com/googleplay/android-developer/answer/10964491)
- Android cheklovi faqat foydalanuvchi tanlagan ilovalar uchun. Accessibility sahifa mazmunini olish huquqiga ega emas. Namoz oynasi 45 daqiqadan so‘ng yopiladi. «Hozir o‘tkazib yuborish» har doim mavjud va tizim sozlamalari cheklovga kirmaydi. Tanaffusda sabab qayd qilinmaydi.
- Rakat sanog‘i Android’da foydalanuvchi kamerani yoqqach ML Kit orqali qurilmada ishlaydi. Kadrlar saqlanmaydi va tarmoq orqali yuborilmaydi. 0.11.0 versiyasi iOS’ning loyihadagi 15.0 chegarasini saqlash uchun tanlandi. Jismoniy Android qurilmasida aniqlik va bildirishnoma sinovi ochiq. [ML Kit](https://developers.google.com/ml-kit/vision/pose-detection) [Flutter plaginining 0.11.0 versiyasi](https://pub.dev/packages/google_mlkit_pose_detection/versions/0.11.0)
- iOS’da eslatma va qo‘lda tasdiqlash ishlatiladi. Screen Time uchun Family Controls entitlementi, ruxsat oqimi va Managed Settings adapteri keyingi integratsiya. [Apple Family Controls](https://developer.apple.com/documentation/familycontrols)
- SOS API va mobil buildda odatda o‘chiq. So‘rov ikki soat ochiq turadi, ko‘ngilli joylashuvi bir soat ishlatiladi. Vazifalar navbati koordinatalarni tozalaydi va yopiq rasmlarni o‘chirishni qayta urinadi. Tibbiy yordam tugmasi telefon ilovasini ochadi. Qo‘ng‘iroq tugaganini tizim tasdiqlay olmaydi. Shoshilinch xizmat raqamlari va mobil sinov sozlamalari README’da keltirilgan.
- Kompaniya hisobotida yil mablag‘ e’longa ajratilgan sana bo‘yicha belgilanadi. Guruh egasi PDF oladi. Ishtirokchilar guruhda umumiy miqdorni ko‘radi. Avvalgi oila va jamoa guruhlari bitta e’longa bog‘langan.
- «Osilgan non» e’loni yig‘im ochilishidan oldin bog‘lanadi. QR e’lon yopilgach chiqadi va bir soat amal qiladi. Har foydalanuvchiga e’lon bo‘yicha bitta mahsulot. Tugagan oyda berilgan mahsulotlargina yangidan tasdiqlanadigan novvoy to‘loviga kiritiladi.
- Ovozli ariza bir daqiqagacha PCM yozuvini xotirada ushlab turadi. Arizaga foydalanuvchi tahrirlab tasdiqlagan matn o‘tadi. O‘zbekcha ovozni matnga aylantiruvchi haqiqiy adapter integratsiyasi kutilmoqda.
- Qon donor kartasi qurilmaga bog‘langan shifrlangan xotirada. Qidiruv koordinatasi bazaga yozilmaydi. 60 kun ilovaning so‘rov filtri. Tibbiy moslik va amaldagi donorlik oralig‘ini shifoxona tekshiradi. [Qon donorligi nizomi](https://lex.uz/docs/-2320451)
- Natura e’lonida shaxsiy manzil berilmaydi. Fond belgilagan ikki punkt va kodlar faqat yetkazish ishtirokchilariga ko‘rinadi. Dori yo‘nalishi uchun dorixona hamkorligi alohida kelishiladi.
- Meros hisoblagichi turmush o‘rtog‘i, ota-ona, bevosita farzandlar va aka-uka hamda opa-singillar doirasida ishlaydi. Qamrovdan tashqaridagi holatlar mutaxassisga yuboriladi. Hisob va ulushlar `PENDING_EXPERTISE` holatida. [O‘zbekiston musulmonlari idorasi](https://muslim.uz/uz/e/post/585-onaning-merosdagi-holatlari) · [Singapur Islom kengashi fatvolari](https://isomer-user-content.by.gov.sg/48/81706449-d7b6-4be1-8d66-b43d631ff81c/Fatwas%20of%20Singapore%20-%20Inheritance%20and%20Estate%20Planning%20%28Volume%202%29.pdf)
- To‘lov webhooki avval ehson, keyin yig‘im yozuvini bloklaydi. Bir yig‘imga tasdiqlar navbat bilan qo‘llanadi. Jami, holat va takroriy tasdiqlar bitta tranzaksiyada tekshiriladi.
- Huquqiy matnlar o‘zbekcha va ruscha loyiha sifatida, «yurist tekshiruvi kerak» belgisi bilan saqlanadi. Operator rekvizitlari, murojaat kanali va toifalar bo‘yicha saqlash muddatlari tasdiqlanishi kutilmoqda. iPhone va iPad tasvirlari uchun macOS/Xcode kerak. Android va iOS imzolash bosqichlari [reliz yo‘riqnomasida](release-signing.md).
- Android’da 16 KB mosligi uchun ML Kit Pose Detection va Pose Detection Accurate `18.0.0-beta5` tanlandi. Reliz AAB’da unga mos `mediapipe-internal 17.0.0-beta10` mavjudligi tekshirildi. [ML Kit Android qo‘llanmasi](https://developers.google.com/ml-kit/vision/pose-detection/android)
