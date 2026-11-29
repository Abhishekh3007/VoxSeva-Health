# Submission compliance report

Status on 28 November 2026. **Not ready to submit yet:** see "Open items".
Deadline: 30 November 2026, 11:59 PM IST.

## Links

| Item | Link | Checked |
|---|---|---|
| Public repository | <https://github.com/Abhishekh3007/VoxSeva-Health> | Yes, public |
| Live app | <https://vox-seva-health.vercel.app> | Loads; demo mode opens without an account |
| Pitch deck | [`pitch-deck.pdf`](pitch-deck.pdf) | 9 pages |
| YouTube demo video | _not recorded yet_ | No |

## Requirements

| Requirement | Status | Evidence or gap |
|---|---|---|
| React, Vite, TypeScript foundation and shared types | Met | `src/shared/contracts.ts` |
| No Express or other server | Met | Static app served by Nginx |
| `docker compose up --build` serves the app on port 3000 | Met | CI `docker` job on a fresh checkout |
| Builds and starts with no keys and no `.env` | Met | CI `docker` job |
| No-key build uses a labelled IndexedDB demo | Met | "Local Demo Mode" |
| Supabase settings through build arguments, documented | Met | README; secret keys stop the build |
| No real credentials in the repository | Met | Search for key patterns found none |
| 14 automated test areas | Met | `docs/TEST_PLAN.md` |
| Browser integration test of the microphone path | Partly met | Real browser and app adapter; recognition engine is a stand-in. Real microphone is a manual check |
| SQL migrations and seed execute | Partly met | Pass in a local Postgres; hosted project not confirmed |
| Row Level Security and two-user isolation | Partly met | Pass locally; signed-out access refused on the hosted project; two real accounts not checked |
| Anonymous authentication | **Not met** | The app uses email or Google accounts and rejects anonymous sessions. Team decision needed |
| Unique submission handling | Partly met | Demo and local database pass; hosted not checked |
| Pull requests used | Met | Pull requests #1 and #2 |
| Builds and tests required before merging | **Not met** | `main` is not protected |
| About 300 lines of original code | Met | About 2,500 non-blank lines in `src/` |
| Fresh-clone Docker test without `.env` | Met for the current code | Repeat on the final commit |
| PDF pitch deck with the 8 topics | Met | Team should review figures and wording |
| YouTube video, 3 minutes or less | **Not met** | Script: [`video-script.md`](video-script.md) |

## Open items

| Item | Owner |
|---|---|
| Decide between anonymous sign-in and accounts, then update the app or this report | Team |
| Email sign-up fails with `email rate limit exceeded` | Developer 2 |
| "Continue with Google" cannot work: the Google provider is not enabled | Developer 2 |
| Database accepts half a blood pressure (fix in `docs/TEST_PLAN.md`) | Developer 2 |
| A sentence containing "no", such as "no fever", rejects the readings | Developer 1 |
| Protect `main`: pull request, one approval, `test` and `docker` checks | Repository owner |
| Hosted Supabase checks and manual device checks | Developer 3 with Developer 2 |
| Record, upload and check the video; add the link | Developer 3 |
| Repeat the fresh-clone test on the final commit; recheck all links | Developer 3 |

## Not tested

Real microphone and spoken replies, a physical Android phone, behaviour without internet
on a device, Google sign-in, and saving to the hosted Supabase project.
