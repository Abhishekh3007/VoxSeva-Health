import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import type { RecognitionEngine } from "../../src/voice/speech";
import { translate } from "../../src/shared/localization";
import type { Language } from "../../src/shared/contracts";
export class Recognition implements RecognitionEngine {
  static current: Recognition;
  lang = ""; continuous = false; interimResults = false; maxAlternatives = 1;
  onstart: RecognitionEngine["onstart"] = null; onend: RecognitionEngine["onend"] = null;
  onresult: RecognitionEngine["onresult"] = null; onerror: RecognitionEngine["onerror"] = null;
  start() { Recognition.current = this; this.onstart?.(); }
  stop() { this.onend?.(); } abort() { this.onend?.(); }
  deliver(transcript: string) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript }, length: 1 }] }); this.onend?.();
  }
}
export function installSpeech() { vi.stubGlobal("SpeechRecognition", Recognition); vi.stubGlobal("isSecureContext", true); }
export async function begin(language: Language = "kn-IN") {
  const start = await screen.findByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ });
  await waitFor(() => expect(start.hasAttribute("disabled")).toBe(false));
  if (language === "en-IN") fireEvent.change(screen.getByRole("combobox"), { target: { value: language } });
  fireEvent.click(screen.getByRole("button", { name: new RegExp("^" + translate(language,"Begin visit")) }));
  await screen.findByLabelText(translate(language,"Manual correction or response"));
}
export async function say(text: string, language: Language = "kn-IN") {
  const names = [translate(language,"Start listening"),translate(language,"Speak correction or confirmation")];
  const microphone = await screen.findByRole("button", { name: name => names.includes(name) });
  await waitFor(() => expect(microphone.hasAttribute("disabled")).toBe(false));
  fireEvent.click(microphone); expect(Recognition.current.lang).toBe(language);
  await act(async () => Recognition.current.deliver(text));
}
export async function type(text: string, language: Language = "kn-IN") {
  const input = screen.getByLabelText(translate(language,"Manual correction or response"));
  await waitFor(() => expect(input.hasAttribute("disabled")).toBe(false));
  fireEvent.change(input, { target: { value:text } });
  await act(async () => fireEvent.submit(input.closest("form")!));
}
export async function reviewUI(language: Language = "kn-IN", category = "household") {
  await begin(language);
  for (const text of ["P102","Lakshmi",category,"No fever reported","Handwashing discussed","skip","skip","skip","skip","skip","skip"]) await say(text,language);
  await screen.findByRole("heading", { name: translate(language,"Review before saving") });
}
// Import here explicitly: this helper also runs in isolated Vitest contexts.
import { expect } from "vitest";
