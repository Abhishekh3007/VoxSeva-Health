import { describe, expect, it } from "vitest";
import { parseUtterance } from "../../src/voice/parser";

// Set to true when the real parser lands.
const PARSER_READY = false;

describe("parseUtterance", () => {
  it("never throws and returns the raw text", () => {
    const inputs = ["", "   ", "BP 120 over 80", "ಬಿಪಿ 120 80", "💉".repeat(1000)];
    for (const text of inputs) {
      expect(parseUtterance(text).raw).toBe(text);
    }
  });
});

describe.skipIf(!PARSER_READY)("parseUtterance real cases", () => {
  it("reads blood pressure and date in English", () => {
    expect(parseUtterance("BP 120 over 80 on 2026-01-15")).toMatchObject({
      intent: "record_visit",
      date: "2026-01-15",
      bp: { systolic: 120, diastolic: 80 },
    });
  });

  it("reads blood glucose in English", () => {
    expect(parseUtterance("glucose 110")).toMatchObject({
      intent: "record_visit",
      glucose: { value: 110, unit: "mg/dL" },
    });
  });

  it("reads a mixed Kannada and English sentence", () => {
    expect(parseUtterance("ಸಕ್ಕರೆ 110, BP 130 over 85")).toMatchObject({
      intent: "record_visit",
      glucose: { value: 110, unit: "mg/dL" },
      bp: { systolic: 130, diastolic: 85 },
    });
  });
});
