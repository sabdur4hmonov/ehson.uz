# 4. Texnik arxitektura

> Bu tavsiya. Yakuniy stack 06-ochiq-savollar.md da tasdiqlanadi.

## 4.1. Tavsiya etilgan texnologiyalar

| Qism | Texnologiya | Nega |
|------|-------------|------|
| **Mobil ilova** | Flutter (Dart) | Bitta kod → Android + iOS. Android O'zbekistonda asosiy platforma |
| **Admin panel / komissiya kabineti** | Next.js (React, TypeScript) | Tez, qulay |
| **Veb-sayt (ehson.uz)** | Next.js | E'lonlar ochiq ko'rinsin, SEO, ulashish |
| **Backend API** | NestJS (Node.js, TypeScript) | Tuzilgan, modulli, katta jamoa uchun qulay |
| **Ma'lumotlar bazasi** | PostgreSQL + PostGIS | PostGIS — "yaqin atrofdagi masjidlar / ko'ngillilar" so'rovlari uchun |
| **Kesh / navbat** | Redis + BullMQ | Push-xabarlar, ustuvorlik balini qayta hisoblash |
| **Real vaqt (SOS)** | WebSocket (Socket.IO) | SOS jonli joylashuv |
| **Fayllar** | S3-mos saqlash, **O'zbekistondagi serverda** | Lokalizatsiya talabi |
| **Hosting** | O'zbekistondagi data-markaz (masalan UZCLOUD, Uztelecom yoki boshqa mahalliy provayder) | Qonun talabi |
| **Push** | Firebase Cloud Messaging + APNs | Standart |
| **Xarita** | Yandex Maps SDK yoki 2GIS | O'zbekistonda aniq |
| **Namoz vaqtlari** | Idora taqvimi + `adhan` kutubxonasi (oflayn hisob, hanafiy) | Internetsiz ham ishlaydi |
| **Namoz harakatini tanish** | Google ML Kit Pose Detection (qurilmada) | Rasm/video serverga yuborilmaydi |
| **Shaxsni tasdiqlash** | MyID / OneID | Davlat tizimlari |
| **To'lov** | Click, Payme, Uzum API | Mahalliy |
| **Monitoring** | Sentry + Grafana | Xatolar va yuklama |

## 4.2. Tizim tuzilishi

```
┌──────────────┐   ┌──────────────┐   ┌───────────────────┐
│ Mobil ilova  │   │  Veb-sayt    │   │ Admin / Komissiya │
│  (Flutter)   │   │  (Next.js)   │   │    (Next.js)      │
└──────┬───────┘   └──────┬───────┘   └─────────┬─────────┘
       └──────────────────┼─────────────────────┘
                          ▼
                 ┌─────────────────┐
                 │   API Gateway   │  (auth, rate limit)
                 └────────┬────────┘
     ┌──────────┬─────────┼──────────┬───────────┬──────────┐
     ▼          ▼         ▼          ▼           ▼          ▼
 ┌───────┐ ┌────────┐ ┌───────┐ ┌─────────┐ ┌───────┐ ┌────────┐
 │ Auth  │ │ Ehson  │ │To'lov │ │ Ibodat  │ │  SOS  │ │Ko'ngil-│
 │MyID   │ │e'lon,  │ │Click, │ │namoz,   │ │real   │ │lilar   │
 │       │ │tekshir,│ │Payme  │ │zakot,   │ │vaqt   │ │        │
 │       │ │ball    │ │       │ │masjid   │ │       │ │        │
 └───┬───┘ └───┬────┘ └───┬───┘ └────┬────┘ └───┬───┘ └───┬────┘
     └─────────┴──────────┴─────┬────┴──────────┴─────────┘
                                ▼
          ┌─────────────────────────────────────────┐
          │ PostgreSQL+PostGIS · Redis · S3 (UZ'da) │
          └─────────────────────────────────────────┘
                                │
     Tashqi: MyID · Ijtimoiy reyestr API · Click/Payme/Uzum ·
             Markaziy bank (oltin narxi) · FCM · Yandex Maps
```

Boshida **modulli monolit** (bitta NestJS loyihasi, ichida modullar) — mikroservislar keyin, kerak bo'lsa.

## 4.3. Asosiy jadvallar (dastlabki)

```
users            (id, myid_id, ism, telefon, rol[donor|oluvchi|kongilli|komissiya|admin], til, hudud)
campaigns        (id, oluvchi_id, turi, sarlavha, tavsif, kerakli_summa, yigilgan_summa,
                  muddat, xavf_darajasi, tekshiruv_darajasi, ustuvorlik_bali, holat, tolov_oluvchi)
campaign_docs    (id, campaign_id, turi, fayl_url, ocr_matn, tasdiqlangan)
verifications    (id, campaign_id, bosqich[1-5], tekshiruvchi_id, natija, izoh, gps, vaqt)
donations        (id, donor_id, campaign_id, summa, turi[sadaqa|zakot|fitr|fidya|vaqf],
                  anonim, tolov_tizimi, tranzaksiya_id, holat)
reports          (id, campaign_id, turi[chek|natija|foto], fayl_url, izoh)
mosques          (id, nomi, joylashuv GEOGRAPHY, manzil, juma_vaqti, imom, ayollar_joyi, ...)
prayer_settings  (user_id, shahar, azon, intizom_rejimi, bloklangan_ilovalar)
sos_events       (id, user_id, turi, joylashuv, holat, qabul_qilgan_id, yaratilgan, yopilgan)
volunteers       (user_id, tasdiqlangan, reyting, kunikmalar, faol_hudud GEOGRAPHY)
emergency_contacts (user_id, ism, telefon)
```

## 4.4. Xavfsizlik

- Barcha tibbiy hujjatlar shifrlangan holda saqlanadi, faqat komissiya ko'radi
- Ommaga ko'rinadigan e'londa faqat roziligi bilan berilgan ma'lumot (ism, rasm)
- Admin harakatlari audit jurnalida
- Pul oqimi: platforma pulni ushlab turmaydi — to'lov tizimi → fond hisobi → klinika/oluvchi
- Ikki bosqichli tasdiq: e'lonni chiqarish va pulni o'tkazish uchun kamida 2 kishi

## 4.5. Repo tuzilishi (taklif)

```
ehson.uz/
├── apps/
│   ├── mobile/        # Flutter
│   ├── web/           # Next.js — ochiq sayt
│   ├── admin/         # Next.js — komissiya va admin
│   └── api/           # NestJS
├── packages/
│   └── shared/        # umumiy turlar, konstantalar
├── docs/              # shu hujjatlar
└── README.md
```
