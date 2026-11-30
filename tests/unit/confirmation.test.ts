import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { createDemoRepository } from "../../src/repository/demo";
import { review, turn } from "../support/workflow";
import { validateVisit } from "../../src/shared/validateVisit";
const repo = () => createDemoRepository(new IDBFactory());
describe("review confirmation", () => {
  it("requires voice confirmation and a separate submit", async () => {
    const r = repo(), s = await review(r);
    expect((await turn(s, "Submit visit", r)).action).toBeUndefined();
    expect((await turn(s, "Confirm details", r, "typed")).session.voice.reviewConfirmed).toBe(false);
    const result = await turn(s, "Confirm details", r);
    expect(result.action).toBeUndefined();
    expect(validateVisit((await turn(result.session, "Submit visit", r)).action!.visit)).toMatchObject({ confirmationSource: "voice", observations: "No fever reported" });
  });
  it.each(["change observations to Feeling well", "change services to ORS supplied", "change bp to 120 by 80", "change glucose to 110", "change bp to 80 by 120", "change glucose to maybe 110 or 115"])("invalidates confirmation on %s", async words => {
    const r = repo(), s = (await turn(await review(r), "Confirm details", r)).session;
    const changed = (await turn(s, words, r)).session;
    expect(changed.voice.reviewConfirmed).toBe(false);
    expect((await turn(changed, "Submit visit", r)).action).toBeUndefined();
  });
  it("cannot submit a manually changed confirmed snapshot", async () => {
    const r = repo(), s = (await turn(await review(r), "Confirm details", r)).session;
    s.draft.observations = "tampered";
    expect((await turn(s, "Submit visit", r)).action).toBeUndefined();
  });
  it("retains good values on unclear corrections and asks context only after glucose", async () => {
    const r = repo(); let s = await review(r);
    expect(s.voice.stage).toBe("REVIEW"); expect(s.draft.glucose).toBeUndefined();
    s = (await turn(s, "change glucose to 110", r)).session;
    expect(s.voice.awaiting).toBe("glucoseContext");
    s = (await turn(s, "random", r)).session;
    s = (await turn(s, "change glucose to 110 or 115", r)).session;
    expect(s.draft.glucose?.value).toBe(110); expect(s.voice.stage).toBe("CLARIFICATION");
  });
  it("requires a new follow-up when a visit date moves past it", async () => {
    const r = repo(); let s = await review(r);
    s = (await turn(s, "change follow-up to 2026-12-04", r)).session;
    s = (await turn(s, "change visit date to 2026-12-05", r)).session;
    expect(s.draft.followUpDate).toBeUndefined(); expect(s.voice.awaiting).toBe("followUpDate");
  });
});
