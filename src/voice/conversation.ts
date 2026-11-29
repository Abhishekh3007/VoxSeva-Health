import type { ConversationSession, ConfirmedVisit, Language, Patient, SpeechFailure } from "../shared/contracts";
import type { Field, ParsedUtterance, VoiceSession, VoiceState, VoiceTurnResult } from "./types";
import { parseUtterance, normalizeTranscript } from "./parser";
import { kolkataDate, resolveFollowUp, validDate } from "./dates";

const initialVoice = (): VoiceState => ({
  stage: "IDLE", candidates: [], followUpConfirmed: false, reviewConfirmed: false,
  issues: {}, failedAttempts: 0, observations: [],
});

/** Call outside processTurn, once per new visit. Pass a UUID in tests. */
export function createSession(language: Language = "en-IN", submissionId: string = globalThis.crypto.randomUUID()): VoiceSession {
  return { language, status: "idle", draft: { submissionId }, patientConfirmed: false, voice: initialVoice() };
}

function copySession(input: ConversationSession): VoiceSession {
  const existing = (input as Partial<VoiceSession>).voice;
  return {
    ...input,
    draft: { ...input.draft, bp: input.draft.bp && { ...input.draft.bp }, glucose: input.draft.glucose && { ...input.draft.glucose } },
    voice: existing ? { ...existing, candidates: [...existing.candidates], issues: { ...existing.issues }, observations: [...existing.observations] }
      : { ...initialVoice(), stage: input.patientConfirmed ? "VISIT_CAPTURE" : input.draft.patientId ? "PATIENT_CONFIRMATION" : "IDLE" },
  };
}

function say(session: VoiceSession, english: string, kannada?: string): string {
  return session.language === "kn-IN" && kannada ? kannada : english;
}

function invalidate(session: VoiceSession): void {
  session.voice.reviewConfirmed = false;
  delete session.voice.confirmedAt;
  delete session.voice.confirmedSnapshot;
}

function snapshot(session: VoiceSession): string {
  const { patientId, visitDate, bp, glucose, submissionId } = session.draft;
  return JSON.stringify([submissionId, patientId, visitDate, bp?.systolic, bp?.diastolic,
    glucose?.value, glucose?.unit, session.voice.glucoseContext, session.voice.followUpDate, session.voice.observations]);
}

function summary(session: VoiceSession, patients: Patient[]): string {
  const patient = patients.find(p => p.id === session.draft.patientId);
  const { bp, glucose, visitDate } = session.draft;
  return `${patient ? (session.language === "kn-IN" ? patient.name : patient.nameEn) : "Patient"}, ${session.draft.patientId}. ` +
    `Visit date ${visitDate}. Blood pressure ${bp?.systolic} by ${bp?.diastolic} mmHg. ` +
    `Blood glucose ${glucose?.value} mg/dL, ${session.voice.glucoseContext}. ` +
    `Follow-up ${session.voice.followUpDate}. ` + say(session,
      'Are these details correct? Say "Yes" or a correction such as "Change sugar to 115".',
      'ಈ ವಿವರಗಳು ಸರಿಯೇ? "ಹೌದು" ಎಂದು ಹೇಳಿ ಅಥವಾ "Change sugar to 115" ಎಂದು ತಿದ್ದಿ.');
}

/** Advances only when all required fields are known; ambiguity never erases a good value. */
function nextPrompt(session: VoiceSession, patients: Patient[]): VoiceTurnResult {
  const voice = session.voice;
  const dateOrderIssue = "The follow-up must be on or after the visit date. Please repeat the follow-up as YYYY-MM-DD.";
  if (session.draft.visitDate && voice.followUpDate && voice.followUpDate < session.draft.visitDate) {
    voice.issues.followUpDate = dateOrderIssue;
    voice.followUpConfirmed = false;
  } else if (voice.issues.followUpDate === dateOrderIssue) {
    delete voice.issues.followUpDate;
  }
  voice.stage = "CLARIFICATION";
  session.status = "clarifying";
  const fields: Field[] = ["bp", "glucose", "glucoseContext", "visitDate", "followUpDate"];
  for (const field of fields) {
    if (voice.issues[field]) { voice.awaiting = field; return { session, reply: voice.issues[field]! }; }
  }
  const missing: [Field, boolean, string][] = [
    ["bp", !session.draft.bp, say(session, "What is the blood pressure? Say BP 120 by 80.", "ರಕ್ತದೊತ್ತಡ ಎಷ್ಟು? BP 120 by 80 ಎಂದು ಹೇಳಿ.")],
    ["glucose", !session.draft.glucose, say(session, "What is the blood glucose in mg/dL? For example sugar 110.", "ಸಕ್ಕರೆ ಎಷ್ಟು? ಉದಾಹರಣೆಗೆ sugar 110 ಎಂದು ಹೇಳಿ.")],
    ["glucoseContext", !voice.glucoseContext, say(session, "Was the sugar reading fasting, random, or after food?", "ಸಕ್ಕರೆ ಪರೀಕ್ಷೆ ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಿ, random ಅಥವಾ ಊಟದ ನಂತರವೇ?")],
    ["visitDate", !session.draft.visitDate, "What is the visit date? Say YYYY-MM-DD."],
    ["followUpDate", !voice.followUpDate, say(session, "What is the next follow-up date? Say YYYY-MM-DD or a weekday.", "ಮುಂದಿನ ಭೇಟಿಯ ದಿನಾಂಕ ಯಾವುದು? YYYY-MM-DD ಅಥವಾ ವಾರದ ದಿನ ಹೇಳಿ.")],
  ];
  for (const [field, absent, reply] of missing) {
    if (absent) { voice.awaiting = field; return { session, reply }; }
  }
  if (!voice.followUpConfirmed) {
    voice.awaiting = "followUpConfirmation";
    session.status = "confirming";
    return { session, reply: say(session,
      `Please confirm the next follow-up${voice.followUpLabel ? ` (${voice.followUpLabel})` : ""} on ${voice.followUpDate}. Is that correct?`,
      `ಮುಂದಿನ ಭೇಟಿ ${voice.followUpDate}. ಇದು ಸರಿಯೇ?`) };
  }
  delete voice.awaiting;
  voice.stage = "REVIEW";
  session.status = "confirming";
  return { session, reply: summary(session, patients) };
}

function applyObservation(session: VoiceSession, parsed: ParsedUtterance, nowISO: string): void {
  const voice = session.voice;
  invalidate(session);
  for (const field of parsed.mentioned) {
    if (parsed.issues[field]) voice.issues[field] = parsed.issues[field];
    else delete voice.issues[field];
  }
  if (parsed.bp) session.draft.bp = { ...parsed.bp };
  if (parsed.glucose) session.draft.glucose = { ...parsed.glucose };
  if (parsed.glucoseContext) voice.glucoseContext = parsed.glucoseContext;
  if (parsed.date) session.draft.visitDate = parsed.date;
  if (parsed.mentioned.includes("followUpDate")) voice.followUpConfirmed = false;
  if (parsed.followUp) {
    const resolved = resolveFollowUp(parsed.followUp, nowISO);
    if (resolved.date) { voice.followUpDate = resolved.date; voice.followUpLabel = parsed.followUp; }
    else voice.issues.followUpDate = resolved.issue;
  }
  if (parsed.observations && voice.observations.length < 100) voice.observations.push(parsed.observations);
}

function normalizedName(value: string): string {
  return normalizeTranscript(value).replace(/[\s.'-]/g, "");
}

function findPatients(query: string, patients: Patient[]): Patient[] {
  const name = normalizedName(query);
  if (!name) return [];
  const exact = patients.filter(p => [p.id, p.name, p.nameEn].some(v => normalizedName(v) === name));
  if (exact.length) return exact;
  return patients.filter(p => [p.name, p.nameEn].some(v => normalizedName(v).includes(name)));
}

function fail(session: VoiceSession, reply: string): VoiceTurnResult {
  session.voice.failedAttempts++;
  return { session, reply: reply + (session.voice.failedAttempts >= 2 ? " Two attempts were unclear. Please use typed input or manual correction; your previous data is retained." : "") };
}

/** Surface adapter failures without feeding fabricated transcripts into processTurn. */
export function processRecognitionFailure(input: ConversationSession, failure: SpeechFailure): VoiceTurnResult {
  const session = copySession(input);
  const messages: Record<SpeechFailure, string> = {
    unsupported: "This browser does not support speech recognition. Use a supported browser or typed input.",
    "permission-denied": "Microphone access was denied. Allow it in browser site settings, then press Listen again, or use typed input.",
    "no-speech": "No speech was detected. Please repeat when the microphone is listening.",
    network: "The selected browser recognition engine may need the internet and may not work offline. Check your connection or use typed input.",
    unknown: "Speech recognition failed. Please retry or use typed input.",
  };
  return { ...fail(session, messages[failure]), failure };
}

/**
 * Pure reducer. Retain the entire returned session (including voice) for the next
 * turn. It never uses wall time, random IDs, audio, a network, or persistence.
 */
export function processTurn(input: ConversationSession, transcript: string, patients: Patient[], nowISO: string): VoiceTurnResult {
  const session = copySession(input);
  const voice = session.voice;
  const today = kolkataDate(nowISO);
  if (!today || !session.draft.submissionId.trim()) {
    return { session, failure: "unknown", reply: "A submission ID and an ISO clock with timezone are required. Please initialize a new session." };
  }
  if (session.status === "saved") return { session, reply: "The app reports this visit saved. Start a new session for another visit." };
  if (voice.stage === "SAVE_REQUESTED") return { session, reply: "Save has already been requested. The app will report whether it succeeded; retry persistence with the same submission ID if needed." };
  const parsed = parseUtterance(transcript);
  if (!parsed.normalized) return fail(session, "I did not hear a clear command. Please repeat.");
  if (parsed.intent === "cancel") {
    return { session: { ...session, status: "idle", draft: { submissionId: session.draft.submissionId }, patientConfirmed: false, voice: initialVoice() },
      reply: say(session, "Visit cancelled. Say Start patient visit to begin again.", "ಭೇಟಿ ರದ್ದಾಗಿದೆ. ಹೊಸ ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ.") };
  }
  if (parsed.intent === "start_visit") {
    if (voice.stage !== "IDLE") return { session, reply: "A visit is already in progress. Say Cancel before starting again." };
    voice.failedAttempts = 0;
    voice.stage = "PATIENT_SELECTION";
    session.status = "listening";
    session.draft.visitDate = today;
    return { session, reply: say(session, "Which patient are you visiting?", "ಯಾವ ರೋಗಿಯನ್ನು ಭೇಟಿ ಮಾಡುತ್ತಿದ್ದೀರಿ?") };
  }
  if (voice.stage === "IDLE") return fail(session, 'Say "Start patient visit" to begin.');
  if (parsed.intent === "retry") {
    if (voice.stage === "PATIENT_SELECTION") return { session, reply: "Please repeat the patient's name or patient ID." };
    if (voice.stage === "PATIENT_CONFIRMATION") return { session, reply: `Is patient ${session.draft.patientId} correct? Say Yes or No.` };
    if (voice.reviewConfirmed) return { session, reply: 'The summary is confirmed. Say "Save visit" or a correction.' };
    return nextPrompt(session, patients);
  }

  if (voice.stage === "PATIENT_SELECTION") {
    const matches = findPatients(parsed.patientName ?? parsed.normalized, patients);
    if (!matches.length) return fail(session, 'No matching patient found. Please say a known patient name or ID, for example "Lakshmi".');
    voice.failedAttempts = 0;
    voice.candidates = matches.map(p => p.id);
    if (matches.length > 1) {
      return { session, candidates: matches, reply: `I found ${matches.map(p => `${p.nameEn}, ${p.id}, ${p.village}`).join("; ")}. Which patient ID do you mean?` };
    }
    const patient = matches[0];
    session.draft.patientId = patient.id;
    session.patientConfirmed = false;
    voice.stage = "PATIENT_CONFIRMATION";
    session.status = "confirming";
    return { session, candidates: matches, reply: say(session,
      `I found ${patient.nameEn}, ${patient.id}, ${patient.village}. Is that correct?`,
      `${patient.name}, ${patient.id}, ${patient.village}. ಇದು ಸರಿಯೇ?`) };
  }
  if (voice.stage === "PATIENT_CONFIRMATION") {
    if (parsed.intent === "no") {
      delete session.draft.patientId;
      session.patientConfirmed = false;
      voice.stage = "PATIENT_SELECTION";
      voice.failedAttempts = 0;
      return { session, reply: "Please say the correct patient name or patient ID." };
    }
    if (parsed.intent !== "yes") return fail(session, "Please confirm patient identity with Yes, or say No to choose another patient.");
    if (!patients.some(p => p.id === session.draft.patientId)) return { session, reply: "The selected patient is no longer available. Say No to select again." };
    session.patientConfirmed = true;
    voice.stage = "VISIT_CAPTURE";
    voice.failedAttempts = 0;
    session.status = "listening";
    return { session, reply: say(session, "Tell me today's observations: blood pressure, sugar, and next follow-up date.", "ಇವತ್ತಿನ ರಕ್ತದೊತ್ತಡ, ಸಕ್ಕರೆ ಮತ್ತು ಮುಂದಿನ ಭೇಟಿಯ ದಿನಾಂಕ ಹೇಳಿ.") };
  }

  if (parsed.intent === "save_visit") {
    const { bp, glucose } = session.draft;
    const measurementsValid = bp && glucose && [bp.systolic, bp.diastolic].every(value => Number.isInteger(value) && value > 0) &&
      Number.isFinite(glucose.value) && glucose.value > 0 && glucose.unit === "mg/dL";
    const ready = session.patientConfirmed && patients.some(p => p.id === session.draft.patientId) &&
      measurementsValid && voice.glucoseContext && voice.followUpDate &&
      validDate(voice.followUpDate) && session.draft.visitDate && validDate(session.draft.visitDate) &&
      !Object.values(voice.issues).some(Boolean) && voice.followUpConfirmed && voice.reviewConfirmed && voice.confirmedAt &&
      voice.confirmedSnapshot === snapshot(session);
    if (!ready) return { session, reply: 'The visit cannot be saved yet. Confirm the patient, both measurements, glucose context, follow-up date, and the complete summary first. Say "Retry" to hear the next question.' };
    const visit: ConfirmedVisit = {
      ...session.draft, patientId: session.draft.patientId!, visitDate: session.draft.visitDate!, confirmedAt: voice.confirmedAt!,
      glucoseContext: voice.glucoseContext, followUpDate: voice.followUpDate,
    };
    voice.stage = "SAVE_REQUESTED";
    session.status = "processing";
    voice.failedAttempts = 0;
    return { session, reply: "The confirmed visit is ready. Save requested; waiting for the app to report the result.", confirmedVisit: visit,
      action: { type: "SAVE_VISIT", visit, metadata: { glucoseContext: voice.glucoseContext!, followUpDate: voice.followUpDate!, observations: [...voice.observations] } } };
  }
  if (!session.patientConfirmed) return fail(session, "Please confirm the patient before recording observations.");
  if (parsed.intent === "yes") {
    if (voice.awaiting === "followUpConfirmation" && voice.followUpDate) {
      voice.failedAttempts = 0;
      voice.followUpConfirmed = true;
      return nextPrompt(session, patients);
    }
    if (voice.stage === "REVIEW" && !voice.reviewConfirmed) {
      voice.failedAttempts = 0;
      voice.reviewConfirmed = true;
      voice.confirmedAt = nowISO;
      voice.confirmedSnapshot = snapshot(session);
      return { session, reply: say(session, 'Visit summary confirmed. Say "Save visit" to request saving, or say a correction.', 'ವಿವರಗಳು ದೃಢಪಟ್ಟಿವೆ. ಉಳಿಸಲು "Save visit" ಎಂದು ಹೇಳಿ.') };
    }
    return { session, reply: voice.reviewConfirmed ? 'Already confirmed. Say "Save visit".' : "Please answer the requested field before confirming. Say Retry to hear the question." };
  }
  if (parsed.intent === "no") {
    voice.failedAttempts = 0;
    invalidate(session);
    if (voice.awaiting === "followUpConfirmation") {
      voice.followUpConfirmed = false;
      voice.issues.followUpDate = "Please say the correct follow-up date as YYYY-MM-DD.";
      return nextPrompt(session, patients);
    }
    return { session, reply: 'Please specify the correction, for example "Change sugar to 115" or "Change follow-up to 2026-12-04".' };
  }
  // Contextual answers are only expanded when we explicitly asked for that field.
  let observation = parsed;
  if (voice.awaiting === "followUpDate" && (!parsed.mentioned.length || /^\d{4}-\d{2}-\d{2}[.!?]?$/.test(parsed.normalized))) {
    observation = parseUtterance(`follow-up ${transcript}`);
  }
  else if (voice.awaiting === "glucose" && /^\d+(?:\.\d+)?$/.test(parsed.normalized)) observation = parseUtterance(`sugar ${parsed.normalized}`);
  else if (voice.awaiting === "bp" && /^\d+\s*(?:by|over|\/)\s*\d+$/.test(parsed.normalized)) observation = parseUtterance(`bp ${parsed.normalized}`);
  if (observation.intent === "record_visit" || observation.intent === "correct_value") {
    applyObservation(session, observation, nowISO);
    const result = nextPrompt(session, patients);
    if (observation.mentioned.some(field => voice.issues[field])) return fail(session, result.reply);
    voice.failedAttempts = 0;
    if (observation.intent === "correct_value" && observation.glucose) result.reply = `Blood glucose updated to ${observation.glucose.value}. ` + result.reply;
    return result;
  }
  return fail(session, 'I could not identify a supported command. Try "BP 120 by 80, sugar 110", "Change sugar to 115", "Retry", or "Cancel".');
}
