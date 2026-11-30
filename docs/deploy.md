# ehson.uz serverini tayyorlash

Ilovalar, PostGIS ma’lumotlari, Redis va S3 obyektlari O‘zbekistondagi server yoki xizmatlarda joylashadi. Internetga Caddy’ning 80 va 443 portlari chiqariladi. PostGIS, Redis, S3 ichki portlari va monitoring xizmatlari Compose tarmog‘ida qoladi.

## Sozlamalar

Repo ildizidan `infra/.env.example` nusxasini `infra/.env.production` fayliga yozing va faylga faqat xizmat operatori kirishiga ruxsat bering.

```sh
cp infra/.env.example infra/.env.production
chmod 600 infra/.env.production
```

- `PUBLIC_HOST`, `ADMIN_HOST`, `API_HOST` va `STORAGE_HOST` serverga qaragan DNS nomlari. `PUBLIC_API_URL` hamda `S3_SIGNING_ENDPOINT` shu nomlarning HTTPS manzillari.
- `CORS_ORIGINS` da ruxsatli HTTPS manbalar vergul bilan ajratiladi.
- PostgreSQL, Redis, JWT va S3 uchun alohida tasodifiy maxfiy qiymatlar ishlating. `openssl rand -hex 32` URL uchun mos kalit yaratadi. `DATABASE_URL` ichida `db:5432/ehson` va PostgreSQL paroli yoziladi.
- S3 administrator rekvizitlari `SILO_ROOT_USER` va `SILO_ROOT_PASSWORD` da. API `S3_ACCESS_KEY` va `S3_SECRET_KEY` orqali faqat loyiha bucketlariga murojaat qiladi. `storage-init` yopiq bucket hamda ushbu huquqlarni tayyorlaydi.
- MyID, SMS va to‘lov integratsiyalarini ishga tushirish uchun amaldagi provayderlar va tasdiqlangan shartnomalar kerak. Telegram va SOS alohida sozlanadi.

Caddy TLS sertifikatlarini DNS va 80/443 portlari orqali oladi va yangilaydi. Caddy ma’lumotlar volume’ini saqlang. Mahalliy `.localhost` nomlari uchun Caddy ichki CA chiqaradi. [Caddy TLS hujjatlari](https://caddyserver.com/docs/automatic-https)

## Konteynerlarni tekshirish va ishga tushirish

```sh
compose() {
  docker compose --env-file infra/.env.production -f infra/docker-compose.prod.yml "$@"
}
compose config --quiet
compose --profile telegram build
compose up -d --wait
compose ps -a
```

`migrate` Prisma migratsiyalarini qo‘llaydi. `storage-init` bucketlarni tayyorlaydi. API ikkalasi muvaffaqiyatli tugagach ishga tushadi. API konteyneridagi `/health/ready` PostGIS, Redis va yopiq bucketga kirishni tekshiradi. Ochiq `/health/live` API jarayoni javob berishini bildiradi. Veb va admin API ichki manziliga ulanadi. Telegram boti alohida `telegram` profili bilan ishga tushiriladi.

Caddy yangi startda veb va admin HTTP orqali javob bera boshlaguncha kutadi. Proksi HTTP xato jurnaliga kiruvchi so‘rov manzili yoki sarlavhalarini yozmaydi. [Caddy jurnal sozlamalari](https://caddyserver.com/docs/caddyfile/options#log)

## Zaxiralash va sinovdan tiklash

Zaxira katalogini shifrlangan mahalliy diskka yo‘naltiring va alohida ruxsat bilan saqlang. Keyingi nusxalarni ham O‘zbekiston hududidagi himoyalangan saqlash joyiga yozing. Veb so‘rovlari va fon vazifalaridan yozuvlar kelmasligi uchun zaxira olinayotganda Caddy, API va botni vaqtincha to‘xtating. PostGIS va S3 nusxa olinayotganda ishlaydi.

```sh
export PRODUCTION_ENV_FILE=infra/.env.production
export BACKUP_DIR=/var/lib/ehson/backups
compose --profile telegram stop caddy api bot
node infra/ops/snapshot.mjs backup snapshot-2026-11-30
compose up -d --wait
```

Telegram profili ishlatilgan muhitda zaxiradan so‘ng `compose --profile telegram up -d bot` buyrug‘i botni qayta ishga tushiradi.

Skript PostgreSQL arxivi, ikki bucket obyektlari va fayllarning SHA-256 nazorat yig‘indilarini yozadi. Muvaffaqiyatli nusxada `manifest.json` mavjud. Zaxira katalogini xizmatlarning ommaviy resurs katalogiga joylashtirmang. Infratuzilma sozlamasi, server kalitlari va vaqt bo‘yicha tiklash siyosati alohida boshqariladi.

`restore-test` mavjud bazaga yozmaydi. Tiklashdan avval manifestni tekshiradi, so‘ng yangi `_restore_test` bazasi va yopiq sinov bucketlarini yaratadi. Zaxiralash va tiklash mashqi alohida mahalliy yoki sinov Compose loyihasida bajariladi.

```sh
node infra/ops/snapshot.mjs restore-test snapshot-2026-11-30 ehson_nov_restore_test ehson-restore-nov
compose exec -T db psql -U ehson -d ehson_nov_restore_test -c 'SELECT count(*) FROM "_prisma_migrations"'
```

Sinov bazasida nazorat yozuvini, tiklangan S3 obyektida nazorat yig‘indisini hamda yopiq bucketga imzosiz kirish rad etilishini tekshiring.
