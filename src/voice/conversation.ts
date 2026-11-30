import type { ConfirmedVisit, Language, SpeechFailure, VisitRepository } from "../shared/contracts";
import type { CaptureField, VoiceSession, VoiceTurnResult } from "./types";
import { normalizeTranscript, parsePatientId, parseUtterance } from "./parser";
import { kolkataDate, resolveFollowUp, validDate } from "./dates";
import { validateVisit } from "../shared/validateVisit";

const sequence: CaptureField[] = ["category", "observations", "counselling", "services", "referral", "accompaniment", "bp", "glucose", "followUpDate"];
const say = (s: VoiceSession, en: string, kn: string) => s.language === "kn-IN" ? kn : en;
export function createSession(language: Language = "kn-IN", submissionId: string = crypto.randomUUID()): VoiceSession {
  return { language, status: "idle", draft: { submissionId }, patientConfirmed: false,
    voice: { stage: "IDLE", candidates: [], answered: [], followUpConfirmed: false, reviewConfirmed: false, issues: {}, failedAttempts: 0, observations: [] } };
}
const snapshot = (s: VoiceSession) => JSON.stringify(s.draft);
function invalidate(s: VoiceSession) {
  s.voice.reviewConfirmed = false;
  delete s.voice.confirmedAt;
  delete s.voice.confirmedSnapshot;
}

export function reviewText(s: VoiceSession): string {
  const d = s.draft, empty = say(s, "Not recorded", "ದಾಖಲಿಸಿಲ್ಲ");
  const category = d.category === "household" ? say(s, "General household", "ಸಾಮಾನ್ಯ ಮನೆ ಭೇಟಿ")
    : d.category === "maternal-newborn" ? say(s, "Maternal/newborn follow-up", "ತಾಯಿ ಮತ್ತು ನವಜಾತ ಶಿಶು ಭೇಟಿ") : say(s, "Immunisation", "ಲಸಿಕೆ");
  const context = d.glucoseContext === "fasting" ? say(s, "fasting", "ಖಾಲಿ ಹೊಟ್ಟೆ")
    : d.glucoseContext === "random" ? say(s, "random", "ರ್ಯಾಂಡಮ್") : say(s, "after food", "ಊಟದ ನಂತರ");
  return [
    `${s.voice.patient?.[s.language === "kn-IN" ? "name" : "nameEn"] ?? d.patientId}, ${d.patientId}.`,
    `${say(s, "Category", "ಭೇಟಿಯ ವಿಧ")}: ${category}.`,
    `${say(s, "Visit date", "ಭೇಟಿಯ ದಿನಾಂಕ")}: ${d.visitDate}.`,
    ...(["observations", "counselling", "services", "referral", "accompaniment", "visitNotes"] as const).map((key, i) =>
      `${say(s, ["Observations", "Counselling", "Services or supplies", "Referral", "Accompaniment", "Notes"][i], ["ಗಮನಿಸಿದ ವಿವರಗಳು", "ನೀಡಿದ ಸಲಹೆ", "ಸೇವೆಗಳು ಅಥವಾ ಸಾಮಗ್ರಿಗಳು", "ರೆಫರಲ್", "ಜೊತೆಯಲ್ಲಿ ಹೋದ ವಿವರ", "ಟಿಪ್ಪಣಿ"][i])}: ${d[key] ?? empty}.`),
    `${say(s, "Blood pressure", "ರಕ್ತದೊತ್ತಡ")}: ${d.bp ? `${d.bp.systolic} / ${d.bp.diastolic} mmHg` : empty}.`,
    `${say(s, "Blood glucose", "ರಕ್ತದ ಸಕ್ಕರೆ")}: ${d.glucose ? `${d.glucose.value} mg/dL, ${context}` : empty}.`,
    `${say(s, "Follow-up", "ಮುಂದಿನ ಭೇಟಿ")}: ${d.followUpDate ?? empty}.`,
    ...(d.correctionOf ? [`${say(s, "Correction of record", "ಹಿಂದಿನ ದಾಖಲೆಯ ತಿದ್ದುಪಡಿ")}: ${d.correctionOf}.`] : []),
    say(s, 'Say "Confirm details" aloud, or correct a field. Then give a separate "Submit visit" command.',
      'ತಿದ್ದುಪಡಿ ಇದ್ದರೆ ಹೇಳಿ. ಸರಿಯಾಗಿದ್ದರೆ "ವಿವರಗಳನ್ನು ದೃಢಪಡಿಸಿ" ಎಂದು ಧ್ವನಿಯಲ್ಲಿ ಹೇಳಿ. ನಂತರ ಪ್ರತ್ಯೇಕವಾಗಿ "ಭೇಟಿ ಸಲ್ಲಿಸಿ" ಎಂದು ಹೇಳಿ.'),
  ].join(" ");
}
function question(s: VoiceSession, field: CaptureField): string {
  const optional = say(s, " Say skip if not recorded.", " ದಾಖಲಿಸದಿದ್ದರೆ ಬಿಡಿ ಎಂದು ಹೇಳಿ.");
  const prompts: Record<CaptureField, [string, string]> = {
    category: ["What is the visit category: general household, maternal/newborn follow-up, or immunisation?", "ಭೇಟಿಯ ವಿಧ ಯಾವುದು: ಸಾಮಾನ್ಯ ಮನೆ ಭೇಟಿ, ತಾಯಿ ಮತ್ತು ನವಜಾತ ಶಿಶು ಭೇಟಿ, ಅಥವಾ ಲಸಿಕೆ?"],
    observations: s.draft.category === "maternal-newborn"
      ? ["Report the mother or newborn observations, feeding and concerns. Say none if none reported.", "ತಾಯಿ ಅಥವಾ ನವಜಾತ ಶಿಶುವಿನ ಬಗ್ಗೆ ಗಮನಿಸಿದ ವಿವರಗಳು, ಹಾಲುಣಿಸುವಿಕೆ ಮತ್ತು ತಿಳಿಸಿದ ತೊಂದರೆಗಳನ್ನು ಹೇಳಿ. ಇಲ್ಲದಿದ್ದರೆ ಇಲ್ಲ ಎಂದು ಹೇಳಿ."]
      : s.draft.category === "immunisation"
      ? ["Report the immunisation record checked, doses due or received, and any reported concerns. Say none if none reported.", "ಪರಿಶೀಲಿಸಿದ ಲಸಿಕೆ ದಾಖಲೆ, ಬಾಕಿ ಅಥವಾ ಪಡೆದ ಡೋಸ್ ಮತ್ತು ತಿಳಿಸಿದ ತೊಂದರೆಗಳನ್ನು ಹೇಳಿ. ಇಲ್ಲದಿದ್ದರೆ ಇಲ್ಲ ಎಂದು ಹೇಳಿ."]
      : ["Report household observations and concerns, including any reported symptoms. Say none if none reported.", "ಮನೆಯ ಭೇಟಿಯಲ್ಲಿ ಗಮನಿಸಿದ ವಿವರಗಳು ಮತ್ತು ತಿಳಿಸಿದ ತೊಂದರೆ ಅಥವಾ ಲಕ್ಷಣಗಳನ್ನು ಹೇಳಿ. ಇಲ್ಲದಿದ್ದರೆ ಇಲ್ಲ ಎಂದು ಹೇಳಿ."],
    counselling: ["What counselling did you provide?", "ನೀವು ನೀಡಿದ ಸಲಹೆ ಏನು?"],
    services: s.draft.category === "immunisation"
      ? ["What vaccination service or supplies were actually provided? Include vaccine, dose and date if known.", "ವಾಸ್ತವವಾಗಿ ನೀಡಿದ ಲಸಿಕೆ ಸೇವೆ ಅಥವಾ ಸಾಮಗ್ರಿಗಳನ್ನು ಹೇಳಿ. ತಿಳಿದಿದ್ದರೆ ಲಸಿಕೆ, ಡೋಸ್ ಮತ್ತು ದಿನಾಂಕ ಹೇಳಿ."]
      : ["What services or supplies did you actually provide?", "ನೀವು ವಾಸ್ತವವಾಗಿ ನೀಡಿದ ಸೇವೆಗಳು ಅಥವಾ ಸಾಮಗ್ರಿಗಳು ಯಾವುವು?"],
    referral: ["Was a referral made? Report the destination and reason given.", "ರೆಫರಲ್ ಮಾಡಿದ್ದೀರಾ? ಕಳುಹಿಸಿದ ಸ್ಥಳ ಮತ್ತು ನೀಡಿದ ಕಾರಣ ಹೇಳಿ."],
    accompaniment: ["Did you accompany the patient? Report where and what assistance you provided.", "ರೋಗಿಯ ಜೊತೆಯಲ್ಲಿ ಹೋಗಿದ್ದೀರಾ? ಎಲ್ಲಿಗೆ ಮತ್ತು ನೀಡಿದ ಸಹಾಯ ಹೇಳಿ."],
    bp: ["What blood pressure was measured? Say both numbers, for example BP 120 by 80.", "ಅಳೆಯಲಾದ ರಕ್ತದೊತ್ತಡ ಎಷ್ಟು? ಎರಡೂ ಸಂಖ್ಯೆಗಳು ಹೇಳಿ, ಉದಾಹರಣೆಗೆ ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು."],
    glucose: ["What blood glucose was measured in mg/dL?", "ಅಳೆಯಲಾದ ರಕ್ತದ ಸಕ್ಕರೆ ಎಷ್ಟು ಮಿಲಿಗ್ರಾಂ ಪ್ರತಿ ಡೆಸಿಲೀಟರ್?"],
    glucoseContext: ["Was that glucose fasting, random, or after food?", "ಆ ಸಕ್ಕರೆ ಪರೀಕ್ಷೆ ಖಾಲಿ ಹೊಟ್ಟೆ, ರ್ಯಾಂಡಮ್ ಅಥವಾ ಊಟದ ನಂತರವೇ?"],
    followUpDate: ["What follow-up date was agreed? Say YYYY-MM-DD or a weekday.", "ಒಪ್ಪಿದ ಮುಂದಿನ ಭೇಟಿಯ ದಿನಾಂಕ ಯಾವುದು? ವರ್ಷ-ತಿಂಗಳು-ದಿನ ಅಥವಾ ವಾರದ ದಿನ ಹೇಳಿ."],
    visitDate: ["Say the visit date as YYYY-MM-DD.", "ಭೇಟಿಯ ದಿನಾಂಕವನ್ನು ವರ್ಷ-ತಿಂಗಳು-ದಿನ ರೂಪದಲ್ಲಿ ಹೇಳಿ."],
    visitNotes: ["Say the replacement note.", "ಬದಲಿಸಬೇಕಾದ ಟಿಪ್ಪಣಿ ಹೇಳಿ."],
  };
  return say(s, ...prompts[field]) + (!["category", "observations", "glucoseContext", "visitDate"].includes(field) ? optional : "");
}
function next(s: VoiceSession): VoiceTurnResult {
  if (s.draft.glucose && !s.draft.glucoseContext) {
    s.voice.awaiting = "glucoseContext"; s.voice.stage = "CLARIFICATION";
    return { session: s, reply: question(s, "glucoseContext") };
  }
  const field = sequence.find(f => !s.voice.answered.includes(f));
  if (field) {
    s.voice.awaiting = field; s.voice.stage = "VISIT_CAPTURE"; s.status = "clarifying";
    return { session: s, reply: question(s, field) };
  }
  s.voice.stage = "REVIEW"; s.status = "confirming"; delete s.voice.awaiting;
  return { session: s, reply: reviewText(s) };
}
function retry(s: VoiceSession, en: string, kn: string): VoiceTurnResult {
  s.voice.failedAttempts++;
  return { session: s, reply: say(s, en, kn) };
}
export function processRecognitionFailure(s: VoiceSession, failure: SpeechFailure): VoiceTurnResult {
  const messages: Record<SpeechFailure, [string,string]> = {
    unsupported: ["Speech recognition is unavailable. Use a supported browser; typing remains available.", "ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ಬೆಂಬಲಿತ ಬ್ರೌಸರ್ ಬಳಸಿ; ಟೈಪ್ ಮಾಡುವ ಆಯ್ಕೆ ಲಭ್ಯವಿದೆ."],
    "permission-denied": ["Microphone permission was denied. Allow it in site settings and retry.", "ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಸಿಕ್ಕಿಲ್ಲ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿ ನೀಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ."],
    "no-speech": ["No speech was heard. Please repeat.", "ಮಾತು ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ."],
    network: ["The recognition engine may need the internet. Check your connection or type.", "ಧ್ವನಿ ಗುರುತಿಸಲು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗಬಹುದು. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ."],
    unknown: ["Speech recognition failed. Retry or type your response.", "ಮಾತು ಗುರುತಿಸಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ."],
  };
  return { session: s, failure, reply: say(s, ...messages[failure]) };
}

/** Identity uses scoped repository verification. Audio and persistence stay in the app. */
export async function processTurn(input: VoiceSession, raw: string, repository: VisitRepository, now: string, source: "voice" | "typed" = "typed"): Promise<VoiceTurnResult> {
  const s: VoiceSession = structuredClone(input), v = s.voice, d = s.draft;
  const text = normalizeTranscript(raw).replace(/[.!?,]+$/g, "").trim();
  if (s.status === "saved" || v.stage === "SAVE_REQUESTED") return { session: s, reply: say(s, "This submission is already in progress or saved.", "ಈ ಸಲ್ಲಿಕೆ ನಡೆಯುತ್ತಿದೆ ಅಥವಾ ಉಳಿದಿದೆ.") };
  if (/^(cancel|cancel visit|ರದ್ದು|ರದ್ದು ಮಾಡಿ)$/.test(text)) return { session: createSession(s.language), reply: say(s, "Visit cancelled.", "ಭೇಟಿ ರದ್ದಾಗಿದೆ.") };
  if (v.stage === "IDLE") {
    if (!/^(start patient visit|start visit|begin visit|ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ|ಹೊಸ ಭೇಟಿ)$/.test(text)) return retry(s, "Begin a visit first.", "ಮೊದಲು ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ.");
    d.visitDate = kolkataDate(now); v.stage = "PATIENT_SELECTION";
    return { session: s, reply: say(s, "Welcome. Say the existing patient ID, for example P one zero two.", "ನಮಸ್ಕಾರ. ಈಗಿರುವ ರೋಗಿಯ ಐಡಿ ಹೇಳಿ. ಉದಾಹರಣೆಗೆ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು.") };
  }
  if (v.stage === "PATIENT_SELECTION") {
    const id = parsePatientId(raw).id;
    if (d.patientId && id !== d.patientId) return retry(s, "Repeat the same patient ID for this retained draft, or cancel to start another visit.", "ಈ ಉಳಿದ ಕರಡುಗಾಗಿ ಅದೇ ರೋಗಿಯ ಐಡಿ ಮತ್ತೆ ಹೇಳಿ. ಬೇರೆ ಭೇಟಿಗೆ ರದ್ದು ಮಾಡಿ.");
    if (!id || !await repository.resolvePatientId(id)) return retry(s, "Unknown or unclear ID. Say one complete existing patient ID.", "ಐಡಿ ಸಿಕ್ಕಿಲ್ಲ ಅಥವಾ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. ಈಗಿರುವ ಒಂದೇ ಸಂಪೂರ್ಣ ರೋಗಿಯ ಐಡಿ ಮತ್ತೆ ಹೇಳಿ.");
    d.patientId = id; v.stage = "PATIENT_CONFIRMATION";
    return { session: s, reply: say(s, "Now say the patient's name to verify this ID.", "ಈಗ ಈ ಐಡಿಯನ್ನು ಪರಿಶೀಲಿಸಲು ರೋಗಿಯ ಹೆಸರು ಹೇಳಿ.") };
  }
  if (v.stage === "PATIENT_CONFIRMATION") {
    const proof = await repository.verifyPatient(d.patientId!, raw, d.submissionId);
    if (!proof) return retry(s, "The name did not match. Say the patient's full registered name, or cancel to try another ID. Yes alone cannot verify identity.", "ಹೆಸರು ಹೊಂದಲಿಲ್ಲ. ನೋಂದಾಯಿತ ರೋಗಿಯ ಹೆಸರು ಮತ್ತೆ ಹೇಳಿ. ಬೇರೆ ಐಡಿಗೆ ರದ್ದು ಮಾಡಿ. ಹೌದು ಎಂಬ ಉತ್ತರ ಸಾಕಾಗುವುದಿಲ್ಲ.");
    s.patientConfirmed = true; d.verificationId = proof.verificationId; v.patient = proof.patient;
    return next(s);
  }
  if (!s.patientConfirmed || !d.verificationId) return retry(s, "Patient verification required.", "ರೋಗಿಯ ಪರಿಶೀಲನೆ ಅಗತ್ಯ.");
  if (/^(retry|repeat|ಮತ್ತೆ|ಮತ್ತೆ ಹೇಳಿ)$/.test(text)) return v.awaiting ? { session: s, reply: question(s, v.awaiting as CaptureField) } : next(s);
  const confirm = /^(confirm details|i confirm|yes|ಹೌದು|ವಿವರಗಳನ್ನು ದೃಢಪಡಿಸಿ)$/.test(text);
  const submit = /^(submit visit|save visit|submit|ಭೇಟಿ ಸಲ್ಲಿಸಿ|ಉಳಿಸಿ|ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ)$/.test(text);
  if (confirm && v.stage === "REVIEW") {
    if (source !== "voice") return retry(s, "Use the microphone to explicitly confirm the read-back. Typed confirmation cannot submit a visit.", "ಓದಿದ ವಿವರಗಳನ್ನು ಮೈಕ್ರೊಫೋನ್ ಮೂಲಕ ಧ್ವನಿಯಲ್ಲಿ ದೃಢಪಡಿಸಿ. ಟೈಪ್ ಮಾಡಿದ ದೃಢೀಕರಣ ಸಾಕಾಗುವುದಿಲ್ಲ.");
    v.reviewConfirmed = true; v.confirmedAt = now; v.confirmedSnapshot = snapshot(s);
    return { session: s, reply: say(s, 'Details confirmed. Now give the separate "Submit visit" command.', 'ವಿವರಗಳು ದೃಢಪಟ್ಟಿವೆ. ಈಗ ಪ್ರತ್ಯೇಕವಾಗಿ "ಭೇಟಿ ಸಲ್ಲಿಸಿ" ಎಂದು ಹೇಳಿ.') };
  }
  if (submit) {
    if (!v.reviewConfirmed || v.confirmedSnapshot !== snapshot(s) || v.stage !== "REVIEW") {
      invalidate(s); return retry(s, "Review all fields and confirm them aloud before a separate submit command.", "ಎಲ್ಲಾ ವಿವರ ಪರಿಶೀಲಿಸಿ ಧ್ವನಿಯಲ್ಲಿ ದೃಢಪಡಿಸಿ. ನಂತರ ಪ್ರತ್ಯೇಕವಾಗಿ ಸಲ್ಲಿಸಿ.");
    }
    const visit = validateVisit({ ...d, confirmedAt: v.confirmedAt, confirmationSource: "voice" }) as ConfirmedVisit;
    v.stage = "SAVE_REQUESTED";
    return { session: s, reply: say(s, "Submitting. Wait for the saved record.", "ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ. ಉಳಿಸಿದ ದಾಖಲೆ ಬರುವವರೆಗೆ ಕಾಯಿರಿ."),
      action: { type: "SAVE_VISIT", visit, metadata: { glucoseContext: d.glucoseContext, followUpDate: d.followUpDate, observations: [] } } };
  }
  // Corrections select one field explicitly; failed corrections also invalidate confirmation.
  const edit = /^(?:change|correct|replace)\s+(observations|counselling|services|referral|accompaniment|category|notes|bp|glucose|followup|visit date)(?:\s+to)?\s*:?\s*(.*)$/i.exec(text);
  const knEdit = /^(ಗಮನಿಸಿದ ವಿವರಗಳು|ಸಲಹೆ|ಸೇವೆಗಳು|ರೆಫರಲ್|ಜೊತೆ|ಭೇಟಿಯ ವಿಧ|ಟಿಪ್ಪಣಿ)\s+ತಿದ್ದುಪಡಿ\s*:?\s*(.*)$/u.exec(raw.trim());
  const knFields = ["observations","counselling","services","referral","accompaniment","category","visitNotes"] as const;
  const knNames = ["ಗಮನಿಸಿದ ವಿವರಗಳು","ಸಲಹೆ","ಸೇವೆಗಳು","ರೆಫರಲ್","ಜೊತೆ","ಭೇಟಿಯ ವಿಧ","ಟಿಪ್ಪಣಿ"];
  let field = v.awaiting as CaptureField | undefined;
  let answer = raw.trim();
  if (edit) {
    field = ({ notes: "visitNotes", followup: "followUpDate", "visit date": "visitDate" } as Record<string,CaptureField>)[edit[1]] ?? edit[1] as CaptureField;
    // Keep reported prose exactly as spoken/typed, including original digits and case.
    answer = raw.replace(/^(?:change|correct|replace)\s+(?:observations|counselling|services|referral|accompaniment|category|notes|bp|sugar|glucose|follow[ -]?up|visit date)(?:\s+to)?\s*:?\s*/i, "").trim();
  } else if (knEdit) { field = knFields[knNames.indexOf(knEdit[1])]; answer = knEdit[2]; }
  else if (v.stage === "REVIEW") {
    const parsed = parseUtterance(raw);
    if (parsed.mentioned.length === 1) { field = parsed.mentioned[0]; }
    else if (/^(note|ಟಿಪ್ಪಣಿ)\s/u.test(raw)) { field = "visitNotes"; }
    else { invalidate(s); return retry(s, "Name one field to correct, for example change observations to no fever.", "ತಿದ್ದಬೇಕಾದ ಒಂದೇ ವಿವರ ಹೇಳಿ. ಉದಾಹರಣೆಗೆ ಗಮನಿಸಿದ ವಿವರಗಳು ತಿದ್ದುಪಡಿ ಜ್ವರ ಇಲ್ಲ."); }
  }
  if (!field) return next(s);
  invalidate(s);
  const skip = /^(skip|ಬಿಡಿ|ಬಿಟ್ಟುಬಿಡಿ)$/u.test(normalizeTranscript(answer));
  const invalid = () => { v.awaiting = field; v.stage = "CLARIFICATION"; return retry(s, "That value is unclear. " + question(s, field!), "ಆ ವಿವರ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. " + question(s, field!)); };
  if (skip && ["category", "observations", "glucoseContext", "visitDate"].includes(field)) return invalid();
  if (skip) {
    delete d[field];
    if (field === "glucose") delete d.glucoseContext;
  } else if (field === "category") {
    const categories: Record<string, NonNullable<typeof d.category>> = {
      household: "household", "general household": "household", "ಸಾಮಾನ್ಯ ಮನೆ ಭೇಟಿ": "household",
      "maternal/newborn follow-up": "maternal-newborn", "maternal newborn": "maternal-newborn", "maternal-newborn": "maternal-newborn", "ತಾಯಿ ಮತ್ತು ನವಜಾತ ಶಿಶು ಭೇಟಿ": "maternal-newborn",
      immunisation: "immunisation", immunization: "immunisation", "ಲಸಿಕೆ": "immunisation",
    };
    const category = categories[normalizeTranscript(answer)];
    if (!category) return invalid();
    if (d.category && d.category !== category) v.answered = v.answered.filter(f => !["observations","counselling","services","referral","accompaniment"].includes(f));
    d.category = category;
  } else if (["observations", "counselling", "services", "referral", "accompaniment", "visitNotes"].includes(field)) {
    if (!answer || answer.length > 10000 || /^(yes|ಹೌದು|confirm details|ವಿವರಗಳನ್ನು ದೃಢಪಡಿಸಿ)$/iu.test(answer)) return invalid();
    (d as unknown as Record<string, unknown>)[field] = answer;
  } else if (field === "followUpDate" || field === "visitDate") {
    const clean = normalizeTranscript(answer).replace(/^(?:followup|visit date)\s*(?:to|on)?\s*/u, "");
    const date = field === "visitDate" ? (validDate(clean) ? clean : undefined) : resolveFollowUp(clean, now).date;
    if (!date || (field === "followUpDate" && date < d.visitDate!)) return invalid();
    d[field] = date;
    if (d.followUpDate && d.visitDate && d.followUpDate < d.visitDate) {
      v.answered = v.answered.filter(f => f !== "followUpDate"); delete d.followUpDate;
    }
  } else {
    const normalized = normalizeTranscript(answer);
    const prefixed = field === "bp" && !/\bbp\b/.test(normalized) ? `bp ${answer}`
      : field === "glucose" && !/\bglucose\b/.test(normalized) ? `sugar ${answer}` : answer;
    const parsed = parseUtterance(prefixed);
    if (Object.keys(parsed.issues).length || !parsed[field as "bp" | "glucose" | "glucoseContext"] || parsed.mentioned.some(f => f !== field)) return invalid();
    if (field === "bp") d.bp = parsed.bp;
    if (field === "glucose") d.glucose = parsed.glucose;
    if (field === "glucoseContext") d.glucoseContext = parsed.glucoseContext;
  }
  if (!v.answered.includes(field)) v.answered.push(field);
  v.glucoseContext = d.glucoseContext; v.followUpDate = d.followUpDate;
  v.failedAttempts = 0;
  return next(s);
}
