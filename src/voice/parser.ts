import type { Field, ParsedUtterance } from "./types";
import { validDate, weekdayPattern } from "./dates";

const words: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ಸೊನ್ನೆ: 0, ಸೊನ್ನ: 0, ಶೂನ್ಯ: 0, ಒಂದು: 1, ಎರಡು: 2, ಮೂರು: 3, ನಾಲ್ಕು: 4, ಐದು: 5, ಆರು: 6, ಏಳು: 7, ಎಂಟು: 8, ಒಂಬತ್ತು: 9,
  ಹತ್ತು: 10, ಹನ್ನೊಂದು: 11, ಹನ್ನೆರಡು: 12, ಹದಿಮೂರು: 13, ಹದಿನಾಲ್ಕು: 14, ಹದಿನೈದು: 15,
  ಹದಿನಾರು: 16, ಹದಿನೇಳು: 17, ಹದಿನೆಂಟು: 18, ಹತ್ತೊಂಬತ್ತು: 19, ಇಪ್ಪತ್ತು: 20,
  ಮೂವತ್ತು: 30, ನಲವತ್ತು: 40, ಐವತ್ತು: 50, ಅರವತ್ತು: 60, ಎಪ್ಪತ್ತು: 70, ಎಂಬತ್ತು: 80, ತೊಂಬತ್ತು: 90,
  ನೂರಹತ್ತು: 110, ನೂರಿಪ್ಪತ್ತು: 120, ನೂರಹದಿನೈದು: 115,
};
const hundreds = new Set(["hundred", "ನೂರು", "ನೂರ"]);

function numberPhrase(tokens: string[]): string | undefined {
  if (tokens.length === 1) return String(words[tokens[0]] ?? (hundreds.has(tokens[0]) ? 100 : NaN));
  const values = tokens.map(t => words[t]);
  if (values.every(v => v !== undefined && v < 10)) return values.join("");
  const h = tokens.findIndex(t => hundreds.has(t));
  let total = 0;
  let tail = values;
  if (h >= 0) {
    if (h > 1 || (h === 1 && !(values[0] >= 1 && values[0] <= 9))) return undefined;
    total = (h === 0 ? 1 : values[0]) * 100;
    tail = tokens.slice(h + 1).filter(t => t !== "and").map(t => words[t]);
  }
  if (tail.some(v => v === undefined)) return undefined;
  if (tail.length === 0) return String(total);
  if (tail.length === 1 && tail[0] < 100) return String(total + tail[0]);
  if (tail.length === 2 && tail[0] >= 20 && tail[0] % 10 === 0 && tail[1] < 10) return String(total + tail[0] + tail[1]);
  return undefined; // e.g. "one twenty": ask instead of guessing 120.
}

export function normalizeTranscript(text: string): string {
  const normalized = text.normalize("NFC").toLowerCase()
    .replace(/[೦-೯]/g, d => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966))
    .replace(/\bb\s*\.?\s*p\b\.?|ಬಿ\s*ಪಿ|ಬಿಪಿ|ರಕ್ತದೊತ್ತಡ|blood pressure/g, "bp")
    .replace(/ರಕ್ತದಲ್ಲಿನ ಸಕ್ಕರೆ|blood (?:glucose|sugar)|ಬ್ಲಡ್ ಶುಗರ್|ಸಕ್ಕರೆ|ಶುಗರ್/g, "glucose")
    .replace(/\bsugar\b/g, "glucose")
    .replace(/\bfollow[ -]?up\b|ಮರುಭೇಟಿ|ಮುಂದಿನ ಭೇಟಿ/g, "followup")
    .replace(/([a-z])-([a-z])/g, "$1 $2")
    .replace(/\s+/g, " ").trim();
  // Separate sentence punctuation while preserving decimals and date separators.
  const tokens = normalized.replace(/([,;!?])/g, " $1 ")
    .replace(/([\p{L}\p{M}])\.(?=\s|$)/gu, "$1 .").split(/\s+/);
  const result: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const start = i;
    while (i < tokens.length && (Object.hasOwn(words, tokens[i]) || hundreds.has(tokens[i]) ||
      (tokens[i] === "and" && i > start && Object.hasOwn(words, tokens[i + 1])))) i++;
    if (i === start) { result.push(tokens[i++]); continue; }
    const run = tokens.slice(start, i);
    result.push(numberPhrase(run) ?? run.join(" "));
  }
  return result.join(" ").trim();
}

const NUMBER = /[+-]?\d+(?:\.\d+)?/.source;
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/;
const correction = /\b(change|correct|replace|update|set)\b|ಬದಲಿಸಿ|ತಿದ್ದಿ|ಮಾಡು/;
const contextPattern = /\b(fasting|random|after (?:food|meal|meals)|post[ -]?(?:meal|prandial))\b|ಖಾಲಿ ಹೊಟ್ಟೆ|ಊಟದ ನಂತರ|ಯಾದೃಚ್ಛಿಕ|ರ್ಯಾಂಡಮ್|ರ್ಯಾಂಡಂ/;
const negation = /\b(?:do not|don['’]t|doesn['’]t|not|no|without)\b|(?:ಅಲ್ಲ|ಇಲ್ಲ)(?=\s|[,.;!?।]|$)/g;
const correctionVeto = /\b(?:incorrect|wrong)\b|ಸರಿಯಲ್ಲ|ತಪ್ಪು/;
const uncertainty = /\b(?:or|maybe|about|approximately|unsure|uncertain)\b|ಅಥವಾ/;

// Only a complete, known symptom can exempt a negation. Keep field names and values out of this grammar.
const symptoms = [
  "fever|cough|cold|chills|headache|dizziness|dizzy|vertigo|giddiness|nausea|nauseous|vomiting|diarrhea",
  "constipation|fatigue|tiredness|weakness|(?:(?:chest|back|body|abdominal|stomach|joint|leg) )?pain|body ache",
  "sore throat|shortness of breath|breathlessness|breathing difficulty|difficulty breathing|palpitations",
  "(?:leg )?swelling|(?:pedal )?edema|bleeding|rash|itching|numbness|tingling|(?:blurry|blurred) vision",
  "vision changes|fainting|syncope|sweating|(?:night )?sweats|complaints|symptoms|side effects|allergies",
  "malaise|discomfort|infection|unwell|sick",
].join("|");
const modifier = /(?:(?:new|other|known|active|recent|current|severe|mild|high|low|further|additional|significant|major|obvious)\s+)*/;
const symptomPrefix = /(?:(?:patient|she|he|they)\s+(?:has|had|reports?|reported|denies)\s+)?(?:no|without|not having|not feeling|does not have|doesn['’]t have)\s+/;
const symptomPhrase = String.raw`${modifier.source}(?:${symptoms})\b(?:\s+(?:today|now|currently|reported|noted|present)\b)?`;
const kannadaSymptom = /(?:ಜ್ವರ|ಕೆಮ್ಮು|ಶೀತ|ತಲೆನೋವು|ತಲೆಸುತ್ತು|ವಾಂತಿ|ಭೇದಿ|ನೋವು|ಎದೆನೋವು|ಹೊಟ್ಟೆನೋವು|ಮೈಕೈ ನೋವು|ಸುಸ್ತು|ದೌರ್ಬಲ್ಯ|ಉಸಿರಾಟದ ತೊಂದರೆ|ಊತ|ರಕ್ತಸ್ರಾವ|ತುರಿಕೆ|ತೊಂದರೆ|ಲಕ್ಷಣ(?:ಗಳು)?)\s+(?:ಇಲ್ಲ|ಅಲ್ಲ)(?=\s|[,.;!?।]|$)/;
const negatedSymptoms = new RegExp(
  String.raw`\b${symptomPrefix.source}${symptomPhrase}(?:\s+(?:and|or)\s+(?:no\s+)?${symptomPhrase})*` +
  String.raw`|(?<![\p{L}\p{M}])${kannadaSymptom.source}`,
  "gu",
);
const negatedValue = String.raw`(?:(?:${negation.source})\s+)?`;
const readingConnector = /(?:(?:is|was|to|of|at)\s*)?/;
const pressureValue = new RegExp(
  String.raw`^\s*${readingConnector.source}${negatedValue}(?<systolic>${NUMBER})\s*(?:/|by|over|ಮೇಲೆ|ಬೈ)\s*` +
  String.raw`${negatedValue}(?<diastolic>${NUMBER})(?!\d|\.\d)`,
);
const mgPerDl = /mg\s*(?:\/|per)\s*dl\b/;
const glucoseValue = new RegExp(
  String.raw`^\s*${readingConnector.source}${negatedValue}(?<value>${NUMBER})(?!\d|\.\d)(?:\s*${mgPerDl.source})?`,
);

// Scan the whole utterance, including units before the field or after a context.
const massOrMoles = /(?:(?:[kmcdnuµμp]|mc)?(?:g|mol|eq)|(?:kilo|deci|centi|milli|micro|nano|pico)?(?:grams?|moles?|molar))/;
const volume = /(?:[kdcmunµμ]?l|(?:kilo|deci|centi|milli|micro)?lit(?:er|re)s?)/;
const explicitUnit = new RegExp(
  String.raw`%|(?<![a-zµμ'’])(?:${massOrMoles.source}(?:\s*(?:/|per)\s*[a-zµμ]+|${volume.source})?` +
  String.raw`|[a-zµμ]+\s*(?:/|per)\s*${volume.source}|[munµμp]?m(?!\s*hg\b))\b`,
  "g",
);
const allowedUnit = new RegExp(String.raw`^${mgPerDl.source}$`);

function hasUnsupportedGlucoseUnit(text: string): boolean {
  for (const [unit] of text.matchAll(explicitUnit)) {
    if (!allowedUnit.test(unit)) return true;
  }
  return false;
}

const followUpExpression = String.raw`(?:(?:(?:next|this)\s+)?(?:${weekdayPattern})|today|tomorrow|ಇವತ್ತು|ಇಂದು|ನಾಳೆ|${ISO_DATE.source})(?=\s|[,.;!?।]|$)`;
const followUpValue = new RegExp(String.raw`^\s*(?:(?:is|on|date|to|for|at)\s+)*${negatedValue}(?<value>${followUpExpression})`);
const conflictingFollowUp = new RegExp(String.raw`(?:^|\s|[,.;!?।])${followUpExpression}|\d`);
const dateLabel = /\b(?:visit )?date\s+(?:(?:is|was|on)\s+)?/;
const contextIssue = "Was the sugar reading fasting, random, or after food?";

const fieldPatterns = {
  bp: /\bbp\b/.source,
  glucose: /\bglucose\b/.source,
  glucoseContext: contextPattern.source,
  followUpDate: /\bfollowup(?:\s+date\b)?\b/.source,
  visitDate: String.raw`(?:${dateLabel.source}${negatedValue})?${ISO_DATE.source}`,
} satisfies Record<Field, string>;
const fields = Object.keys(fieldPatterns) as Field[];
const fieldPattern = new RegExp(fields.map(field => `(?<${field}>${fieldPatterns[field]})`).join("|"), "g");
const valuePatterns: Partial<Record<Field, RegExp>> = { bp: pressureValue, glucose: glucoseValue, followUpDate: followUpValue };
const alternatives: Partial<Record<Field, RegExp>> = {
  bp: pressureValue,
  glucose: new RegExp(String.raw`^${NUMBER}(?![\d.-])`),
  followUpDate: new RegExp(String.raw`^${followUpExpression}`),
  visitDate: new RegExp(String.raw`^${ISO_DATE.source}`),
};

interface FieldSpan {
  field: Field;
  keyword: string;
  start: number;
  end: number;
  value?: RegExpExecArray | null;
}

function findClauses(text: string) {
  let previousField: Field | undefined;
  return Array.from(text.matchAll(/(?:[^,;!?.।]|\.(?!\s|$))+/g), clause => {
    const spans: FieldSpan[] = [];
    for (const match of clause[0].matchAll(fieldPattern)) {
      const field = fields.find(name => match.groups?.[name] !== undefined)!;
      const keyword = match[0];
      // A bare ISO date after a follow-up label is its value or an alternative.
      if (field === "visitDate" && /^\d/.test(keyword) && previousField === "followUpDate") continue;
      spans.push({ field, keyword, start: match.index, end: match.index + keyword.length });
      if (field !== "glucoseContext") previousField = field;
    }
    spans.forEach((span, index) => {
      span.value = valuePatterns[span.field]?.exec(clause[0].slice(span.end, spans[index + 1]?.start));
    });
    return { start: clause.index, text: clause[0], spans };
  });
}

function valueEnd(span: FieldSpan): number {
  return span.end + (span.value?.[0].length ?? 0);
}

const recordingVerb = /(?:include|record|log|enter|save|use|submit|store|confirm|add|chart|set)/;
const fieldModifiers = /(?:(?:the|today['’]s|new|current)\s+)*/;
const command = new RegExp(String.raw`^(?:(?:ever\s+)?${recordingVerb.source}\s+)?${fieldModifiers.source}$`);
const affirmative = new RegExp(String.raw`^(?:(?:and|but|then)\s+)?(?:please\s+)?${recordingVerb.source}\s+${fieldModifiers.source}$`);

function negationScope(spans: FieldSpan[], marker: RegExpExecArray, clause: string): FieldSpan[] {
  if (spans.length <= 1) return spans;
  const end = marker.index + marker[0].length;
  const nextIndex = spans.findIndex(span => span.start >= end);
  const previous = spans[(nextIndex < 0 ? spans.length : nextIndex) - 1];
  const postfix = marker[0] === "ಅಲ್ಲ" || marker[0] === "ಇಲ್ಲ";
  if (previous) {
    // A negated component of a value (including a labelled ISO date) stays local.
    if (end <= valueEnd(previous)) return [previous];
    const complete = previous.value || previous.field === "visitDate" || previous.field === "glucoseContext";
    if (!complete) return spans;
    const before = clause.slice(valueEnd(previous), marker.index).trim();
    const after = clause.slice(end).trimStart();
    if (!before && (postfix || !after || alternatives[previous.field]?.test(after))) return [previous];
    if (before && !/^(?:and|but|then|please|and please)$/.test(before)) return spans;
  }

  // Only an unambiguous prefix can spare earlier readings. Unknown wording vetoes the clause.
  if (postfix || nextIndex < 0) return spans;
  const gap = clause.slice(end, spans[nextIndex].start).trimStart();
  if (!command.test(gap)) return spans;
  const targets = [spans[nextIndex]];
  for (let i = nextIndex + 1; i < spans.length; i++) {
    const between = clause.slice(valueEnd(spans[i - 1]), spans[i].start).trimStart();
    if (affirmative.test(between)) break;
    targets.push(spans[i]);
  }
  return targets;
}

function checkNegations(text: string, clauses: ReturnType<typeof findClauses>) {
  // Equal-length masking keeps every offset aligned with the original normalized transcript.
  const scrubbed = text.replace(negatedSymptoms, phrase => " ".repeat(phrase.length));
  if (uncertainty.test(scrubbed)) return { negated: new Set(fields), numberText: text };
  const negated = new Set<Field>();
  let numberText = text;
  for (const clause of clauses) {
    const { start, spans } = clause;
    const fragment = scrubbed.slice(start, start + clause.text.length);
    const markers = [...fragment.matchAll(negation)];
    const invalid = correctionVeto.test(fragment);
    if (!markers.length && !invalid) continue;
    if (!spans.length) return { negated: new Set(fields), numberText };

    const targets = new Set<FieldSpan>(invalid ? spans : []);
    for (const marker of markers) {
      if (targets.size === spans.length) break;
      for (const span of negationScope(spans, marker, fragment)) targets.add(span);
    }
    for (const span of targets) {
      negated.add(span.field);
      if (span.field === "visitDate") {
        // A separately negated date is not an alternative to a nearby reading.
        const end = start + span.end;
        const date = ISO_DATE.exec(span.keyword)![0];
        numberText = numberText.slice(0, end - date.length) + " ".repeat(date.length) + numberText.slice(end);
      }
    }
  }
  return { negated, numberText };
}

function hasExtraNumber(tail: string): boolean {
  const nextField = /\b(?:bp|glucose|followup)\b|\bon\s+\d{4}-\d{2}-\d{2}/.exec(tail);
  return /\d/.test(nextField ? tail.slice(0, nextField.index) : tail);
}

/** Deterministic parsing; no microphone, browser, confidence score, or clock required. */
export function parseUtterance(raw: string): ParsedUtterance {
  const text = normalizeTranscript(raw);
  const parsed: ParsedUtterance = { raw, normalized: text, intent: "unknown", issues: {}, mentioned: [] };
  const mention = (field: Field) => { if (!parsed.mentioned.includes(field)) parsed.mentioned.push(field); };
  if (!text || text.length > 10_000) return parsed;
  const clean = text.replace(/[.!?,।]+$/g, "").trim();
  // Explicit notes stay unstructured, even when they mention medicines or glucose.
  if (/^(?:note|observation|observations|ಟಿಪ್ಪಣಿ|ಗಮನಿಸಿ)\s*[: ]\s*\S/u.test(text)) {
    return { ...parsed, intent: "record_visit", observations: raw.trim() };
  }
  if (/^(?:please )?(?:cancel(?: visit)?|stop|abort|ರದ್ದು(?: ಮಾಡಿ)?)$/.test(clean)) parsed.intent = "cancel";
  else if (/^(?:retry|try again|repeat|ಮತ್ತೆ(?: ಹೇಳಿ)?)$/.test(clean)) parsed.intent = "retry";
  else if (/^(?:(?:yes|yeah|correct|confirm|ಹೌದು|ಸರಿ)(?:[ ,]+|$))+$/.test(clean)) parsed.intent = "yes";
  else if (/^(?:no|nope|incorrect|ಅಲ್ಲ|ಇಲ್ಲ)(?:[ ,]+(?:wrong|incorrect|ಅಲ್ಲ))?$/.test(clean)) parsed.intent = "no";
  else if (/^(?:please )?(?:save(?: (?:the |this )?visit)?|confirm and save|ಭೇಟಿ ಉಳಿಸಿ|ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ|ಉಳಿಸಿ)$/.test(clean)) parsed.intent = "save_visit";
  else if (/^(?:please )?(?:start|begin|new)(?: (?:a|new))? (?:patient )?visit$|^(?:ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ|ಹೊಸ ಭೇಟಿ)$/.test(clean)) parsed.intent = "start_visit";

  const clauses = findClauses(text);
  const spans = clauses.flatMap(clause => clause.spans.map(span => ({
    ...span, start: clause.start + span.start, end: clause.start + span.end,
  })));
  const { negated, numberText } = checkNegations(text, clauses);
  const reject = (field: Field) => {
    parsed.issues[field] = field === "glucoseContext" ? contextIssue
      : `Please repeat the intended ${field} without alternatives or negation.`;
  };

  const pressure = spans.filter(span => span.field === "bp");
  if (pressure.length) {
    mention("bp");
    const { end, value } = pressure[0];
    const groups = value?.groups;
    if (negated.has("bp")) reject("bp");
    else if (pressure.length !== 1 || !value || !groups) {
      parsed.issues.bp = "Please repeat both blood pressure numbers, for example BP 120 by 80.";
    } else {
      const systolic = Number(groups.systolic), diastolic = Number(groups.diastolic);
      const tail = numberText.slice(end + value[0].length);
      if (!Number.isInteger(systolic) || !Number.isInteger(diastolic) || systolic < 40 || systolic > 300 || diastolic < 20 || diastolic > 200 || systolic <= diastolic ||
        hasExtraNumber(tail) || /^\s*[,;]?\s*(?:\/|by|over|\d)/.test(tail)) {
        parsed.issues.bp = "Blood pressure needs systolic 40–300 and diastolic 20–200, with systolic higher. Please repeat both whole numbers.";
      } else parsed.bp = { systolic, diastolic };
    }
  }
  const sugars = spans.filter(span => span.field === "glucose");
  if (sugars.length) {
    mention("glucose");
    const { end, value } = sugars[0];
    const tail = value ? numberText.slice(end + value[0].length) : "";
    if (negated.has("glucose")) reject("glucose");
    else if (sugars.length !== 1 || !value?.groups || hasUnsupportedGlucoseUnit(text) ||
      hasExtraNumber(tail) || /^\s*[,;]?\s*(?:\/|\d|point\b)/.test(tail)) {
      parsed.issues.glucose = "Please repeat one blood glucose value in mg/dL, for example sugar 110 mg/dL.";
    } else {
      const amount = Number(value.groups.value);
      if (!Number.isFinite(amount) || amount < 1 || amount > 2000) parsed.issues.glucose = "Please repeat blood glucose from 1 to 2000 mg/dL.";
      else parsed.glucose = { value: amount, unit: "mg/dL" };
    }
  }
  const contexts = spans.filter(span => span.field === "glucoseContext");
  if (contexts.length) {
    mention("glucoseContext");
    const choices = new Set(contexts.map(({ keyword }) => /fasting|ಖಾಲಿ/.test(keyword) ? "fasting" as const : /random|ಯಾದೃಚ್ಛಿಕ|ರ್ಯಾಂಡಮ್|ರ್ಯಾಂಡಂ/.test(keyword) ? "random" as const : "after-food" as const));
    if (choices.size !== 1 || negated.has("glucoseContext")) parsed.issues.glucoseContext = contextIssue;
    else parsed.glucoseContext = [...choices][0];
  }
  const followUps = spans.filter(span => span.field === "followUpDate");
  if (followUps.length) {
    mention("followUpDate");
    const { start, end, value } = followUps[0];
    const nextField = spans.find(span => span.start > start && span.field !== "glucoseContext");
    const tail = value ? text.slice(end + value[0].length, nextField?.start) : "";
    if (negated.has("followUpDate")) reject("followUpDate");
    else if (followUps.length === 1 && value?.groups && !conflictingFollowUp.test(tail)) parsed.followUp = value.groups.value;
    else parsed.issues.followUpDate = "What is the next follow-up date? Say YYYY-MM-DD or a weekday.";
  }
  const dates = spans.filter(span => span.field === "visitDate");
  if (dates.length) {
    mention("visitDate");
    const date = ISO_DATE.exec(dates[0].keyword)![0];
    if (negated.has("visitDate")) reject("visitDate");
    else if (dates.length !== 1 || !validDate(date)) parsed.issues.visitDate = "Please repeat the visit date as YYYY-MM-DD.";
    else parsed.date = date;
  }
  if (parsed.mentioned.length) {
    parsed.intent = correction.test(text) ? "correct_value" : "record_visit";
    parsed.observations = raw.trim();
  } else if (/^(?:note|observation|observations|ಟಿಪ್ಪಣಿ|ಗಮನಿಸಿ)\s*[: ]\s*\S/.test(text)) {
    parsed.intent = "record_visit";
    parsed.observations = raw.trim();
  } else if (parsed.intent === "unknown") {
    const name = clean.replace(/^(?:patient(?: name)?(?: is)?|select|choose|name is)\s+/, "")
      .replace(/(?:\s+ಅವರಿಗೆ)$/, "").trim();
    if (/^[\p{L}\p{M}][\p{L}\p{M}\d '.-]{0,79}$/u.test(name) || /^p\s*\d+$/i.test(name)) {
      parsed.intent = "patient_name"; parsed.patientName = name;
    }
  }
  return parsed;
}

/** Exact internal demo ID only. Never fuzzy-match an ID to another patient. */
export function parsePatientId(raw: string): { id?: string; ambiguous: boolean } {
  const text = normalizeTranscript(raw).replace(/[.!?,]+$/g, "").trim();
  const body = text.replace(/^(?:patient\s*(?:id)?|ರೋಗಿಯ\s*ಐಡಿ|ರೋಗಿ\s*ಐಡಿ)\s*[:：]?\s*/u, "")
    .replace(/^(?:ಪಿ|ಪೀ)\s*/u, "p ");
  const match = /^p\s*(\d(?:\s*\d){2})$/i.exec(body);
  if (match) return { id: "P" + match[1].replace(/\s/g, ""), ambiguous: false };
  return { ambiguous: /^(?:p(?:\s|\d|$)|ಪಿ|ಪೀ)|patient\s*id|ಐಡಿ/u.test(body) || /patient\s*id|ಐಡಿ/u.test(text) };
}
