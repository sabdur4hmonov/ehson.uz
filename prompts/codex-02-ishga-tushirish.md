# Codex prompt #2 — Make it run, fix review findings

> Codex'ni **internet (network) ruxsati yoqilgan** holda ishga tushiring — npm, pub.dev va Docker kerak bo'ladi.

---

## PROMPT

The foundation from `prompts/codex-01-asos.md` is written but was never installed, built or run end-to-end. Your job now: make everything actually run, then fix the review findings below. Read `AGENTS.md` and `docs/STATUS.md` first.

### Part A — Make it run (do this first, don't skip any step)

1. `pnpm install` → commit `pnpm-lock.yaml`. In CI switch to `pnpm install --frozen-lockfile`.
2. `cd apps/mobile && flutter pub get` → commit `pubspec.lock`. Run `flutter gen-l10n` if needed.
3. `docker compose -f infra/docker-compose.yml up -d`. The MinIO healthcheck uses `curl`, which recent MinIO images may not include — if it fails, switch to `mc ready local` or another check that works, and make sure `bucket-init` completes.
4. Create `apps/api/.env` from `.env.example` with generated 32+ char secrets (do not commit it). `prisma migrate dev`, `prisma db seed`.
5. Run and fix until green: `pnpm lint`, `pnpm test` (including the API e2e test against the real PostGIS DB), `pnpm build`, `flutter analyze`, `flutter test`.
6. Start `pnpm dev` and smoke-test: Swagger at `/docs`, `GET /campaigns`, `GET /mosques/nearby?lat=41.31&lng=69.28&radiusKm=10`, web home page, admin login with a seeded admin via mock OTP.
7. Commit in small steps (`chore: lockfiles`, `fix(api): ...`, etc.). If git refuses to write (`index.lock`), stop and report it — don't work around it.

### Part B — Review findings to fix

**B1. Beneficiaries cannot upload documents (blocking bug).**
`POST /verification/:id/documents` is restricted to COMMISSION/RELIGIOUS_ADVISOR/ADMIN, so an applicant can create a campaign but cannot attach a medical report. Add `POST /campaigns/:id/documents` for the campaign owner (role BENEFICIARY, owner check, only in DRAFT/SUBMITTED/AUTO_CHECKED/REGISTRY_CHECKED, same signed-PUT flow, size/type limits: pdf/jpg/png/heic, ≤ 15 MB). Owners can list their own document metadata but never get view URLs for other campaigns. Add the upload step to the mobile "ariza" flow if one exists; if the mobile app has no application flow yet, add a minimal one (create → upload docs → submit) behind MyID-verified accounts.

**B2. Paid money can be lost on late callbacks (money bug).**
In `donations.ts` `callback()`, if a payment is confirmed after the campaign stopped collecting (funded by others, expired, suspended), it throws `COLLECTION_CLOSED` and the donation stays `PENDING` although the provider already took the money. Fix:
- Add donation status `PAID_UNALLOCATED` (Prisma enum + migration).
- A confirmed payment is **always recorded** (idempotent). If the campaign can still accept it → `PAID` and update totals as now. Otherwise → `PAID_UNALLOCATED`, totals untouched, audit log entry.
- Admin endpoint + admin page to resolve unallocated donations: refund (`REFUNDED`) or reallocate to another COLLECTING campaign (respect zakat rules; ZAKAT can only go to zakatEligible campaigns). Two-person rule like payouts.
- Accept overshoot: a payment that pushes the campaign over target is still `PAID`; the campaign moves to FUNDED. Show overshoot in the closing summary.
- Call the payment provider's `create()` **outside** the serializable DB transaction (create the PENDING donation first, then call the provider, then store `providerTxId`/URL).
- Tests for all of this.

**B3. Conflict of interest.**
A user must not verify, vote on, approve payouts for, or be the payee contact of a campaign where they are the beneficiary. Enforce in verification step, vote, payout approve. Add tests.

**B4. Prayer times must match the official timetable.**
Currently `muslim_world_league` + Hanafi with a TODO. Users will compare with the official Muslim Board timetable and lose trust if minutes differ.
- Add support for an **official timetable dataset**: `assets/prayer_times/<cityId>/<year>.json` (date → fajr, sunrise, dhuhr, asr, maghrib, isha). When a dataset exists for the city/date, use it; otherwise fall back to calculation.
- Make calculation parameters (fajr angle, isha angle, per-prayer minute adjustments) a per-city config so they can be calibrated.
- Add a small script `apps/mobile/tool/compare_prayer_times.dart` that prints the difference in minutes between calculated times and a dataset file, so calibration can be checked.
- Do not scrape or bundle third-party timetables; leave the dataset folder with a README explaining the format and that data must come from the Muslim Board with permission. Include one clearly marked sample file with obviously fake data for tests only.
- Show sunrise (quyosh chiqishi) as well — it's needed to know when fajr ends.

**B5. City list too small.**
`assets/cities.json` has only 14 regional centers. Extend the schema to `{ id, region, nameLatn, nameCyrl, nameRu, lat, lng }` and include all regional centers plus all district centers (tuman markazlari) of Uzbekistan. Coordinates must be real; if you are not confident about a coordinate, leave the district out and list it in `docs/STATUS.md` instead of guessing. City picker: search + grouped by region.

**B6. Production readiness notes (small).**
- `HOST` default `127.0.0.1` → document that physical phones need `HOST=0.0.0.0` and the LAN IP in the mobile API base URL config; make the mobile base URL configurable via `--dart-define=API_URL=...`.
- `app.set('trust proxy', ...)` configurable via env so rate limiting works behind a reverse proxy.
- OTP login is fully disabled when `NODE_ENV=production` because only the mock SMS provider exists — keep it that way, but add an `SmsProvider` stub for a real Uzbek SMS gateway (e.g. Eskiz or Playmobile) with TODO, selected by env.

### Done when

- Every command in Part A passes on a clean machine following README.md alone.
- B1–B6 implemented with tests.
- `docs/STATUS.md` updated: what was verified by actually running it, what is still stubbed, remaining TODOs.
- All work committed.
