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

const NUMBER = "[+-]?\\d+(?:\\.\\d+)?";
const correction = /\b(change|correct|replace|update|set)\b|ಬದಲಿಸಿ|ತಿದ್ದಿ|ಮಾಡು/;
const contextPattern = /\b(fasting|random|after (?:food|meal|meals)|post[ -]?(?:meal|prandial))\b|ಖಾಲಿ ಹೊಟ್ಟೆ|ಊಟದ ನಂತರ|ಯಾದೃಚ್ಛಿಕ|ರ್ಯಾಂಡಮ್|ರ್ಯಾಂಡಂ/g;

function hasExtraNumber(text: string, end: number): boolean {
  const tail = text.slice(end);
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

  const pressure = [...text.matchAll(/\bbp\b/g)];
  if (pressure.length) {
    mention("bp");
    const match = new RegExp(`\\bbp\\s*(?:(?:is|was|to|of|at)\\s*)?(${NUMBER})\\s*(?:/|by|over|ಮೇಲೆ|ಬೈ)\\s*(${NUMBER})(?!\\d|\\.\\d)`).exec(text);
    if (pressure.length !== 1 || !match || /\b(?:or|maybe|about|approximately)\b|ಅಥವಾ/.test(text)) {
      parsed.issues.bp = "Please repeat both blood pressure numbers, for example BP 120 by 80.";
    } else {
      const systolic = Number(match[1]), diastolic = Number(match[2]);
      if (!Number.isInteger(systolic) || !Number.isInteger(diastolic) || systolic < 40 || systolic > 300 || diastolic < 20 || diastolic > 200 || systolic <= diastolic ||
        hasExtraNumber(text, match.index + match[0].length) ||
        /^\s*[,;]?\s*(?:\/|by|over|\d)/.test(text.slice(match.index + match[0].length))) {
        parsed.issues.bp = "Blood pressure needs systolic 40–300 and diastolic 20–200, with systolic higher. Please repeat both whole numbers.";
      } else parsed.bp = { systolic, diastolic };
    }
  }
  const sugars = [...text.matchAll(/\bglucose\b/g)];
  if (sugars.length) {
    mention("glucose");
    const match = new RegExp(`\\bglucose\\s*(?:(?:is|was|to|of|at)\\s*)?(${NUMBER})(?!\\d|\\.\\d)`).exec(text);
    if (sugars.length !== 1 || !match || /\b(?:or|maybe|about|approximately)\b|ಅಥವಾ/.test(text) ||
      /mmol|\bg\/l\b/.test(text) || (match && (hasExtraNumber(text, match.index + match[0].length) ||
        /^\s*[,;]?\s*(?:\/|\d|point\b)/.test(text.slice(match.index + match[0].length))))) {
      parsed.issues.glucose = "Please repeat one blood glucose value in mg/dL, for example sugar 110 mg/dL.";
    } else if (!Number.isFinite(Number(match[1])) || Number(match[1]) < 1 || Number(match[1]) > 2000) parsed.issues.glucose = "Please repeat blood glucose from 1 to 2000 mg/dL.";
    else parsed.glucose = { value: Number(match[1]), unit: "mg/dL" };
  }
  const contexts = [...text.matchAll(contextPattern)].map(m => m[0]);
  if (contexts.length) {
    mention("glucoseContext");
    const choices = new Set(contexts.map(c => /fasting|ಖಾಲಿ/.test(c) ? "fasting" as const : /random|ಯಾದೃಚ್ಛಿಕ|ರ್ಯಾಂಡಮ್|ರ್ಯಾಂಡಂ/.test(c) ? "random" as const : "after-food" as const));
    if (choices.size !== 1 || /\b(?:not|no)\b|ಅಲ್ಲ/.test(text)) parsed.issues.glucoseContext = "Was the sugar reading fasting, random, or after food?";
    else parsed.glucoseContext = [...choices][0];
  }
  const follow = /\bfollowup\b/.exec(text);
  if (follow) {
    mention("followUpDate");
    const remainder = text.slice(follow.index + follow[0].length).replace(/^\s*(?:is|on|date|to|for|at)\s+/, "").trim();
    const expression = new RegExp(`^(?:(?:next|this)\\s+)?(?:${weekdayPattern})(?=\\s|[,.;!?]|$)|^today\\b|^tomorrow\\b|^(?:ಇವತ್ತು|ಇಂದು|ನಾಳೆ)(?=\\s|[,.;!?]|$)|^\\d{4}-\\d{2}-\\d{2}(?!\\d)`).exec(remainder);
    const conflicting = new RegExp(`(?:${weekdayPattern})(?=\\s|[,.;!?]|$)|\\d{4}-\\d{2}-\\d{2}|followup|ಅಥವಾ|\\b(?:or|maybe)\\b|\\d`);
    if (expression && !conflicting.test(remainder.slice(expression[0].length))) parsed.followUp = expression[0];
    else parsed.issues.followUpDate = "What is the next follow-up date? Say YYYY-MM-DD or a weekday.";
  }
  const visitPart = follow ? text.slice(0, follow.index) : text;
  const dates = [...visitPart.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)];
  if (dates.length) {
    mention("visitDate");
    if (dates.length !== 1 || !validDate(dates[0][0])) parsed.issues.visitDate = "Please repeat the visit date as YYYY-MM-DD.";
    else parsed.date = dates[0][0];
  }
  if (parsed.mentioned.length) {
    if (/\b(?:not|don't|do not|no)\b|ಅಲ್ಲ/.test(text)) {
      for (const field of parsed.mentioned) parsed.issues[field] = `Please repeat the intended ${field} without alternatives or negation.`;
      delete parsed.bp; delete parsed.glucose; delete parsed.glucoseContext; delete parsed.date; delete parsed.followUp;
    }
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
