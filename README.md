# VoxSeva Health

A mobile-first, voice-first visit documentation prototype for the Scaler × Wispr
Hackathon. Community health workers can identify a fictional patient, dictate a visit
in English or Kannada, review the extracted measurements and follow-up date, and confirm
before saving. This is a fictional-data prototype, not a production healthcare product.

Kannada (`kn-IN`) is the default conversation and interface language; English is
selectable before a visit. Patient IDs are internal fictional demo identifiers,
not government IDs. There is no government portal integration or patient registration.

**Speech availability:** recognition requests `kn-IN`, but accuracy and mixed-language
audio require testing on the actual device. The app detects installed Kannada TTS
voices, including voices loaded asynchronously. Without one, it explicitly shows
Kannada text only and never substitutes English audio. The current development
browser has English voices only; real Kannada microphone/TTS validation is outstanding.

## Run locally

Requires Node 20.19 or later.

```sh
npm ci
npm run dev
```

Open <http://localhost:5173>. With both Supabase variables unset, the app starts in
**Local Demo Mode** and stores visits in IndexedDB. Refreshing the page does not remove
those records. The browser's speech-recognition support, microphone permission, and
internet requirements vary; typed input is available as a fallback.

To force the no-credentials workflow even when a configured `.env` exists, run
`npm run dev:demo`. Use `npm run build:demo` for a local-only production bundle.
The normal `dev` and `build` commands use the configured environment.

Run the production build with `npm run build`, or use Docker:

```sh
docker compose up --build
```

Open <http://localhost:3000>.

To build and run Docker in local mode with the empty example settings:

```sh
docker compose --env-file .env.example up --build -d --wait
```

The container serves the Vite production bundle through nginx; it does not run a
second backend. Supabase settings are build-time values, so changing them requires
a rebuild. `PORT` changes the Compose host port (default `3000`).

## Complete a visit

The default Kannada path uses one microphone tap for each response:

1. Press **ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ**, then say `ರೋಗಿಯ ಐಡಿ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು`.
   `P102`, `P one zero two`, and `Patient ID P 102` also normalize to the exact P102.
   Unclear or multiple IDs require a retry; no fuzzy ID substitution occurs.
2. Verify Lakshmi / P102 / Byrasandra and say `ಹೌದು`.
3. Say `ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು, ಶುಗರ್ ನೂರ ಹತ್ತು, ಮುಂದಿನ ಭೇಟಿ ಶುಕ್ರವಾರ`.
4. Answer the glucose-context question with `ರ್ಯಾಂಡಮ್`, then confirm the displayed
   exact follow-up date with `ಹೌದು`. Weekdays resolve relative to the current IST date;
   a same-day weekday requires clarification.
5. Add observations with `ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ`. Notes are unstructured worker
   observations, shown and read back for review, then persisted with the visit.
   Keep extra observations in separate comma/semicolon clauses or start a new turn
   with `ಟಿಪ್ಪಣಿ` / `Note`. Extra words embedded inside a measurement clause are not
   saved as notes; the assistant explicitly asks that these be repeated as a note.
6. Correct with `ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು`, confirm the revised summary with `ಹೌದು`,
   then say `ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ`.

These are verified transcript/parser examples, not a claim of tested audio accuracy.
Notes are limited to 10,000 characters per visit. An over-limit addition is explicitly
rejected, preserves earlier notes, and requires a shorter retry before confirmation.

For English, select **English** before beginning:

Click **Begin visit**, then use one microphone tap for each spoken response. The
manual response box sends the same commands through the same voice state machine.

1. Say `P102` and confirm the displayed Lakshmi / P102 / Byrasandra identity with `Yes`.
2. Say `BP 120/80, glucose 110, fasting, follow-up Friday`.
3. Check the exact resolved follow-up date and say `Yes` to confirm it. You can also
   specify an unambiguous future `YYYY-MM-DD` date.
4. In review, use **Speak correction or confirmation** and say `Change sugar to 115`.
   Glucose changes to 115 mg/dL; BP stays 120/80. Corrections invalidate the summary
   confirmation. A changed follow-up also requires its date confirmation again.
5. Say `Yes` to confirm the complete summary, then `Save visit` to save it.

Success appears only after the selected repository returns the saved record. If
saving fails, the app keeps the confirmed visit for retry with the same submission
ID. You can also correct it and confirm again. A connected failure never silently
saves a local copy. Open **Recent visits** after refreshing to retrieve the full
saved record, including glucose context and follow-up. Unsaved drafts remain in
memory and are not restored after closing or refreshing the page.

## Supabase setup

1. In Supabase **Authentication → Sign In / Providers**, enable **Email** and
   **Google**. Set the minimum password length to 8 or greater. For email confirmation,
   configure the project email provider and templates.
2. Configure Google OAuth credentials in Supabase. Set the Google Cloud OAuth callback
   to `https://<project-ref>.supabase.co/auth/v1/callback`.
3. In **Authentication → URL Configuration**, add your app URLs (for example
   `http://localhost:5173` and the deployed origin) to the allowed redirect URLs.
4. In the SQL Editor, apply all migrations in timestamp order:
   [`20261128000000_voxseva_visits.sql`](supabase/migrations/20261128000000_voxseva_visits.sql),
   then [`20261128142000_require_worker_accounts.sql`](supabase/migrations/20261128142000_require_worker_accounts.sql),
   then [`20261129000000_preserve_visit_notes.sql`](supabase/migrations/20261129000000_preserve_visit_notes.sql).
   The last migration adds nullable `visit_notes` without rewriting or deleting visits.
5. Run [`supabase/seed.sql`](supabase/seed.sql) to load the three fictional patients,
   including Lakshmi (`P102`).
6. Copy the project URL and the browser-safe **publishable** key from the Supabase
   project settings. Never use a secret or `service_role` key in the frontend.
7. Add these values to `.env` for Vite, then restart the dev server:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

### Building a Supabase-connected image

Vite writes both values **into the built files at build time**. Setting them on a running
container does nothing; rebuild after any change. Anyone using the app can read them, so
use only the project URL and the publishable key. The build stops if it finds a secret
or `service_role` key.

With Compose, put the values in `.env` (copy `.env.example`), then run
`docker compose up --build`. Without Compose, pass them as build arguments:

```sh
docker build \
  --build-arg VITE_SUPABASE_URL=https://your-project.supabase.co \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key \
  -t voxseva-health .
docker run --rm -p 3000:8080 voxseva-health
```

The app supports email/password registration and sign-in (passwords must be at least
8 characters), plus Google sign-in/account creation. New email accounts may need to
confirm their address before signing in. The OAuth return URL is the app origin.

The migrations enable RLS and allow authenticated workers to read the fictional
patient profiles. Visit reads/inserts are limited to the authenticated user's own
`auth.uid()`, and visit policies reject Supabase anonymous sessions. Supabase persists
the authenticated session in the browser; signing out returns to the sign-in page.

When either Supabase setting is supplied, the app selects **Supabase Connected Mode**.
If configuration, sign-in, or a database request fails, the error is shown; the app
does not silently move records to IndexedDB. The worker may explicitly choose Local
Demo Mode from the error notice. Leaving both variables empty selects local mode
automatically.

An explicit Local Demo Mode choice is remembered in this browser, including after
refresh. Use **Use Supabase Connected Mode** to return to the configured service.
Local visits remain in IndexedDB and are not uploaded when you switch modes.

## Storage and privacy

| Mode | Visit storage | Identity |
|---|---|---|
| Local Demo Mode | Browser IndexedDB | No account |
| Supabase Connected Mode | Supabase PostgreSQL | Worker email/password or Google account |

Structured measurements and reviewed, confirmed unstructured visit notes are saved.
The app does not store raw audio.
Use fictional data only. This hackathon prototype has not been assessed for clinical,
regulatory, or production use.

## Validation and tests

```sh
npm run typecheck
npm test                          # unit, integration, voice and database tests
npm run test:coverage
npm run build
npx playwright install chromium   # once
npm run test:e2e                  # browser tests
```

The browser microphone needs HTTPS or localhost in a supported browser. Chrome speech
recognition needs an internet connection, and availability depends on the device.
See [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) for the automated and manual checks.
The default test command includes the voice engine, React workflow, authentication,
and both repositories. Supabase HTTP and speech recognition are simulated in the
automated workflow tests; they do not establish live microphone or deployed RLS behavior.

## Testing on Android

The live app is served over HTTPS, so you can open it directly in Chrome on the phone.
To test your local copy instead:

1. Turn on USB debugging on the phone and connect it by cable.
2. Start the app on the computer.
3. Run `adb reverse tcp:3000 tcp:3000` (use `tcp:5173 tcp:5173` for `npm run dev`).
4. Open `http://localhost:3000` in Chrome on the phone.

Over a network address without HTTPS, the microphone and saving do not work.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | No | Project URL; public |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | No | Browser-safe publishable key only |
| `PORT` | No | Docker Compose host port, defaults to `3000` |
