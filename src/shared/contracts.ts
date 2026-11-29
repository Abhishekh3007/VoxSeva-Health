// Shared application/voice/persistence contracts. Explained in docs/CONTRACTS.md.

export interface Patient {
  id: string;
  name: string;
  nameEn: string;
  age?: number;
  village: string;
}

export type GlucoseContext = "fasting" | "random" | "after-food";

export interface BloodPressure {
  systolic: number;
  diastolic: number;
}

export interface Glucose {
  value: number;
  unit: "mg/dL";
}

/** A visit being dictated. Fields fill up over several turns. */
export interface VisitDraft {
  /** Created once per draft (crypto.randomUUID). Storage uses it to reject duplicates. */
  submissionId: string;
  patientId?: string;
  visitDate?: string; // yyyy-mm-dd
  bp?: BloodPressure;
  glucose?: Glucose;
  glucoseContext?: GlucoseContext;
  followUpDate?: string;
  /** Confirmed unstructured observations; never raw audio. */
  visitNotes?: string;
}

/** A draft the health worker reviewed and confirmed. Only this can be saved. */
export interface ConfirmedVisit extends VisitDraft {
  patientId: string;
  visitDate: string;
  confirmedAt: string; // ISO 8601
}

export interface Visit extends ConfirmedVisit {
  id: string;
  savedAt: string; // ISO 8601
}

export type Language = "kn-IN" | "en-IN";

export type VoiceStatus =
  | "idle"
  | "listening"
  | "processing"
  | "clarifying"
  | "confirming"
  | "saved"
  | "error";

export type SpeechFailure =
  | "unsupported"
  | "permission-denied"
  | "no-speech"
  | "network"
  | "unknown";

export interface ConversationSession {
  status: VoiceStatus;
  language: Language;
  draft: VisitDraft;
  patientConfirmed: boolean;
}

/** What one spoken or typed turn produces. */
export interface TurnResult {
  session: ConversationSession; // the next state
  reply: string; // what the assistant says
  /** Set on the explicit save command after all required confirmations. */
  confirmedVisit?: ConfirmedVisit;
  failure?: SpeechFailure;
}

export type StorageMode = "demo" | "supabase";

export interface VisitRepository {
  readonly mode: StorageMode;
  listPatients(): Promise<Patient[]>;
  /** Case-insensitive partial match on name or nameEn. An empty query returns everyone. */
  searchPatients(query: string): Promise<Patient[]>;
  getPatient(id: string): Promise<Patient | null>;
  /**
   * Rejects an unconfirmed or invalid visit and an unknown patient.
   * Saving the same submissionId again returns the visit already stored.
   */
  saveVisit(visit: ConfirmedVisit): Promise<Visit>;
  /** Newest visitDate first, then newest savedAt. */
  listVisits(patientId?: string): Promise<Visit[]>;
  getVisit(id: string): Promise<Visit | null>;
}
