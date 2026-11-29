# Rasmiy namoz taqvimi

O‘zbekiston musulmonlari idorasidan foydalanishga yozma ruxsat olingan taqvimni
`assets/prayer_times/<cityId>/<year>.json` manziliga joylang. Shahar ID qiymati
`assets/cities.json` faylidagiga mos bo‘lishi kerak. `pubspec.yaml` faylida har
bir ma’lumotli shahar papkasini Flutter asset sifatida ro‘yxatga oling.

Kalit `YYYY-MM-DD` shaklidagi mahalliy sana. Har bir qiymatda Toshkent vaqti
bo‘yicha `HH:mm` shaklidagi `fajr`, `sunrise`, `dhuhr`, `asr`, `maghrib`
va `isha` bo‘lishi kerak. Taqvimda sana yo‘q bo‘lsa, ilova vaqtni oflayn
hisoblaydi. Quyosh chiqishi jadvalda ko‘rsatiladi.

Ilovaga qo‘shilmagan soxta namuna `test/fixtures/prayer_times/Tashkent/2099.json`
faylida. Hisoblangan vaqtni taqvim bilan solishtirish uchun `apps/mobile` ichida
`dart run tool/compare_prayer_times.dart <cityId> <dataset.json>` ni bajaring.
Musbat farq hisoblangan vaqt taqvimdagidan kechroq ekanini bildiradi.
