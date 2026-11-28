# VoxSeva Health

A voice-first app for health workers. The worker speaks (Kannada or English) to record a
patient visit (blood pressure, blood glucose, date), reviews it, and confirms before it is
saved. Built for the Scaler × Wispr Hackathon.

**Status:** project foundation. The app starts and lists fictional patients, and the demo
storage works and is tested. Voice capture, parsing, the review screens and the Supabase
connection are not built yet.

## Start

```sh
docker compose up --build
```

Open <http://localhost:3000>. **No API keys, account or `.env` file required.**

## Storage

| Mode | When | Where visits are kept |
|---|---|---|
| Demo | No Supabase settings (default) | In your browser (IndexedDB) |
| Connected | Supabase settings given | Supabase (connection not built yet) |

Use fictional data only.

## Optional: build with Supabase

Vite writes these values **into the built files at build time**, so rebuild the image after
changing them. Anyone using the app can read them. Use only the project URL and the
**publishable** key, never a secret or `service_role` key (the build stops if it finds one).

```sh
cp .env.example .env     # then fill in the two values
docker compose up --build
```

Or without Compose:

```sh
docker build \
  --build-arg VITE_SUPABASE_URL=https://your-project.supabase.co \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key \
  -t voxseva-health .
docker run --rm -p 3000:8080 voxseva-health
```

| Variable | Default | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | empty | Build time |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | empty | Build time, public |
| `PORT` | `3000` | Host port for Docker Compose |

## Local development

Needs Node 20.19 or later.

```sh
npm ci
npm run dev        # http://localhost:5173
npm run build      # output in dist/
npm run preview    # serve the build
```

## Tests

```sh
npm run typecheck
npm test
npm run test:watch
npm run test:coverage
```

[Test plan](docs/TEST_PLAN.md) · [Contracts and team ownership](docs/CONTRACTS.md)

## Testing on Android

1. Turn on USB debugging on the phone and connect it by cable.
2. Start the app on the computer.
3. Run `adb reverse tcp:3000 tcp:3000` (use `tcp:5173 tcp:5173` for `npm run dev`).
4. Open `http://localhost:3000` in Chrome on the phone.

Use `localhost`. Over a network address without HTTPS, the microphone and saving do not work.

Chrome speech recognition needs an internet connection.

## Contributing

Work on a branch and open a pull request into `main`. Type check, tests, build and the
Docker check must pass before merging.
