import { createClient, type Session, type WebSocketLikeConstructor } from "@supabase/supabase-js";
import { vi } from "vitest";
import type { Database } from "../../src/lib/supabase/client";
import { createSupabaseVisitRepository } from "../../src/lib/data/supabaseRepository";
import { normalizeName } from "../../src/shared/identity";
// Real SDK; simulated transport. Separate PGlite tests execute the real SQL.
const unusedRealtimeTransport = class {
  constructor() {
    throw new Error("Realtime is not used by this fixture");
  }
} as unknown as WebSocketLikeConstructor;

export function connectedFixture() {
  const ownerId = "2f7b9b84-9d26-4213-a13a-9321d407a211";
  const rows: Database["public"]["Tables"]["visits"]["Row"][] = [];
  let active = true, fail = false, loseResponse = false, hangResponse = false;
  const proofs = new Map<string, string>();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (new Headers(init?.headers).get("Authorization") !== "Bearer worker-access-token") return json({ message: "Authentication required" }, 403);
    if (url.pathname.endsWith("/rpc/is_active_asha")) return json(active);
    if (!active) return json({ message: "Active ASHA membership required" }, 403);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.pathname.endsWith("/rpc/resolve_registry_patient")) return json(body.p_id === "P102");
    if (url.pathname.endsWith("/rpc/verify_registry_patient")) {
      if (body.p_id !== "P102" || !["lakshmi", "ಲಕ್ಷ್ಮಿ", "ಲಕ್ಷ್ಮೀ", "laxmi"].includes(normalizeName(body.p_name))) return json(null);
      const verificationId = crypto.randomUUID(); proofs.set(verificationId, body.p_submission_id);
      return json({ verificationId, patient: { id: "P102", name: "ಲಕ್ಷ್ಮಿ", nameEn: "Lakshmi", village: "Byrasandra" } });
    }
    if (url.pathname.endsWith("/rpc/submit_verified_visit")) {
      if (fail) { fail = false; return json({ message: "Temporary server error" }, 503); }
      const v = body.p_visit;
      const previous = rows.find(r => r.client_submission_id === v.submissionId);
      if (previous) return JSON.stringify(previous.request_payload) === JSON.stringify(v) ? json(previous) : json({ message: "Submission ID already used with a different payload" }, 400);
      if (proofs.get(v.verificationId) !== v.submissionId) return json({ message: "Verification required" }, 403);
      const row = { id: crypto.randomUUID(), owner_id: ownerId, patient_id: v.patientId, visit_date: v.visitDate,
        client_submission_id: v.submissionId, created_at: new Date().toISOString(), verified_at: new Date().toISOString(),
        category: v.category, observations: v.observations, counselling: v.counselling ?? null, services: v.services ?? null,
        referral: v.referral ?? null, accompaniment: v.accompaniment ?? null, visit_notes: v.visitNotes ?? null,
        bp_systolic: v.bp?.systolic ?? null, bp_diastolic: v.bp?.diastolic ?? null, glucose_value: v.glucose?.value ?? null,
        glucose_context: v.glucoseContext ?? null, follow_up_date: v.followUpDate ?? null, correction_of: v.correctionOf ?? null,
        verification_id: v.verificationId, request_payload: v };
      rows.push(row);
      if (hangResponse) {
        hangResponse = false;
        return new Promise<Response>((_resolve,reject) => {
          const abort = () => reject(new DOMException("Request timed out", "AbortError"));
          if (init?.signal?.aborted) abort();
          else init?.signal?.addEventListener("abort",abort,{once:true});
        });
      }
      if (loseResponse) { loseResponse = false; return json({ message: "Response lost after commit" }, 504); }
      return json(row);
    }
    if (!url.pathname.endsWith("/visits") || init?.method === "POST") return json({ message: "Direct access forbidden" }, 403);
    const matching = rows.filter(row => [...url.searchParams].every(([key, value]) => !value.startsWith("eq.") || String(row[key as keyof typeof row]) === value.slice(3)));
    return json(new Headers(init?.headers).get("Accept")?.includes("object+json") ? matching[0] ?? null : matching);
  });
  const client = createClient<Database>("https://example.supabase.co", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: crypto.randomUUID() },
    global: { fetch: fetchMock },
    realtime: { transport: unusedRealtimeTransport },
  });
  const session = { access_token: "worker-access-token", refresh_token: "test", token_type: "bearer", expires_in: 3600,
    user: { id: ownerId, aud: "authenticated", role: "authenticated", email: "worker@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-11-28T00:00:00Z", is_anonymous: false } } as Session;
  vi.spyOn(client.auth, "getSession").mockResolvedValue({ data: { session }, error: null });
  vi.spyOn(client.auth, "onAuthStateChange").mockReturnValue({ data: { subscription: { id: "test-auth", callback: () => {}, unsubscribe: () => {} } } });
  return { client, rows, fetchMock, session, repository: () => createSupabaseVisitRepository(client),
    rejectNextInsert: () => { fail = true; }, loseNextResponse: () => { loseResponse = true; }, hangNextResponse: () => { hangResponse = true; }, revoke: () => { active = false; } };
}
