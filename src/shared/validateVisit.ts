// Runtime check used before any visit is stored. Both repositories must call it.
import type { BloodPressure, ConfirmedVisit, Glucose } from "./contracts";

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

/** Returns a clean copy without unknown fields, or throws with the reason. */
export function validateVisit(input: unknown): ConfirmedVisit {
  if (!isObject(input)) throw new Error("Visit must be an object");
  const { submissionId, patientId, visitDate, confirmedAt, bp, glucose } = input;
  if (!isText(confirmedAt)) throw new Error("Visit is not confirmed");
  if (!isText(submissionId)) throw new Error("submissionId is required");
  if (!isText(patientId)) throw new Error("patientId is required");
  if (!isDate(visitDate)) throw new Error("visitDate must be a real date in yyyy-mm-dd format");
  if (bp === undefined && glucose === undefined) throw new Error("bp or glucose is required");

  let pressure: BloodPressure | undefined;
  if (bp !== undefined) {
    if (!isObject(bp) || !isPositive(bp.systolic) || !isPositive(bp.diastolic)) {
      throw new Error("bp needs positive numbers systolic and diastolic");
    }
    pressure = { systolic: bp.systolic, diastolic: bp.diastolic };
  }

  let sugar: Glucose | undefined;
  if (glucose !== undefined) {
    if (!isObject(glucose) || !isPositive(glucose.value) || glucose.unit !== "mg/dL") {
      throw new Error('glucose needs a positive number value and unit "mg/dL"');
    }
    sugar = { value: glucose.value, unit: "mg/dL" };
  }

  return { submissionId, patientId, visitDate, confirmedAt, bp: pressure, glucose: sugar };
}
