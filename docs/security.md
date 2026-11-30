# ehson.uz xavfsizlik tekshiruvi

Ro‘yxat OWASP ASVS 5.0 bo‘limlari asosida tuzilgan. Holatlar loyiha va mahalliy sinov muhitiga tegishli. [OWASP ASVS](https://owasp.org/projects/asvs/)

| Yo‘nalish | Tekshiruv |
| --- | --- |
| API kirishi va tekshiruv | Nest DTO noma’lum maydonlarni rad etadi. Xatolar standart kod bilan qaytadi. E2E barcha ro‘yxatga olingan Nest marshrutlarining kirish siyosatini tekshiradi. Ochiq ro‘yxat testda aniq yozilgan. |
| Sessiya | 15 daqiqalik access token, aylantiriladigan refresh token va serverdagi joriy rol. Ishlab chiqarishda OTP va MyID sinov adapterlari yopiq. Haqiqiy provayder tanlangach uning himoya va qayta tiklash oqimi tekshiriladi. |
| Ruxsatlar | Rol sinovlari bilan birga yopiq hujjat, fond a’zoligi, SOS, hamkor vazifasi va to‘lovlarni ikki administrator tasdiqlash bo‘yicha obyekt darajasidagi integratsiya sinovlari bor. |
| Tarmoq va zaxira | Caddy TLS, xavfsizlik sarlavhalari va alohida ichki tarmoq. Tashqi kirish sertifikatlari va zaxira jadvali ishlab chiqarish xostida alohida tekshiriladi. |
| Fayl va maxfiylik | S3 API hisobi faqat ikki bucketga kiradi. Yopiq fayllar vaqtinchalik imzo bilan o‘qiladi. Faqat ommaga e’lon qilingan hisobot fayllari ochiq bucketga chiqadi. |
| Telemetriya | Prometheus faqat ichki tarmoq va bearer token orqali. Metrika yorliqlariga dinamik manzil va parametrlar kirmaydi. Sentry faqat belgilangan texnik xabarlarni qabul qiladi. |
| Kutubxonalar | `pnpm audit` npm reyestridagi ma’lumotlarni tekshiradi. `flutter pub outdated --json` dagi `isCurrentAffectedByAdvisory` natijasi Flutter paketlari uchun qayd qilinadi. Linux tasvirlari va mobil native SDK’larni reliz tarkibi bo‘yicha ham skanerlang. |

## Monitoringni sozlash

`METRICS_TOKEN_SOURCE` va `GRAFANA_PASSWORD_SOURCE` ga operator boshqaradigan ikkita alohida fayl yo‘lini bering. Prometheus tokeni kamida 32 ta URL uchun mos belgidan iborat bo‘ladi. Fayllarga hostda faqat operator va tegishli konteyner o‘qish huquqiga ega bo‘lsin. Compose fayl asosidagi secrets uchun hostdagi ruxsatlarni ishlatadi. [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)

```sh
docker compose --env-file infra/.env.production \
  -f infra/docker-compose.prod.yml -f infra/docker-compose.monitoring.yml up -d --wait
```

Grafana odatda `127.0.0.1:3003` da. Operator unga serverning himoyalangan boshqaruv kanali orqali ulanadi. «ehson.uz API» panelida yig‘ish holati, marshrutlar bo‘yicha so‘rovlar tezligi, 5xx ulushi va p95 javob vaqti bor. Prometheus tarixni 15 kun saqlaydi. [Prometheus konfiguratsiyasi](https://prometheus.io/docs/prometheus/latest/configuration/configuration/) · [Grafana provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/)

`SENTRY_DSN` ixtiyoriy. Uni O‘zbekistondagi tasdiqlangan HTTPS Sentry xizmatiga yo‘naltiring. API uch turdagi texnik hodisani yuboradi. So‘rov tanasi, URL, foydalanuvchi, telefon, hujjat, koordinata, xato matni va stack yuborilmaydi. [Sentry Node sozlamalari](https://docs.sentry.io/platforms/javascript/guides/node/configuration/options/)

## Lenta va sinov to‘loviga yuklama

Alohida mahalliy bazani Prisma migratsiyasi va namuna seedi bilan tayyorlang. `NODE_ENV=development`, `HOST=127.0.0.1`, `PORT=3101` va `PUBLIC_API_URL=http://127.0.0.1:3101` bilan API’ni o‘sha bazaga ulang. Faqat vaqtinchalik `MOCK_PAYMENT_SECRET` ishlatiladi. `LOAD_CAMPAIGN_ID` namuna yig‘im ID’si (`61000000-0000-4000-8000-000000000045` yangi seedda). `node infra/ops/load-local.mjs` localhost API orqali 100 ta lenta so‘rovi, 40 ta yangi sinov bildirishnomasi va shu 40 tasining takrorini o‘lchaydi. Jami yig‘im faqat noyob 40 ta so‘rovga ko‘payishi ham tekshiriladi.

```sh
pnpm audit --audit-level moderate
cd apps/mobile && flutter pub outdated --json
```
