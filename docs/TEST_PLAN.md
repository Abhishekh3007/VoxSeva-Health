# Integration validation

```sh
npm run typecheck
npm test            # unit, integration, voice and database tests
npm run test:e2e    # real-browser tests (first: npx playwright install chromium)
```

GitHub runs all of them, plus a Docker start without `.env`, on every pull request.

## Required tests

| # | Area | Automated in | Browser test |
|---|---|---|---|
| 1 | Application startup | `tests/integration/app.test.tsx`, CI `docker` job | Yes |
| 2 | Patient lookup | `tests/integration/storage.test.ts` | Yes |
| 3 | English visit dictation | `src/voice/voice.test.ts`, `tests/unit/parser.test.ts` | Yes |
| 4 | Mixed Kannada-English parsing | `src/voice/voice.test.ts`, `tests/unit/parser.test.ts` | No |
| 5 | Patient confirmation | `src/voice/voice.test.ts` | Yes |
| 6 | Missing measurement clarification | `src/voice/voice.test.ts` | No |
| 7 | Measurement correction | `src/voice/voice.test.ts` | Yes |
| 8 | Confirmed visit saving | `tests/integration/storage.test.ts` | Yes |
| 9 | Unconfirmed visit rejection | `tests/integration/storage.test.ts`, `src/voice/voice.test.ts` | No |
| 10 | Duplicate submission protection | `tests/integration/storage.test.ts`, `supabaseSql.test.ts` | No |
| 11 | IndexedDB persistence after refresh | `tests/integration/storage.test.ts` | Yes |
| 12 | Supabase repository with a mocked SDK | `tests/integration/supabaseRepository.test.ts` | No |
| 13 | Microphone permission failure | `src/voice/voice.test.ts` | Yes |
| 14 | Unsupported browser | `src/voice/voice.test.ts` | Yes |

## What the browser tests cover, and what they do not

`tests/e2e/voice.spec.ts` runs the real build in Chrome at desktop and Android screen
sizes, with the app's own speech adapter and real IndexedDB. The **recognition engine is
a stand-in**, because Chrome's engine needs a microphone and Google's online service.
Real speech, spoken replies and a real phone are covered only by the manual checks.

## Database tests

`tests/integration/supabaseSql.test.ts` runs the migrations and seed in an in-process
Postgres with stand-ins for Supabase's auth schema and roles. It checks access rules,
isolation between two workers, anonymous-session rejection and constraints. It does not
test the hosted project.

**Known bug:** the database accepts a blood pressure with only one number (the app
rejects it before saving). A new migration should replace `visits_bp_pair`:

```sql
alter table public.visits drop constraint visits_bp_pair;
alter table public.visits add constraint visits_bp_pair check (
  (bp_systolic is null and bp_diastolic is null)
  or (bp_systolic is not null and bp_diastolic is not null
      and bp_systolic between 40 and 300 and bp_diastolic between 20 and 200
      and bp_systolic > bp_diastolic)
);
```

## Hosted Supabase checks

Checked on 2026-11-28 with the public key only:

- [x] The `patients` and `visits` tables exist
- [x] Signed-out visitors are refused on both tables
- [ ] Both migrations and `seed.sql` applied (needs a signed-in check)
- [ ] A worker can save and read a visit
- [ ] Two accounts cannot see each other's visits
- [ ] A repeated submission is stored once
- [ ] Email sign-up works (it failed with `email rate limit exceeded`)
- [ ] Google sign-in works (the provider is currently **not enabled**)

## Manual checks

| Check | Chrome desktop | Android Chrome |
|---|---|---|
| Patient list and Kannada text display | ☐ | ☐ |
| Full visit by real microphone, including a spoken correction | ☐ | ☐ |
| Spoken replies | ☐ | ☐ |
| Microphone denied: clear message | ☐ | ☐ |
| No internet: clear message | ☐ | ☐ |
| Visit survives a page refresh | ☐ | ☐ |
