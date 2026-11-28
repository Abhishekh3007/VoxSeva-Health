// Voice-only types (Developer 1). Types shared across the app are in src/shared/contracts.ts.
import type { BloodPressure, Glucose } from "../shared/contracts";

export type Intent = "record_visit" | "confirm" | "cancel" | "unknown";

export interface ParsedUtterance {
  intent: Intent;
  raw: string;
  patientName?: string;
  date?: string; // yyyy-mm-dd
  bp?: BloodPressure;
  glucose?: Glucose;
}
