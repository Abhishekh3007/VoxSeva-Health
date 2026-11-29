# Integration validation

## Executed results — 29 November 2026

| Check | Actual result |
|---|---|
| TypeScript type-check | Passed |
| Automated tests with V8 coverage | 129 passed, 10 files, no skipped tests |
| Production build using configured Supabase settings | Passed |
| Explicit no-credentials production build (`npm run build:demo`) | Passed |
| Docker build using the existing Dockerfile | Passed, including clean `npm ci` inside Node 20 Alpine |
| No-credentials Docker Compose startup | Healthy; nginx served the real React bundle at `http://localhost:3000` |
| Docker static serving | Production JS and SPA route returned 200; manifest name matched; a missing asset returned 404 |
| Docker browser workflow with real IndexedDB | Passed: P102, BP 120/80, glucose 110, simulated voice correction to 115, fasting context, confirmed follow-up 2026-12-04, summary confirmation, explicit save |
| Real browser page refresh and retrieval | Passed: reopened BP 120/80, glucose 115 mg/dL, fasting context, visit date 2026-11-29, follow-up 2026-12-04 |
| Connected React + real Supabase SDK with simulated HTTP and Auth session | Passed independently: same visit/correction/confirmation/retrieval workflow; transport rejects requests without the worker bearer token |
| Connected save failure | Automated pass: denied insert produces an error, no success screen and no local fallback; corrections and same-submission retries work |
| Mode selection after reload | Automated and real-browser pass: explicit demo choice persists and can switch back to configured Supabase |
| Live configured Supabase, unauthenticated requests | Both `patients` and `visits` rejected reads: HTTP 401 / PostgreSQL `42501` permission denied |
| Live authenticated Supabase save/read and cross-worker RLS | Not executed: no authenticated worker session or test credentials were available |
| Real microphone recognition, Google OAuth, email confirmation, Android | Not executed; require a user/device/provider session |

The browser correction check delivered a simulated finalized Web Speech event through
the UI microphone control. It exercised the real adapter, reducer, React UI, browser
IndexedDB, and page reload. It did **not** establish live audio recognition accuracy.
Automated IndexedDB tests use fake-indexeddb; the Docker browser used browser IndexedDB.
The Supabase HTTP fixture is not a database and does not prove deployed RLS behavior.

The current Vite build emits a nonblocking warning about a config import without a
file extension and a future default config loader; both builds complete successfully.

Saved visits survive refresh. Unconfirmed drafts and raw utterance logs stay in
memory and are intentionally not restored. No raw audio is stored.

Run the complete suite (the default test configuration includes the voice engine):

```sh
npm run typecheck
npm run test:coverage
npm run build
npm run build:demo
docker compose --env-file .env.example up --build -d --wait
```

## Required tests

| # | Area | Status | Where | Owner of the feature |
|---|---|---|---|---|
| 1 | Application startup and complete typed workflow | Automated | `tests/integration/app.test.tsx` | 2 |
| 2 | Patient lookup and fictional P102 profile | Automated | `tests/integration/storage.test.ts` | 2 |
| 3 | English/Kannada parsing and visit dictation | Automated | `src/voice/voice.test.ts` | 1 |
| 4 | Patient confirmation, clarification, and correction | Automated | `src/voice/voice.test.ts` | 1 |
| 5 | Confirmed visit save and validation | Automated | `tests/integration/storage.test.ts` | 2 |
| 6 | Duplicate submission protection | Automated | `tests/integration/storage.test.ts` | 2 |
| 7 | IndexedDB persistence and visit retrieval | Automated with simulated IndexedDB | `tests/integration/storage.test.ts` | 2 |
| 8 | Password validation, email registration, and Google OAuth request | Automated with mocked SDK | `tests/integration/authScreen.test.tsx` | 2 |
| 9 | Authenticated Supabase owner-scoped insert; anonymous-session rejection | Automated with mocked SDK transport | `tests/integration/supabaseRepository.test.ts` | 2 |
| 10 | Microphone permissions, unsupported browser, audio coordination | Automated adapter tests | `src/voice/voice.test.ts` | 1 |
| 11 | P102 voice correction, confirmations, and full retrieval in both modes | Automated, simulated recognition and Supabase transport | `tests/integration/voiceWorkflow.test.tsx` | Integration |
| 12 | Failed saves, retries, concurrent turns, and remembered mode choice | Automated | `tests/integration/voiceWorkflow.test.tsx` | Integration |
| 13 | Empty, partial, and invalid credentials | Automated | `tests/unit/configuration.test.ts` | Integration |
| 14 | Measurement validity and date-order clarification before save | Automated | `tests/unit/confirmation.test.ts` | Integration |

A real-browser microphone check and tests against an actual Supabase project remain
manual environment checks; mocks do not establish provider or RLS behavior.

## Supabase checks

- [ ] Apply both Supabase migrations in timestamp order in a test project
- [ ] Run `supabase/seed.sql` and confirm the three fictional profiles
- [ ] Enable Email and Google providers; configure OAuth and app redirect URLs
- [ ] Verify email confirmation and Google OAuth callback in the test project
- [ ] Verify two worker accounts cannot see each other's visits
- [ ] Verify visit insert and read under RLS
- [ ] Verify the same owner/submission pair is stored once

## Manual checks

On Chrome desktop and Android (see the README):

- [ ] The patient list loads and Kannada text displays correctly
- [x] Saved P102 visit survives a real Docker browser page refresh and reopens completely
- [ ] Microphone denied: a clear message appears
- [ ] No internet: a clear message appears
