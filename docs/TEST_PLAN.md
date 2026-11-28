# Test plan

Run the app tests and the voice-engine tests:

```sh
npm run typecheck
npm test
npm exec vitest -- run --config src/voice/vitest.config.ts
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
| 8 | Supabase anonymous sign-in and owner-scoped insert | Automated with mocked SDK transport | `tests/integration/supabaseRepository.test.ts` | 2 |
| 9 | Microphone permissions, unsupported browser, audio coordination | Automated adapter tests | `src/voice/voice.test.ts` | 1 |

A real-browser microphone check and tests against an actual Supabase project remain
manual environment checks; mocks do not establish provider or RLS behavior.

## Supabase checks

- [ ] Apply `supabase/migrations/20261128000000_voxseva_visits.sql` in a test project
- [ ] Run `supabase/seed.sql` and confirm the three fictional profiles
- [ ] Enable Anonymous Sign-Ins and verify connected-mode sign-in
- [ ] Verify two anonymous accounts cannot see each other's visits
- [ ] Verify visit insert and read under RLS
- [ ] Verify the same owner/submission pair is stored once

## Manual checks

On Chrome desktop and Android (see the README):

- [ ] The patient list loads and Kannada text displays correctly
- [ ] A visit survives a page refresh
- [ ] Microphone denied: a clear message appears
- [ ] No internet: a clear message appears
