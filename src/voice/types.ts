// Extensions owned by the voice module; shared contracts remain the source of truth.
import type { BloodPressure, Glucose, ConversationSession, TurnResult, ConfirmedVisit, Patient } from "../shared/contracts";

export type RecognitionLocale = "kn-IN" | "hi-IN" | "en-IN";
export type Intent = "start_visit" | "patient_name" | "yes" | "no" | "record_visit" |
  "correct_value" | "save_visit" | "cancel" | "retry" | "unknown";
export type GlucoseContext = "fasting" | "random" | "after-food";
export type Field = "bp" | "glucose" | "glucoseContext" | "followUpDate" | "visitDate";
export type CaptureField = Field | "category" | "observations" | "counselling" | "services" | "referral" | "accompaniment" | "visitNotes";
export type Stage = "IDLE" | "PATIENT_SELECTION" | "PATIENT_CONFIRMATION" |
  "VISIT_CAPTURE" | "CLARIFICATION" | "REVIEW" | "SAVE_REQUESTED";

export interface ParsedUtterance {
  intent: Intent;
  raw: string;
  normalized: string;
  patientName?: string;
  date?: string;
  bp?: BloodPressure;
  glucose?: Glucose;
  glucoseContext?: GlucoseContext;
  followUp?: string;
  issues: Partial<Record<Field, string>>;
  mentioned: Field[];
  observations?: string;
}

export interface VoiceState {
  stage: Stage;
  candidates: string[];
  glucoseContext?: GlucoseContext;
  followUpDate?: string;
  followUpLabel?: string;
  followUpConfirmed: boolean;
  reviewConfirmed: boolean;
  confirmedAt?: string;
  confirmedSnapshot?: string;
  issues: Partial<Record<Field, string>>;
  awaiting?: CaptureField | "followUpConfirmation";
  answered: CaptureField[];
  patient?: Patient;
  failedAttempts: number;
  observations: string[];
  notesIssue?: boolean;
}

export interface VoiceSession extends ConversationSession { voice: VoiceState }
export interface SaveAction {
  type: "SAVE_VISIT";
  visit: ConfirmedVisit;
  // Structured context/date and reviewed notes also travel in visit.
  metadata: { glucoseContext?: GlucoseContext; followUpDate?: string; observations: string[] };
}
export interface VoiceTurnResult extends TurnResult {
  session: VoiceSession;
  action?: SaveAction;
  candidates?: Patient[];
}
