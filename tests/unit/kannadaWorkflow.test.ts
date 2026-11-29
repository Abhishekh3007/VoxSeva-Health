import { describe, expect, it } from "vitest";
import { createSession, processRecognitionFailure, processTurn } from "../../src/voice/conversation";
import { parsePatientId, parseUtterance } from "../../src/voice/parser";
import patients from "../../src/data/patients.json";
import type { VoiceSession } from "../../src/voice/types";

const now = "2026-11-29T10:00:00+05:30";
const turn = (session: VoiceSession, text: string) => processTurn(session, text, patients, now);
const begin = () => turn(createSession(), "ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ").session;
function capture() {
  return turn(turn(begin(), "ರೋಗಿಯ ಐಡಿ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು").session, "ಹೌದು").session;
}

describe("Kannada verified patient workflow (text fixtures, not real audio)", () => {
  it("defaults to Kannada and welcomes with an ID request", () => {
    expect(createSession().language).toBe("kn-IN");
    const result = turn(createSession(), "ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ");
    expect(result.reply).toContain("ನಮಸ್ಕಾರ");
    expect(result.reply).toContain("ಐಡಿ");
  });

  it.each(["P102", "P one zero two", "Patient ID P 102", "ರೋಗಿಯ ಐಡಿ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು", "ಪಿ ೧೦೨", "ಪೀ ಒಂದು ಶೂನ್ಯ ಎರಡು"])("resolves exact spoken ID %s", text => {
    expect(parsePatientId(text)).toEqual({ id: "P102", ambiguous: false });
    const result = turn(begin(), text);
    expect(result.session.draft.patientId).toBe("P102");
    expect(result.session.patientConfirmed).toBe(false);
    expect(result.reply).toContain("ಲಕ್ಷ್ಮಿ");
    expect(result.reply).toContain("Byrasandra");
  });

  it.each(["P999", "P10", "P102 or P103", "Patient ID", "P one maybe two", "P1023"])("never substitutes another patient for %s", text => {
    const result = turn(begin(), text);
    expect(result.session.draft.patientId).toBeUndefined();
    expect(result.session.voice.stage).toBe("PATIENT_SELECTION");
    expect(result.reply).toMatch(/[\u0c80-\u0cff]/);
  });

  it("requires identity confirmation before recording anything", () => {
    const selected = turn(begin(), "P102").session;
    const result = turn(selected, "ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು");
    expect(result.session.draft.bp).toBeUndefined();
    expect(result.session.patientConfirmed).toBe(false);
    expect(turn(selected, "ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ").action).toBeUndefined();
  });

  it.each([
    "ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು, ಶುಗರ್ ನೂರ ಹತ್ತು, ಮುಂದಿನ ಭೇಟಿ ಶುಕ್ರವಾರ",
    "BP ನೂರ ಇಪ್ಪತ್ತು by ಎಂಬತ್ತು, sugar ನೂರ ಹತ್ತು, follow-up ಶುಕ್ರವಾರ",
  ])("parses documented Kannada and mixed text: %s", text => {
    const parsed = parseUtterance(text);
    expect(parsed.bp).toEqual({ systolic: 120, diastolic: 80 });
    expect(parsed.glucose?.value).toBe(110);
    const result = turn(capture(), text);
    expect(result.session.voice.followUpDate).toBe("2026-12-04");
    expect(result.session.voice.awaiting).toBe("glucoseContext");
    expect(result.reply).toContain("ಖಾಲಿ ಹೊಟ್ಟೆ");
  });

  it("clarifies, confirms date, corrects 110 to 115, reads notes, and gates save on the new summary", () => {
    let session = capture();
    const replies: string[] = [];
    const send = (text: string) => { const result = turn(session, text); session = result.session; replies.push(result.reply); return result; };
    send("ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು, ಶುಗರ್ ನೂರ ಹತ್ತು, ಮುಂದಿನ ಭೇಟಿ ಶುಕ್ರವಾರ");
    expect(send("ರ್ಯಾಂಡಮ್").reply).toContain("2026-12-04");
    expect(send("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ").action).toBeUndefined();
    send("ಹೌದು");
    send("ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ");
    expect(session.draft.visitNotes).toBe("ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ");
    send("ಹೌದು");
    expect(send("ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು").reply).toContain("115");
    expect(session.draft.glucose?.value).toBe(115);
    expect(session.voice.reviewConfirmed).toBe(false);
    expect(send("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ").action).toBeUndefined();
    send("ಹೌದು");
    const saved = send("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ").action?.visit;
    expect(saved).toMatchObject({ patientId: "P102", glucose: { value: 115 }, glucoseContext: "random", followUpDate: "2026-12-04", visitNotes: "ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ" });
    for (const reply of replies) {
      expect(reply).toMatch(/[\u0c80-\u0cff]/);
      expect(reply).not.toMatch(/Please|Say|Blood|Visit|Save|Retry|fasting|random/);
    }
  });

  it("keeps free observations in a separate clause and never saves superseded measurement dictation as notes", () => {
    let session = turn(capture(), "BP 120/80, sugar 110, patient reports tiredness").session;
    expect(session.draft.visitNotes).toBe("patient reports tiredness");
    session = turn(session, "Change sugar to 115").session;
    expect(session.draft.visitNotes).toBe("patient reports tiredness");
  });

  it("rejects unclear values without fabricating measurements", () => {
    const result = turn(capture(), "ಶುಗರ್ ನೂರ ಹತ್ತು ಅಥವಾ ನೂರ ಹದಿನೈದು");
    expect(result.session.draft.glucose).toBeUndefined();
    expect(result.reply).toContain("ಸ್ಪಷ್ಟವಾಗಿಲ್ಲ");
  });

  it("preserves explicit notes mentioning medicine without treating them as measurements", () => {
    const result = turn(capture(), "ಟಿಪ್ಪಣಿ ಶುಗರ್ ಔಷಧಿ ತೆಗೆದುಕೊಂಡಿಲ್ಲ");
    expect(result.session.draft.visitNotes).toBe("ಟಿಪ್ಪಣಿ ಶುಗರ್ ಔಷಧಿ ತೆಗೆದುಕೊಂಡಿಲ್ಲ");
    expect(result.session.draft.glucose).toBeUndefined();
    expect(result.session.voice.issues.glucose).toBeUndefined();
  });

  it("preserves a note during date clarification and accepts Kannada answers to missing measurements", () => {
    let session = turn(capture(), "ಶುಗರ್ ನೂರ ಹತ್ತು, ರ್ಯಾಂಡಮ್").session;
    expect(session.voice.awaiting).toBe("bp");
    session = turn(session, "ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು").session;
    expect(session.draft.bp).toEqual({ systolic: 120, diastolic: 80 });
    expect(session.voice.awaiting).toBe("followUpDate");
    session = turn(session, "ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ").session;
    expect(session.draft.visitNotes).toBe("ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ");
    expect(session.voice.awaiting).toBe("followUpDate");
    const result = turn(session, "ಶುಕ್ರವಾರ");
    expect(result.session.voice.followUpDate).toBe("2026-12-04");
    expect(result.session.voice.followUpConfirmed).toBe(false);
  });

  it("rejects a note that exceeds the cumulative limit and permits a shorter retry", () => {
    let session = turn(capture(), "ಟಿಪ್ಪಣಿ " + "ಅ".repeat(6000)).session;
    const first = session.draft.visitNotes;
    let result = turn(session, "ಟಿಪ್ಪಣಿ " + "ಆ".repeat(5000));
    expect(result.reply).toContain("10000");
    expect(result.session.draft.visitNotes).toBe(first);
    expect(result.session.voice.notesIssue).toBe(true);
    session = turn(result.session, "ಟಿಪ್ಪಣಿ ದಣಿವು ಇದೆ").session;
    expect(session.voice.notesIssue).toBe(false);
    expect(session.draft.visitNotes).toContain("ಟಿಪ್ಪಣಿ ದಣಿವು ಇದೆ");
  });

  it("localizes errors, retries, unknown observations, cancellation, and missing-field replies", () => {
    for (const failure of ["unsupported", "permission-denied", "no-speech", "network", "unknown"] as const) {
      expect(processRecognitionFailure(capture(), failure).reply).toMatch(/[\u0c80-\u0cff]/);
    }
    for (const session of [createSession(), begin(), turn(begin(), "P102").session, capture()]) {
      for (const text of ["", "ಮತ್ತೆ ಹೇಳಿ", "ಹೌದು", "ಇಲ್ಲ", "banana", "ಉಳಿಸಿ", "ರದ್ದು"]) {
        const result = turn(session, text);
        expect(result.reply).toMatch(/[\u0c80-\u0cff]/);
        expect(result.reply).not.toMatch(/Please|Say|Save|patient|Retry|Visit/);
      }
    }
  });
});
