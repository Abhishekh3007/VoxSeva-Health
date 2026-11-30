# VoxSeva Health

A React, TypeScript and Supabase prototype for ASHA visit documentation. Kannada
is the default input, interface and reply language; English is selectable before
a visit. The worker reports observations and work performed. The assistant does
not generate diagnoses, prescriptions or treatments.

The three seeded fictional patients represent a **mock, read-only government
registry**. There is no government-system integration, patient registration or
patient account. Connected mode requires an active, administrator-approved ASHA
worker. Public account creation and Google account creation have been removed
from the app. Judges can use the explicitly labelled **fictional Local Demo Mode**
without accounts, keys or a backend.

## Run locally

Requires Node 20.19 or later.

```sh
npm ci
npm run dev:demo
```

Open <http://localhost:5173>. Demo visits persist in this browser's IndexedDB.
Normal `npm run dev` and `npm run build` use configured Supabase settings.
`npm run build:demo` forces the no-key bundle even if a local configuration exists.

```sh
docker compose --env-file .env.example up --build -d --wait
```

Open <http://localhost:3000>. For an explicitly empty, clean image:

```sh
docker build --no-cache --build-arg VITE_SUPABASE_URL= --build-arg VITE_SUPABASE_PUBLISHABLE_KEY= -t voxseva-demo .
docker run --rm -p 3000:8080 voxseva-demo
```

The container runs unprivileged Nginx on port 8080. The build context excludes
environment files. No provider secret is needed. Supabase validation runs in
PostgreSQL functions; there is no Express server.

## Complete a visit

Tap the microphone once per response; wait for the assistant to finish.

1. Press **ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ** / **Begin visit**. Say the existing ID:
   `ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು`, `P one zero two`, `P102`, or `ಪಿ ೧೦೨`.
   One exact normalized ID is required. Unknown, partial or multiple IDs are retried.
2. The assistant asks for the name **without first showing or speaking it**.
   Say `ಲಕ್ಷ್ಮಿ` or `Lakshmi`. A wrong name, partial name or `yes` /
   `ಹೌದು` cannot unlock capture. Matching uses only explicit seeded variants
   in [the fixture](src/data/patients.json) and the private server alias table.
3. Choose a category: `ಸಾಮಾನ್ಯ ಮನೆ ಭೇಟಿ` / `general household`,
   `ತಾಯಿ ಮತ್ತು ನವಜಾತ ಶಿಶು ಭೇಟಿ` / `maternal newborn`, or
   `ಲಸಿಕೆ` / `immunisation`.
4. Answer the category-specific observation question, then report counselling,
   services or supplies actually provided, referrals, and accompaniment.
   Report “none” / “ಇಲ್ಲ” if there are no observations. Other fields are optional:
   `skip` / `ಬಿಡಿ` leaves them unrecorded.
5. BP and glucose are optional. For BP, say both numbers in one response:
   `ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು` / `BP 120 by 80`.
   For glucose, say `ಶುಗರ್ ನೂರ ಹತ್ತು` / `sugar 110`. Only then is context
   required: `ಖಾಲಿ ಹೊಟ್ಟೆ` / `fasting`, `ರ್ಯಾಂಡಮ್` / `random`,
   or `ಊಟದ ನಂತರ` / `after food`.
6. Report an optional follow-up date or skip it. Dates use YYYY-MM-DD; weekdays
   resolve from the current IST date and the exact date is included in the read-back.
   The visit date defaults to today in IST. Unclear values are retried, never guessed.
7. Listen to the complete read-back. Correct one field, for example
   `change observations to No fever reported`, `change services to ORS supplied`,
   `change sugar to 115`, `change follow-up to 2026-12-04`, or
   `ಗಮನಿಸಿದ ವಿವರಗಳು ತಿದ್ದುಪಡಿ ಜ್ವರ ಇಲ್ಲ` / `ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು`.
   Use `change bp to skip` to remove an optional value. Any edit or unclear
   correction invalidates confirmation. Reported prose is kept as reported;
   numerical validity checks do not imply a diagnosis.
8. Say **Confirm details** / **ವಿವರಗಳನ್ನು ದೃಢಪಡಿಸಿ** into the microphone.
   Then give a **separate** **Submit visit** / **ಭೇಟಿ ಸಲ್ಲಿಸಿ** command, or press
   the now-enabled save button. A single “confirm and save” does not bypass this.

Typed fallback supports identity, capture, corrections and the separate submit
command. **Final confirmation must come through the speech adapter**; typing “yes”
or clicking a button cannot supply it. A browser without working recognition can
prepare a draft but cannot complete this required voice-confirmation step.

The three flows ask about household concerns; mother/newborn observations and
feeding; or immunisation records, doses and concerns respectively. Services are
worker reports, not recommendations. Each prose field is limited to 10,000 characters.
Unstructured notes remain available via `change notes to …` / `ಟಿಪ್ಪಣಿ …`
and are read back and stored.

## Supabase setup and worker approval

1. Keep email sign-in enabled, **disable public sign-ups and anonymous sign-ins**
   in the hosted Auth settings, and provision worker accounts through an
   administrator/invitation process. [Local Auth config](supabase/config.toml)
   disables both, but it does not change an existing hosted project's settings.
2. Apply every file in [migrations](supabase/migrations) in timestamp order.
   Keep the existing schema, worker-account and notes migrations, the team's
   [demo-patient migration](supabase/migrations/20261129100000_ensure_demo_patients.sql),
   then apply [verified ASHA workflow](supabase/migrations/20261130000000_verified_asha_workflow.sql).
   Hosted migrations do not automatically run [seed.sql](supabase/seed.sql);
   the demo-patient migration provisions P101–P103 without overwriting existing rows.
3. As a database administrator, approve an existing Auth user:

   ```sql
   insert into public.asha_workers(user_id, active)
   values ('<existing-auth-user-uuid>', true)
   on conflict (user_id) do update set active = true, approved_at = now();
   -- Revoke access without erasing historical records:
   update public.asha_workers set active = false where user_id = '<auth-user-uuid>';
   ```

   An authenticated account alone grants no access. Workers cannot approve themselves.
   Use deactivation for offboarding: foreign keys restrict auth-user deletion so
   it cannot cascade into historical visits.
4. Configure only these browser-safe build variables:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
   ```

Never put a service-role key, secret key or speech-provider credential in Vite
variables. The build rejects Supabase secret keys. Values are embedded at build
time; changing a running container's environment does not reconfigure its bundle.
Use `docker compose up --build` with configured public settings for connected mode.
`PORT` changes the host port (default 3000).

The connected app calls `is_active_asha`, `resolve_registry_patient` and
`verify_registry_patient`; it never loads or searches the roster. The ID lookup
returns only a boolean. A matched name yields one patient and an eight-hour
verification bound to the authenticated worker, patient and submission UUID.
Direct table access to registry rows and verification records is revoked.

`submit_verified_visit` validates the payload and proof again, derives the worker
and save time on the server, and appends a record. RLS permits active workers to
read only their own visits. Direct inserts, updates and deletes are revoked.
Voice provenance is enforced by the UI and sent as an attestation; PostgreSQL
cannot independently prove that a browser microphone produced a transcript.

### Connected failures and missing fictional patients

Retry access/history after a connection or approval repair, or explicitly choose
Local Demo Mode. The app never substitutes local data after a connected error.
The explicit demo preference persists across refresh; local visits are never
automatically uploaded.

For an unknown seeded ID, an administrator should inspect the registry and apply
the preserved demo-patient migration if needed. **Do not restore bulk patient
SELECT grants or disable RLS**. If the scoped RPC is missing, apply the new
workflow migration. Fixing database data does not require rebuilding the frontend;
changing the project URL/public key does.

## Save, retry, correction and recovery

Success appears only after the database returns the saved record. The same worker
and submission UUID with the identical JSON payload returns the same record;
a different payload is rejected. Concurrent submissions are serialized and the
unique constraint remains. Connected writes have a 20-second client timeout; after
a timeout, retry the **same confirmed submission**.
Edits and navigation are blocked while that outcome is uncertain, preventing
silent reuse of an ID with different values. A definitive expired-proof rejection
retains the draft and requests the same ID/name and a new voice confirmation.

Open Recent visits after refresh to retrieve saved records. **Add linked correction**
starts a newly verified visit for the corrected report; enter the complete corrected
details. It creates a new row linked to an existing visit for the same worker and
patient. The original stays unchanged.

Unsaved drafts and the pending retry payload exist **only in page memory**.
Refresh, tab close, a crash, sign-out, or an account change loses that draft.
If a timeout occurred before refresh, inspect saved history before starting again:
the old submission may already have committed. There is no offline upload queue,
cross-device draft recovery or guarantee of retrying the same UUID after refresh.
Saved demo records survive refresh until browser site data is cleared.

Historical rows are preserved. The repaired BP-pair and glucose-pair constraints
use NOT VALID to retain old inconsistent rows while enforcing all new writes.
Administrators can audit old rows separately; this migration does not rewrite them.

## Speech and verification

The existing recognition, synthesis and audio-coordination adapters are reused.
Kannada recognition requests `kn-IN`; Kannada replies use an installed matching
voice. If unavailable, the app explicitly shows Kannada text-only status and does
not read Kannada with an English voice. Raw audio is not stored by the app;
browser recognition may depend on an online service.

**Physical Android testing is still required**: Kannada and English recognition,
spoken digits and names, audible Kannada replies, interruptions/feedback,
permission denial, network loss and a complete save/retrieval. Desktop tests and
Pixel 7 viewport emulation do not establish real audio support. No optional
server-backed Kannada provider has been added before this device evaluation.
If later justified, its secrets must stay on a server, and the no-key demo must remain.

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

See [validation evidence and device checklist](docs/TEST_PLAN.md),
[demo video script](docs/submission/video-script.md), and
[submission checklist](docs/submission/COMPLIANCE.md). The organizer's
anonymous-auth requirement needs explicit clarification: connected mode now
requires approved worker accounts; the no-account judge experience is Local Demo.
