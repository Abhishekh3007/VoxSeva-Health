# Workflow and persistence contracts

[Shared contracts](../src/shared/contracts.ts) describe the draft and repository;
[conversation](../src/voice/conversation.ts) runs asynchronous scoped identity checks.
The existing [speech](../src/voice/speech.ts), [speaker](../src/voice/speaker.ts) and
[audio coordinator](../src/voice/audio.ts) remain the audio boundary.

- A new draft gets one UUID. ID lookup requires one exact ID. Name verification
  matches explicit seeded variants and returns a worker/patient/submission-bound proof.
- A verified draft asks category, observations, counselling, services/supplies,
  referral, accompaniment, optional BP, optional glucose/context and optional follow-up.
  Observations and category are required; “none” is a legitimate reported observation.
- Each response answers one prompted field. Unclear structured values retain
  prior values but require clarification. Free text is preserved without diagnosis.
- Review reads all values and omissions. Every edit invalidates the snapshot.
  Only a voice-origin confirmation followed by a separate submit yields SAVE_VISIT.
- [Validation](../src/shared/validateVisit.ts) checks client payloads; the
  [RPC migration](../supabase/migrations/20261130000000_verified_asha_workflow.sql)
  independently validates authorization, proof, values, linkage and idempotency.
  SQL cannot attest to actual audio; the voice-source field is a client attestation.
- Category and observations are required for new writes. BP and glucose can both
  be absent. Recorded BP needs both integer values (40–300 and 20–200, systolic higher);
  glucose needs 1–2000 mg/dL and context. These are data-validity bounds.
- A connected write uses only submit_verified_visit. Owner and savedAt come from
  the server. confirmedAt in a retrieved connected record maps to the server's
  identity verification time, not a trusted browser clock.
- Identical JSON under the same worker/submission returns the stored row.
  Different payloads are rejected. Retry the original submitted payload, not a
  reconstructed Visit returned by the server.
- Failed/uncertain writes retain and freeze the submitted payload in memory.
  A definitive proof rejection permits re-verification of the same patient,
  retaining all other fields. Refresh loses drafts; saved records remain retrievable.
- Corrections append a new record linked by correctionOf; no updates/deletes.
  Historical rows remain readable without requiring new fields.

Demo mode keeps the same workflow and IndexedDB storage. Connected repository
roster methods intentionally throw; they exist only for compatibility with local
fixture tooling and must never be used by connected UI flows. Neither repository
stores audio. Membership and verification tables are private; only approved
workers can read their own visits.
