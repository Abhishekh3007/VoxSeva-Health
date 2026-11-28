# Test plan

Run `npm run typecheck && npm test`.

## Required tests

| # | Area | Status | Where | Owner of the feature |
|---|---|---|---|---|
| 1 | Application startup | Automated | `tests/integration/app.test.tsx`, CI `docker` job | 3 |
| 2 | Patient lookup | Automated (demo storage) | `tests/integration/storage.test.ts` | 2 |
| 3 | English visit dictation | Not built | `tests/pending.test.ts`; parser cases skipped | 1 |
| 4 | Mixed Kannada-English parsing | Skipped until the parser exists | `tests/unit/parser.test.ts` | 1 |
| 5 | Patient confirmation | Not built | `tests/pending.test.ts` | 1 |
| 6 | Missing measurement clarification | Not built | `tests/pending.test.ts` | 1 |
| 7 | Measurement correction | Not built | `tests/pending.test.ts` | 1 |
| 8 | Confirmed visit saving | Automated (demo storage) | `tests/integration/storage.test.ts` | 2 |
| 9 | Unconfirmed visit rejection | Automated (demo storage) | `tests/integration/storage.test.ts` | 2 |
| 10 | Duplicate submission protection | Automated (demo storage) | `tests/integration/storage.test.ts` | 2 |
| 11 | IndexedDB persistence after refresh | Automated with a simulated IndexedDB | `tests/integration/storage.test.ts` | 3 |
| 12 | Supabase repository with a mocked SDK | Not built | `tests/pending.test.ts` | 2 |
| 13 | Microphone permission failure | Not built | `tests/pending.test.ts` | 1 |
| 14 | Unsupported browser | Not built | `tests/pending.test.ts` | 1 |

A real-browser test of the microphone path is also pending.

## Gated tests

Real parser cases are skipped while `PARSER_READY` is `false` in
`tests/unit/parser.test.ts`. Set it to `true` with the parser.

## Supabase checks (with Developer 2, none done yet)

- [ ] SQL migration runs
- [ ] Fictional patients are seeded
- [ ] Anonymous sign-in works
- [ ] Row Level Security rules are correct
- [ ] Two anonymous accounts cannot see each other's data
- [ ] Insert and read work
- [ ] A repeated submission is stored once

## Manual checks (none done yet)

On Chrome desktop and on Android (see the README):

- [ ] The patient list loads and Kannada text displays correctly
- [ ] A visit survives a page refresh
- [ ] Microphone denied: a clear message appears
- [ ] No internet: a clear message appears
