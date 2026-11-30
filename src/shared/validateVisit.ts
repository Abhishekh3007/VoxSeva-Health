// Runtime check used before any visit is stored. Both repositories must call it.
import type { BloodPressure, ConfirmedVisit, Glucose, GlucoseContext } from "./contracts";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isPositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  // The round trip rejects dates such as 2026-02-31.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isTimestamp(value: string): boolean {
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value));
}

function isGlucoseContext(value: unknown): value is GlucoseContext {
  return value === "fasting" || value === "random" || value === "after-food";
}

function isBloodPressure(value: unknown): value is BloodPressure {
  if (!isObject(value)) return false;
  const { systolic, diastolic } = value;
  return (
    typeof systolic === "number" &&
    Number.isInteger(systolic) &&
    systolic >= 40 &&
    systolic <= 300 &&
    typeof diastolic === "number" &&
    Number.isInteger(diastolic) &&
    diastolic >= 20 &&
    diastolic <= 200 &&
    systolic > diastolic
  );
}

/** Returns a clean copy without unknown fields, or throws with the reason. */
export function validateVisit(input: unknown): ConfirmedVisit {
  if (!isObject(input)) throw new Error("Visit must be an object");
  const { submissionId, patientId, visitDate, confirmedAt, bp, glucose } = input;
  if (!isText(confirmedAt) || !isTimestamp(confirmedAt)) throw new Error("Visit confirmation timestamp is invalid");
  if (!isText(submissionId) || !isUuid(submissionId)) throw new Error("submissionId must be a UUID");
  if (!isText(patientId)) throw new Error("patientId is required");
  if (!isDate(visitDate)) throw new Error("visitDate must be a real date in yyyy-mm-dd format");
  if (!["household", "maternal-newborn", "immunisation"].includes(String(input.category))) throw new Error("Visit category is required");
  if (!isText(input.observations)) throw new Error("Reported observations are required (say none if none reported)");
  if (input.confirmationSource !== "voice") throw new Error("Explicit voice confirmation is required");
  for (const key of ["observations", "counselling", "services", "referral", "accompaniment"] as const) {
    if (input[key] !== undefined && (typeof input[key] !== "string" || input[key].length > 10000)) throw new Error(`${key} must be text of at most 10000 characters`);
  }
  for (const key of ["correctionOf", "verificationId"] as const) {
    if (input[key] !== undefined && (typeof input[key] !== "string" || !isUuid(input[key]))) throw new Error(`${key} must be a UUID`);
  }

  let pressure: BloodPressure | undefined;
  if (bp !== undefined) {
    if (!isBloodPressure(bp)) {
      throw new Error("bp must contain valid whole-number systolic and diastolic values");
    }
    pressure = { systolic: bp.systolic, diastolic: bp.diastolic };
  }

  let sugar: Glucose | undefined;
  if (glucose !== undefined) {
    if (!isObject(glucose) || !isPositive(glucose.value) || glucose.value < 1 || glucose.value > 2000 || glucose.unit !== "mg/dL") {
      throw new Error('glucose needs a value from 1 to 2000 and unit "mg/dL"');
    }
    sugar = { value: glucose.value, unit: "mg/dL" };
  }

  const glucoseContext = input.glucoseContext;
  const visitNotes = input.visitNotes;
  if (visitNotes !== undefined && (typeof visitNotes !== "string" || visitNotes.length > 10000)) {
    throw new Error("visitNotes must be text of at most 10000 characters");
  }
  if (glucoseContext !== undefined && !isGlucoseContext(glucoseContext)) {
    throw new Error("glucoseContext must be fasting, random, or after-food");
  }
  if (glucose !== undefined && glucoseContext === undefined) throw new Error("Glucose context is required when glucose is recorded");
  if (glucose === undefined && glucoseContext !== undefined) throw new Error("Glucose context requires a glucose reading");
  const followUpDate = input.followUpDate;
  if (followUpDate !== undefined && (!isDate(followUpDate) || followUpDate < visitDate)) {
    throw new Error("followUpDate must be a real date on or after the visit date");
  }

  return {
    submissionId,
    patientId,
    visitDate,
    confirmedAt,
    confirmationSource: "voice",
    category: input.category as ConfirmedVisit["category"],
    observations: input.observations as string,
    ...Object.fromEntries(["counselling", "services", "referral", "accompaniment", "correctionOf", "verificationId"].filter(key => input[key] !== undefined).map(key => [key, input[key]])),
    ...(visitNotes?.trim() ? { visitNotes: visitNotes.trim() } : {}),
    ...(pressure ? { bp: pressure } : {}),
    ...(sugar ? { glucose: sugar } : {}),
    ...(glucoseContext ? { glucoseContext } : {}),
    ...(followUpDate ? { followUpDate } : {}),
  };
}
