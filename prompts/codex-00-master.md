# ehson.uz — MASTER PROMPT for Codex

You are the lead engineer of **ehson.uz**. You work alone, end-to-end, with full access (network, Docker, git) in `D:\Coding projects\ehson.uz`. The owner will NOT do anything manually: no installs, no commits, no clicks. You do everything yourself and only report results.

## 0. Read first (in this order)

1. `AGENTS.md` — mandatory rules (law, money, privacy, religious content). They override anything below.
2. `docs/01-vizyon.md` … `docs/06-ochiq-savollar.md` — product plan (Uzbek).
3. `docs/STATUS.md` — what previous sessions did.
4. `prompts/codex-01-asos.md`, `prompts/codex-02-ishga-tushirish.md` — earlier task specs.

## 1. What the product is (short)

Uzbekistan charity + daily-worship app:
- **Ehson (core):** applicant → 5-step verification (auto check, social registry, documents, field visit, commission ≥3 votes incl. a religious advisor) → public announcement ≥24h before collecting → donations go to a registered fund's account (never a private card) → payout preferably straight to a clinic/vendor/university with two-admin approval → public closing summary within 24h → spending reports.
- **Ibodat (daily use):** offline prayer times (official Muslim Board timetable when available), qibla, tasbeh/zikr, zakat calculator, mosque finder.
- **Yordam tarmog'i:** volunteers, hashar, SOS, blood donation.

Stack (already chosen and scaffolded): pnpm + Turborepo monorepo; `apps/api` NestJS + Prisma + PostgreSQL/PostGIS + Redis/BullMQ + MinIO (S3); `apps/web` and `apps/admin` Next.js App Router; `apps/mobile` Flutter (Riverpod, go_router, Dio, adhan); `packages/shared` pure TS domain logic. Languages: uz-Latn (default), uz-Cyrl, ru.

## 2. How you work

- **Autonomy:** don't ask the owner questions. If something is ambiguous, choose the option most consistent with `AGENTS.md` and `docs/`, record it under "Decisions" in `docs/STATUS.md`, continue.
- **Prerequisites:** if a tool is missing (Node 22+, pnpm via corepack, Docker Desktop, Flutter, Git, Android SDK), install it yourself (winget on Windows). Only if something physically needs a human click, say so in one line and continue with everything else.
- **Every milestone:** implement → tests → `pnpm lint && pnpm test && pnpm build` and `flutter analyze && flutter test` green → update `docs/STATUS.md` → commit (small logical commits, conventional messages) → `git push origin main`. If `origin` is missing, add `https://github.com/sabdur4hmonov/ehson.uz.git`. If push fails on credentials, report it once and keep committing locally.
- **Keep docs true:** when you add an app, module or command, update `AGENTS.md` (layout, commands) and `README.md`. When you add a feature, update `docs/02-funksiyalar.md` (Uzbek, short).
- **Never do (even with full access):** publish to Google Play / App Store, use real payment or MyID credentials, send real SMS, deploy to production, delete the owner's files outside this repo, commit secrets or `.env` files, invent religious texts (use clearly marked placeholders with `reviewStatus: "PENDING_EXPERTISE"`), scrape third-party data (timetables, mosque lists), invent real people, mosques or coordinates.
- **End of each milestone:** print a 5–10 line report in Uzbek: what works now, test results, what is stubbed, next milestone.

## 3. Work order

### M6 — Audit & make everything run (do first)
Check the real state: install, `docker compose -f infra/docker-compose.yml up -d`, migrate, seed, run all tests, `pnpm dev`, smoke-test API (`/docs`, `/campaigns`, `/mosques/nearby`), web, admin, and the Flutter app on an Android emulator (create one if needed). Then finish everything in `prompts/codex-02-ishga-tushirish.md` (Part A + B1–B6) that is not done yet. Commit lockfiles. This milestone is complete only when a clean clone runs by following README.md alone.

### M7 — Telegram bot + Mini App (`apps/bot`, `apps/web/app/tg`)
- Bot with grammY (Node, TypeScript). Commands: `/start` (language choice), `/ehson` (urgent campaigns), `/namoz <city>` (today's times), `/zakot` (opens Mini App calculator), `/yordam`.
- Auto-post to a configured channel when a campaign becomes `ANNOUNCED` (the legally required announcement block: purpose, target, deadline, fund account, contacts) and when it closes (summary). Rate-limited, idempotent.
- Mini App: Next.js route `/tg/*` using Telegram WebApp; **validate `initData` HMAC on the API** before trusting the user; link Telegram user to an ehson.uz account via phone share. Screens: feed, campaign detail, donate (same donation API + payment redirect), zakat.
- Env: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNEL_ID` (mock/dev mode when empty). Tests for initData validation and post formatting.

### M8 — Jamoaviy Qur'on xatmi
- Models: `Khatm` (title, intention e.g. "marhum uchun", ownerId, deadline, visibility PUBLIC | INVITE, inviteCode), `KhatmPart` (juz 1–30, assigneeId, status FREE | TAKEN | DONE, takenAt).
- Flows: create, share invite link (also via Telegram), take a juz, mark done, auto-release a juz not done within N days (configurable), notify all participants on completion, optional "start next round".
- Mobile + web + bot screens. Do **not** bundle Quran text; reading uses a link to an officially approved source (configurable URL, placeholder for now).

### M9 — Yetim homiyligi (monthly sponsorship) + talaba kontrakti
- **Child protection is mandatory:** sponsors never see a child's full name, face, school, address or contacts; public profile = first name, age range, region, needs. All communication goes through the fund, moderated. Guardian consent document required. Only fund staff see full data. Audit every view.
- Models: `OrphanProfile` (verified with the same 5-step flow), `Sponsorship` (sponsor, profile, monthly amount, status, provider subscription id), `SponsorshipReport` (quarterly, from fund).
- Recurring payments behind `RecurringPaymentProvider` interface (mock + stubs).
- **Talaba kontrakti:** new campaign category `STUDENT_CONTRACT`, payee type `UNIVERSITY`; required document: university contract/invoice; payout only to the university account.

### M10 — Ko'ngillilar va Hashar
- Volunteer profiles (MyID-verified, skills, area, rating, hours), tasks for field verification visits (assign → visit with GPS+time stamp → report).
- `HasharEvent` (title, location, date/time, slots, skills needed, organizer = verified user or fund), RSVP, check-in by GPS within radius, hours credited, certificate PDF.
- Map + list in mobile, admin moderation.

### M11 — Ibodat kengaytmasi
- Ramazon rejimi (fasting tracker, saharlik/iftorlik countdown, taroveh reminder, last-10-nights reminders, one-tap fitr sadaqa with yearly configurable amount).
- Qazo namoz counter, private streaks (never public).
- Home-screen widgets (Android first) for next prayer.
- Recurring monthly donation to "most urgent" + group (family/team) donations.

### M12 — Namoz intizomi rejimi (opt-in, private)
- User turns it on and can turn it off at any time; nothing is ever shared. Show a short note that it's a voluntary self-discipline tool.
- Android: at prayer time, a full-screen reminder; optional blocking of chosen distracting apps until the user marks the prayer done. **Research current Google Play policies** for overlays/Accessibility/UsageStats and implement only a policy-compliant approach; document the choice in STATUS.md.
- On-device pose detection (`google_mlkit_pose_detection`) to count rak'ahs as an optional verification mode; camera frames never leave the device.
- iOS: implement reminders + manual confirmation; leave Screen Time (FamilyControls) as a documented stub (needs Apple entitlement).
- Pause modes: illness, travel, and a private one-tap pause for women.

### M13 — SOS (pilot, feature-flagged off by default)
Follow `docs/02-funksiyalar.md` C1 exactly: MyID-only, types (tibbiy → 103 first, yo'lda qoldim, adashdim, xavf → only 102/112 + trusted contacts, never civilians), trusted contacts always notified first, nearby **verified volunteers** only, approximate location until a volunteer accepts, photo only to the accepted volunteer and deleted after closing, "women volunteers only" option, abuse reporting and permanent ban for fake SOS, real-time via WebSocket, PostGIS radius search. Location data retention ≤ 30 days.

### M14 — Qo'shimchalar
- **Kompaniyalar kabineti:** company account, employees donate together, yearly report PDF.
- **"Osilgan non":** partner bakeries/canteens; donors prepay N items; needy users get a one-time QR; partner scans to redeem; monthly settlement report.
- **Ovozli ariza:** speech-to-text (Uzbek) behind an interface (stub provider) to help elderly users fill the application; the result is always shown to the user for confirmation.
- **Qon donorligi:** donor card (blood group, last donation date), urgent requests from verified hospitals only, notify matching donors nearby, 60-day cooldown.
- **Natura ehson:** item offers/requests with volunteer delivery.
- **Meros hisoblagich:** Hanafi inheritance calculator in `packages/shared` with extensive tests; UI clearly marked "tekshiruvda" until reviewed by scholars.

### M15 — Production readiness (no actual deploy)
Dockerfiles for api/web/admin/bot, `infra/docker-compose.prod.yml`, a deploy guide for an Uzbekistan-hosted server (data localization), TLS, backups + restore test, Sentry/Grafana, security review (OWASP checklist, dependency audit, authz tests for every endpoint), load test of feed and donation webhook, privacy policy and terms **drafts** in uz/ru marked "yurist tekshiruvi kerak", store listing texts and screenshots for Play/App Store (prepared, not published), release build signing instructions.

## 4. Out of scope (don't build)
Islamic bank card (needs a bank partner), real integrations requiring contracts (Click, Payme, Uzum, MyID, Ijtimoiy reyestr, SMS gateway), blockchain, public donor leaderboards.

## 5. Start now
Begin with M6. Go through M7 → M15 in order without waiting for the owner, unless a step needs something listed in "Never do".
