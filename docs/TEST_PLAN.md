# Integration validation

## Current workflow audit — 30 November 2026

This section supersedes historical results and workflows below. This was an
existing dirty working tree: the team's changes were retained/adapted, including
the untracked demo-patient migration. The pre-existing project-structure document
was not edited by this implementation.

### Local evidence

| Check | Current result |
|---|---|
| TypeScript | PASS: `npm run typecheck` |
| Vitest | PASS: 174 tests across 12 files; no skipped tests |
| SQL engine | PASS: 50 tests execute all real migrations in PGlite, with simulated Supabase Auth roles/JWT |
| Playwright | PASS: 16 cases across desktop Chrome and Pixel 7 viewport emulation; recognition/synthesis and connected HTTP are simulated |
| Production build | PASS; connected bundle emits a nonblocking >500 kB chunk warning |
| Clean no-key Docker build | PASS before the final timeout/language-selector refinements: `--no-cache` and explicitly empty public build arguments |
| Final Docker run | BLOCKED: Docker config/API permission denied after session policy stopped allowing escalation; runtime/health/browser smoke not completed |
| Editor diagnostics | No errors found |
| Diff whitespace | PASS with normal repository CRLF handling; Git emits line-ending normalization warnings |

Coverage includes exact Kannada/English spoken ID parsing, wrong or partial names
and “yes” after a valid ID, no name disclosure before verification, three
categories without vitals, conditional glucose context, optional skips,
correction invalidation, voice-only confirmation, separate submit, SDK transport
abort/lost-response retry, no duplicate records, expiry re-verification, immutable
linked corrections, and retrieval after remount/refresh. Existing parser, date,
speech-adapter and audio-coordination regressions remain.

SQL checks cover signed-out, anonymous, inactive/unapproved and two approved
identities; no self-approval or direct writes; worker/patient/submission proof
binding and expiry; same-ID payload conflicts; per-worker reads; corrected BP
constraints; legacy-row retention; and restricted auth-user deletion.
PGlite is a real local PostgreSQL engine but cannot establish hosted deployment.

### Hosted evidence (read-only, public key, no patient data printed)

`node scripts/probe-hosted.mjs` inspected the project configured locally:

| Request | Observed result |
|---|---|
| Anonymous registry SELECT | HTTP 401, code 42501: denied |
| Anonymous call to new scoped ID RPC | HTTP 404, code PGRST202: function not deployed; this is not a passed authorization test |
| Public Auth settings | HTTP 200; disable_signup=false, anonymous_users=false |

The hosted project still needs the workflow migration and public sign-ups
disabled by its administrator. There are no approved/unapproved account
credentials or privileged migration credentials available in this session.
No hosted record was written and no two-worker hosted isolation claim is made.

### Hosted acceptance checklist

After deploying all migrations, provision two approved ASHA test accounts A/B
and an unapproved non-anonymous account C. Use fictional patients only.

- [ ] A and B enter the workspace; C cannot verify IDs/names, read records or save.
- [ ] Signed-out and anonymous sessions cannot read registry rows or call protected RPCs.
- [ ] A resolves P102; wrong name and “yes” fail; correct seeded alias yields a proof.
- [ ] B cannot submit with A's proof; wrong patient/submission UUID also fails.
- [ ] A saves each category, including one without vitals. Server supplies owner/time.
- [ ] An identical retry returns the same record; altered same-ID payload is rejected.
- [ ] B cannot read A's visit by ID or list query. Direct insert/update/delete is denied.
- [ ] Refresh/relogin as A retrieves the saved record. A linked correction appends.
- [ ] Deactivate A and confirm reading/verifying/saving is refused immediately.
- [ ] Auth-user deletion cannot cascade away visits. Do not delete production accounts for a test.
- [ ] Disable public signup; keep it disabled after any Auth configuration changes.

### Physical Android checklist — still outstanding

- [ ] Record Android version, Chrome version, installed Kannada voice and connection.
- [ ] HTTPS/localhost and microphone permission; spoken Kannada/English digits and names.
- [ ] Hear Kannada replies audibly, including the complete read-back, without English fallback.
- [ ] Exercise mixed-language measurements, ambiguous values and wrong-name rejection.
- [ ] Verify no self-transcription/feedback and safe interruption between replies and listening.
- [ ] Denied permission, no speech, network loss, text-only TTS notice and typed fallback.
- [ ] Complete voice confirmation + separate submit + saved-record retrieval on the device.
- [ ] Evaluate an optional server-backed Kannada provider only if device results justify it.

To repeat the container check outside the restricted sandbox, build the final
no-key image using the README command, run it on localhost:3300, then execute
`node scripts/smoke-container.mjs`. It checks Kannada default, labelled demo,
ID/name gating and absence of Supabase requests; it does not test real audio.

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
