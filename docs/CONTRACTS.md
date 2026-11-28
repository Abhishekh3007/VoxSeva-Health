# Contracts

The types in [`src/shared/contracts.ts`](../src/shared/contracts.ts) are the source of
truth for the shared interfaces. Change them only in a pull request that the whole team
has seen.

## Who owns what

| Developer | Area | Files |
|---|---|---|
| 1, voice | Speech, parsing, conversation, spoken replies | `src/voice/` |
| 2, app and data | Screens, styles, Supabase repository, SQL | `src/components/`, `src/pages/`, `src/styles/`, `src/repository/` |
| 3, DevOps and QA | Setup, shared types, Docker, CI, tests, documents | the rest |

## Types

| Type | Meaning |
|---|---|
| `Patient` | `id`, `name` (Kannada), `nameEn`, `age`, `village` |
| `VisitDraft` | A visit being dictated; fields fill up over several turns |
| `ConfirmedVisit` | A draft the worker confirmed; has `confirmedAt` |
| `Visit` | A stored visit; adds `id` and `savedAt` |
| `ConversationSession` | Voice status, language, current draft, patient confirmation |
| `TurnResult` | Next session, spoken reply, and the visit to save once confirmed |
| `VisitRepository` | Patient lookup, visit save and visit history |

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
- Return the Supabase repository from `src/repository/index.ts` when both settings exist.
- Keep Row Level Security on. Use only the publishable key in the app.

## Demo storage

Without Supabase settings the app uses `createDemoRepository`: fictional patients from
`src/data/patients.json`, visits in the browser database IndexedDB (`voxseva-demo`).
Clearing site data deletes them. The page labels this as demo mode.

## Settings

| Variable | Needed | Meaning |
|---|---|---|
| `VITE_SUPABASE_URL` | No | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | No | Public key; a secret key stops the build |
| `PORT` | No | Host port for Docker Compose, default `3000` |
