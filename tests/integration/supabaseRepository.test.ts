import { afterEach, describe, expect, it, vi } from "vitest";
import { connectedFixture } from "../support/connected";
import { confirmed } from "../support/workflow";
afterEach(() => vi.restoreAllMocks());
describe("Supabase SDK contract", () => {
  it("bounds a hung write to 20 seconds and safely retries after a transport abort", async () => {
    const c = connectedFixture(), r = c.repository(), input = await confirmed(r), controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal,"timeout").mockReturnValue(controller.signal);
    c.hangNextResponse();
    const pending = expect(r.saveVisit(input)).rejects.toThrow(/timed out/);
    await vi.waitFor(() => expect(c.rows).toHaveLength(1));
    expect(timeout).toHaveBeenCalledWith(20000); controller.abort();
    await pending; timeout.mockRestore();
    const saved = await r.saveVisit(input);
    expect(saved.id).toBe(c.rows[0].id); expect(c.rows).toHaveLength(1);
  });
  it("uses scoped RPC verification and a server write, retries a lost response, retrieves after recreation", async () => {
    const c = connectedFixture(), r = c.repository(), input = await confirmed(r);
    c.loseNextResponse();
    await expect(r.saveVisit(input)).rejects.toThrow(/Response lost/);
    const saved = await r.saveVisit(input);
    expect(c.rows).toHaveLength(1); expect(saved.observations).toBe(input.observations);
    expect(await c.repository().getVisit(saved.id)).toEqual(saved);
    await expect(r.saveVisit({ ...input, observations: "changed" })).rejects.toThrow(/different payload/);
    const urls = c.fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls.some(url => url.endsWith("/patients"))).toBe(false);
    const writes = c.fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/rpc/submit_verified_visit"));
    for (const [, init] of writes) {
      expect(String(init?.body)).not.toMatch(/owner_id|savedAt|created_at/);
    }
  });
  it("blocks unapproved and anonymous workers and never permits roster browsing", async () => {
    const c = connectedFixture(), r = c.repository();
    await expect(r.listPatients()).rejects.toThrow(/disabled/);
    c.revoke(); await expect(r.checkAccess()).rejects.toThrow(/Active ASHA/);
    await expect(r.resolvePatientId("P102")).rejects.toThrow(/Active ASHA/);
    c.session.user.is_anonymous = true;
    await expect(r.listVisits()).rejects.toThrow(/Sign in/);
  });
});
