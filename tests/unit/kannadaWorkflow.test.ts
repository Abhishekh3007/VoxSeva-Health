import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createDemoRepository } from "../../src/repository/demo";
import { createSession, processRecognitionFailure } from "../../src/voice/conversation";
import { parsePatientId } from "../../src/voice/parser";
import { review, turn } from "../support/workflow";
const repo = () => createDemoRepository(new IDBFactory());
describe("exact identity and bilingual flows", () => {
  it.each(["P102", "P one zero two", "Patient ID P 102", "ರೋಗಿಯ ಐಡಿ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು", "ಪಿ ೧೦೨", "ಪೀ ಒಂದು ಶೂನ್ಯ ಎರಡು"])("resolves %s without revealing the name", async words => {
    const r = repo(), s = (await turn(createSession(), "ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ", r)).session;
    expect(parsePatientId(words).id).toBe("P102");
    const result = await turn(s, words, r);
    expect(result.session.draft.patientId).toBe("P102"); expect(result.session.patientConfirmed).toBe(false);
    expect(result.reply).not.toMatch(/Lakshmi|ಲಕ್ಷ್ಮಿ|Byrasandra/);
    for (const name of ["Meena", "yes", "ಹೌದು", "ಲಕ್ಷ್ಮ", "BP 120/80", "Submit visit"]) {
      const wrong = await turn(result.session, name, r);
      expect(wrong.session.patientConfirmed).toBe(false); expect(wrong.session.draft.bp).toBeUndefined();
    }
    expect((await turn(result.session, "ಲಕ್ಷ್ಮೀ", r)).session.patientConfirmed).toBe(true);
  });
  it.each(["P999", "P10", "P102 or P103", "Patient ID", "P one maybe two", "P1023", "Lakshmi"])("rejects %s", async words => {
    const r = repo(), s = (await turn(createSession(), "Start visit", r)).session;
    expect((await turn(s, words, r)).session.draft.patientId).toBeUndefined();
  });
  it.each(["household", "maternal-newborn", "immunisation"])("captures %s without vitals", async category => {
    const r = repo(), s = await review(r, category, "kn-IN");
    expect(s.voice.stage).toBe("REVIEW"); expect(s.draft.bp).toBeUndefined(); expect(s.draft.glucose).toBeUndefined();
    expect(s.draft.category).toBe(category);
    const result = await turn(s, "ಮತ್ತೆ ಹೇಳಿ", r);
    expect(result.reply).toContain("No fever reported"); expect(result.reply).toContain("Handwashing discussed");
    expect(result.reply).toContain("ದಾಖಲಿಸಿಲ್ಲ"); expect(result.reply).not.toContain("undefined");
  });
  it("accepts Kannada corrections and preserves reported prose", async () => {
    const r = repo(); let s = await review(r, "ಲಸಿಕೆ", "kn-IN");
    s = (await turn(s, "ಗಮನಿಸಿದ ವಿವರಗಳು ತಿದ್ದುಪಡಿ ಜ್ವರ ಇಲ್ಲ; ಔಷಧಿ ತೆಗೆದುಕೊಂಡಿಲ್ಲ", r)).session;
    expect(s.draft.observations).toBe("ಜ್ವರ ಇಲ್ಲ; ಔಷಧಿ ತೆಗೆದುಕೊಂಡಿಲ್ಲ");
    s = (await turn(s, "ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು", r)).session;
    expect(s.draft.glucose?.value).toBe(115);
    s = (await turn(s, "ಖಾಲಿ ಹೊಟ್ಟೆ", r)).session;
    s = (await turn(s, "ವಿವರಗಳನ್ನು ದೃಢಪಡಿಸಿ", r)).session;
    expect((await turn(s, "ಭೇಟಿ ಸಲ್ಲಿಸಿ", r)).action?.visit.glucoseContext).toBe("fasting");
    for (const failure of ["unsupported", "permission-denied", "no-speech", "network", "unknown"] as const) expect(processRecognitionFailure(s, failure).reply).toMatch(/[\u0c80-\u0cff]/);
  });
});
