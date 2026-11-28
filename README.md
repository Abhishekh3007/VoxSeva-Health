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

1. In Supabase **Authentication → Sign In / Providers**, enable **Email** and
   **Google**. Set the minimum password length to 8 or greater. For email confirmation,
   configure the project email provider and templates.
2. Configure Google OAuth credentials in Supabase. Set the Google Cloud OAuth callback
   to `https://<project-ref>.supabase.co/auth/v1/callback`.
3. In **Authentication → URL Configuration**, add your app URLs (for example
   `http://localhost:5173` and the deployed origin) to the allowed redirect URLs.
4. In the SQL Editor, apply both migrations in timestamp order:
   [`20261128000000_voxseva_visits.sql`](supabase/migrations/20261128000000_voxseva_visits.sql),
   then [`20261128142000_require_worker_accounts.sql`](supabase/migrations/20261128142000_require_worker_accounts.sql).
5. Run [`supabase/seed.sql`](supabase/seed.sql) to load the three fictional patients,
   including Lakshmi (`P102`).
6. Copy the project URL and the browser-safe **publishable** key from the Supabase
   project settings. Never use a secret or `service_role` key in the frontend.
7. Add these values to `.env` for Vite, then restart the dev server:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

For a Docker build, use the same build-time variables in `.env` and rebuild with
`docker compose up --build`.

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

## Storage and privacy

| Mode | Visit storage | Identity |
|---|---|---|
| Local Demo Mode | Browser IndexedDB | No account |
| Supabase Connected Mode | Supabase PostgreSQL | Worker email/password or Google account |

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
