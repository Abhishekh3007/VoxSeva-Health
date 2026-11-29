import { createClient, type Session } from "@supabase/supabase-js";
import { vi } from "vitest";
import type { Database } from "../../src/lib/supabase/client";
import { createSupabaseVisitRepository } from "../../src/lib/data/supabaseRepository";

// The real SDK constructs requests. Only its HTTP transport and Auth session are simulated.
// This fixture does not establish that a deployed database has working RLS policies.
export function connectedFixture() {
  const ownerId = "2f7b9b84-9d26-4213-a13a-9321d407a211";
  const rows: Database["public"]["Tables"]["visits"]["Row"][] = [];
  let insertError: { message: string; code: string } | undefined;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json" },
  });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    if (headers.get("Authorization") !== "Bearer worker-access-token") {
      return json({ message: "Authenticated requests required", code: "42501" }, 403);
    }
    if (url.pathname.endsWith("/patients")) {
      return json([{ id: "P102", name: "Lakshmi", village: "Byrasandra" }]);
    }
    if (!url.pathname.endsWith("/visits")) return json({ message: "Unexpected URL" }, 404);
    if (init?.method === "POST") {
      if (insertError) {
        const error = insertError;
        insertError = undefined;
        return json(error, 403);
      }
      const body = JSON.parse(String(init.body));
      if (rows.some(row => row.owner_id === body.owner_id && row.client_submission_id === body.client_submission_id)) {
        return json({ code: "23505", message: "duplicate submission" }, 409);
      }
      const row = { ...body, id: crypto.randomUUID(), created_at: new Date().toISOString() };
      rows.push(row);
      return json(row);
    }
    const matching = rows.filter(row => [...url.searchParams].every(([key, value]) => {
      if (!value.startsWith("eq.")) return true;
      return String(row[key as keyof typeof row]) === value.slice(3);
    }));
    return json(new Headers(init?.headers).get("Accept")?.includes("object+json") ? matching[0] ?? null : matching);
  });
  const client = createClient<Database>("https://example.supabase.co", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `test-${crypto.randomUUID()}` },
    global: { fetch: fetchMock },
  });
  const session = {
    access_token: "worker-access-token", refresh_token: "worker-refresh-token", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: ownerId, aud: "authenticated", role: "authenticated", email: "worker@example.test",
      app_metadata: {}, user_metadata: {}, created_at: "2026-11-28T00:00:00Z", is_anonymous: false },
  } as Session;
  vi.spyOn(client.auth, "getSession").mockResolvedValue({ data: { session }, error: null });
  vi.spyOn(client.auth, "onAuthStateChange").mockReturnValue({ data: { subscription: {
    id: "test-auth", callback: () => {}, unsubscribe: () => {},
  } } });
  return {
    client, rows, fetchMock, session,
    repository: () => createSupabaseVisitRepository(client),
    rejectNextInsert: () => { insertError = { code: "42501", message: "row-level security denied this insert" }; },
  };
}
