import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { createDemoRepository } from "../../src/repository/demo";
import type { ConfirmedVisit } from "../../src/shared/contracts";

let factory: IDBFactory;
beforeEach(() => {
  factory = new IDBFactory();
});

const repo = () => createDemoRepository(factory);

const visit = (over: Partial<ConfirmedVisit> = {}): ConfirmedVisit => ({
  submissionId: crypto.randomUUID(),
  patientId: "P102",
  visitDate: "2026-01-15",
  bp: { systolic: 120, diastolic: 80 },
  confirmedAt: "2026-01-15T10:00:00.000Z",
  ...over,
});

describe("patient lookup", () => {
  it("returns the fictional patients and includes Lakshmi as P102", async () => {
    const patients = await repo().listPatients();
    expect(patients).toHaveLength(3);
    expect(patients.find((patient) => patient.id === "P102")?.nameEn).toBe("Lakshmi");
    expect(await repo().searchPatients("")).toHaveLength(3);
  });

  it.each(["LAKSH", "ಲಕ್ಷ್ಮ", "  laksh "])("matches part of a name: %s", async (query) => {
    expect((await repo().searchPatients(query)).map((p) => p.id)).toEqual(["P102"]);
  });

  it("returns one patient or null", async () => {
    expect((await repo().getPatient("P102"))?.nameEn).toBe("Lakshmi");
    expect(await repo().getPatient("nope")).toBeNull();
  });
});

describe("saving visits", () => {
  it("saves a confirmed visit", async () => {
    const input = visit();
    const saved = await repo().saveVisit(input);
    expect(saved).toMatchObject(input);
    expect(saved.id).toBeTruthy();
    expect(Date.parse(saved.savedAt)).not.toBeNaN();
    expect(await repo().listVisits("P102")).toEqual([saved]);
    expect(await repo().getVisit(saved.id)).toEqual(saved);
  });

  it("accepts glucose alone", async () => {
    const input = visit({ bp: undefined, glucose: { value: 110.5, unit: "mg/dL" } });
    await expect(repo().saveVisit(input)).resolves.toMatchObject({ glucose: input.glucose });
  });

  it.each<[string, object]>([
    ["unconfirmed", { confirmedAt: undefined }],
    ["blank confirmation", { confirmedAt: "" }],
    ["missing submissionId", { submissionId: "" }],
    ["invalid submission UUID", { submissionId: "not-a-uuid" }],
    ["missing patient", { patientId: undefined }],
    ["unknown patient", { patientId: "nope" }],
    ["wrong date format", { visitDate: "15-01-2026" }],
    ["impossible date", { visitDate: "2026-02-31" }],
    ["no measurement", { bp: undefined }],
    ["partial bp", { bp: { systolic: 120 } }],
    ["out-of-range blood pressure", { bp: { systolic: 20, diastolic: 10 } }],
    ["reversed blood pressure", { bp: { systolic: 80, diastolic: 120 } }],
    ["negative glucose", { glucose: { value: -1, unit: "mg/dL" } }],
    ["out-of-range glucose", { glucose: { value: 2500, unit: "mg/dL" } }],
    ["wrong glucose unit", { glucose: { value: 6, unit: "mmol/L" } }],
  ])("rejects a visit that is %s", async (_label, over) => {
    await expect(repo().saveVisit({ ...visit(), ...over } as ConfirmedVisit)).rejects.toThrow();
    expect(await repo().listVisits("P102")).toEqual([]);
  });

  it("stores a repeated submission once", async () => {
    const input = visit();
    const first = await repo().saveVisit(input);
    const second = await repo().saveVisit(input);
    expect(second).toEqual(first);
    expect(await repo().listVisits("P102")).toHaveLength(1);
  });

  it("stores simultaneous repeated submissions once", async () => {
    const storage = repo();
    const input = visit();
    const saved = await Promise.all(Array.from({ length: 5 }, () => storage.saveVisit(input)));
    expect(new Set(saved.map((v) => v.id)).size).toBe(1);
    expect(await storage.listVisits("P102")).toHaveLength(1);
  });

  it("keeps visits after a page refresh", async () => {
    const saved = await repo().saveVisit(visit());
    expect(await repo().listVisits("P102")).toEqual([saved]);
  });

  it("lists newest visits first", async () => {
    const storage = repo();
    for (const visitDate of ["2026-02-01", "2026-03-01", "2026-01-01"]) {
      await storage.saveVisit(visit({ visitDate }));
    }
    expect((await storage.listVisits("P102")).map((v) => v.visitDate)).toEqual([
      "2026-03-01",
      "2026-02-01",
      "2026-01-01",
    ]);
  });
});
