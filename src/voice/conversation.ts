import type { ConversationSession, ConfirmedVisit, Language, Patient, SpeechFailure } from "../shared/contracts";
import type { Field, ParsedUtterance, VoiceSession, VoiceState, VoiceTurnResult } from "./types";
import { parseUtterance, normalizeTranscript, parsePatientId } from "./parser";
import { kolkataDate, resolveFollowUp, validDate } from "./dates";

const initialVoice = (): VoiceState => ({
  stage: "IDLE", candidates: [], followUpConfirmed: false, reviewConfirmed: false,
  issues: {}, failedAttempts: 0, observations: [],
});

/** Call outside processTurn, once per new visit. Pass a UUID in tests. */
export function createSession(language: Language = "kn-IN", submissionId: string = globalThis.crypto.randomUUID()): VoiceSession {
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

function say(session: VoiceSession, english: string, kannada: string): string {
  return session.language === "kn-IN" ? kannada : english;
}

const fieldQuestions: Record<Field, string> = {
  bp: "ರಕ್ತದೊತ್ತಡದ ಎರಡೂ ಪೂರ್ಣ ಸಂಖ್ಯೆಗಳು ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. ಉದಾಹರಣೆಗೆ ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು ಎಂದು ಹೇಳಿ. ಮೊದಲ ಸಂಖ್ಯೆ 40 ರಿಂದ 300, ಎರಡನೆಯದು 20 ರಿಂದ 200 ಇರಬೇಕು; ಮೊದಲ ಸಂಖ್ಯೆ ಹೆಚ್ಚಿರಬೇಕು.",
  glucose: "ಸಕ್ಕರೆ ಪ್ರಮಾಣ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ. 1 ರಿಂದ 2000 ರೊಳಗಿನ ಒಂದೇ ಪ್ರಮಾಣವನ್ನು ಮಿಲಿಗ್ರಾಂ ಪ್ರತಿ ಡೆಸಿಲೀಟರ್‌ನಲ್ಲಿ ಹೇಳಿ.",
  glucoseContext: "ಶುಗರ್ ಪರೀಕ್ಷೆ ಖಾಲಿ ಹೊಟ್ಟೆಯಲ್ಲಾ, ಊಟದ ನಂತರವಾ ಅಥವಾ ರ್ಯಾಂಡಮ್ ಪರೀಕ್ಷೆಯಾ?",
  visitDate: "ಭೇಟಿಯ ಸರಿಯಾದ ದಿನಾಂಕವನ್ನು ವರ್ಷ-ತಿಂಗಳು-ದಿನ ರೂಪದಲ್ಲಿ ಹೇಳಿ.",
  followUpDate: "ಮುಂದಿನ ಭೇಟಿಯ ದಿನಾಂಕ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ ಅಥವಾ ಭೇಟಿಯ ದಿನಕ್ಕಿಂತ ಹಿಂದಿದೆ. ವರ್ಷ-ತಿಂಗಳು-ದಿನ ರೂಪದಲ್ಲಿ ಸರಿಯಾದ ಮುಂದಿನ ದಿನಾಂಕ ಹೇಳಿ.",
};


function invalidate(session: VoiceSession): void {
  session.voice.reviewConfirmed = false;
  delete session.voice.confirmedAt;
  delete session.voice.confirmedSnapshot;
}

function snapshot(session: VoiceSession): string {
  const { patientId, visitDate, bp, glucose, submissionId } = session.draft;
  return JSON.stringify([submissionId, patientId, visitDate, bp?.systolic, bp?.diastolic,
    glucose?.value, glucose?.unit, session.draft.visitNotes, session.voice.glucoseContext, session.voice.followUpDate, session.voice.observations]);
}

function summary(session: VoiceSession, patients: Patient[]): string {
  const patient = patients.find(p => p.id === session.draft.patientId);
  const { bp, glucose, visitDate } = session.draft;
  const context = session.voice.glucoseContext;
  const knContext = context === "fasting" ? "ಖಾಲಿ ಹೊಟ್ಟೆ" : context === "after-food" ? "ಊಟದ ನಂತರ" : "ರ್ಯಾಂಡಮ್";
  return say(session,
    `${patient?.nameEn ?? "Patient"}, ${session.draft.patientId}. Visit date ${visitDate}. Blood pressure ${bp?.systolic} by ${bp?.diastolic} mmHg. Blood glucose ${glucose?.value} mg/dL, ${context}. Follow-up ${session.voice.followUpDate}. Dictated notes: ${session.draft.visitNotes ?? "None"}. Are these details correct? Say "Yes" or a correction such as "Change sugar to 115".`,
    `${patient?.name ?? "ರೋಗಿ"}, ${session.draft.patientId}. ಭೇಟಿಯ ದಿನಾಂಕ ${visitDate}. ರಕ್ತದೊತ್ತಡ ${bp?.systolic} ಬೈ ${bp?.diastolic} ಮಿಲಿಮೀಟರ್ ಪಾದರಸ. ಶುಗರ್ ${glucose?.value} ಮಿಲಿಗ್ರಾಂ ಪ್ರತಿ ಡೆಸಿಲೀಟರ್, ${knContext}. ಮುಂದಿನ ಭೇಟಿ ${session.voice.followUpDate}. ಹೇಳಿದ ಟಿಪ್ಪಣಿಗಳು: ${session.draft.visitNotes ?? "ಇಲ್ಲ"}. ಈ ಎಲ್ಲಾ ವಿವರಗಳು ಸರಿಯೇ? ಹೌದು ಎಂದು ಹೇಳಿ ಅಥವಾ ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು ಎಂದು ತಿದ್ದಿ.`);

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
  if (voice.notesIssue) return { session, reply: say(session,
    "That note exceeded 10000 characters and was not recorded. Earlier notes are retained. Say a shorter note before confirming.",
    "ಆ ಟಿಪ್ಪಣಿ 10000 ಅಕ್ಷರಗಳಿಗಿಂತ ಉದ್ದವಾಗಿದೆ; ಅದನ್ನು ದಾಖಲಿಸಿಲ್ಲ. ಹಿಂದಿನ ಟಿಪ್ಪಣಿಗಳು ಉಳಿದಿವೆ. ದೃಢಪಡಿಸುವ ಮೊದಲು ಚಿಕ್ಕ ಟಿಪ್ಪಣಿ ಹೇಳಿ.") };
  const fields: Field[] = ["bp", "glucose", "glucoseContext", "visitDate", "followUpDate"];
  for (const field of fields) {
    if (voice.issues[field]) { voice.awaiting = field; return { session, reply: say(session, voice.issues[field]!, fieldQuestions[field]) }; }
  }
  const missing: [Field, boolean, string][] = [
    ["bp", !session.draft.bp, say(session, "What is the blood pressure? Say BP 120 by 80.", "ರಕ್ತದೊತ್ತಡ ಎಷ್ಟು? ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು ಎಂದು ಹೇಳಿ.")],
    ["glucose", !session.draft.glucose, say(session, "What is the blood glucose in mg/dL? For example sugar 110.", "ಶುಗರ್ ಎಷ್ಟು? ಉದಾಹರಣೆಗೆ ಶುಗರ್ ನೂರ ಹತ್ತು ಎಂದು ಹೇಳಿ.")],
    ["glucoseContext", !voice.glucoseContext, say(session, "Was the sugar reading fasting, random, or after food?", fieldQuestions.glucoseContext)],
    ["visitDate", !session.draft.visitDate, say(session, "What is the visit date? Say YYYY-MM-DD.", fieldQuestions.visitDate)],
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
  if (parsed.observations) {
    // Notes retain only explicitly unstructured clauses, never superseded measurements.
    const notes = parsed.observations.split(/[,;\n]/).filter(part =>
      !parseUtterance(part).mentioned.length && part.trim());
    if (notes.length) {
      const addition = notes.join("; ").trim();
      const combined = [session.draft.visitNotes, addition].filter(Boolean).join("\n");
      if (combined.length <= 10000) {
        voice.observations.push(addition);
        session.draft.visitNotes = combined;
        voice.notesIssue = false;
      } else {
        voice.notesIssue = true;
      }
    }
  }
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
  return { session, reply: reply + (session.voice.failedAttempts >= 2 ? say(session,
    " Two attempts were unclear. Please use typed input or manual correction; your previous data is retained.",
    " ಎರಡು ಪ್ರಯತ್ನಗಳು ಸ್ಪಷ್ಟವಾಗಲಿಲ್ಲ. ಅಗತ್ಯವಿದ್ದರೆ ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ. ಹಿಂದಿನ ವಿವರಗಳು ಉಳಿದಿವೆ.") : "") };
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
  const kannada: Record<SpeechFailure, string> = {
    unsupported: "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ಬೆಂಬಲಿತ ಬ್ರೌಸರ್ ಬಳಸಿ ಅಥವಾ ಉತ್ತರವನ್ನು ಟೈಪ್ ಮಾಡಿ.",
    "permission-denied": "ಮೈಕ್ರೊಫೋನ್ ಅನುಮತಿ ಸಿಕ್ಕಿಲ್ಲ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿ ನೀಡಿ ಮತ್ತೆ ಕೇಳಿಸಿಕೊಳ್ಳಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    "no-speech": "ಮಾತು ಕೇಳಿಸಲಿಲ್ಲ. ಮೈಕ್ರೊಫೋನ್ ಕೇಳುತ್ತಿರುವಾಗ ಮತ್ತೆ ಹೇಳಿ.",
    network: "ಧ್ವನಿ ಗುರುತಿಸಲು ಇಂಟರ್ನೆಟ್ ಬೇಕಾಗಬಹುದು. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    unknown: "ಮಾತು ಗುರುತಿಸಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
  };
  return { ...fail(session, say(session, messages[failure], kannada[failure])), failure };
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
    return { session, failure: "unknown", reply: say(session, "A submission ID and an ISO clock with timezone are required. Please initialize a new session.", "ಭೇಟಿಯ ಗುರುತು ಅಥವಾ ಸಮಯ ಸರಿಯಾಗಿಲ್ಲ. ಹೊಸ ಭೇಟಿಯನ್ನು ಪ್ರಾರಂಭಿಸಿ.") };
  }
  if (session.status === "saved") return { session, reply: say(session, "The app reports this visit saved. Start a new session for another visit.", "ಈ ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ. ಇನ್ನೊಂದು ಭೇಟಿಯನ್ನು ಪ್ರಾರಂಭಿಸಿ.") };
  if (voice.stage === "SAVE_REQUESTED") return { session, reply: say(session, "Save has already been requested. The app will report whether it succeeded; retry persistence with the same submission ID if needed.", "ಉಳಿಸುವ ಪ್ರಕ್ರಿಯೆ ನಡೆಯುತ್ತಿದೆ. ಫಲಿತಾಂಶ ಬರುವವರೆಗೆ ಕಾಯಿರಿ.") };
  const parsed = parseUtterance(transcript);
  if (!parsed.normalized) return fail(session, say(session, "I did not hear a clear command. Please repeat.", "ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ."));
  if (parsed.intent === "cancel") {
    return { session: { ...session, status: "idle", draft: { submissionId: session.draft.submissionId }, patientConfirmed: false, voice: initialVoice() },
      reply: say(session, "Visit cancelled. Say Start patient visit to begin again.", "ಭೇಟಿ ರದ್ದಾಗಿದೆ. ಹೊಸ ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ.") };
  }
  if (parsed.intent === "start_visit") {
    if (voice.stage !== "IDLE") return { session, reply: say(session, "A visit is already in progress. Say Cancel before starting again.", "ಭೇಟಿ ಈಗಾಗಲೇ ನಡೆಯುತ್ತಿದೆ. ಹೊಸ ಭೇಟಿ ಪ್ರಾರಂಭಿಸುವ ಮೊದಲು ರದ್ದು ಮಾಡಿ ಎಂದು ಹೇಳಿ.") };
    voice.failedAttempts = 0;
    voice.stage = "PATIENT_SELECTION";
    session.status = "listening";
    session.draft.visitDate = today;
    return { session, reply: say(session, "Welcome! Say the registered patient's ID, for example P102.", "ನಮಸ್ಕಾರ! ವಾಕ್ಸ್‌ಸೇವಾ ಹೆಲ್ತ್‌ಗೆ ಸ್ವಾಗತ. ರೋಗಿಯ ಐಡಿ ಹೇಳಿ. ಉದಾಹರಣೆಗೆ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು.") };
  }
  if (voice.stage === "IDLE") return fail(session, say(session, 'Say "Start patient visit" to begin.', "ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ ಎಂದು ಹೇಳಿ ಅಥವಾ ಪ್ರಾರಂಭಿಸುವ ಗುಂಡಿ ಒತ್ತಿ."));
  if (parsed.intent === "retry") {
    if (voice.stage === "PATIENT_SELECTION") return { session, reply: say(session, "Please repeat the patient's name or patient ID.", "ರೋಗಿಯ ಐಡಿಯನ್ನು ಮತ್ತೆ ಹೇಳಿ. ಉದಾಹರಣೆಗೆ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು.") };
    if (voice.stage === "PATIENT_CONFIRMATION") return { session, reply: say(session, `Is patient ${session.draft.patientId} correct? Say Yes or No.`, `ರೋಗಿಯ ಐಡಿ ${session.draft.patientId}. ಇವರೇ ಸರಿಯಾದ ರೋಗಿಯೇ? ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎಂದು ಹೇಳಿ.`) };
    if (voice.reviewConfirmed) return { session, reply: say(session, 'The summary is confirmed. Say "Save visit" or a correction.', "ವಿವರಗಳು ದೃಢಪಟ್ಟಿವೆ. ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ ಎಂದು ಹೇಳಿ ಅಥವಾ ತಿದ್ದುಪಡಿ ಹೇಳಿ.") };
    return nextPrompt(session, patients);
  }

  if (voice.stage === "PATIENT_SELECTION") {
    const identifier = parsePatientId(transcript);
    if (identifier.ambiguous) return fail(session, say(session,
      "That patient ID is unclear or ambiguous. Say one complete ID such as P102.",
      "ರೋಗಿಯ ಐಡಿ ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ ಅಥವಾ ಒಂದಕ್ಕಿಂತ ಹೆಚ್ಚು ಐಡಿಗಳಿವೆ. ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು ಎಂಬಂತೆ ಒಂದೇ ಸಂಪೂರ್ಣ ಐಡಿ ಹೇಳಿ."));
    const matches = identifier.id ? patients.filter(p => p.id.toUpperCase() === identifier.id) :
      findPatients(parsed.patientName ?? parsed.normalized, patients);
    if (!matches.length) return fail(session, say(session, 'No matching patient found. Please say a known patient name or ID, for example "Lakshmi".', "ಈ ಐಡಿಯ ರೋಗಿ ಸಿಕ್ಕಿಲ್ಲ. ನೋಂದಾಯಿತ ರೋಗಿಯ ಸರಿಯಾದ ಐಡಿಯನ್ನು ಮತ್ತೆ ಹೇಳಿ."));
    voice.failedAttempts = 0;
    voice.candidates = matches.map(p => p.id);
    if (matches.length > 1) {
      return { session, candidates: matches, reply: say(session, `I found ${matches.map(p => `${p.nameEn}, ${p.id}, ${p.village}`).join("; ")}. Which patient ID do you mean?`, `ಒಂದಕ್ಕಿಂತ ಹೆಚ್ಚು ರೋಗಿಗಳು ಸಿಕ್ಕಿದ್ದಾರೆ: ${matches.map(p => `${p.name}, ${p.id}, ${p.village}`).join("; ")}. ಸರಿಯಾದ ರೋಗಿಯ ಐಡಿ ಹೇಳಿ.`) };
    }
    const patient = matches[0];
    session.draft.patientId = patient.id;
    session.patientConfirmed = false;
    voice.stage = "PATIENT_CONFIRMATION";
    session.status = "confirming";
    return { session, candidates: matches, reply: say(session,
      `I found ${patient.nameEn}, ${patient.id}, ${patient.village}. Is that correct?`,
      `ರೋಗಿಯ ಐಡಿ ${patient.id}. ${patient.name}, ${patient.village}. ಇವರೇ ಸರಿಯಾದ ರೋಗಿಯೇ?`) };
  }
  if (voice.stage === "PATIENT_CONFIRMATION") {
    if (parsed.intent === "no") {
      delete session.draft.patientId;
      session.patientConfirmed = false;
      voice.stage = "PATIENT_SELECTION";
      voice.failedAttempts = 0;
      return { session, reply: say(session, "Please say the correct patient name or patient ID.", "ಸರಿಯಾದ ರೋಗಿಯ ಐಡಿಯನ್ನು ಹೇಳಿ.") };
    }
    if (parsed.intent !== "yes") return fail(session, say(session, "Please confirm patient identity with Yes, or say No to choose another patient.", "ಇವರೇ ಸರಿಯಾದ ರೋಗಿಯೇ? ಹೌದು ಎಂದು ದೃಢಪಡಿಸಿ ಅಥವಾ ಬೇರೆ ರೋಗಿಗಾಗಿ ಇಲ್ಲ ಎಂದು ಹೇಳಿ."));
    if (!patients.some(p => p.id === session.draft.patientId)) return { session, reply: say(session, "The selected patient is no longer available. Say No to select again.", "ಆಯ್ಕೆ ಮಾಡಿದ ರೋಗಿಯ ಮಾಹಿತಿ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಮತ್ತೆ ಆಯ್ಕೆ ಮಾಡಲು ಇಲ್ಲ ಎಂದು ಹೇಳಿ.") };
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
      !Object.values(voice.issues).some(Boolean) && !voice.notesIssue && voice.followUpConfirmed && voice.reviewConfirmed && voice.confirmedAt &&
      voice.confirmedSnapshot === snapshot(session);
    if (!ready) return { session, reply: say(session, 'The visit cannot be saved yet. Confirm the patient, both measurements, glucose context, follow-up date, and the complete summary first. Say "Retry" to hear the next question.', "ಇನ್ನೂ ಉಳಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಮೊದಲು ರೋಗಿಯ ಗುರುತು, ಎರಡೂ ಅಳತೆಗಳು, ಶುಗರ್ ಪರೀಕ್ಷೆಯ ಸಂದರ್ಭ, ಮುಂದಿನ ಭೇಟಿಯ ದಿನಾಂಕ ಮತ್ತು ಸಂಪೂರ್ಣ ಸಾರಾಂಶವನ್ನು ದೃಢಪಡಿಸಿ. ಮುಂದಿನ ಪ್ರಶ್ನೆಗೆ ಮತ್ತೆ ಹೇಳಿ ಎಂದು ಹೇಳಿ.") };
    const visit: ConfirmedVisit = {
      ...session.draft, patientId: session.draft.patientId!, visitDate: session.draft.visitDate!, confirmedAt: voice.confirmedAt!,
      glucoseContext: voice.glucoseContext, followUpDate: voice.followUpDate,
    };
    voice.stage = "SAVE_REQUESTED";
    session.status = "processing";
    voice.failedAttempts = 0;
    return { session, reply: say(session, "The confirmed visit is ready. Save requested; waiting for the app to report the result.", "ದೃಢಪಡಿಸಿದ ಭೇಟಿಯನ್ನು ಉಳಿಸಲಾಗುತ್ತಿದೆ. ಫಲಿತಾಂಶಕ್ಕಾಗಿ ಕಾಯಿರಿ."), confirmedVisit: visit,
      action: { type: "SAVE_VISIT", visit, metadata: { glucoseContext: voice.glucoseContext!, followUpDate: voice.followUpDate!, observations: [...voice.observations] } } };
  }
  if (!session.patientConfirmed) return fail(session, say(session, "Please confirm the patient before recording observations.", "ವಿವರಗಳನ್ನು ದಾಖಲಿಸುವ ಮೊದಲು ರೋಗಿಯ ಗುರುತನ್ನು ದೃಢಪಡಿಸಿ."));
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
      return { session, reply: say(session, 'Visit summary confirmed. Say "Save visit" to request saving, or say a correction.', "ವಿವರಗಳು ದೃಢಪಟ್ಟಿವೆ. ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ ಎಂದು ಹೇಳಿ.") };
    }
    return { session, reply: voice.reviewConfirmed ? say(session, 'Already confirmed. Say "Save visit".', "ಈಗಾಗಲೇ ದೃಢಪಟ್ಟಿದೆ. ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ ಎಂದು ಹೇಳಿ.") : say(session, "Please answer the requested field before confirming. Say Retry to hear the question.", "ದೃಢಪಡಿಸುವ ಮೊದಲು ಕೇಳಿದ ವಿವರವನ್ನು ಹೇಳಿ. ಪ್ರಶ್ನೆಯನ್ನು ಮತ್ತೆ ಕೇಳಲು ಮತ್ತೆ ಹೇಳಿ ಎಂದು ಹೇಳಿ.") };
  }
  if (parsed.intent === "no") {
    voice.failedAttempts = 0;
    invalidate(session);
    if (voice.awaiting === "followUpConfirmation") {
      voice.followUpConfirmed = false;
      voice.issues.followUpDate = "Please say the correct follow-up date as YYYY-MM-DD.";
      return nextPrompt(session, patients);
    }
    return { session, reply: say(session, 'Please specify the correction, for example "Change sugar to 115" or "Change follow-up to 2026-12-04".', "ಯಾವ ವಿವರ ತಿದ್ದಬೇಕು ಎಂದು ಹೇಳಿ. ಉದಾಹರಣೆಗೆ ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು ಎಂದು ಹೇಳಿ.") };
  }
  // Contextual answers are only expanded when we explicitly asked for that field.
  let observation = parsed;
  if (voice.awaiting === "followUpDate" && ((!parsed.mentioned.length && !parsed.observations) || /^\d{4}-\d{2}-\d{2}[.!?]?$/.test(parsed.normalized))) {
    observation = parseUtterance(`follow-up ${transcript}`);
  }
  else if (voice.awaiting === "glucose" && /^\d+(?:\.\d+)?$/.test(parsed.normalized)) observation = parseUtterance(`sugar ${parsed.normalized}`);
  else if (voice.awaiting === "bp" && /^\d+\s*(?:by|over|\/|ಬೈ|ಮೇಲೆ)\s*\d+$/.test(parsed.normalized)) observation = parseUtterance(`bp ${parsed.normalized}`);
  if (observation.intent === "record_visit" || observation.intent === "correct_value") {
    const previousNotes = session.draft.visitNotes;
    applyObservation(session, observation, nowISO);
    const result = nextPrompt(session, patients);
    if (observation.mentioned.some(field => voice.issues[field])) return fail(session, result.reply);
    voice.failedAttempts = 0;
    if (session.draft.visitNotes !== previousNotes) result.reply = say(session,
      "The unstructured note has been added for review. ", "ಟಿಪ್ಪಣಿಯನ್ನು ಪರಿಶೀಲನೆಗಾಗಿ ಸೇರಿಸಲಾಗಿದೆ. ") + result.reply;
    else if (observation.mentioned.length && !voice.notesIssue) result.reply += say(session,
      ' Only the listed fields were captured from this phrase. Other observations were not recorded as notes; say "Note" followed by those details.',
      " ಈ ಮಾತಿನಿಂದ ತೋರಿಸಿದ ಅಳತೆಗಳು ಮಾತ್ರ ದಾಖಲಾಗಿವೆ. ಬೇರೆ ವಿಷಯಗಳನ್ನು ಟಿಪ್ಪಣಿಯಾಗಿ ದಾಖಲಿಸಿಲ್ಲ; ಟಿಪ್ಪಣಿ ಎಂದು ಆರಂಭಿಸಿ ಆ ವಿವರಗಳನ್ನು ಮತ್ತೆ ಹೇಳಿ.");
    if (observation.intent === "correct_value" && observation.glucose) result.reply = say(session, `Blood glucose updated to ${observation.glucose.value}. `, `ಶುಗರ್ ಪ್ರಮಾಣವನ್ನು ${observation.glucose.value}ಕ್ಕೆ ಬದಲಿಸಲಾಗಿದೆ. `) + result.reply;
    return result;
  }
  return fail(session, say(session, 'I could not identify a supported command. Try "BP 120 by 80, sugar 110", "Change sugar to 115", "Retry", or "Cancel".', "ಈ ಮಾತನ್ನು ದಾಖಲಿಸಲು ಆಗಲಿಲ್ಲ. ಬಿಪಿ ಅಥವಾ ಶುಗರ್ ಪ್ರಮಾಣ ಹೇಳಿ. ಬೇರೆ ಗಮನಿಸಿದ ವಿಷಯವನ್ನು ಟಿಪ್ಪಣಿ ಎಂದು ಆರಂಭಿಸಿ ಹೇಳಿ; ನಂತರ ಪರಿಶೀಲಿಸಿ. ಅಥವಾ ಮತ್ತೆ ಹೇಳಿ ಅಥವಾ ರದ್ದು ಎಂದು ಹೇಳಿ."));
}
