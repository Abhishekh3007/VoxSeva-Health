import { createClient } from "@supabase/supabase-js";
import type { Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseVisitRepository } from "../../src/lib/data/supabaseRepository";
import type { Database } from "../../src/lib/supabase/client";
import type { ConfirmedVisit } from "../../src/shared/contracts";

const userId = "2f7b9b84-9d26-4213-a13a-9321d407a211";
const submissionId = "e6679ddf-b01b-4ee3-8ef1-0f377a77c712";
const patientRow = { id: "P102", name: "Lakshmi", village: "Byrasandra" };
let savedInsert: Record<string, unknown> | undefined;
let savedRow: Record<string, unknown> | undefined;

afterEach(() => {
  vi.unstubAllGlobals();
});

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createMockRepository() {
  savedInsert = undefined;
  savedRow = undefined;
  vi.stubGlobal("WebSocket", class TestWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
  });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const requestUrl = input instanceof Request ? input.url : input.toString();
    const url = new URL(requestUrl);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");

    if (url.pathname.endsWith("/rest/v1/patients")) return response([patientRow]);

    if (url.pathname.endsWith("/rest/v1/visits") && method === "POST") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown> | Record<string, unknown>[];
      savedInsert = Array.isArray(body) ? body[0] : body;
      if (savedRow) return response({ code: "23505", message: "duplicate submission" }, 409);
      savedRow = {
        id: "c30d92c8-b7cd-4627-b104-eaa8ed6c8c0c",
        ...savedInsert,
        created_at: "2026-11-28T10:00:00.000Z",
      };
      return response(savedRow);
    }

    if (url.pathname.endsWith("/rest/v1/visits")) {
      return response(url.searchParams.has("client_submission_id") ? savedRow ?? null : []);
    }
    return response({ message: `Unexpected request ${method} ${url.pathname}` }, 404);
  });

  const client = createClient<Database>("https://example.supabase.co", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchMock },
  });
  const session = {
    access_token: "mock-access-token",
    refresh_token: "mock-refresh-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: userId,
      aud: "authenticated",
      role: "authenticated",
      app_metadata: { provider: "google", providers: ["google"] },
      user_metadata: {},
      created_at: "2026-11-28T00:00:00.000Z",
      email: "asha@example.test",
      is_anonymous: false,
    },
  } as Session;
  vi.spyOn(client.auth, "getSession").mockResolvedValue({ data: { session }, error: null });
  return { repository: createSupabaseVisitRepository(client), fetchMock, client, session };
}

describe("Supabase visit repository", () => {
  it("requires the signed-in worker and assigns their identity as visit owner", async () => {
    const { repository, fetchMock } = createMockRepository();
    const [patients, visits] = await Promise.all([repository.listPatients(), repository.listVisits()]);

    expect(patients).toEqual([{ id: "P102", name: "Lakshmi", nameEn: "Lakshmi", village: "Byrasandra" }]);
    expect(visits).toEqual([]);
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes("/auth/v1/signup"))).toBe(false);

    const visit: ConfirmedVisit = {
      submissionId,
      patientId: "P102",
      visitDate: "2026-11-28",
      bp: { systolic: 120, diastolic: 80 },
      glucose: { value: 110, unit: "mg/dL" },
      glucoseContext: "fasting",
      followUpDate: "2026-12-04",
      visitNotes: "ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ",
      confirmedAt: "2026-11-28T10:00:00.000Z",
    };
    const saved = await repository.saveVisit(visit);

    expect(saved).toMatchObject(visit);
    expect(savedInsert).toMatchObject({
      owner_id: userId,
      client_submission_id: submissionId,
      patient_id: "P102",
      bp_systolic: 120,
      bp_diastolic: 80,
      glucose_value: 110,
      glucose_context: "fasting",
      follow_up_date: "2026-12-04",
      visit_notes: "ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ",
    });
    expect(await repository.saveVisit(visit)).toEqual(saved);
  });

  it("rejects anonymous Supabase sessions for worker visit data", async () => {
    const { repository, client, session } = createMockRepository();
    const anonymousSession = { ...session, user: { ...session.user, is_anonymous: true } } as Session;
    vi.spyOn(client.auth, "getSession").mockResolvedValue({ data: { session: anonymousSession }, error: null });
    await expect(repository.listPatients()).rejects.toThrow("Sign in with your Asha worker account");
  });
});
