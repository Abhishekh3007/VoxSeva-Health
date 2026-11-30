# Submission checklist — 30 November 2026

**Not ready to claim full hosted/device verification.** Deadline: 30 November
2026, 11:59 PM IST. The workflow is implemented locally; release dependencies below
remain. Prior deployed app/CI results do not validate this working-tree version.

| Item | Evidence/status |
|---|---|
| Public repository | <https://github.com/Abhishekh3007/VoxSeva-Health> — existing submission link, not re-audited this run |
| Live app | <https://vox-seva-health.vercel.app> — redeployment of this workflow still required |
| Pitch deck | [pitch-deck.pdf](pitch-deck.pdf) — existing asset; review against the new workflow before submission |
| Video | Not recorded/uploaded; follow [updated script](video-script.md) |

| Requirement | Result / remaining action |
|---|---|
| React, TypeScript, Supabase and Docker | Implemented in the existing application |
| No Express backend | Static app; Supabase PostgreSQL validates writes through RPC |
| Approved ASHA access | UI and new SQL enforce active membership; no public sign-up or patient accounts in app |
| Mock read-only registry | Exact ID, then independently supplied name; connected roster browsing revoked |
| First three visit categories | Household, maternal/newborn, immunisation; observations and work performed, optional vitals/follow-up |
| Voice confirmation and separate submit | Enforced in UI; typed fallback cannot provide final confirmation |
| No diagnoses or generated treatments | Records worker-reported text and measurements |
| Retry without duplicate visits | Local, SDK, browser and real local SQL checks; exact-payload idempotency and immutable linked corrections |
| Half-BP and deletion cascade fixes | Additive migration; local SQL checks pass; old rows preserved |
| No-key Docker build | Clean build succeeded before the final timeout/language-selector refinements; repeat final image build/run |
| Docker container runtime | **Pending:** final docker run was denied by the current sandbox; no runtime/health claim for this change |
| No-key browser app | Built and exercised by Playwright; Local Demo explicitly labelled |
| Local validation | See current [test evidence](../TEST_PLAN.md); no real audio claims |
| Hosted anonymous registry read | PASS: HTTP 401, PostgreSQL 42501, using public key with no worker session |
| Hosted new scoped RPC | **Not deployed:** HTTP 404 / PGRST202 |
| Hosted public sign-up disabled | **Not met:** public Auth settings returned disable_signup=false |
| Hosted anonymous sign-in disabled | Observed disabled in public Auth settings |
| Two approved and one unapproved hosted test accounts | **Pending:** account credentials/admin access unavailable to this session |
| Physical Android audio | **Pending:** recognition and audible Kannada replies, feedback/interruption, network/permission failures, full save/retrieval |
| Organizer anonymous-auth requirement | **Organizer confirmation required.** Connected mode now intentionally requires approved worker accounts. Local Demo has no account. Do not silently enable anonymous connected access to satisfy the checklist. |
| PR, branch protection and required CI | Existing project history/requirements; not rechecked or changed in this run |

## Release actions

- [ ] Administrator applies every migration in order, including the preserved
  [demo-patient seed migration](../../supabase/migrations/20261129100000_ensure_demo_patients.sql)
  and [verified workflow](../../supabase/migrations/20261130000000_verified_asha_workflow.sql).
- [ ] Administrator disables public sign-ups in hosted Auth, keeps anonymous sign-in
  disabled, provisions/approves worker accounts and runs the hosted checklist.
- [ ] Deploy the matching frontend; never expose a service-role or provider secret.
- [ ] Repeat the final clean no-key Docker build/run and browser smoke check
  with Docker permissions available.
- [ ] Verify physical Android Kannada audio before deciding whether a server-backed
  speech provider is necessary; none was added in this change.
- [ ] Obtain organizer confirmation about anonymous authentication.
- [ ] Review the deck, record/upload a truthful under-three-minute demo and add its link.
- [ ] Recheck public URLs and required CI on the final commit.

Draft recovery is deliberately limited to page memory. An uncertain submission
must be retried unchanged; after refresh inspect saved history before creating
another visit. Saved records survive refresh. See [README](../../README.md).
