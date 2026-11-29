import { describe, expect, it, vi } from "vitest";
import type { Patient } from "../shared/contracts";
import type { VoiceSession } from "./types";
import { normalizeTranscript, parseUtterance } from "./parser";
import { createSession, processRecognitionFailure, processTurn } from "./conversation";
import { kolkataDate, resolveFollowUp } from "./dates";
import { createAudioCoordinator } from "./audio";
import { createSpeechController, detectMicrophoneCapability, type RecognitionEngine } from "./speech";
import { createSpeaker, selectVoice, type SpeakerEnvironment } from "./speaker";

const now = "2026-11-28T10:00:00+05:30";
const patients: Patient[] = [
  { id: "P102", name: "ಲಕ್ಷ್ಮಿ", nameEn: "Lakshmi", village: "Demo A", age: 40 },
  { id: "P103", name: "ಲಕ್ಷ್ಮಿ ದೇವಿ", nameEn: "Lakshmi Devi", village: "Demo B", age: 52 },
];
function turn(session: VoiceSession, text: string) { return processTurn(session, text, patients, now); }
function capture(): VoiceSession {
  let session = createSession("en-IN", "test-submission");
  for (const text of ["Start patient visit", "Lakshmi", "Yes"]) session = turn(session, text).session;
  return session;
}
function reviewed(): VoiceSession {
  let session = capture();
  for (const text of ["BP 120 by 80, sugar 110, follow-up Friday", "Random", "Yes", "Yes"]) session = turn(session, text).session;
  return session;
}

describe("voice parser", () => {
  it.each(["BP 120 by 80", "blood pressure 120 over 80", "ರಕ್ತದೊತ್ತಡ ೧೨೦/೮೦", "B.P. 120/80"])("parses pressure: %s", text => {
    expect(parseUtterance(text)).toMatchObject({ intent: "record_visit", bp: { systolic: 120, diastolic: 80 } });
  });
  it("retains mixed Kannada-English medical words and measurements", () => {
    expect(parseUtterance("ಇವತ್ತು ಲಕ್ಷ್ಮಿ ಅವರಿಗೆ BP 120 by 80, sugar 110 ಇದೆ")).toMatchObject({
      bp: { systolic: 120, diastolic: 80 }, glucose: { value: 110, unit: "mg/dL" },
    });
  });
  it.each(["BP one hundred twenty by eighty, sugar one hundred ten", "BP ನೂರ ಇಪ್ಪತ್ತು by ಎಂಬತ್ತು, ಸಕ್ಕರೆ ನೂರ ಹತ್ತು", "BP one two zero by eight zero, sugar one one zero"])("normalizes numbers: %s", text => {
    expect(parseUtterance(text)).toMatchObject({ bp: { systolic: 120, diastolic: 80 }, glucose: { value: 110 } });
  });
  it.each(["BP 120", "BP 120 80", "BP 120 by 80 or 90", "BP 120/80/90", "BP 120.5 by 80", "BP -120/80", "BP one twenty by eighty", "BP 120/80 and 130/90"])("refuses ambiguous pressure: %s", text => {
    const result = parseUtterance(text);
    expect(result.bp).toBeUndefined(); expect(result.issues.bp).toBeTruthy();
  });
  it.each(["sugar 110 or 115", "sugar 110 115", "sugar 110, 115", "sugar 110 and 115", "sugar 6 mmol/L", "sugar -5", "sugar 110, sugar 115", "not sugar 110"])("refuses ambiguous glucose: %s", text => {
    const result = parseUtterance(text);
    expect(result.glucose).toBeUndefined(); expect(result.issues.glucose).toBeTruthy();
  });
  it.each([
    ["Start patient visit", "start_visit"], ["Lakshmi", "patient_name"], ["Yes, correct", "yes"],
    ["ಹೌದು", "yes"], ["No", "no"], ["Change sugar to 115", "correct_value"],
    ["Save visit", "save_visit"], ["Cancel", "cancel"], ["Retry", "retry"],
  ])("recognizes %s", (text, intent) => { expect(parseUtterance(text).intent).toBe(intent); });
  it("preserves raw input even for empty or noisy speech", () => {
    for (const text of ["", " ", "💉".repeat(1000)]) expect(parseUtterance(text).raw).toBe(text);
  });
  it("extracts visit date separately from follow-up", () => {
    expect(parseUtterance("BP 120/80 on 2026-11-28, follow-up 2026-12-04")).toMatchObject({ date: "2026-11-28", followUp: "2026-12-04" });
  });
  it("never treats an uncertain glucose context as confirmed", () => {
    expect(parseUtterance("fasting or random").glucoseContext).toBeUndefined();
    expect(parseUtterance("not fasting").glucoseContext).toBeUndefined();
  });
  it("accepts sentence punctuation and explicit observations", () => {
    expect(parseUtterance("BP one hundred twenty by eighty.").bp).toEqual({ systolic: 120, diastolic: 80 });
    expect(parseUtterance("sugar 110.").glucose?.value).toBe(110);
    expect(parseUtterance("Note patient reports tiredness")).toMatchObject({ intent: "record_visit", observations: "Note patient reports tiredness" });
  });
  it("refuses contradictory follow-up dates", () => {
    expect(parseUtterance("follow-up Friday 2026-12-05").issues.followUpDate).toBeTruthy();
    expect(parseUtterance("follow-up 2026-12-04 and 2026-12-05").issues.followUpDate).toBeTruthy();
    expect(parseUtterance("follow-up ಶುಕ್ರವಾರ ಶನಿವಾರ").issues.followUpDate).toBeTruthy();
  });
});

describe("calendar resolution", () => {
  it("uses Kolkata across UTC midnight", () => {
    expect(kolkataDate("2026-11-27T20:00:00Z")).toBe("2026-11-28");
    expect(resolveFollowUp("Friday", now)).toEqual({ date: "2026-12-04" });
    expect(resolveFollowUp("ಶುಕ್ರವಾರ", now)).toEqual({ date: "2026-12-04" });
  });
  it.each(["next Friday", "Saturday", "12/04", "2026-02-31", "2026-11-01"])("asks about ambiguous or invalid follow-up %s", expression => {
    expect(resolveFollowUp(expression, now).issue).toBeTruthy();
  });
  it("requires timezone-qualified clocks", () => {
    expect(kolkataDate("2026-11-28T12:00:00")).toBeUndefined();
  });
});

describe("conversation reducer", () => {
  it("requires patient identity confirmation before observations", () => {
    let session = turn(createSession("en-IN", "id"), "Start patient visit").session;
    const selected = turn(session, "Lakshmi");
    expect(selected.reply).toContain("P102");
    expect(selected.session.patientConfirmed).toBe(false);
    session = turn(selected.session, "BP 120/80").session;
    expect(session.draft.bp).toBeUndefined();
  });
  it("returns multiple matches and requires an ID", () => {
    const session = turn(createSession("en-IN", "id"), "Start patient visit").session;
    const result = turn(session, "Laksh");
    expect(result.candidates).toHaveLength(2);
    expect(result.session.draft.patientId).toBeUndefined();
    expect(turn(result.session, "P103").session.draft.patientId).toBe("P103");
  });
  it("asks for glucose context, date confirmation, and review before save", () => {
    const observation = turn(capture(), "BP 120 by 80, sugar 110, follow-up Friday");
    expect(observation.reply).toContain("fasting, random, or after food");
    const context = turn(observation.session, "Random");
    expect(context.reply).toContain("2026-12-04");
    const review = turn(context.session, "Yes");
    expect(review.reply).toContain("120 by 80");
    expect(review.session.voice.stage).toBe("REVIEW");
    expect(review.action).toBeUndefined();
    const confirmed = turn(review.session, "Yes");
    expect(confirmed.action).toBeUndefined();
    const saved = turn(confirmed.session, "Save visit");
    expect(saved.action).toMatchObject({ type: "SAVE_VISIT", visit: { patientId: "P102", glucose: { value: 110 }, submissionId: "test-submission" }, metadata: { glucoseContext: "random", followUpDate: "2026-12-04" } });
    expect(saved.confirmedVisit).toEqual(saved.action?.visit);
    expect(saved.session.voice.stage).toBe("SAVE_REQUESTED");
    expect(saved.session.status).toBe("processing");
    expect(turn(saved.session, "Save visit").action).toBeUndefined();
  });
  it("invalidates the review after a correction and requires confirmation again", () => {
    const corrected = turn(reviewed(), "Change sugar to 115");
    expect(corrected.reply).toContain("Blood glucose updated to 115");
    expect(corrected.session.draft.glucose?.value).toBe(115);
    expect(corrected.session.voice.reviewConfirmed).toBe(false);
    expect(turn(corrected.session, "Save visit").action).toBeUndefined();
    expect(turn(turn(corrected.session, "Yes").session, "Save visit").action?.visit.glucose?.value).toBe(115);
  });
  it("preserves good values and blocks saving when a correction is ambiguous", () => {
    const result = turn(reviewed(), "Change sugar to 110 or 115");
    expect(result.session.draft.glucose?.value).toBe(110);
    expect(result.session.voice.issues.glucose).toBeTruthy();
    expect(turn(result.session, "Save visit").action).toBeUndefined();
  });
  it("asks for missing follow-up and accepts a contextual date answer", () => {
    const result = turn(capture(), "BP 120/80, sugar 110 random");
    expect(result.session.voice.awaiting).toBe("followUpDate");
    expect(turn(result.session, "Friday").reply).toContain("2026-12-04");
    const dated = turn(result.session, "2026-12-04");
    expect(dated.session.voice.followUpDate).toBe("2026-12-04");
    expect(dated.session.draft.visitDate).toBe("2026-11-28");
  });
  it("does not invent a date for next Friday", () => {
    const result = turn(capture(), "BP 120/80, sugar 110 random, follow-up next Friday");
    expect(result.session.voice.followUpDate).toBeUndefined();
    expect(result.reply).toContain("Which date");
  });
  it("reconfirms a changed follow-up", () => {
    const result = turn(reviewed(), "Change follow-up to 2026-12-05");
    expect(result.session.voice.followUpConfirmed).toBe(false);
    expect(result.reply).toContain("2026-12-05");
    expect(turn(result.session, "Save visit").action).toBeUndefined();
  });
  it("rejects an unsupported command with an example and retains the draft", () => {
    const session = reviewed();
    const result = turn(session, "Order a pizza");
    expect(result.reply).toContain("supported command");
    expect(result.session.draft).toEqual(session.draft);
  });
  it("blocks premature save and unconfirmed data on a plain shared session", () => {
    expect(turn(capture(), "Save visit").confirmedVisit).toBeUndefined();
    const full = reviewed();
    const { voice: _voice, ...plain } = full;
    expect(processTurn(plain, "Save visit", patients, now).action).toBeUndefined();
  });
  it("blocks manual draft changes made after review confirmation", () => {
    const session = reviewed();
    session.draft.glucose = { value: 115, unit: "mg/dL" };
    expect(turn(session, "Save visit").action).toBeUndefined();
  });
  it("selects again when patient identity is rejected", () => {
    let session = turn(createSession("en-IN", "id"), "Start patient visit").session;
    session = turn(session, "Lakshmi").session;
    const rejected = turn(session, "No");
    expect(rejected.session.voice.stage).toBe("PATIENT_SELECTION");
    expect(rejected.session.draft.patientId).toBeUndefined();
    expect(rejected.session.patientConfirmed).toBe(false);
  });
  it("counts consecutive ambiguous turns and recovers with a clear correction", () => {
    let session = turn(reviewed(), "Change sugar to 110 or 115").session;
    const retry = turn(session, "Change sugar to 110 or 115");
    expect(retry.reply).toContain("manual correction");
    session = turn(retry.session, "Change sugar to 115").session;
    expect(session.voice.issues.glucose).toBeUndefined();
    expect(session.voice.failedAttempts).toBe(0);
    expect(session.draft.glucose?.value).toBe(115);
  });
  it("is deterministic and does not mutate its inputs", () => {
    const session = reviewed();
    const before = JSON.stringify(session);
    const first = turn(session, "Change sugar to 115");
    expect(turn(session, "Change sugar to 115")).toEqual(first);
    expect(JSON.stringify(session)).toBe(before);
  });
  it("retains data after two failed recognition attempts", () => {
    const original = reviewed();
    const first = processRecognitionFailure(original, "no-speech");
    const second = processRecognitionFailure(first.session, "no-speech");
    expect(second.reply).toContain("manual correction");
    expect(second.session.draft).toEqual(original.draft);
  });
  it("cancels without triggering save", () => {
    const result = turn(reviewed(), "Cancel");
    expect(result.session.voice.stage).toBe("IDLE");
    expect(result.session.draft.patientId).toBeUndefined();
    expect(result.action).toBeUndefined();
  });
});

class FakeRecognition implements RecognitionEngine {
  static latest: FakeRecognition;
  constructor() { FakeRecognition.latest = this; }
  lang = ""; continuous = true; interimResults = true; maxAlternatives = 0;
  onstart: RecognitionEngine["onstart"] = null;
  onend: RecognitionEngine["onend"] = null;
  onresult: RecognitionEngine["onresult"] = null;
  onerror: RecognitionEngine["onerror"] = null;
  start() { this.onstart?.(); }
  stop() { this.onend?.(); }
  abort() { this.onend?.(); }
  result(text: string, isFinal = true) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text, confidence: 0 }, length: 1 }] });
  }
}
const speechEnvironment = { Recognition: FakeRecognition, secureContext: true, online: true, microphoneAvailable: true };
const englishVoice = { lang: "en-IN", name: "English" } as SpeechSynthesisVoice;
function fakeSpeaker(): { environment: SpeakerEnvironment; speak: ReturnType<typeof vi.fn>; synthesis: SpeakerEnvironment["synthesis"] } {
  const speak = vi.fn((utterance: SpeechSynthesisUtterance) => { utterance.onend?.({} as SpeechSynthesisEvent); });
  const synthesis = { getVoices: () => [englishVoice], speak, cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  return { synthesis, speak, environment: { synthesis, createUtterance: text => ({ text } as SpeechSynthesisUtterance) } };
}

describe("browser adapters (simulated engines, not live microphone recordings)", () => {
  it("reports unsupported browser and denied permission", async () => {
    expect(detectMicrophoneCapability({}).supported).toBe(false);
    const speech = createSpeechController(speechEnvironment, createAudioCoordinator());
    const onError = vi.fn();
    speech.startListening({ locale: "kn-IN", onTranscript: vi.fn(), onError });
    expect(FakeRecognition.latest.lang).toBe("kn-IN");
    FakeRecognition.latest.onerror?.({ error: "not-allowed" });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "permission-denied" }));
    await speech.dispose();
  });
  it("delivers only final transcripts and ignores numeric confidence", async () => {
    const speech = createSpeechController(speechEnvironment, createAudioCoordinator());
    const onTranscript = vi.fn();
    speech.startListening({ locale: "hi-IN", onTranscript });
    FakeRecognition.latest.result("interim", false);
    FakeRecognition.latest.result("BP 120/80");
    FakeRecognition.latest.result("duplicate");
    expect(onTranscript).toHaveBeenCalledTimes(1);
    expect(onTranscript).toHaveBeenCalledWith("BP 120/80");
    await speech.dispose();
  });
  it("reports two no-speech failures and permits an explicit retry", async () => {
    const speech = createSpeechController(speechEnvironment, createAudioCoordinator());
    const onError = vi.fn();
    for (let i = 0; i < 2; i++) {
      expect(speech.startListening({ locale: "en-IN", onTranscript: vi.fn(), onError })).toBe(true);
      FakeRecognition.latest.onend?.();
    }
    expect(onError).toHaveBeenLastCalledWith(expect.objectContaining({ code: "no-speech", recommendManualCorrection: true }));
    await speech.dispose();
  });
  it("reports offline recognition without claiming offline support", () => {
    const speech = createSpeechController({ ...speechEnvironment, online: false }, createAudioCoordinator());
    const onError = vi.fn();
    expect(speech.startListening({ locale: "en-IN", onTranscript: vi.fn(), onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: "network" }));
    void speech.dispose();
  });
  it("resets recognition failure count after a real final transcript", async () => {
    const speech = createSpeechController(speechEnvironment, createAudioCoordinator());
    const options = { locale: "en-IN" as const, onTranscript: vi.fn() };
    speech.startListening(options);
    FakeRecognition.latest.onend?.();
    speech.startListening(options);
    FakeRecognition.latest.result("hello");
    FakeRecognition.latest.onend?.();
    speech.startListening(options);
    FakeRecognition.latest.onend?.();
    expect(speech.getState().error?.consecutiveFailures).toBe(1);
    await speech.dispose();
  });
  it("keeps graceful stop's final transcript and suppresses abort results", async () => {
    const speech = createSpeechController(speechEnvironment, createAudioCoordinator());
    const onTranscript = vi.fn();
    speech.startListening({ locale: "en-IN", onTranscript });
    FakeRecognition.latest.stop = () => {
      FakeRecognition.latest.result("sugar 110");
      FakeRecognition.latest.onend?.();
    };
    await speech.stopListening();
    expect(onTranscript).toHaveBeenCalledWith("sugar 110");
    speech.startListening({ locale: "en-IN", onTranscript });
    FakeRecognition.latest.abort = () => {
      FakeRecognition.latest.result("late echo");
      FakeRecognition.latest.onend?.();
    };
    await speech.abortListening();
    expect(onTranscript).toHaveBeenCalledTimes(1);
    await speech.dispose();
  });
  it("waits for microphone onend, drops late audio, and blocks listening during speech", async () => {
    const coordinator = createAudioCoordinator();
    const speech = createSpeechController(speechEnvironment, coordinator);
    const onTranscript = vi.fn();
    speech.startListening({ locale: "en-IN", onTranscript });
    const recognition = FakeRecognition.latest;
    recognition.abort = vi.fn(); // Simulate asynchronous browser onend.
    const mock = fakeSpeaker();
    let utterance: SpeechSynthesisUtterance | undefined;
    mock.speak.mockImplementation(value => { utterance = value; });
    const speaker = createSpeaker(mock.environment, coordinator);
    const output = speaker.speak("Please confirm");
    recognition.result("assistant echo");
    expect(onTranscript).not.toHaveBeenCalled();
    expect(mock.speak).not.toHaveBeenCalled();
    expect(speech.startListening({ locale: "en-IN", onTranscript })).toBe(false);
    recognition.onend?.();
    await vi.waitFor(() => { expect(mock.speak).toHaveBeenCalledTimes(1); });
    expect(coordinator.speaking).toBe(true);
    utterance?.onend?.({} as SpeechSynthesisEvent);
    expect((await output).status).toBe("spoken");
    expect(coordinator.speaking).toBe(false);
    expect(speech.getState().status).toBe("idle");
    await speech.dispose();
  });
  it("provides text-only regional fallback and explicit English fallback", async () => {
    const mock = fakeSpeaker();
    const speaker = createSpeaker(mock.environment, createAudioCoordinator());
    expect((await speaker.speak("ಹೌದು", { locale: "kn-IN" })).status).toBe("text-only");
    expect(mock.speak).not.toHaveBeenCalled();
    const result = await speaker.speak("ಹೌದು", { locale: "kn-IN", fallback: "english", englishFallbackText: "Yes" });
    expect(result).toMatchObject({ status: "spoken", text: "Yes", fallback: true, locale: "en-IN" });
    expect(selectVoice([englishVoice], "kn-IN")).toBeUndefined();
  });
  it("selects an installed Kannada voice and passes Kannada text unchanged (simulated synthesis)", async () => {
    const mock = fakeSpeaker();
    const kannadaVoice = { lang: "kn-IN", name: "Kannada test voice" } as SpeechSynthesisVoice;
    mock.synthesis.getVoices = () => [englishVoice, kannadaVoice];
    const speaker = createSpeaker(mock.environment, createAudioCoordinator());
    const result = await speaker.speak("ರೋಗಿಯ ಐಡಿ ಹೇಳಿ", { locale: "kn-IN" });
    expect(result).toMatchObject({ status: "spoken", locale: "kn-IN", fallback: false });
    expect(mock.speak.mock.calls[0][0]).toMatchObject({ text: "ರೋಗಿಯ ಐಡಿ ಹೇಳಿ", voice: kannadaVoice, lang: "kn-IN" });
  });
  it("cancels speech even when the browser emits no cancellation event", async () => {
    const coordinator = createAudioCoordinator();
    const mock = fakeSpeaker();
    mock.speak.mockImplementation(() => {});
    const speaker = createSpeaker(mock.environment, coordinator);
    const output = speaker.speak("Read back");
    await vi.waitFor(() => { expect(mock.speak).toHaveBeenCalled(); });
    speaker.stopSpeaking();
    expect((await output).status).toBe("cancelled");
    expect(coordinator.speaking).toBe(false);
  });
  it("blocks synthesis and returns an error if the microphone never ends", async () => {
    vi.useFakeTimers();
    try {
      const coordinator = createAudioCoordinator();
      const speech = createSpeechController(speechEnvironment, coordinator);
      speech.startListening({ locale: "en-IN", onTranscript: vi.fn() });
      const recognition = FakeRecognition.latest;
      recognition.abort = vi.fn();
      const mock = fakeSpeaker();
      const speaker = createSpeaker(mock.environment, coordinator);
      const output = speaker.speak("Please confirm");
      await vi.advanceTimersByTimeAsync(3001);
      expect((await output).status).toBe("error");
      expect(mock.speak).not.toHaveBeenCalled();
      recognition.onend?.();
      await speech.dispose();
    } finally { vi.useRealTimers(); }
  });
  it("loads browser voices asynchronously and releases audio on synthesis errors", async () => {
    vi.useFakeTimers();
    try {
      const coordinator = createAudioCoordinator();
      const mock = fakeSpeaker();
      let loaded = false;
      mock.synthesis.getVoices = () => loaded ? [englishVoice] : [];
      mock.speak.mockImplementation(utterance => {
        utterance.onerror?.({ error: "synthesis-failed" } as SpeechSynthesisErrorEvent);
      });
      const speaker = createSpeaker(mock.environment, coordinator);
      const output = speaker.speak("Please confirm");
      await vi.advanceTimersByTimeAsync(1);
      loaded = true;
      await vi.advanceTimersByTimeAsync(500);
      expect((await output).status).toBe("error");
      expect(coordinator.speaking).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});
