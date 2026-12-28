import { describe, expect, it } from "vitest";
import { parseUtterance } from "../../src/voice/parser";

describe("parseUtterance", () => {
  it("never throws and returns the raw text", () => {
    const inputs = ["", "   ", "BP 120 over 80", "ಬಿಪಿ 120 80", "💉".repeat(1000)];
    for (const text of inputs) {
      expect(parseUtterance(text).raw).toBe(text);
    }
  });
});

describe("parseUtterance real cases", () => {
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

describe("scoped negation", () => {
  const bp = { systolic: 120, diastolic: 80 };
  const glucose = { value: 110, unit: "mg/dL" };

  it.each([
    "BP 120/80, glucose 110, fasting, follow-up Friday, no fever",
    "BP 120/80 glucose 110 fasting follow-up Friday no fever",
    "BP 120/80 glucose 110 fasting follow-up Friday no fever or cough",
    "BP 120/80. No fever! Glucose 110; fasting? Follow-up Friday.",
  ])("retains readings and the full observation: %s", text => {
    const result = parseUtterance(text);
    expect(result).toMatchObject({
      bp, glucose, glucoseContext: "fasting", followUp: "friday", observations: text,
    });
    expect(result.issues).toEqual({});
  });

  it.each([
    "no fever BP 120/80 glucose 110",
    "no fever, BP 120/80 glucose 110",
    "BP 120/80, no cough, glucose 110",
    "BP 120/80 ಜ್ವರ ಅಲ್ಲ ಸಕ್ಕರೆ 110",
    "BP 120/80 ಜ್ವರ ಇಲ್ಲ ಸಕ್ಕರೆ 110",
    "no chest pain and no blurred vision BP 120/80 glucose 110",
    "BP 120/80, patient has no blurry vision, glucose 110",
    "BP 120/80, no complaints, glucose 110",
    "BP 120/80 ಜ್ವರ ಇಲ್ಲ। ಸಕ್ಕರೆ 110",
    "BP 120/80, she reports no new fever and cough today, glucose 110",
    "BP 120/80 patient has no severe chest pain and no dizziness glucose 110",
    "BP 120/80, not feeling dizzy, not having chills, glucose 110",
    "BP 120/80, she does not have leg swelling, glucose 110",
    "BP 120/80, he doesn’t have complaints, glucose 110",
    "BP 120/80 without significant side effects glucose 110",
    "BP 120/80, ಮೈಕೈ ನೋವು ಇಲ್ಲ, ಉಸಿರಾಟದ ತೊಂದರೆ ಅಲ್ಲ। ಸಕ್ಕರೆ 110",
  ])("keeps nearby readings when a symptom is negated: %s", text => {
    const result = parseUtterance(text);
    expect(result).toMatchObject({ bp, glucose, observations: text });
    expect(result.issues).toEqual({});
  });

  it("keeps readings alongside multiple negated symptoms and a decimal reading", () => {
    const text = "no fever, no headache, no dizziness, BP 130/85, sugar 115 after meal";
    const result = parseUtterance(text);
    expect(result).toMatchObject({
      bp: { systolic: 130, diastolic: 85 }, glucose: { value: 115, unit: "mg/dL" },
      glucoseContext: "after-food", observations: text,
    });
    expect(result.issues).toEqual({});
    expect(parseUtterance("sugar 110.5. No fever").glucose?.value).toBe(110.5);
  });

  it.each([
    { text: "BP 120/80, not sugar 110", field: "glucose", property: "glucose", retained: { bp } },
    { text: "BP 120/80, sugar 110, not fasting", field: "glucoseContext", property: "glucoseContext", retained: { bp, glucose } },
    { text: "BP 120/80, no follow-up", field: "followUpDate", property: "followUp", retained: { bp } },
    { text: "BP 120/80 no sugar 110", field: "glucose", property: "glucose", retained: { bp } },
    { text: "BP not 120/80 glucose 110", field: "bp", property: "bp", retained: { glucose } },
    { text: "BP not 120/80", field: "bp", property: "bp" },
    { text: "BP is not 120/80", field: "bp", property: "bp" },
    { text: "don't record BP 120/80", field: "bp", property: "bp" },
    { text: "do not include BP 120/80", field: "bp", property: "bp" },
    { text: "don't record today's BP 120/80", field: "bp", property: "bp" },
    { text: "BP 120/80 is not correct", field: "bp", property: "bp" },
    { text: "ಬಿಪಿ ೧೨೦/೮೦ ಅಲ್ಲ।", field: "bp", property: "bp" },
    { text: "ಶುಗರ್ ೧೧೦ ಅಲ್ಲ।", field: "glucose", property: "glucose" },
    { text: "BP 120/80, not correct", field: "bp", property: "bp" },
    { text: "no today's BP 120/80", field: "bp", property: "bp" },
    { text: "no new BP 120/80", field: "bp", property: "bp" },
    { text: "no record BP 120/80", field: "bp", property: "bp" },
    { text: "no BP", field: "bp", property: "bp" },
    { text: "no BP and BP 120/80", field: "bp", property: "bp" },
    { text: "BP 120/80 and BP not 130/85", field: "bp", property: "bp" },
    { text: "BP 120/80 not 130/85", field: "bp", property: "bp" },
    { text: "BP 120/80 no", field: "bp", property: "bp" },
    { text: "BP 120/80 ಅಲ್ಲ", field: "bp", property: "bp" },
    { text: "ಸಕ್ಕರೆ 110 ಅಲ್ಲ BP 120/80", field: "glucose", property: "glucose", retained: { bp } },
    { text: "BP 120/80 do not log glucose 110", field: "glucose", property: "glucose", retained: { bp } },
    { text: "BP 120/80 do not include sugar 110", field: "glucose", property: "glucose", retained: { bp } },
    { text: "do not record sugar 110 and record BP 120/80", field: "glucose", property: "glucose", retained: { bp } },
    { text: "BP 120/80 not 130/90 and sugar 110", field: "bp", property: "bp", retained: { glucose } },
    { text: "BP 120/80 sugar 110 not", field: "glucose", property: "glucose", retained: { bp } },
    { text: "glucose not 110 fasting", field: "glucose", property: "glucose", retained: { glucoseContext: "fasting" } },
    { text: "glucose 110 no 115 fasting", field: "glucose", property: "glucose", retained: { glucoseContext: "fasting" } },
    { text: "ಖಾಲಿ ಹೊಟ್ಟೆ ಅಲ್ಲ", field: "glucoseContext", property: "glucoseContext" },
    { text: "glucose 110 ಖಾಲಿ ಹೊಟ್ಟೆ ಅಲ್ಲ", field: "glucoseContext", property: "glucoseContext", retained: { glucose } },
    { text: "follow-up not Friday", field: "followUpDate", property: "followUp" },
    { text: "follow-up not Friday BP 120/80", field: "followUpDate", property: "followUp", retained: { bp } },
    { text: "glucose 110 follow-up Friday not Monday", field: "followUpDate", property: "followUp", retained: { glucose } },
    { text: "not 2026-11-28", field: "visitDate", property: "date" },
    { text: "BP 120/80 not 2026-11-28", field: "visitDate", property: "date", retained: { bp } },
    { text: "date is not 2026-11-28 follow-up Friday", field: "visitDate", property: "date", retained: { followUp: "friday" } },
    { text: "follow-up date is not 2026-12-04 BP 120/80", field: "followUpDate", property: "followUp", retained: { bp } },
  ])("rejects only $field in $text", ({ text, field, property, retained = {} }) => {
    const result = parseUtterance(text);
    expect(result).toMatchObject({ ...retained, observations: text });
    expect(result).not.toHaveProperty(property);
    expect(result.issues).toEqual({
      [field]: field === "glucoseContext"
        ? "Was the sugar reading fasting, random, or after food?"
        : `Please repeat the intended ${field} without alternatives or negation.`,
    });
  });

  it.each([
    "glucose 110 or 115",
    "maybe glucose 110",
    "glucose about 110",
    "glucose approximately 110",
    "glucose 110 ಅಥವಾ 115",
  ])("rejects both readings when glucose is uncertain: %s", expression => {
    const result = parseUtterance("BP 120/80, " + expression + ", no fever");
    expect(result.bp).toBeUndefined();
    expect(result.glucose).toBeUndefined();
    expect(result.issues).toHaveProperty("bp");
    expect(result.issues).toHaveProperty("glucose");
  });

  it.each([
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, not correct",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01। ಅಲ್ಲ।",
    "BP 120/80 sugar 110 fasting follow-up Friday date 2026-05-01 is not correct",
    "BP 120/80 sugar 110 fasting follow-up Friday date 2026-05-01 no new readings",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, not certain",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, do not record these readings",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, no fever and cough but not confirmed",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, no fever or maybe cough",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, unsure",
    "BP 120/80, sugar 110 fasting, follow-up Friday, date 2026-05-01, uncertain",
  ])("rejects all five fields on an ambiguous or global veto: %s", text => {
    const result = parseUtterance(text);
    expect(result.mentioned).toHaveLength(5);
    expect(Object.keys(result.issues).sort()).toEqual([...result.mentioned].sort());
    for (const property of ["bp", "glucose", "glucoseContext", "followUp", "date"]) {
      expect(result).not.toHaveProperty(property);
    }
  });

  it.each([
    ["BP 120/80, not valid", "bp", "bp"],
    ["BP 120/80, not a correct reading", "bp", "bp"],
    ["BP 120/80, do not add this", "bp", "bp"],
    ["BP 120/80, please do not ever record this", "bp", "bp"],
    ["BP 120/80, no fever, not valid", "bp", "bp"],
    ["sugar 110, do not chart this", "glucose", "glucose"],
    ["sugar 110, not measured", "glucose", "glucose"],
    ["sugar 110, not the right value", "glucose", "glucose"],
    ["BP 120/80, I am not confident", "bp", "bp"],
    ["BP 120/80, not so sure", "bp", "bp"],
    ["BP 120/80, not confirmed", "bp", "bp"],
    ["sugar 110, not entirely sure", "glucose", "glucose"],
    ["fasting, not entirely sure", "glucoseContext", "glucoseContext"],
    ["visit date 2026-05-01, not entirely sure", "visitDate", "date"],
    ["follow-up Friday, not confirmed", "followUpDate", "followUp"],
    ["not sure BP 120/80", "bp", "bp"],
    ["BP 120/80, maybe", "bp", "bp"],
    ["maybe the BP 120/80", "bp", "bp"],
    ["sugar 110 not sure", "glucose", "glucose"],
    ["sugar 110, approximately", "glucose", "glucose"],
    ["follow-up Friday, maybe", "followUpDate", "followUp"],
    ["date maybe 2026-05-01", "visitDate", "date"],
    ["maybe fasting", "glucoseContext", "glucoseContext"],
    ["not sure if fasting", "glucoseContext", "glucoseContext"],
    ["not sure visit date 2026-05-01", "visitDate", "date"],
  ])("rejects an uncertain field: %s", (text, field, property) => {
    const result = parseUtterance(text);
    expect(result.mentioned).toEqual([field]);
    expect(result.issues).toHaveProperty(field);
    expect(result).not.toHaveProperty(property);
  });

  it.each([
    "do not record BP 120/80 and sugar 110",
    "do not record sugar 110 and BP 120/80",
    "don't record BP 120/80 sugar 110",
    "BP 120/80 not entirely sure sugar 110",
    "BP 120/80, no fever and no cough but not valid, sugar 110",
    "BP 120/80, no new reading, sugar 110",
  ])("rejects both readings for a shared or unresolved negation: %s", text => {
    const result = parseUtterance(text);
    expect(result).toMatchObject({ raw: text, observations: text });
    expect(result).not.toHaveProperty("bp");
    expect(result).not.toHaveProperty("glucose");
    expect(Object.keys(result.issues).sort()).toEqual(["bp", "glucose"]);
  });

  it("propagates a command only from its first target", () => {
    const result = parseUtterance("BP 120/80 do not include sugar 110 and follow-up Friday");
    expect(result.bp).toEqual(bp);
    expect(result).not.toHaveProperty("glucose");
    expect(result).not.toHaveProperty("followUp");
    expect(Object.keys(result.issues).sort()).toEqual(["followUpDate", "glucose"]);
  });

  it.each([
    "in mmol/L sugar 6",
    "sugar 6 fasting in mmol/L",
    "in mg/L sugar 6",
    "sugar 6 g/L",
    "sugar 6 mg/L",
    "sugar 6 mol/L",
    "sugar 6 mg/ml",
    "sugar 6 m mol/L",
    "sugar 6 millimoles per liter",
    "sugar 6 fasting in mg/L",
    "sugar 6 mmol",
    "sugar 6 ug/L",
    "sugar 6 mcg/L",
    "sugar 6 µg/L",
    "sugar 6 μg/L",
    "sugar 6 mg/dL in mmol/L",
    "sugar 6 milligrams per deciliter",
    "sugar 6 millimolar",
    "sugar 6 mM",
    "sugar 6 mmolL",
    "sugar 6 mgdl",
    "sugar 6%",
    "in µmol/L sugar 6 mg per dL",
    "in g/L, sugar 6",
    "sugar 6g / L",
  ])("rejects a non-mg/dL reading: %s", text => {
    const result = parseUtterance(text);
    expect(result.issues.glucose).toContain("mg/dL");
    expect(result).not.toHaveProperty("glucose");
  });

  it.each([
    ["sugar 6 mg/dL", 6],
    ["BP 120/80 mm Hg, sugar 110 mg/dL", 110],
    ["in mg per dL sugar 110", 110],
    ["sugar 110 mg/dL", 110],
    ["sugar 110 MG / dl", 110],
    ["sugar 110 mg per dl", 110],
    ["sugar 110mg/dL", 110],
  ])("accepts an explicit mg/dL reading: %s", (text, value) => {
    expect(parseUtterance(text)).toMatchObject({ glucose: { value, unit: "mg/dL" }, issues: {} });
  });

  it("rejects both amount and context when alternatives cross the context", () => {
    const result = parseUtterance("sugar 110 fasting or 140");
    expect(result).not.toHaveProperty("glucose");
    expect(result).not.toHaveProperty("glucoseContext");
    expect(Object.keys(result.issues).sort()).toEqual(["glucose", "glucoseContext"]);
  });

  it.each([
    ["sugar 110 fasting 140", "fasting"],
    ["sugar 110 random, 140", "random"],
    ["sugar 110 after food 140", "after-food"],
  ])("checks for extra readings across a glucose context: %s", (text, context) => {
    const result = parseUtterance(text);
    expect(result.glucoseContext).toBe(context);
    expect(result.issues.glucose).toBeTruthy();
    expect(result).not.toHaveProperty("glucose");
  });

  it("keeps a second follow-up date ambiguous across a glucose context", () => {
    const result = parseUtterance("follow-up Friday fasting 2026-05-01");
    expect(result.issues.followUpDate).toBeTruthy();
    expect(result).not.toHaveProperty("followUp");
    expect(result).not.toHaveProperty("date");
  });
});
