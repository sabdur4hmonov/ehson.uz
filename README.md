# ehson.uz

> Tekshirilgan ehson + kundalik ibodat yordamchisi + yordam tarmog'i — bitta ilovada.

**Status:** mahalliy sinov uchun MVP asosi yozilgan. [Joriy holat va tekshiruvlar](docs/STATUS.md).

## Bir jumlada

Ehtiyojmandlarning arizalari tekshiriladi va tasdiqlangan e’lonlar shoshilinchligiga qarab ko‘rsatiladi. Ilovada namoz vaqtlari, zikr, zakot hisoblagich va masjid qidiruvi ham bor.

## Hujjatlar

| # | Hujjat | Nima haqida |
|---|--------|-------------|
| 1 | [docs/01-vizyon.md](docs/01-vizyon.md) | Muammo, g'oya, kimlar uchun, raqobatchilar |
| 2 | [docs/02-funksiyalar.md](docs/02-funksiyalar.md) | Barcha funksiyalar batafsil (ehson, tekshiruv, ustuvorlik, namoz, zikr, zakot, masjid, SOS, karta, qo'shimchalar) |
| 3 | [docs/03-huquqiy-va-hamkorlar.md](docs/03-huquqiy-va-hamkorlar.md) | Qonunlar, kim javobgar, kim bilan ishlash kerak |
| 4 | [docs/04-texnik-arxitektura.md](docs/04-texnik-arxitektura.md) | Texnologiyalar, tizim tuzilishi, ma'lumotlar bazasi |
| 5 | [docs/05-yol-xaritasi.md](docs/05-yol-xaritasi.md) | Bosqichlar, MVP, muddatlar |
| 6 | [docs/06-ochiq-savollar.md](docs/06-ochiq-savollar.md) | Hal qilinishi kerak bo'lgan qarorlar |

## Mahalliy ishga tushirish

Node.js 22.12+ yoki 24 LTS, Corepack yoki pnpm 10.17.1, Docker Desktop va Flutter 3.47 stable yoki yangi versiya kerak. Android uchun Android SDK va emulyator, iOS uchun macOS va Xcode kerak.

Toza nusxani tekshirishda repozitoriyni alohida katalogga klonlang. Masalan, uni amaldagi nusxa yoniga qo‘ying va buyruqlarni klon ildizidan bajaring.

1. Repo ildizida pnpm’ni yoqing va bog‘liqliklarni o‘rnating.

   ```powershell
   corepack enable pnpm
   pnpm install --frozen-lockfile
   ```

2. Mahalliy sozlamalarni nusxalang.

   ```powershell
   Copy-Item apps/api/.env.example apps/api/.env
   Copy-Item apps/web/.env.example apps/web/.env.local
   Copy-Item apps/admin/.env.example apps/admin/.env.local
   Copy-Item apps/bot/.env.example apps/bot/.env
   ```

   `apps/api/.env` ichiga `JWT_SECRET` va `MOCK_PAYMENT_SECRET` uchun har biri alohida 32 yoki undan ko‘p belgili tasodifiy qiymat qo‘ying. Har birini `node -p "require('node:crypto').randomBytes(32).toString('hex')"` bilan generatsiya qilish mumkin. Compose parollarini o‘zgartirsangiz, API’dagi mos qiymatlarni ham yangilang.

3. Mahalliy xizmatlarni ko‘taring, DB sxemasi va sinov ma’lumotlarini yuklang.

   ```powershell
   docker compose -f infra/docker-compose.yml up -d --wait db redis minio
   docker compose -f infra/docker-compose.yml run --rm --no-deps bucket-init
   pnpm --filter @ehson/shared build
   pnpm --filter api prisma migrate dev
   pnpm --filter api prisma db seed
   pnpm dev
   ```

   | Xizmat | Manzil |
   | --- | --- |
   | Ommaviy sayt | http://localhost:3000 |
   | Swagger | http://localhost:3001/docs |
   | Boshqaruv paneli | http://localhost:3002 |
   | S3 konsoli | http://localhost:9001 |
   | Redis | 127.0.0.1:6380 |

   Compose mahalliy S3 xizmati uchun MinIO protokoliga mos Silo tasviridan foydalanadi. `bucket-init` yopiq `ehson-private` va ochiq `ehson-public` bucketlarini yaratadi.

4. Admin panelida `+998000000005` yoki `+998000000007` sinov akkauntidan foydalaning. Komissiya akkauntlari `+998000000003` va `+998000000006`, diniy vakil `+998000000004`. Kod `pnpm dev` API terminalida chiqadi. Sinov to‘lovi sahifasidagi tasdiqlash tugmasi webhook orqali ehsonni qayd etadi.

5. Mobil ilovani alohida terminaldan oching.

   ```powershell
   cd apps/mobile
   flutter pub get --enforce-lockfile
   flutter run --dart-define=API_URL=http://10.0.2.2:3001 --dart-define=MOCK_MYID=true
   ```

   `10.0.2.2` Android emulyatori uchun. Emulyatordan hujjat yuklashda imzolangan `localhost:9000` manzili ishlashi uchun emulyator ishga tushganidan keyin `adb reverse tcp:9000 tcp:9000` ni bajaring. iOS simulyatorida API manzili `http://127.0.0.1:3001`. Mobil ariza uchun `+998000000001` sinov akkaunti bor.

   Jismoniy telefon uchun `HOST=0.0.0.0` va `PUBLIC_API_URL=http://<LAN-IP>:3001` ni API sozlamasida, o‘sha manzilni `--dart-define=API_URL=...` da belgilang. Hujjat yuklash uchun `S3_BIND_HOST=<LAN-IP>` bilan Compose’ni ishga tushiring va API’da `S3_ENDPOINT=http://<LAN-IP>:9000` ni qo‘ying. Agar mijozlar fayl xizmatiga boshqa manzildan ulansa, uni `S3_SIGNING_ENDPOINT` orqali belgilang. Mahalliy sinovdan tashqarida API va fayl xizmati HTTPS orqali ulanishi kerak.

   Reverse proxy ortida `TRUST_PROXY` ga faqat ishonchli proxy IP manzili yoki CIDR tarmog‘ini kiriting. Barqaror marshrutda proxy soni ham qabul qilinadi. `SMS_PROVIDER=mock` mahalliy OTP uchun, `eskiz` esa integratsiyagacha 503 qaytaradi. Ishlab chiqarish rejimida OTP so‘rash va OTP bilan kirish o‘chirilgan.

## Telegram

Mahalliy rejimda `TELEGRAM_BOT_TOKEN` bo‘sh bo‘lsa, bot Telegram’ga ulanmaydi. Mini App sahifalari `/tg` va `/tg/zakot` orqali ochiladi. Telegram orqali bog‘lash va ehson yuborish uchun bot sozlamalari kerak.

- API va bot env fayllarida bir xil `TELEGRAM_BOT_TOKEN` hamda 32 belgidan kam bo‘lmagan `TELEGRAM_INTERNAL_SECRET` ishlatiladi.
- Botdagi `TELEGRAM_WEB_URL` Telegram kira oladigan HTTPS manzil. Vebdagi `TELEGRAM_BOT_USERNAME` hisob bog‘lash havolasini yaratadi.
- `TELEGRAM_CHANNEL_ID` belgilansa, bot e’lonlar va yopilish xulosalarini kanalga yuboradi. Yuborish uchun botga kanalda yozish huquqi kerak.
- Namoz vaqtlari uchun bot mobil ilova bilan bir xil shahar ro‘yxati va ruxsatli taqvim fayllarini ishlatadi. Alohida muhitda ularning papkasini `PRAYER_DATA_DIR` orqali belgilang.

## Jamoaviy xatm

Vebda `/xatm`, mobilda bosh sahifadagi «Jamoaviy xatm», Telegram’da `/xatm` orqali ochiladi. Ochiq yoki taklifli davrada 30 juz band qilinadi. Tugallanmagan bandlar standartda 72 soatdan keyin bo‘shaydi. Davra tugallanganda ilovada ishtirokchilarga bildirishnoma chiqadi.

API sozlamasida `KHATM_PART_HOLD_HOURS` band muddatini belgilaydi. `KHATM_READING_URL` ga ruxsatli HTTPS manba qo‘shilguncha o‘qish manbasi «tekshiruvda» belgisi bilan ko‘rsatiladi.

## Yetim homiyligi va talaba kontrakti

Mobil ilovaning «Ehson» bo‘limidan ochiq homiylik profillari, oylik sinov obunalari, choraklik hisobotlar va fondga yuborilgan so‘rovlar ochiladi. `/docs` dagi `orphan-profiles` va `sponsorships` bo‘limlarida fond xodimlarining API amallari ko‘rsatilgan. Administrator xodimni fondga biriktiradi, fond a’zolari bolaga oid yopiq hujjat va hisobotlar bilan ishlaydi. Oylik to‘lov adapteri mahalliy sinov ma’lumotlaridan foydalanadi.

Talaba arizasi uchun mobil ilovada «Talaba kontrakti» tanlanadi va universitet kontrakti yuklanadi. Admin panelida shu toifadagi arizalarga universitet oluvchisi biriktiriladi.

Mahalliy muhitda MyID tasdiqlangan arizachi «Ovozli ariza» orqali bir daqiqagacha ovoz yozishi mumkin. Yozuv matnga aylantirish tugmasi bosilganda jo‘natiladi. Sinov adapteri namunaviy matn qaytaradi. Arizachi matnni tahrirlaydi va tasdiqlagach u ariza tavsifiga qo‘shiladi. Ovoz faylga yozilmaydi. Sinov adapteri ishlab chiqarish muhitida o‘chiq.

## Ko‘ngillilar

Mobil ilovada «Yana» bo‘limidan ko‘ngilli profili ochiladi. MyID tasdiqlangach hudud va ko‘nikmalar tanlanadi. Administrator profilni tasdiqlaydi va `/docs` dagi `volunteers` amallari orqali joyida tekshiruvni biriktiradi. Hisobot yuborilganda qurilma joylashuvi va server vaqti qayd etiladi. Administrator dalilni tasdiqlagach to‘rtinchi bosqich belgilanadi va xizmat daqiqalari hisobga olinadi.

Admin panelidagi «Hashar» bo‘limida tadbir yaratiladi. Uni boshqa administrator e’lon qiladi. Mobil ilovada ro‘yxat va xarita, bo‘sh joylar, qatnashish arizasi, GPS orqali kelish va yakunlash hamda shaxsiy PDF sertifikat mavjud.

## Ramazon

API sozlamasida tasdiqlangan birinchi ro‘za sanasini `RAMADAN_START_ON` (`YYYY-MM-DD`) va kunlar sonini `RAMADAN_DAYS` (`29` yoki `30`) bilan kiriting. Fitr ehsoni uchun `RAMADAN_FITR_AMOUNT_TIYIN` ga yilning tasdiqlangan miqdorini, `RAMADAN_FITR_CAMPAIGN_ID` ga mablag‘ yig‘ayotgan fond e’loni ID sini yozing.

Mobil «Namoz» bo‘limidagi Ramazon sahifasi saqlangan taqvim bilan oflayn ishlaydi. Saharlik va iftor hisobida tanlangan shahar namoz vaqtlari ishlatiladi. Ro‘za belgilari qurilmada saqlanadi. Fitr tugmasi to‘lov shaklini belgilangan miqdor bilan ochadi.

«Namoz» bo‘limidagi qazo hisobida har namoz uchun qoldiq va kundalik belgilash bor. Ketma-ketlik barcha besh namoz belgilangan kunlardan hisoblanadi. Qaydlar ilovaning mahalliy xotirasida saqlanadi.

Android bosh ekranidagi «Keyingi namoz» vidjeti tanlangan shahar va keyingi namoz vaqtini ko‘rsatadi. Ilova ochilganda yoki shahar tanlovi o‘zgarganda vidjet uchun keyingi sakkiz kunlik ma’lumot tayyorlanadi.

«Namoz intizomi» ixtiyoriy. Android va iOS’da eslatma bosilganda namoz ekrani ochiladi va «O‘qidim» belgisi qurilmada saqlanadi. Tanaffusni bir bosishda 24 soatga yoqish yoki muddatidan oldin tugatish mumkin.

Android sinov buildida foydalanuvchi tizimdan ruxsat bergach, fon uchun to‘liq ekran eslatmasi va tanlangan ilovalarda vaqtinchalik cheklov mavjud. Rakat sanog‘ida kamera Android’da alohida yoqiladi. iOS’da qo‘lda tasdiqlash va sanoq mavjud, Screen Time ulanishi uchun Family Controls huquqi kerak. [Google Play ruxsatlari](https://support.google.com/googleplay/android-developer/answer/16558241) · [Apple Family Controls](https://developer.apple.com/documentation/familycontrols)

## Oylik va jamoaviy ehson

Mobil «Ehson» bo‘limida oylik sinov sadaqasi sozlanadi yoki to‘xtatiladi. Har safar navbatdagi to‘lov paytida ustuvorligi eng yuqori bo‘lgan ochiq e’lon tanlanadi. Oila yoki jamoa guruhi bitta fond e’loniga bog‘lanadi. Ishtirokchilar taklif kodi bilan qo‘shiladi va guruh sahifasi tasdiqlangan jami hamda zakot miqdorini ko‘rsatadi.

Kompaniya guruhida qatnashchilar har ehson uchun ochiq e’lonni tanlaydi. Guruh egasi yilni tanlab shaxsiy PDF hisobotni oladi. Toshkent vaqti bo‘yicha fondga ajratilgan ehsonlar e’lon kesimida jamlanadi. Zakot alohida ko‘rsatiladi.

## Osilgan non

Administrator oziq-ovqat e’lonini tasdiqlangan novvoy hamkorning tashkilot hisobiga bog‘laydi. To‘lov oluvchi katalogida MyID tasdiqlangan vakil belgilanadi. «Osilgan non» bo‘limida e’lon yig‘im ochilishidan oldin tanlanadi va mahsulotning dona narxi kiritiladi. Ehsonchi mahsulot sonini tanlaydi va pul fond hisobiga tushadi. Yordam oluvchi e’lon yopilgach bir martalik QR oladi.

Novvoy vakili mobil «Osilgan non» sahifasida QR kodni o‘qiydi yoki qo‘lda kiritadi. Administrator tugagan oy bo‘yicha berilgan mahsulotlarni hisob-kitobga qo‘shadi. Novvoyga to‘lovni odatdagi ikki administrator tasdiqlaydi.

## Natura ehson

Mobil «Ehson» bo‘limida kiyim, oziq-ovqat, maishiy texnika, kitob va ro‘zg‘or buyumlari taklifi yoki so‘rovi yaratiladi. Fondga biriktirilgan administrator e’lonni ko‘rib chiqadi va mos taklif hamda so‘rovga faol ko‘ngillini biriktiradi. Biriktirish ikkala e’lon uchun zarur miqdorni band qiladi.

Mahsulot fond belgilagan punktlarda qabul qilinadi va topshiriladi. Taklif egasi olish kodi, so‘rov egasi topshirish kodini oladi. Ko‘ngilli har bir bosqichni tegishli kod bilan qayd qiladi.

## SOS sinovi

SOS odatda o‘chirilgan. Mahalliy sinov uchun API’da `SOS_ENABLED=true`, `SOS_PILOT_LAT`, `SOS_PILOT_LNG` va `SOS_PILOT_RADIUS_METERS` ni sozlang. Mobil ilovani `--dart-define=SOS_PILOT=true` bilan ishga tushiring. API, PostGIS, Redis va vazifalar navbati ishlayotganida MyID tasdiqlangan akkaunt «Yana» bo‘limidan SOS’ni ochishi mumkin.

So‘rov avval taklif kodi orqali tasdiqlangan 3–5 yaqin kishiga yuboriladi. Xavf turida ilova faqat shu yaqinlarga xabar beradi, telefondagi 102 va 112 tugmalari raqam terish oynasini ochadi. Tibbiy turida avval 103 tugmasini bosing. Ochiq ilovada bildirishnoma WebSocket orqali keladi. Qayta ulanganida kiruvchi xabarlar serverdan olinadi. Ilova yopiq paytda alohida push yoki SMS xabari yuborilmaydi. [103](https://gov.uz/oz/advice/63/document/1090) · [102](https://my.gov.uz/uz/contact) · [112](https://gov.uz/oz/digital/news/view/12837)

Administrator panelidagi «SOS sinovi» bo‘limi shikoyatlarni ko‘rib chiqish va ayollar so‘rovlari uchun tekshirilgan ko‘ngillilarni belgilashga xizmat qiladi.

## Qon donorligi

Admin panelida qon xizmati hujjatlari tekshirilgan shifoxona va uning MyID tasdiqlangan vakili biriktiriladi. Vakil mobil ilovada qon guruhi, donorlar soni va so‘rov muddatini belgilaydi. Donor kartasidagi qon guruhi va kiritilgan sana shu qurilmaning himoyalangan xotirasida turadi. Kerakli guruh bo‘yicha yaqin so‘rovlarni topish tugmasi bosilganda joylashuv bir marta tekshiriladi.

Ilova yaqin so‘rovlarga javob berish uchun kamida 60 kunlik tanaffusni qo‘llaydi. Shifoxona qon topshirishdan oldin tibbiy ko‘rik va amaldagi donorlik oralig‘ini tekshiradi. Donor beradigan kod orqali topshirilgan qon qayd qilinadi. [Qon donorligi nizomi](https://lex.uz/docs/-2320451)

## Meros hisoblagichi

Mobil «Ko‘proq» bo‘limidagi meros hisoblagichi «Tekshiruvda» belgisi bilan ochiladi. Sof qiymat so‘mda kiritiladi. Hisob turmush o‘rtog‘i, ota-ona, bevosita farzandlar va aka-uka yoki opa-singillarni qamraydi. Boshqa vorislar yoki nizoli holat belgilansa, ilova mutaxassis tekshiruvini so‘raydi. Hisob-kitob serverda saqlanmaydi. [O‘zbekiston musulmonlari idorasi](https://muslim.uz/uz/e/post/585-onaning-merosdagi-holatlari)

## Tekshiruv

```powershell
pnpm lint
pnpm test
pnpm build
cd apps/mobile
flutter analyze
flutter test
```

API e2e sinovini ishga tushirish uchun mavjud PostGIS xizmatida alohida `ehson_test` bazasini yarating. Repo ildizida `TEST_DATABASE_URL` ni shu bazaga sozlab `pnpm test` ni bajaring. Test migratsiyani o‘zi qo‘llaydi.

```powershell
docker compose -f infra/docker-compose.yml exec db createdb -U ehson ehson_test
$env:TEST_DATABASE_URL = 'postgresql://ehson:ehson-local@localhost:5432/ehson_test'
pnpm test
```

Ruxsatli namoz taqvimini qo‘shish va oflayn hisob bilan solishtirish tartibi [mobil taqvim yo‘riqnomasida](apps/mobile/assets/prayer_times/README.md).

## Server konfiguratsiyasi

API, veb, admin va bot konteynerlarini yig‘ish, O‘zbekistondagi serverni sozlash, TLS hamda zaxiradan tiklash bo‘yicha [server yo‘riqnomasi](docs/deploy.md).

Monitoring, ruxsatlar, audit va mahalliy yuklama sinovi [xavfsizlik yo‘riqnomasida](docs/security.md).

## Mobil reliz materiallari

[Do‘kon matnlari va Android ekranlari](docs/store/listing.md) hamda [Android va iOS imzolash yo‘riqnomasi](docs/release-signing.md).

Yurist tekshiruvi uchun [maxfiylik siyosati o‘zbekcha](docs/privacy.uz.md), [maxfiylik siyosati ruscha](docs/privacy.ru.md), [foydalanish shartlari o‘zbekcha](docs/terms.uz.md) va [foydalanish shartlari ruscha](docs/terms.ru.md).

## AI agentlar uchun

- [CODEX.md](CODEX.md) — Codex uchun yagona ish fayli: qoidalar, holat, ishlar ro'yxati
- [AGENTS.md](AGENTS.md) — Codex va boshqa agentlar uchun doimiy qoidalar
- [prompts/codex-01-asos.md](prompts/codex-01-asos.md) — loyiha asosini qurish uchun prompt

## Repo

https://github.com/sabdur4hmonov/ehson.uz
