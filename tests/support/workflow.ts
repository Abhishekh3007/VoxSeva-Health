import { createSession, processTurn } from "../../src/voice/conversation";
import type { Language, VisitRepository } from "../../src/shared/contracts";
import type { VoiceSession } from "../../src/voice/types";
export const now = "2026-11-30T10:00:00+05:30";
export const turn = (s: VoiceSession, words: string, repo: VisitRepository, source: "voice" | "typed" = "voice") => processTurn(s, words, repo, now, source);
export async function capture(repo: VisitRepository, language: Language = "en-IN") {
  let s = createSession(language);
  for (const words of ["Start patient visit", "P102", "Lakshmi"]) s = (await turn(s, words, repo)).session;
  return s;
}
export async function review(repo: VisitRepository, category = "household", language: Language = "en-IN") {
  let s = await capture(repo, language);
  for (const words of [category, "No fever reported", "Handwashing discussed", "skip", "skip", "skip", "skip", "skip", "skip"]) s = (await turn(s, words, repo)).session;
  return s;
}
export async function confirmed(repo: VisitRepository) {
  const s = (await turn(await review(repo), "Confirm details", repo)).session;
  return (await turn(s, "Submit visit", repo)).action!.visit;
}
