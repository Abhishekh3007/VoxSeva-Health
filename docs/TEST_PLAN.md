# Integration validation

## Current correction audit — 29 November 2026

The results in this section supersede the older implementation results below.
The release is **not fully verified** until real Kannada audio and authenticated
Supabase checks pass. Source code and simulated events do not establish either.

### Implementation findings and corrections

The original local checkout was clean on `main`, matching its tracked branch. Work
was performed on `fix/kannada-verified-visit`, preserving the existing application.

| Area audited | Finding and current result |
|---|---|
| Existing patient flow | Patient and summary confirmation existed. Added exact spoken ID normalization and made ID entry the default instruction. No registration or government portal integration. |
| Kannada conversation | Previously English by default, with English-only error/retry branches. Both app and reducer now default to `kn-IN`; core prompts, errors, read-back, corrections, dates, and success feedback have Kannada equivalents. |
| Measurements | Existing validity and ambiguity guards retained. Added Kannada `ಬೈ`, random-context spellings, zero-word variants, `ಮಾಡು` correction, and the Kannada save phrase. No diagnosis is generated. |
| General notes | Previously collected transiently and stripped before persistence. Added reviewed `visitNotes` through confirmation snapshot, validation, IndexedDB, Supabase serialization, review, and saved-record display. Explicit notes mentioning medicines remain unstructured. |
| Unrecognized observations | Explicit notes and separate unstructured clauses are preserved. Otherwise the assistant explains that extra information was not recorded and requests a new `ಟಿಪ್ಪಣಿ` / `Note` turn. Notes over 10,000 characters are rejected explicitly without erasing earlier notes. |
| Storage failure | Existing no-success-on-failure, no silent local fallback, owner assignment, and same-submission retries retained and tested. |
| Kannada TTS | Installed-voice detection updates on `voiceschanged`; absent voices are clearly labeled text-only. English audio is not used as Kannada. Current browser has five English voices and no Kannada voice. |
| Audio feedback prevention | Existing shared audio coordinator stops recognition before speaking, drops late recognition events, and blocks synthesis when recognition cannot stop. Simulated adapter regression tests pass. |

Changed implementation paths: [`App.tsx`](../src/App.tsx),
[`conversation.ts`](../src/voice/conversation.ts), [`parser.ts`](../src/voice/parser.ts),
[`speaker.ts`](../src/voice/speaker.ts), [`types.ts`](../src/voice/types.ts),
[`contracts.ts`](../src/shared/contracts.ts),
[`localization.ts`](../src/shared/localization.ts),
[`validateVisit.ts`](../src/shared/validateVisit.ts),
[`supabaseRepository.ts`](../src/lib/data/supabaseRepository.ts),
[`client.ts`](../src/lib/supabase/client.ts), [`app.css`](../src/styles/app.css),
and the additive [`notes migration`](../supabase/migrations/20261129000000_preserve_visit_notes.sql).
The existing IndexedDB repository already stores validated visit objects, so preserving
the new field in shared validation fixes its data loss without a database reset.

### Actual validation

| Check | Observed result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test -- --reporter=dot` | PASS: 154 tests across 11 files; no skipped tests |
| `npm run build:demo` | PASS; existing nonblocking Vite future config-loader warning remains |
| Editor diagnostics and `git diff --check` | PASS |
| No-key Docker Compose | PASS: `docker compose --env-file .env.example -p voxseva-health up --build -d --wait`; healthy service on port 3000, with empty Supabase build arguments |
| Docker HTTP | Main page 200, production JavaScript 200, SPA route 200, missing asset 404 |
| Real browser IndexedDB | PASS using typed Kannada responses: exact spoken-ID text → identity confirmation → BP 120/80 and glucose 110 → random context → exact 2026-12-04 follow-up confirmation → Kannada note → glucose correction to 115 → new summary confirmation → explicit save. After a real reload the full record, note, and date reopened. |
| Simulated microphone events | PASS through React and both repositories: `kn-IN` requested, patient-ID words, Kannada measurements/correction, save guards, notes, remount/retrieval, failed save, retry, concurrent-turn blocking |
| Supabase SDK serialization | PASS with mocked HTTP: owner, patient ID, measurements, context, dates, and `visit_notes` preserved; anonymous sessions rejected |
| Live Supabase anonymous requests | PASS: both `patients` and `visits` returned HTTP 401 / PostgreSQL `42501` using only the configured public key |
| Live authenticated Supabase save/read and two-worker isolation | NOT TESTED: no authenticated test-worker sessions available. SQL policies reviewed; transport mocks do not prove deployed RLS. |
| New notes migration applied to live Supabase | NOT EXECUTED. Apply all three migrations in timestamp order before using this build in connected mode. |
| Real microphone Kannada / mixed-language recognition | NOT TESTED. Recognition API and microphone API exist, but actual Kannada audio was not supplied. |
| Audible Kannada TTS | NOT TESTED / unavailable on current browser: installed voices are English only. The installed Kannada voice selection test uses simulated synthesis. |

### Speech fallback investigation

The worker account sign-in screen and expandable provider diagnostics still use
English; the main Kannada patient/visit workflow is localized.

No bundled `.mp3`, `.wav`, or `.ogg` Kannada prompt recordings exist in this repository.
A feasible no-key fallback is to record core fixed prompts with a Kannada speaker,
obtain redistribution rights (for example an explicit CC0 grant), bundle those files,
and play them through the existing audio coordinator. Such files were not invented
or downloaded with unverified licensing. Fixed recordings alone cannot speak arbitrary
patient identities, measurements, dates, or notes, so compatible Kannada TTS is still
needed for complete dynamic read-back. The practical current path is to install/enable
a Kannada TTS voice on the target device and verify the browser exposes it as `kn` or
`kn-IN`. The app honestly remains text-only when no matching voice exists.

### Submission status and remaining deliverables

- Public repository confirmed through GitHub metadata:
  <https://github.com/Abhishekh3007/VoxSeva-Health> (`visibility: public`).
- More than 300 substantive source lines: 1,080 nonblank, non-comment lines in the
  app, conversation reducer, and parser alone. This count does not establish authorship.
- Working Compose, port 3000, no-secret startup, and [`.env.example`](../.env.example): verified.
- Real Kannada voice-first device demonstration: pending the microphone and audio checks above.
- Demo video of at most three minutes: no video file or link supplied/found; pending.
- Readable PDF pitch deck covering required sections: no PDF supplied/found; pending.
  The official required section list was not supplied and has not been verified.
- Optional deployed live link: none supplied/found; localhost is not a public deployment.
- Deadline supplied by the task: 30 November 2026, 11:59 PM IST; not independently verified.

### Physical-device acceptance procedure

Use a compatible device over localhost or HTTPS. Confirm a Kannada voice is actually
audible, not merely listed. Use the README Kannada turns through the real microphone;
do not inject speech events. Record device/browser, recognized transcript for each
turn, actual Kannada spoken replies, correction from 110 to 115, both confirmations,
saved notes after refresh, mixed medical terminology, and whether the assistant's
speech leaks into recognition. Test denied permission, unknown ID, no internet,
save failure, and a missing Kannada voice. Mark each separately PASS/FAIL/NOT TESTED.

## Earlier implementation evidence (before this correction)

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
