import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createDemoRepository } from "../../src/repository/demo";
import { confirmed } from "../support/workflow";
import type { ConfirmedVisit } from "../../src/shared/contracts";
describe("local fictional registry and persistence", () => {
  it("verifies explicit name variants only", async () => {
    const r = createDemoRepository(new IDBFactory()), id = crypto.randomUUID();
    expect(await r.verifyPatient("P102", "Laksh", id)).toBeNull();
    expect(await r.verifyPatient("P102", "Meena", id)).toBeNull();
    expect(await r.verifyPatient("P102", "ಲಕ್ಷ್ಮೀ", id)).toBeTruthy();
    expect(await r.resolvePatientId("P102 or P103")).toBe(false);
  });
  it("saves without vitals, retries concurrently once, rejects conflicting payload and survives refresh", async () => {
    const factory = new IDBFactory(), r = createDemoRepository(factory), input = await confirmed(r);
    const saved = await Promise.all(Array.from({ length: 5 }, () => r.saveVisit(input)));
    expect(new Set(saved.map(v => v.id)).size).toBe(1);
    await expect(r.saveVisit({ ...input, observations: "different" })).rejects.toThrow(/different payload/);
    expect(await createDemoRepository(factory).getVisit(saved[0].id)).toEqual(saved[0]);
    expect(await createDemoRepository(factory).listVisits()).toHaveLength(1);
  });
  it.each([
    { confirmedAt: undefined }, { confirmationSource: undefined }, { submissionId: "bad" }, { verificationId: crypto.randomUUID() },
    { patientId: "P999" }, { visitDate: "2026-02-31" }, { category: undefined }, { observations: "" },
    { bp: { systolic: 120 } }, { bp: { systolic: 80, diastolic: 120 } }, { glucose: { value: 110, unit: "mg/dL" } },
    { glucoseContext: "fasting" }, { followUpDate: "2020-01-01" }, { observations: "a".repeat(10001) },
  ])("rejects invalid/unverified payload %j", async overrides => {
    const r = createDemoRepository(new IDBFactory()), input = await confirmed(r);
    await expect(r.saveVisit({ ...input, ...overrides } as ConfirmedVisit)).rejects.toThrow();
    expect(await r.listVisits()).toEqual([]);
  });
  it("appends linked corrections and retains the original", async () => {
    const r = createDemoRepository(new IDBFactory()), original = await r.saveVisit(await confirmed(r));
    const correction = { ...await confirmed(r), correctionOf: original.id, observations: "Corrected report" };
    const saved = await r.saveVisit(correction);
    expect(saved.correctionOf).toBe(original.id);
    expect(await r.getVisit(original.id)).toEqual(original);
    expect(await r.listVisits()).toHaveLength(2);
  });
});
