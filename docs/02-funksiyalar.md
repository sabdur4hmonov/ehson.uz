# 2. Funksiyalar

Belgilar: 🟢 MVP (birinchi versiya) · 🟡 2-bosqich · 🔵 keyinroq

---

## A. EHSON TIZIMI (yadro)

### A1. Ariza berish (ehson oluvchi) 🟡

Ehtiyojmand odam (yoki uning yaqin qarindoshi) ilovada ariza to'ldiradi:

- **Shaxsni tasdiqlash:** MyID / OneID orqali (yuz + pasport). Soxta akkaunt ochib bo'lmaydi.
- **Muammo turi:** tibbiy (operatsiya, dori, davolanish) · uy-joy (yong'in, falokat) · oziq-ovqat/kundalik · ta'lim · qarz (alohida qoida) · boshqa
- **Kerakli summa** va **muddat** ("30 kun ichida operatsiya bo'lmasa…")
- **Hujjatlar:** tibbiy xulosa, klinikaning narx hisob-fakturasi, mahalla ma'lumotnomasi, oila tarkibi
- **Mobil ariza:** MyID tasdig‘idan keyin qoralama yaratiladi, PDF, JPG, PNG yoki HEIC hujjatlari (har biri 15 MB gacha) yopiq saqlash xizmatiga yuklanadi va ariza tekshiruvga yuboriladi.
- **Talaba kontrakti:** uchinchi bosqichda universitet kontrakti tasdiqlanadi. To‘lov oluvchisi universitet bo‘lishi shart va o‘tkazma ikki mustaqil administrator tomonidan tasdiqlanadi.
- **Kim to'laydi:** pul iloji boricha **to'g'ridan-to'g'ri klinikaga / do'konga / xizmat ko'rsatuvchiga** o'tkaziladi, odamning kartasiga emas. Bu firibgarlikni keskin kamaytiradi.

> ⚠️ Qonun bo'yicha jismoniy shaxs faqat o'zi yoki yaqin qarindoshlari uchun pul yig'a oladi. Shuning uchun platformada pul tashkilot hisobiga tushadi (batafsil: 03-huquqiy-va-hamkorlar.md).

### A2. Tekshiruv jarayoni ("rostan ham zormi?") 🟡

5 bosqichli tekshiruv. Har bir e'londa qaysi bosqichlardan o'tgani ko'rinib turadi (✓✓✓✓✓).

| # | Bosqich | Kim / nima qiladi |
|---|---------|-------------------|
| 1 | **Avtomatik tekshiruv** | MyID shaxs tasdig'i; hujjatlarni OCR bilan o'qish; boshqa platformalarda shu odam/shu hujjat bilan e'lon bormi (dublikat qidirish); rasmlar internetdan olinmaganmi (teskari rasm qidiruv) |
| 2 | **Davlat reyestri** | Oila "Ijtimoiy reyestr"da bormi (Ijtimoiy himoya milliy agentligi bilan hamkorlik kerak). Reyestrda bo'lish majburiy emas — operatsiya kerak bo'lgan o'rta hol oila ham bo'lishi mumkin — lekin bor bo'lsa ball oshadi |
| 3 | **Hujjat tasdig'i** | Klinikaga qo'ng'iroq / klinika kabinetidan tasdiq: "Ha, bu bemor bizda, operatsiya narxi shuncha" |
| 4 | **Joyida tekshiruv** | Tasdiqlangan ko'ngilli, mahalla imomi yoki mahalla yettiligi vakili uyga borib ko'radi, rasm/video + qisqa hisobot (GPS va vaqt belgisi bilan) |
| 5 | **Komissiya qarori** | Kamida 3 kishilik komissiya (shu jumladan 1 diniy vakil) tasdiqlaydi yoki rad etadi. Rad etilsa sababi yoziladi |

**Natija:** e'lon chiqadi + "Tekshiruv darajasi" belgisi.

Oluvchi o‘z arizasini tekshira olmaydi, ovoz bera olmaydi, to‘lovni ma’qullay olmaydi va to‘lov oluvchisining vakili bo‘la olmaydi.

**Keyingi nazorat:**
- Pul yig'ilgandan keyin cheklar, klinika hujjati, natija (masalan "operatsiya bo'ldi") yuklanadi
- Har bir ehson qiluvchiga xabar: "Siz yordam bergan Aziza opa operatsiyadan muvaffaqiyatli chiqdi"
- Yolg'on aniqlansa: akkaunt bloklanadi, pul qaytariladi yoki boshqa e'longa (ehson qiluvchi roziligi bilan) o'tkaziladi, kerak bo'lsa huquq-tartibot organlariga xabar beriladi

### A3. Ustuvorlik algoritmi (kim ko'proq ko'rsatiladi) 🟡

Har bir e'lonning **ustuvorlik bali (0–100)** hisoblanadi va lenta shu bo'yicha tartiblanadi.

| Omil | Og'irligi | Izoh |
|------|-----------|------|
| **Shoshilinchlik** | 35% | Muddat qancha qolgani. 3 kun qolsa — maksimal, 90 kun — past |
| **Hayotga xavf** | 25% | Hayot uchun xavf > sog'liq > turmush sharoiti > boshqa |
| **Yetishmayotgan summa** | 15% | Ko'p qolgan va kam qolgan (masalan 90% yig'ilgan — "oxirgi turtki") e'lonlar oshiriladi |
| **Tekshiruv darajasi** | 15% | 5 bosqichdan o'tgan e'lon ko'proq ko'rsatiladi |
| **Adolat bonusi** | 10% | Ko'p kun ko'rsatilgan, lekin kam ehson olgan e'lonlar ko'tariladi — "chiroyli video"si bor e'lonlar hammasini olib ketmasligi uchun |

Misol formula:

```
bal = 35 × shoshilinchlik + 25 × xavf + 15 × summa_omili + 15 × tekshiruv + 10 × adolat
shoshilinchlik = 1 - min(qolgan_kun, 90) / 90
```

Qo'shimcha qoidalar:
- Bosh sahifada **"Shoshilinch"** bloki: muddati ≤ 7 kun qolgan e'lonlar
- **Hududiy**: "Sizning tumaningizda" bloki
- **Push-xabar**: juda shoshilinch e'lonlar uchun (kuniga ko'pi bilan 1 ta, odamni bezdirmaslik uchun)
- Muddat o'tib, summa yig'ilmasa — nima bo'lishi oldindan yoziladi (keyingi davolanishga, boshqa shoshilinch e'longa yoki qaytarish)

### A4. Ehson qilish 🟡

- **To'lov:** Click, Payme, Uzum, bank kartalari (Humo, Uzcard, Visa — chet eldagilar uchun)
- **Ehson turi tanlanadi:** sadaqa · zakot · fitr · fidya · vaqf. **Zakot alohida hisobda saqlanadi** va faqat zakot oluvchi toifalarga (shariatdagi 8 toifa) beriladi — buni Musulmonlar idorasi bilan kelishish kerak
- **Anonim ehson** — standart holat (riyo bo'lmasligi uchun). Ommaviy "kim ko'p berdi" reytingi **yo'q**
- **Kech tasdiqlangan ehson:** yig‘im yopilgan bo‘lsa, to‘lov taqsimlanmagan holda qayd qilinadi. Ikki mustaqil administrator uni qaytaradi yoki shu fondning faol e’loniga ajratadi. Zakot bo‘yicha cheklov saqlanadi.
- **Doimiy ehson:** har oy avtomatik X so'm "eng shoshilinch e'longa"
- **Jamoaviy ehson:** oila, ish jamoasi yoki do'stlar guruhi birga yig'adi
- Oylik sadaqa mahalliy sinov rejimida bir oyda bir marta eng ustuvor ochiq e’longa hisoblanadi. Taklif bilan kiriladigan oila va jamoa guruhlari tasdiqlangan ehsonlarni jamlaydi va zakotni alohida ko‘rsatadi.
- **Ehson tarixi** va yillik hisobot (zakot qanchaga berildi)

### A5. Shaffoflik paneli 🟡

- Har bir e'lon: qancha yig'ildi, qancha sarflandi, cheklar
- Platforma umumiy statistikasi: jami yig'ilgan, yordam olganlar soni, ma'muriy xarajat foizi (qonun bo'yicha 30% dan oshmasligi kerak)
- Yopilgandan keyin 1 kun ichida jami summa e'lon qilinadi (qonun talabi)
- Yopilish xulosasida maqsad summasidan ortiq yig‘ilgan qism ham ko‘rsatiladi.
- Telegram kanaliga e’lon ochilishi va yopilish xulosasi navbat orqali yuboriladi. Mini App’da e’lonlar, ehson va zakot hisoblagichi ochiladi. Ehson qilish uchun foydalanuvchi botda o‘z raqamini ulashadi va mavjud hisobini bog‘laydi.

**Kompaniya kabineti.** Taklif bilan kirgan jamoa a’zolari istalgan ochiq fond e’loniga guruh nomidan ehson qiladi. Egasi ajratilgan ehsonlar va zakot jamini tanlangan yil bo‘yicha PDFda olishi mumkin. Hisobotda ehsonchi shaxsi chiqarilmaydi.

**Osilgan non.** Ehsonlar fond orqali butun mahsulot soniga ajratiladi. E’lon yopilgach, foydalanuvchi bir soat amal qiladigan bir martalik QR oladi. QR kodni biriktirilgan novvoy vakili qabul qiladi. Oylik hisob-kitobda berilgan mahsulotlar sanaladi va hamkorning tashkilot hisobiga to‘lov ikki administrator tasdig‘idan o‘tadi.

### A6. Natura ehson 🔵

Pul emas, narsa: kiyim, oziq-ovqat, dori, maishiy texnika, kitob. Ko'ngillilar yetkazib beradi.

Taklif va so‘rovlar fond tekshiruvidan keyin ochiladi. Fond mos miqdorni band qiladi va faqat tasdiqlangan ko‘ngilliga topshiriq beradi. Fond punktlarida olish va topshirish alohida kodlar bilan tasdiqlanadi. Dori vositalari yo‘nalishi uchun dorixona hamkorligi va huquqiy tartib alohida kelishiladi. [Dori vositalarini realizatsiya qilish tartibi](https://lex.uz/uz/acts/-3155768)

### A7. Vaqf (sadaqai joriya) 🔵

Doimiy loyihalar: masjid ta'miri, quduq, maktab, kutubxona. "Vaqf" fondi bilan birga.

### A8. Yetim bolaga homiylik 🟡

Fond bolaga oid profilni besh bosqichda tekshiradi. Vasiy roziligi yopiq saqlash xizmatida saqlanadi. Ochiq sahifada bolaning ismi, yosh oralig‘i, hududi va ehtiyoj toifalari ko‘rinadi. Yopiq profil va hujjat ko‘rilganda audit yozuvi yaratiladi.

Homiy oylik obunani boshqaradi va fondning choraklik xarajat hisobotini ko‘radi. So‘rovlar va javoblar fond orqali belgilangan mavzularda yuboriladi. Oylik obuna ishlab chiqish muhitida sinov adapteri bilan tekshiriladi.

---

## B. IBODAT YORDAMCHISI (odamni har kuni olib keladi)

### B1. Namoz vaqtlari 🟢

- O'zbekistonning barcha shahar/tumanlari, GPS bo'yicha avtomatik
- Manba: **O'zbekiston musulmonlari idorasi taqvimi** (rasmiy ruxsat olish kerak) + zaxira sifatida hanafiy hisob usuli bilan oflayn hisoblash
- Shahar va hudud bo‘yicha qidiruv mavjud. Taqvimda quyosh chiqishi ham ko‘rsatiladi. Ruxsat bilan qo‘shilgan ma’lumotlar mavjud sana uchun oflayn hisobdan ustun turadi.
- Azon ovozi bilan eslatma, har namoz uchun alohida sozlash
- Qibla kompasi
- Ramazon taqvimi: saharlik / iftorlik
- **Ramazon rejimi:** tanlangan shaharning bomdod va shom vaqtiga qarab saharlik va iftor sanaladi. Ro‘za belgilari telefonning o‘zida saqlanadi. Taroveh va oxirgi o‘n tun eslatmalari ixtiyoriy. Yil uchun tasdiqlangan fitr miqdori to‘lov shakliga kiritiladi.
- Hijriy kalendar, muhim kunlar
- Vidjet (bosh ekranda keyingi namozgacha vaqt)

### B2. Zikr va tasbeh 🟢

- Elektron tasbeh (tebranish bilan, 33/99/100)
- Tong va kechki zikrlar, namozdan keyingi zikrlar
- **Zikr eslatuvchi:** kun davomida yumshoq eslatmalar ("Subhanalloh — 33 marta"), soatini o'zi tanlaydi
- Zikr statistikasi (shaxsiy, hech kimga ko'rinmaydi)
- Duolar to'plami (O'zbek tilida tarjima va o'qilishi bilan)

> Barcha diniy matnlar Musulmonlar idorasi yoki Din ishlari qo'mitasi ekspertizasidan o'tishi kerak.

### B3. Zakot hisoblagich 🟢

- Kiritiladi: naqd pul, kartadagi pul, oltin/kumush (gramm), savdo moli, qarzlar (sizga berilishi kerak / siz berishingiz kerak)
- **Nisob** avtomatik: oltin narxi Markaziy bankdan har kuni olinadi
- Natija: "Sizga X so'm zakot farz" → **[Zakotni berish]** tugmasi → zakot e'lonlariga yoki Vaqf zakot hisobiga
- Fitr sadaqasi va fidya miqdori (har yili idora e'lon qiladi)
- Qaysi mazhab qoidasi ishlatilgani ko'rsatiladi (hanafiy)

### B4. Namoz intizomi rejimi ("majbur qiladigan" funksiya) 🟡

G'oya: odam o'zi xohlasa, namoz vaqtida telefoni uni namozga "majbur" qiladi.

**Muhim tamoyil:** bu **ixtiyoriy**, foydalanuvchining o'zi yoqadi va o'zi o'chira oladi. "Dinda majburlash yo'q" (Baqara, 256) — ilova odamni emas, odam o'zini intizomga soladi. Hech qanday ma'lumot (rasm, statistika) boshqalarga ko'rsatilmaydi.

Usullar (foydalanuvchi bittasini tanlaydi):

| Usul | Qanday ishlaydi | Afzalligi / kamchiligi |
|------|-----------------|------------------------|
| **1. Ilovalarni bloklash** | Namoz vaqti kirgach, Instagram, TikTok, Telegram, o'yinlar bloklanadi, toki "o'qidim" demaguncha | Eng samarali. Android'da oson; iOS'da Screen Time API (Apple'dan maxsus ruxsat kerak) |
| **2. Harakat sensori** | Telefon joynamoz oldiga qo'yiladi, kamera **qurilmaning o'zida** (internetga yubormasdan) ruku' va sajdani taniydi, rakatlarni sanaydi | Rasm qo'yishdan ancha ishonchli, aldash qiyin. Maxfiylik saqlanadi |
| **3. Joynamoz rasmi** | Joynamozda turgan holatda rasm | Oson aldanadi (eski rasm). Faqat eng yengil daraja sifatida |
| **4. Masjidda check-in** | GPS bo'yicha masjid hududida bo'lsa — jamoat namozi belgilanadi | Jamoatga rag'batlantiradi |
| **5. Hamroh (sherik)** | Do'sti yoki oilasi bilan bir-birini nazorat qilish (faqat ikkalasi rozi bo'lsa) | Ijtimoiy rag'bat |

Qo'shimcha:
- Qazo namozlar hisobi
- Qazo qoldig‘i har namoz uchun alohida yuritiladi. Kunlik belgilar va to‘liq kunlar ketma-ketligi ilovaning mahalliy xotirasida saqlanadi.
- Namoz intizomi sozlamasi o‘chirilgan holda boshlanadi. Faollashtirilganda telefon eslatma beradi va «O‘qidim» belgisi mahalliy kundalikni yangilaydi. Kasallik, safar va ayollar uchun tanaffus tanlovlari faqat tugash vaqtini saqlaydi.
- Ketma-ketlik (streak) — lekin shaxsiy, ommaviy emas
- Ayollar uchun hayz kunlarida rejimni to'xtatish (maxfiy, bir tugma bilan)
- Kasallik/safar rejimi

> Bu funksiya bo'yicha Musulmonlar idorasi fatvo hay'atining fikrini olish tavsiya qilinadi (masalan, namoz paytida telefon kamerasi yoqilishi to'g'risida).

### B5. Masjid topish 🟢

- Xaritada eng yaqin masjidlar (Yandex Maps yoki 2GIS — O'zbekistonda Google'dan aniqroq)
- Har bir masjid: manzil, juma namozi vaqti, imom, ayollar uchun joy, tahoratxona, avtoturargoh, nogironlar uchun kirish
- Yo'l ko'rsatish (piyoda / mashinada)
- Masjid ehtiyojlari (ta'mir, gilam) → ehson
- Manba: Din ishlari qo'mitasi ro'yxatidagi rasmiy masjidlar + foydalanuvchilar tuzatish taklif qiladi
- Masjid imomlari uchun kabinet: e'lonlar, ma'ruza mavzulari

### B6. Islomiy bilim 🔵

- Kunlik oyat va hadis
- Qur'on (o'qish + tinglash)
- Savol-javob → rasmiy fatvo manbalariga (muftiy.uz) havola, o'zimiz fatvo bermaymiz
- **Jamoaviy xatm:** ochiq yoki taklifli davra yaratiladi. Ishtirokchi 30 juzdan birini band qilib, o‘qilganini belgilaydi. Muddati o‘tgan bandlar bo‘shaydi. Davra tugallanganda ishtirokchilarga ilova ichida xabar chiqadi, tashkilotchi yangi davra boshlashi mumkin. O‘qish uchun ruxsatli manba havolasi sozlanadi.

---

## C. YORDAM TARMOG'I

### C1. SOS rejimi 🔵 (pilot — bitta shaharda)

G'oya: ko'chada yordam kerak bo'lsa — tugma bosiladi, yaqin atrofdagi ehson.uz foydalanuvchilariga joylashuv va rasm yuboriladi, ular kelib yordam beradi.

**Bu juda foydali, lekin xavfli tomonlari ham bor — shuning uchun ehtiyotkorlik bilan quriladi:**

| Xavf | Yechim |
|------|--------|
| Yolg'on SOS orqali odamni chaqirib, talonchilik qilish | SOS faqat MyID bilan tasdiqlangan akkauntdan; yolg'on SOS uchun abadiy blok |
| Ta'qib qiluvchi (stalker) birovni kuzatishi | Aniq joylashuv faqat yordamni **qabul qilgan** ko'ngilliga ko'rinadi, boshqalarga taxminiy hudud (masalan 500 m) |
| Rasm tarqalib ketishi | Rasm faqat qabul qilgan ko'ngilliga, SOS tugagach o'chiriladi |
| Ayollar xavfsizligi | "Faqat ayol ko'ngillilarga yuborish" sozlamasi |
| Jinoyat holatida oddiy odam borishi xavfli | SOS turlari ajratiladi (pastda) |

**SOS turlari:**
- 🚑 **Tibbiy** (yiqildi, yuragi) → avval 103 ga bir tugmada qo'ng'iroq + tibbiy ma'lumoti bor ko'ngillilarga
- 🚗 **Yo'lda qoldim** (mashina buzildi, benzin tugadi) → yaqin ko'ngillilar
- 🧭 **Adashib qoldim** (keksalar, bolalar, boshqa shahardan kelganlar) → yaqin ko'ngillilar + yaqinlariga
- ⚠️ **Xavf / jinoyat** → **faqat 102 / 112 va yaqinlariga**, oddiy foydalanuvchilarga emas

**Har doim:** SOS bosilganda avval foydalanuvchi tanlagan **yaqinlari** (3–5 kishi) xabar oladi.

**Ko'ngilli bo'lish:** alohida ro'yxatdan o'tish, MyID, reyting, ixtiyoriy birinchi tibbiy yordam kursi sertifikati.

Sinov bitta sozlangan hududda ishga tushadi. Ko‘ngilli yaqin so‘rovlarni bir soat olish uchun joylashuvini bir marta ulashadi. Aniq koordinata so‘rov tugaganda tozalanadi. Ochiq ilovada WebSocket xabarlari keladi. Kiruvchi so‘rovlar qayta ulanganida ham ko‘rinadi. Ilova yopiq paytda push va SMS yuborish pilotga kiritilmagan.

### C2. Ko'ngillilar tizimi 🟡

- Vazifalar: joyida tekshiruv, yetkazib berish, SOS, tadbirlar
- Soatlar hisobi va sertifikat (rezyume uchun foydali)
- Reyting va ishonch darajasi
- Mobil ilovada MyID orqali tasdiqlangan foydalanuvchi ko‘nikma va hududini tanlaydi. Administrator ko‘ngillini tasdiqlaydi, arizaga biriktiradi va GPS hamda server vaqti bilan yuborilgan hisobotni tekshiradi. Tasdiqlangan hisobot arizadagi to‘rtinchi bosqichga, xizmat daqiqalari va baho ko‘ngilli profiliga yoziladi.
- **Hashar:** tadbir joyi, vaqti, tashkilotchisi, joylar soni va kerakli ko‘nikmalar qayd etiladi. Administrator e’lonni moderatsiya qiladi. Ko‘ngilli mobil ro‘yxat yoki xaritadan tadbirni topib, joy band qiladi. Kelish va yakunlash tasdiqlangach xizmat vaqti hisoblanadi va PDF sertifikat ochiladi.

### C3. Qon donorligi 🔵

- "Shoshilinch qon kerak: II+ guruh, Toshkent, 1-shahar shifoxonasi" — shu guruhdagi yaqin donorlarga xabar
- Donor kartochkasi: qon guruhi, oxirgi topshirgan sana
- Tasdiqlangan shifoxona vakili ochgan so‘rovlar mos qon guruhiga va 25 km atrofidagi donorlarga ko‘rinadi. Donor kartasi qurilmada himoyalangan xotirada saqlanadi. Tibbiy ko‘rik va amaldagi oraliq shifoxonada tekshiriladi. [Qon donorligi nizomi](https://lex.uz/docs/-2320451)

---

## D. ISLOMIY KARTA 🔵 (bank bilan hamkorlikda)

2026-yil 29-iyundan O'zbekistonda Islomiy bank faoliyati qonuni kuchga kirdi — banklar islomiy bank litsenziyasi yoki oddiy bank ichida "islomiy oyna" ochishi mumkin. Shuning uchun **o'z bankimizni ochish shart emas** — islomiy oynasi bor bank bilan **ko'-brend karta** chiqaramiz.

Karta imkoniyatlari:
- **Yaxlitlab sadaqa:** 48 700 so'm xarid → 49 000 so'm, farqi 300 so'm sadaqaga
- **Avtomatik zakot hisobi:** kartadagi qoldiq bo'yicha
- **Halol filtr:** kazino, alkogol, tikish (betting) savdo kodlari bo'yicha to'lovlarni bloklash (ixtiyoriy)
- **Keshbek → sadaqa:** keshbekni xohlagan e'longa yo'naltirish
- Foizsiz (murobaha, ijara asosida) mahsulotlar — bank taklif qiladi

---

## E. QO'SHIMCHA G'OYALAR (taklif)

| G'oya | Nega foydali | Bosqich |
|-------|--------------|---------|
| **"Baliq tutishni o'rgatish"** — ehson oluvchilarga ish topish, kasb o'rganish | Odam doimiy ehsonga qaram bo'lib qolmaydi | 🔵 |
| **Qarzi hasana** (foizsiz qarz) | Ko'p odamga ehson emas, qarz kerak | 🔵 (huquqiy jihatdan murakkab, bank orqali) |
| **Iftorlik xaritasi** | Ramazonda qayerda ommaviy iftor bor | 🟡 |
| **Qurbonlik va fitr yig'ish** (mavsumiy) | Vaqf fondi bilan birga | 🟡 |
| **Mahalla e'lonlari** (janoza, xatm, ma'raka) | Kundalik foydalanishni oshiradi | 🔵 |
| **Chet eldagi vatandoshlar rejimi** | Ular ko'p ehson qiladi; namoz vaqtlari ham chet el shaharlari uchun | 🟡 |
| **Ovozli ariza / katta shrift** | Keksalar uchun. Sinov adapteri qo‘shildi, arizaga faqat foydalanuvchi tasdiqlagan matn o‘tadi. | 🟢 |
| **Meros hisoblagichi** | Hanafiy ulushlarning dastlabki hisobi. «Tekshiruvda» belgisi bilan. | 🟡 |
| **3 til** — O'zbek (lotin + kirill), rus | Butun aholini qamrab olish | 🟢 |
| **Oflayn ishlash** | Namoz vaqtlari internetsiz ham ishlashi kerak | 🟢 |
