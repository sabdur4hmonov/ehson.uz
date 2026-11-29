# Codex prompt #1 — Build the foundation of ehson.uz

> Qanday ishlatish: shu fayldagi "PROMPT" qismini to'liq nusxalab Codex'ga bering (repo ulangan holda). Codex `AGENTS.md` ni o'zi o'qiydi. Agar Codex bitta sessiyada hammasini qila olmasa, har bir "Milestone"ni alohida prompt qilib bering: "Do Milestone 2 from prompts/codex-01-asos.md".

---

## PROMPT

You are building the foundation of **ehson.uz**, a charity + daily-worship app for Uzbekistan. Before writing code, read `AGENTS.md`, `docs/02-funksiyalar.md`, `docs/03-huquqiy-va-hamkorlar.md` and `docs/04-texnik-arxitektura.md`. The business rules in `AGENTS.md` are mandatory.

Work through the milestones **in order**. After each milestone: make sure lint, tests and build pass, then make a commit (`feat(m1): ...`). At the end, update `README.md` with setup instructions and write a short `docs/STATUS.md` listing what is done, what is stubbed, and open TODOs.

If something is ambiguous, choose the simplest option consistent with `AGENTS.md`, note it in `docs/STATUS.md` under "Decisions", and continue. Don't stop to ask.

### Milestone 1 — Monorepo & infrastructure

1. pnpm workspace + Turborepo at the root: `apps/api`, `apps/web`, `apps/admin`, `packages/shared`. Shared `tsconfig.base.json` (strict), ESLint + Prettier config, `.editorconfig`, `.gitignore` (Node, Flutter, env files, IDE folders).
2. `infra/docker-compose.yml`: `postgis/postgis:16-3.4` (db `ehson`), `redis:7`, `minio` (+ a bucket-init container creating private bucket `ehson-private` and public bucket `ehson-public`). Healthchecks and named volumes.
3. `.env.example` for api, web, admin.
4. GitHub Actions `.github/workflows/ci.yml`: pnpm install, lint, test, build for JS apps; separate job for Flutter: `flutter analyze` + `flutter test`.
5. `packages/shared`: enums, types and the domain folder (filled in Milestone 2).

### Milestone 2 — Domain logic in `packages/shared/src/domain/` (pure TS, fully unit-tested)

**a) Money helpers** — tiyin `bigint`, formatting `12 500 000 so'm` for uz-Latn / uz-Cyrl / ru.

**b) Campaign state machine** (`campaign-state.ts`)

States:
`DRAFT → SUBMITTED → AUTO_CHECKED → REGISTRY_CHECKED → DOCS_VERIFIED → FIELD_VERIFIED → APPROVED → ANNOUNCED → COLLECTING → (FUNDED | EXPIRED) → CLOSED → REPORTED`
plus `REJECTED` (reachable from any pre-APPROVED state, requires a reason) and `SUSPENDED` (from ANNOUNCED/COLLECTING, requires a reason; can return to the previous state).

Rules:
- `REGISTRY_CHECKED` may be skipped (the family is not in the social registry); record `registryStatus: FOUND | NOT_FOUND | SKIPPED`.
- `APPROVED` requires the commission rule from AGENTS.md (≥3 votes, majority yes, ≥1 `RELIGIOUS_ADVISOR`).
- `ANNOUNCED → COLLECTING` only when `now >= announcedAt + 24h`.
- `COLLECTING → FUNDED` when collected ≥ target; `→ EXPIRED` when the deadline passes.
- `CLOSED` must produce a `closingSummary` (total collected, zakat portion, donor count) and set `summaryPublishDueAt = closedAt + 24h`.
- Export `canTransition(from, to, context)` and `transition(campaign, to, context)` returning a new object or a typed error.

**c) Priority score** (`priority.ts`), 0–100:
```
score = 35*urgency + 25*risk + 15*amountFactor + 15*verification + 10*fairness
urgency      = 1 - min(daysLeft, 90)/90            (daysLeft <= 0 → 1 while still collecting)
risk         = LIFE_THREATENING 1.0 | HEALTH 0.7 | LIVING_CONDITIONS 0.4 | OTHER 0.2
amountFactor = max(remainingRatio, nearCompletionBoost)  where nearCompletionBoost = 1 if 80% ≤ collected < 100%, else 0
verification = completedVerificationSteps / 5
fairness     = min(daysShown, 30)/30 * (1 - min(collectedRatio, 1))
```
Keep the weights in a config object. Tests for edge cases (deadline passed, 0 target guard, fully funded → score 0 and excluded from the feed).

**d) Zakat calculator** (`zakat.ts`, Hanafi):
- Inputs: cash, bank balances, gold grams, silver grams, trade goods value, receivables (expected to be repaid), debts due. Plus the gold price per gram and the silver price per gram.
- Nisab: by default the **lower** of gold (85 g) and silver (595 g) value, which is the common Hanafi position. Make the threshold mode configurable (`SILVER | GOLD | LOWER`) and mark the default `// TODO: confirm with Muslim Board`.
- Output: zakatable wealth, nisab value, `isObligatory`, zakat due = 2.5%, all in tiyin, plus a breakdown.
- Tests with concrete numbers.

**e) Donation rules** (`donation-rules.ts`): `ZAKAT` only to `zakatEligible` campaigns; donations only in `COLLECTING`; min amount 1 000 so'm; anonymous default true.

### Milestone 3 — API (`apps/api`, NestJS)

Prisma schema (PostgreSQL + PostGIS; use `Unsupported("geography(Point,4326)")` for locations and raw SQL for geo queries). Models at minimum:

`User` (phone, name, roles[]: DONOR | BENEFICIARY | VOLUNTEER | COMMISSION | RELIGIOUS_ADVISOR | ADMIN, locale, region, district, myidVerified), `Fund` (registered org: name, legal id, bank account, contacts), `Payee` (CLINIC | VENDOR | BENEFICIARY, bank details), `Campaign` (all fields needed by the state machine and priority score, `zakatEligible`, `category`, `riskLevel`, `targetTiyin`, `collectedTiyin`, `zakatCollectedTiyin`, `deadline`, `announcedAt`, `fundId`, `payeeId`, public display options: name shortened / face blurred), `CampaignDocument` (type, storage key, verified flag; never public), `VerificationStep` (step 1–5, verifier, result, note, gps, timestamp), `CommissionVote`, `Donation` (type SADAQA | ZAKAT | FITR | FIDYA | VAQF, amount, anonymous, provider, providerTxId, status PENDING | PAID | FAILED | REFUNDED), `Payout` (amount, payee, approvals by two different admins, status), `Report` (receipt | outcome | photo), `Mosque` (name, location, address, region, district, jumaTime, imam, womenSection, wudu, parking, accessible, source), `AuditLog`.

Modules & endpoints (all documented in Swagger at `/docs`):
- `auth`: phone + OTP login with a `MockSmsProvider` (OTP is logged in dev only), JWT access + refresh, role guard. A `MyIdProvider` interface with `MockMyIdProvider`.
- `campaigns`: public list (feed sorted by priority, filters: category, region, "urgent" = ≤7 days left), public detail (no private docs, respects display options), beneficiary create/submit, state transitions via domain functions.
- `verification`: commission endpoints — queue by state, record a verification step, upload/view documents (signed URLs, 5 min expiry), cast a vote.
- `donations`: create a donation → `PaymentProvider` interface (`MockPaymentProvider` + stub `ClickProvider`, `PaymeProvider`, `UzumProvider`) → webhook endpoint that marks it paid (idempotent by providerTxId) → updates campaign totals in a transaction.
- `payouts`: create, approve (two different admins), mark sent.
- `reports`: upload a report for a campaign; public list.
- `mosques`: `GET /mosques/nearby?lat&lng&radiusKm` using `ST_DWithin`, sorted by distance.
- `zakat`: `POST /zakat/calculate` using the shared function; gold/silver prices come from a `MetalPriceProvider` (mock + stub for the Central Bank of Uzbekistan), cached in Redis for 24h.
- `transparency`: public totals (collected, paid out, zakat portion, campaigns helped, beneficiaries count).
- Jobs (BullMQ): recompute priority scores every 15 min; auto-transition ANNOUNCED→COLLECTING and COLLECTING→EXPIRED; publish closing summaries.
- `AuditLog` written for every state transition, vote, payout approval and document view.
- Rate limiting, Helmet, CORS from env, structured logging with no PII.
- Seed: 1 fund, 3 payees, users for every role, 8 campaigns spread across states, ~15 **sample** mosques in Tashkent clearly named "Namuna masjid N" (do not invent real mosque data).
- Tests: e2e tests for the main flow — submit → verify steps → 3 votes → approve → announce → (time-travel 24h) → collect → donate via mock → webhook → funded → closed → summary.

### Milestone 4 — Mobile app (`apps/mobile`, Flutter)

Run `flutter create --org uz.ehson --platforms android,ios mobile` inside `apps/`. Riverpod, go_router, Dio, flutter_localizations + ARB files (uz-Latn default, uz-Cyrl, ru), Hive or Isar for offline cache.

Screens (bottom nav: Bosh sahifa · Namoz · Ehson · Zikr · Ko'proq):
1. **Bosh sahifa** — next-prayer countdown card, today's 5 times, "Shoshilinch ehson" horizontal list (from API), quick tiles for Zakot / Masjidlar / Tasbeh.
2. **Namoz** — times for the chosen/auto-detected city, computed **offline** with the `adhan` Dart package: Hanafi asr, calculation parameters in a config file with `// TODO: calibrate against the official Muslim Board timetable`; city list for all regions of Uzbekistan (bundled JSON with coordinates); local notifications per prayer with on/off and sound choice; qibla compass screen.
3. **Ehson** — feed sorted by priority with filters, campaign detail (progress bar, days left, verification badges ✓×5, fund info, reports), donate flow (amount, type, anonymous toggle) that calls the API and opens the mock payment.
4. **Zikr** — tasbeh counter (tap anywhere, vibration, targets 33/99/100, reset), zikr list (placeholder texts with the "tekshiruvda" badge), reminder scheduler.
5. **Zakot** — calculator form using the API (with an offline fallback using a ported Dart version of the same formula + its own tests).
6. **Masjidlar** — map + list of nearby mosques. Put the map behind a `MapView` abstraction; use `flutter_map` + OpenStreetMap tiles for dev, with a TODO for Yandex MapKit.
7. **Ko'proq** — language, font size (normal / large / extra large), city selection, notification settings, login (phone + OTP), about.

Design: clean, calm, green/white palette, large touch targets, works for elderly users. Accessibility: semantic labels, respects system text scale.

Tests: widget tests for tasbeh and zakat, unit tests for prayer-time config and the Dart zakat function.

### Milestone 5 — Web (`apps/web`) and Admin (`apps/admin`), Next.js App Router + Tailwind

**web** (public, SSR, i18n uz-Latn/uz-Cyrl/ru):
- `/` — hero, urgent campaigns, transparency totals, app download links (placeholders).
- `/ehson` — feed with filters; `/ehson/[id]` — campaign page with Open Graph tags for sharing in Telegram, the legally required pre-announcement block (purpose, target, deadline, fund account, contacts), progress, reports.
- `/shaffoflik` — transparency page.
- `/zakot` — web zakat calculator.

**admin** (auth required, role-based):
- Commission queue by state, campaign review page: documents viewer (signed URLs), verification steps form, vote panel showing the approval rule status.
- Payouts page with the two-person approval.
- Mosques CRUD, funds & payees CRUD.
- Audit log viewer.

### Final checks

- `pnpm lint && pnpm test && pnpm build` passes; `flutter analyze && flutter test` passes.
- `docker compose up` + migrate + seed + `pnpm dev` gives a working local system; README explains it step by step.
- No secrets, no real personal data, no invented religious texts.
- `docs/STATUS.md` written.
