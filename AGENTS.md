# AGENTS.md — ehson.uz

Instructions for AI coding agents (Codex, etc.) working in this repo. Read this fully before any change.

> **Full work plan, current backlog and work loop: [`CODEX.md`](CODEX.md). Read it fully and follow its loop.**

## What this project is

ehson.uz is a charity + daily-worship app for Uzbekistan:
1. **Ehson (core):** people in need apply → their need is verified in 5 steps → a verified campaign is published → donors give through a registered charity fund's account → spending is reported publicly.
2. **Ibodat (daily use):** prayer times (offline), qibla, tasbeh/zikr, zakat calculator, mosque finder. These bring users back daily.
3. **Yordam tarmog'i (later):** volunteers, SOS, blood donation.

Full product plan lives in `docs/` (Uzbek). `docs/02-funksiyalar.md` and `docs/03-huquqiy-va-hamkorlar.md` are the source of truth for business rules.

## Monorepo layout

```
apps/
  api/      NestJS + Prisma + PostgreSQL/PostGIS + Redis/BullMQ
  web/      Next.js (App Router) — public site: campaign pages, transparency
  admin/    Next.js (App Router) — commission & admin dashboard
  bot/      grammY — Telegram commands and campaign channel publication
  mobile/   Flutter — Android + iOS
packages/
  shared/   TypeScript types, enums, constants, pure domain functions shared by api/web/admin
docs/       product docs (do not rewrite unless asked)
infra/      docker-compose and local infra
```

JS/TS workspaces: **pnpm** + **Turborepo**. Flutter app is managed separately with `flutter` CLI.

## Commands

```
pnpm install
docker compose -f infra/docker-compose.yml up -d     # PostGIS, Redis, S3 storage
pnpm --filter api prisma migrate dev
pnpm --filter api prisma db seed
pnpm dev                 # api + web + admin + bot
pnpm lint && pnpm test && pnpm build
cd apps/mobile && flutter pub get && flutter analyze && flutter test
```

Keep these commands working. If you change them, update this file and README.md.
The prayer calendar comparison tool runs from `apps/mobile` with
`dart run tool/compare_prayer_times.dart <cityId> <dataset.json>`.
Container builds, TLS setup and snapshot restore checks are documented in [docs/deploy.md](docs/deploy.md).

## Non-negotiable business rules (Uzbek law + project ethics)

1. **Money never goes to a private person's card on behalf of someone else.** Uzbek law (O'RQ-1083, 2025) lets individuals collect only for themselves or close relatives. Donations go to a registered organization's account (`Fund`). Payouts go preferably directly to a clinic/vendor (`Payee`), not the beneficiary.
2. **Pre-announcement:** a campaign must be publicly announced (purpose, target amount, deadline, fund account, contacts) **at least 24 hours before** it starts accepting donations. Enforce in the state machine (`ANNOUNCED` → `COLLECTING` only after 24h).
3. **Closing report:** within 24 hours of a campaign closing, the total collected must be published automatically.
4. **Zakat is segregated.** Donations of type `ZAKAT` may only go to campaigns with `zakatEligible = true`, and are tracked separately in all totals.
5. **Anonymous by default.** Donor identity is hidden publicly by default. **No public leaderboards** of donors.
6. **Commission approval:** a campaign is approved only with ≥3 commission votes, a majority "yes", and at least one voter with role `RELIGIOUS_ADVISOR`.
7. **Two-person rule** for payouts: two different admins must approve a payout.
8. **Personal & medical data:** stored in a private bucket, served only via short-lived signed URLs to authorized roles. Never log document contents, passport data, or phone numbers. Production hosting must be in Uzbekistan (data localization law) — keep storage/DB endpoints configurable, no hard-coded foreign cloud.
9. **Religious text** (duas, zikr, hadith) must pass official review. Any religious content you add is placeholder data, marked with `reviewStatus: "PENDING_EXPERTISE"` and shown with a small "tekshiruvda" badge. Never invent hadith or Quran translations — use clearly labeled placeholders.
10. **Money** is stored as integer **tiyin** (`BigInt`), never floats. Currency UZS.

## Code conventions

- TypeScript `strict: true` everywhere. No `any` unless commented why.
- API: NestJS modules per domain, DTOs validated with `class-validator`, OpenAPI via `@nestjs/swagger` at `/docs`.
- Pure domain logic (priority score, zakat calculation, campaign state machine) lives in `packages/shared/src/domain/` with unit tests — no framework imports there.
- External services (MyID, Click, Payme, Uzum, gold price, SMS, maps) are behind interfaces with a `Mock*` implementation used in dev/tests. Real adapters are stubs with `TODO` until credentials exist.
- i18n from day one: `uz-Latn` (default), `uz-Cyrl`, `ru`. No hard-coded user-facing strings.
- Flutter: Riverpod for state, go_router for navigation, Dio for HTTP, feature-first folders (`lib/features/<feature>/`).
- Tests: Jest (api, shared), Vitest or Jest (web/admin), `flutter test` (mobile). Every domain function gets tests.
- Secrets only via env vars; maintain `.env.example` files. Never commit real keys.
- Small, focused commits with clear messages.

## Out of scope unless explicitly asked

SOS mode, prayer-discipline mode (app blocking / pose detection), Islamic bank card, real MyID/payment integration, blood donation, in-kind donations.
