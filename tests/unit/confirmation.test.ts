import { describe, expect, it } from "vitest";
import { createSession, processTurn } from "../../src/voice/conversation";
import type { VoiceSession } from "../../src/voice/types";
import { validateVisit } from "../../src/shared/validateVisit";

const patients = [{ id: "P102", name: "Lakshmi", nameEn: "Lakshmi", village: "Byrasandra" }];
const now = "2026-11-29T10:00:00+05:30";
const turn = (session: VoiceSession, text: string) => processTurn(session, text, patients, now);
function reviewed() {
  let session = createSession("en-IN");
  for (const text of ["Start patient visit", "P102", "Yes", "BP 120/80, sugar 110, fasting, follow-up 2026-12-04", "Yes", "Yes"]) {
    session = turn(session, text).session;
  }
  return session;
}

describe("confirmation and persistence validation agree", () => {
  it.each(["Change BP to 80/120", "Change BP to 301/80", "Change BP to 120/19", "Change glucose to 0.5", "Change sugar to 2001"])("retains good measurements and blocks an invalid correction: %s", text => {
    const session = turn(reviewed(), text).session;
    expect(session.draft.bp).toEqual({ systolic: 120, diastolic: 80 });
    expect(session.draft.glucose?.value).toBe(110);
    expect(session.voice.reviewConfirmed).toBe(false);
    expect(turn(session, "Save visit").action).toBeUndefined();
  });

  it("requests a valid follow-up again when the visit date moves past it", () => {
    let result = turn(reviewed(), "Change visit date to 2026-12-05");
    expect(result.reply).toContain("on or after the visit date");
    expect(result.session.voice.followUpConfirmed).toBe(false);
    expect(turn(result.session, "Save visit").action).toBeUndefined();
    for (const text of ["Change follow-up to 2026-12-06", "Yes", "Yes", "Save visit"]) result = turn(result.session, text);
    expect(result.action?.visit).toMatchObject({ visitDate: "2026-12-05", followUpDate: "2026-12-06", glucoseContext: "fasting" });
    expect(() => validateVisit(result.action?.visit)).not.toThrow();
  });
});
