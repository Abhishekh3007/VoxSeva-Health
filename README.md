# VoxSeva Health

A mobile-first, voice-first visit documentation prototype for the Scaler × Wispr
Hackathon. Community health workers can identify a fictional patient, dictate a visit
in English or Kannada, review the extracted measurements and follow-up date, and confirm
before saving. This is a fictional-data prototype, not a production healthcare product.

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

Run the production build with `npm run build`, or use Docker:

```sh
docker compose up --build
```

Open <http://localhost:3000>.

## Supabase setup

1. Create a Supabase project and open **Authentication → Sign In / Providers**. Enable
   **Anonymous Sign-Ins**. Connected mode cannot sign in until this is enabled.
2. In the SQL Editor, run
   [`supabase/migrations/20261128000000_voxseva_visits.sql`](supabase/migrations/20261128000000_voxseva_visits.sql).
3. Run [`supabase/seed.sql`](supabase/seed.sql) to load the three fictional patients,
   including Lakshmi (`P102`).
4. Copy the project URL and the browser-safe **publishable** key from the Supabase
   project settings. Never use a secret or `service_role` key in the frontend.
5. Add these values to `.env` for Vite, then restart the dev server:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

For a Docker build, use the same build-time variables in `.env` and rebuild with
`docker compose up --build`.

The migration enables RLS, allows authenticated demo users to read the fictional
patient profiles, and limits visit reads/inserts to the authenticated user's own
`auth.uid()`. It grants no anonymous access to medical visit rows. Anonymous users
receive a Supabase Auth identity; Supabase persists the session in the browser.

When either Supabase setting is supplied, the app selects **Supabase Connected Mode**.
If configuration, sign-in, or a database request fails, the error is shown; the app
does not silently move records to IndexedDB. The worker may explicitly choose Local
Demo Mode from the error notice. Leaving both variables empty selects local mode
automatically.

## Storage and privacy

| Mode | Visit storage | Identity |
|---|---|---|
| Local Demo Mode | Browser IndexedDB | No account |
| Supabase Connected Mode | Supabase PostgreSQL | Supabase anonymous sign-in |

Only structured, confirmed visit data is saved. The app does not store raw audio.
Use fictional data only. This hackathon prototype has not been assessed for clinical,
regulatory, or production use.

## Validation and tests

```sh
npm run typecheck
npm test
npm run build
```

The browser microphone needs HTTPS or localhost in a supported browser. Speech
recognition may require an internet connection and availability depends on the device.
See [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md) for the automated and manual checks.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | No | Project URL; public |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | No | Browser-safe publishable key only |
| `PORT` | No | Docker Compose host port, defaults to `3000` |
