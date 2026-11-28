# Contracts

The types in [`src/shared/contracts.ts`](../src/shared/contracts.ts) are the source of
truth for the shared interfaces. Change them only in a pull request that the whole team
has seen.

## Who owns what

| Developer | Area | Files |
|---|---|---|
| 1, voice | Speech, parsing, conversation, spoken replies | `src/voice/` |
| 2, app and data | Screens, styles, Supabase repository, SQL | `src/App.tsx`, `src/styles/`, `src/lib/`, `supabase/` |
| 3, DevOps and QA | Setup, shared types, Docker, CI, tests, documents | the rest |

## Types

| Type | Meaning |
|---|---|
| `Patient` | `id`, display name, `nameEn`, optional `age`, `village` |
| `VisitDraft` | A visit being dictated; fields fill up over several turns |
| `ConfirmedVisit` | A draft the worker confirmed; has `confirmedAt` |
| `Visit` | A stored visit; adds `id` and `savedAt` |
| `ConversationSession` | Voice status, language, current draft, patient confirmation |
| `TurnResult` | Next session, spoken reply, and the visit to save once confirmed |
| `VisitRepository` | Patient listing/lookup, visit save, visit listing and retrieval |

## Rules

### Voice (Developer 1)

- A turn takes the current `ConversationSession` and a transcript and returns a `TurnResult`.
- Create `draft.submissionId` once per draft with `crypto.randomUUID()`. Keep it across
  corrections and retries.
- Set `confirmedVisit` only on the turn where the worker confirms.
- Report speech problems through `failure` (`unsupported`, `permission-denied`,
  `no-speech`, `network`, `unknown`).
- `parseUtterance(text)` in `src/voice/parser.ts` never throws and returns the input in `raw`.

### Storage (Developer 2)

- Call `validateVisit` (`src/shared/validateVisit.ts`) before storing anything. It rejects a
  visit without `confirmedAt`, `submissionId`, `patientId`, a real `visitDate` and at least
  one positive measurement. `bp` needs both numbers. Glucose uses `mg/dL`.
- No clinical range check exists yet.
- Saving the same `submissionId` again returns the stored visit. In Supabase, give
  `submission_id` a unique constraint.
- `listVisits` returns the newest `visitDate` first, then the newest `savedAt`.
- The app selects Supabase when settings are present; errors are surfaced and never
  silently switch to IndexedDB. Local mode is an explicit user choice after a failure.
- Keep Row Level Security on. Use only the publishable key in the app.

## Demo storage

Without either Supabase setting, the app uses `LocalVisitRepository`: fictional patients
from `src/data/patients.json`, visits in IndexedDB (`voxseva-demo`). Clearing site data
deletes local records. The page labels this as **Local Demo Mode**.

## Supabase

`supabase/migrations/20261128000000_voxseva_visits.sql` creates the patient and visit
tables, checks, duplicate-submission constraint, grants, and row-level policies.
`supabase/migrations/20261128142000_require_worker_accounts.sql` tightens visit policies
to reject anonymous Auth identities as well as enforce the visit owner.
`supabase/seed.sql` inserts the three fictional patient rows. Connected mode requires
an authenticated worker account: email/password (minimum eight characters) or Google
OAuth. Configure both providers and the app's allowed redirect URLs in Supabase Auth.
Anonymous sessions are rejected by the application and cannot access visit data.

## Settings

| Variable | Needed | Meaning |
|---|---|---|
| `VITE_SUPABASE_URL` | No | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | No | Browser-safe public key; never use a secret/service-role key |
| `PORT` | No | Host port for Docker Compose, default `3000` |
