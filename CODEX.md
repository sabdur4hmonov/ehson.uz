# CODEX.md — ehson.uz: the single work file for coding agents

**If you are an AI coding agent (Codex etc.) and the owner says "CODEX.md ni o'qi va ishla" (or anything similar): read this whole file, then keep working through the Backlog (§7) on your own until everything is done or you hit a hard blocker.** This file supersedes `prompts/*.md` (they are history). `AGENTS.md` rules are repeated in §3 and remain mandatory.

---

## 1. Owner's expectations

- The owner does **nothing manually**: no installs, no commits, no clicks, no copy-paste. You do everything and only report.
- Don't ask questions. When something is ambiguous, pick the option most consistent with §3 and `docs/`, write it under "Decisions" in `docs/STATUS.md`, continue.
- Talk to the owner in **Uzbek** (short reports). Code, comments, commit messages in English.

## 2. The product in one screen

Uzbekistan charity + daily-worship app (`docs/01-vizyon.md`, `docs/02-funksiyalar.md`):
- **Ehson (core):** application → 5-step verification (1 auto check, 2 social registry, 3 documents, 4 field visit, 5 commission ≥3 votes incl. a religious advisor) → public announcement ≥24h before collecting → donations into a registered **fund's** account → payout preferably directly to clinic/vendor/university, two-admin approval → public closing summary within 24h → spending reports.
- **Ibodat (daily use):** offline prayer times (official Muslim Board timetable when provided), qibla, tasbeh/zikr, zakat calculator, mosque finder.
- **Yordam tarmog'i:** volunteers, hashar, SOS, blood donation.

## 3. Non-negotiable rules

1. **Money never goes to a private person's card on someone else's behalf** (O'RQ-1083). Donations → `Fund` account. Payouts → `Payee` (clinic/vendor/university preferred).
2. Campaign announced publicly (purpose, target, deadline, fund account, contacts) **≥24h** before `COLLECTING`.
3. Closing summary published automatically **within 24h** of closing.
4. **Zakat segregated:** `ZAKAT` only to `zakatEligible` campaigns, tracked separately everywhere.
5. **Anonymous by default. No public donor leaderboards.**
6. Approval: ≥3 commission votes, majority yes, ≥1 `RELIGIOUS_ADVISOR`. Beneficiaries can never verify/vote/approve anything about their own campaign.
7. **Two-person rule** for payouts, refunds and reallocations.
8. Personal/medical data: private bucket, signed URLs (≤5 min) to authorized roles only, every view audited, never logged. Production hosting must be in Uzbekistan — keep all endpoints configurable.
9. **Religious texts** (duas, zikr, hadith, Quran, inheritance rulings): never invent. Placeholders marked `reviewStatus: "PENDING_EXPERTISE"` + "tekshiruvda" badge.
10. Money = integer **tiyin** (`BigInt`), UZS. Never floats.
11. **Children's data** (orphan sponsorship): sponsors never see full name, face, school, address or contacts; communication only via the fund.
12. Don't scrape third-party data; don't invent real people, mosques or coordinates. Open data with a compatible licence (e.g. GeoNames CC BY 4.0) is fine with attribution.

**Never do, even with full access:** publish to Google Play/App Store, deploy to production, use real payment/MyID/SMS credentials, send real SMS or real money, commit secrets or `.env*`, delete the owner's files outside this repo, run destructive commands on the owner's system (formatting disks, deleting other folders) to free space.

## 4. Codebase map

```
apps/api      NestJS 11 + Prisma 6 + PostgreSQL/PostGIS + Redis/BullMQ + S3 (local: Silo, MinIO-compatible)
apps/web      Next.js App Router — public site (ehson feed, campaign pages, /shaffoflik, /zakot)
apps/admin    Next.js App Router — commission queue, documents, votes, payouts, unallocated donations, catalogs, audit
apps/bot      grammY — Telegram commands and channel announcements
apps/mobile   Flutter (Riverpod, go_router, Dio, adhan, flutter_map/OSM, local notifications), uz-Latn/uz-Cyrl/ru
packages/shared  pure TS domain: money, campaign-state, priority, zakat, donation-rules (+ tests)
infra/        docker-compose.yml (db, redis on host port 6380, minio→Silo, bucket-init)
docs/         product docs (Uzbek) + STATUS.md (current state — keep it true)
```

Key domain files: `packages/shared/src/domain/*.ts`. API modules: `apps/api/src/{auth,campaigns,verification,donations,payouts,reports,mosques,zakat,transparency,jobs,storage,administration,core}.ts`. External services are interfaces with `Mock*` implementations (SMS, MyID, payments, metal prices); `SMS_PROVIDER=mock|eskiz`.

Seed test accounts (mock OTP, code printed in the API terminal): admins `+998000000005`, `+998000000007`; commission `+998000000003`, `+998000000006`; religious advisor `+998000000004`; applicant `+998000000001`.

## 5. Commands

```
corepack enable pnpm && pnpm install --frozen-lockfile
docker compose -f infra/docker-compose.yml up -d --wait db redis minio
docker compose -f infra/docker-compose.yml run --rm --no-deps bucket-init
pnpm --filter @ehson/shared build
pnpm --filter api prisma migrate dev && pnpm --filter api prisma db seed
pnpm dev                                   # web :3000, api :3001 (/docs), admin :3002, bot
pnpm lint && pnpm test && pnpm build       # e2e needs TEST_DATABASE_URL → ehson_test DB
cd apps/mobile && flutter pub get --enforce-lockfile && flutter analyze && flutter test
flutter run --dart-define=API_URL=http://10.0.2.2:3001 --dart-define=MOCK_MYID=true
```

## 6. Work loop (repeat until the Backlog is empty)

1. Read `docs/STATUS.md` and the Backlog below. Take the **first unchecked** item.
2. Implement it with tests. Keep §3.
3. Run all checks (§5). Fix until green.
4. Update docs: tick the item here (`- [x]`), update `docs/STATUS.md`, and `AGENTS.md`/`README.md`/`docs/02-funksiyalar.md` when layout, commands or features change.
5. Commit (small, conventional messages) and `git push origin main` (add `origin` = `https://github.com/sabdur4hmonov/ehson.uz.git` if missing).
6. Print a 3–6 line Uzbek report, then go straight to the next item. Don't wait for the owner.

**Blocker handling — never stop the whole loop for these:**
- **Git write denied** (`.git/index.lock: Permission denied`): your sandbox protects `.git`. Don't work around it. Keep working; append each would-be commit message to `docs/STATUS.md` under "Pending commits", and tell the owner in one line: "Codex'ni Full access rejimiga o'tkazing, aks holda commit/push bo'lmaydi."
- **No network:** same — one line to the owner ("internet ruxsatini yoqing"), continue with offline work.
- **Not enough disk for the Android emulator:** don't delete anything to free space. Instead verify mobile with `flutter analyze`, `flutter test`, integration/widget tests and `flutter build apk --debug`. Record "emulator test pending (disk)" in STATUS and move on. Retry the emulator later only if free space ≥ 10 GB.
- **Needs a contract/credential** (payments, MyID, SMS, registry, official timetable): build the interface + mock + stub, record in STATUS, move on.

## 7. Backlog

### M6 — finish (state: API/web/admin run locally, Android debug APK builds, lockfiles exist)
- [x] Commit and push everything done so far (see blocker handling if git is denied).
- [x] Clean-clone test: clone into a temp folder, follow README only, everything starts. Fix README gaps.
- [x] Mobile verification: `flutter build apk --debug` succeeds; integration-style widget tests cover home, prayer, charity feed, zakat.
- [x] District coverage: resolve the open districts listed in STATUS using open-licensed sources only; keep the "unverified" list for the rest.

### M7 — Telegram bot + Mini App (`apps/bot`, `apps/web/app/tg`)
- [x] grammY bot (TS): `/start` (language), `/ehson` (urgent campaigns), `/namoz <city>`, `/zakot` (opens Mini App), `/yordam`. Dev mode when `TELEGRAM_BOT_TOKEN` is empty.
- [x] Channel auto-post on `ANNOUNCED` (full legal announcement block) and on close (summary). Idempotent, rate-limited. `TELEGRAM_CHANNEL_ID`.
- [x] Mini App `/tg/*`: feed, detail, donate (existing donation API), zakat. **API validates `initData` HMAC.** Link Telegram user ↔ account via phone share.
- [x] Tests: initData validation, post formatting, idempotency.

### M8 — Jamoaviy Qur'on xatmi
- [x] Models `Khatm` (title, intention, ownerId, deadline, visibility PUBLIC|INVITE, inviteCode), `KhatmPart` (juz 1–30, assigneeId, status FREE|TAKEN|DONE, takenAt).
- [x] Create, invite link (also Telegram), take juz, mark done, auto-release after N days, notify on completion, next round.
- [x] Mobile + web + bot UI. No bundled Quran text — configurable link to an approved source.

### M9 — Yetim homiyligi + talaba kontrakti
- [x] `OrphanProfile` (5-step verification + guardian consent doc), public view = first name, age range, region, needs only (§3.11). Audit every full-data view.
- [x] `Sponsorship` (monthly, `RecurringPaymentProvider` interface + mock), `SponsorshipReport` (quarterly, by fund), moderated messages via fund.
- [x] Campaign category `STUDENT_CONTRACT`, payee type `UNIVERSITY`, required university contract document, payout only to university.

### M10 — Ko'ngillilar va Hashar
- [x] Volunteer profiles (MyID, skills, area, rating, hours); field-visit tasks with GPS+time stamp reports feeding verification step 4.
- [x] `HasharEvent` (location, time, slots, skills, organizer), RSVP, GPS check-in, hours, certificate PDF. Mobile map/list, admin moderation.

### M11 — Ibodat kengaytmasi
- [x] Ramazon mode: fasting tracker, saharlik/iftorlik countdown, taroveh + last-10-nights reminders, one-tap fitr sadaqa (yearly amount configurable).
- [x] Qazo namoz counter, private streaks.
- [x] Android home-screen widget (next prayer).
- [x] Recurring monthly donation to "most urgent"; group (family/team) donations.

### M12 — Namoz intizomi rejimi (opt-in, private)
- [x] Full-screen prayer-time reminder; optional blocking of chosen apps until "o'qidim". Research current Google Play policy (overlay/Accessibility/UsageStats) and implement only a compliant approach; document in STATUS.
- [x] Optional on-device rak'ah counting (`google_mlkit_pose_detection`); frames never leave the device.
- [x] iOS: reminders + manual confirm; Screen Time API as a documented stub.
- [x] Pause modes: illness, travel, private one-tap pause for women. Nothing is ever shared.

### M13 — SOS (pilot, feature flag off by default)
- [x] Per `docs/02-funksiyalar.md` C1: MyID-only; types tibbiy (103 first) / yo'lda qoldim / adashdim / xavf (102/112 + trusted contacts only, never civilians); trusted contacts first; verified volunteers only; approximate location until accepted; photo only to accepted volunteer, deleted on close; "women volunteers only"; abuse reports + permanent ban; WebSocket; PostGIS radius; location retention ≤30 days.

### M14 — Qo'shimchalar
- [x] Kompaniyalar kabineti (team donations, yearly PDF report).
- [x] "Osilgan non" (partner bakeries, prepaid items, one-time QR, partner scan, monthly settlement).
- [x] Ovozli ariza (Uzbek speech-to-text interface + stub; user always confirms text).
- [x] Qon donorligi (donor card, requests only from verified hospitals, nearby matching, 60-day cooldown).
- [x] Natura ehson (item offers/requests, volunteer delivery).
- [x] Meros hisoblagich (Hanafi, in `packages/shared`, extensive tests, UI "tekshiruvda").

### M15 — Production readiness (no real deploy)
- [x] Dockerfiles (api, web, admin, bot), `infra/docker-compose.prod.yml`, deploy guide for an Uzbekistan-hosted server, TLS, backups + restore test.
- [x] Sentry/Grafana, OWASP checklist, dependency audit, authz tests for every endpoint, load test (feed, donation webhook).
- [ ] Privacy policy + terms drafts (uz/ru) marked "yurist tekshiruvi kerak"; store listing texts/screenshots prepared (not published); release signing guide.
  - [x] Uzbek and Russian legal drafts, store copy, eight Android phone screenshots, and the Android/iOS signing guide.
  - [ ] Native iPhone and iPad screenshots. Capture requires a macOS/Xcode environment.

### Out of scope
Islamic bank card, real contract-based integrations (Click, Payme, Uzum, MyID, Ijtimoiy reyestr, SMS gateway), blockchain, public leaderboards.

## 8. Adding new work

The owner may append new items here in plain Uzbek (e.g. "- [ ] xaritaga ... qo'shish"). Treat any unchecked item as part of the Backlog: turn it into a concrete technical task, keep §3, and do it in order.
