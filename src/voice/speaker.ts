import type { RecognitionLocale } from "./types";
import { audioCoordinator, type AudioCoordinator } from "./audio";

export interface SpeakerEnvironment {
  synthesis: Pick<SpeechSynthesis, "getVoices" | "speak" | "cancel" | "addEventListener" | "removeEventListener">;
  createUtterance(text: string): SpeechSynthesisUtterance;
}
export interface SpeakOptions {
  locale?: RecognitionLocale;
  /** Defaults to text-only when no matching regional voice exists. */
  fallback?: "text-only" | "english";
  /** Required for English fallback: never read Kannada text with an English voice. */
  englishFallbackText?: string;
  rate?: number;
  onStateChange?: (state: "preparing" | "speaking" | "idle") => void;
}
export interface SpeakResult {
  status: "spoken" | "text-only" | "cancelled" | "error";
  text: string;
  locale: string;
  fallback: boolean;
  message?: string;
}
function browserEnvironment(): SpeakerEnvironment | undefined {
  if (typeof window === "undefined" || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return undefined;
  return { synthesis: window.speechSynthesis, createUtterance: text => new window.SpeechSynthesisUtterance(text) };
}

export function selectVoice(voices: readonly SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice | undefined {
  const lower = locale.toLowerCase();
  return voices.find(v => v.lang.toLowerCase().replace("_", "-") === lower) ??
    voices.find(v => v.lang.toLowerCase().split(/[-_]/)[0] === lower.split("-")[0]);
}

/** Availability only; this does not prove audible playback on a physical device. */
export function getVoiceCapability(locale: string): boolean {
  const environment = browserEnvironment();
  return !!environment && !!selectVoice(environment.synthesis.getVoices(), locale);
}

async function availableVoices(environment: SpeakerEnvironment): Promise<SpeechSynthesisVoice[]> {
  const voices = environment.synthesis.getVoices();
  if (voices.length) return voices;
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      environment.synthesis.removeEventListener("voiceschanged", done);
      resolve(environment.synthesis.getVoices());
    };
    const timer = setTimeout(done, 500);
    environment.synthesis.addEventListener("voiceschanged", done);
  });
}

export function createSpeaker(environment?: SpeakerEnvironment, coordinator: AudioCoordinator = audioCoordinator) {
  let generation = 0;
  let speaking = false;
  let release: (() => void) | undefined;
  let settle: ((result: SpeakResult) => void) | undefined;
  let cancelResult: SpeakResult | undefined;
  let activeEnvironment: SpeakerEnvironment | undefined;
  let notify: SpeakOptions["onStateChange"];
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const finish = (result: SpeakResult) => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = undefined;
    release?.(); release = undefined;
    speaking = false;
    const resolve = settle; settle = undefined;
    notify?.("idle");
    resolve?.(result);
  };
  const stopSpeaking = () => {
    generation++;
    activeEnvironment?.synthesis.cancel();
    if (cancelResult) finish(cancelResult);
  };
  return {
    get isSpeaking() { return speaking; },
    stopSpeaking,
    async speak(text: string, options: SpeakOptions = {}): Promise<SpeakResult> {
      stopSpeaking();
      const token = generation;
      const locale = options.locale ?? "en-IN";
      const message = (english: string, kannada: string) => locale === "kn-IN" ? kannada : english;
      const base = { text, locale, fallback: false };
      const env = environment ?? browserEnvironment();
      if (!env || !text.trim()) return { ...base, status: "text-only", message: message("Speech synthesis is unavailable or the response is empty. Display the text response.", "ಧ್ವನಿ ಓದುವ ಸೌಲಭ್ಯ ಲಭ್ಯವಿಲ್ಲ ಅಥವಾ ಉತ್ತರ ಖಾಲಿಯಾಗಿದೆ. ಪರದೆಯ ಉತ್ತರವನ್ನು ಓದಿ.") };
      activeEnvironment = env;
      notify = options.onStateChange;
      cancelResult = { ...base, status: "cancelled" };
      speaking = true;
      notify?.("preparing");
      return new Promise<SpeakResult>(resolve => {
        settle = resolve;
        void (async () => {
          let localRelease: (() => void) | undefined;
          try {
            localRelease = await coordinator.acquireSpeech();
            if (token !== generation) { localRelease(); return; }
            release = localRelease;
            const voices = await availableVoices(env);
            if (token !== generation) return;
            let voice = selectVoice(voices, locale);
            let spokenText = text;
            let fallback = false;
            if (!voice && options.fallback === "english" && options.englishFallbackText?.trim()) {
              voice = selectVoice(voices, "en-IN");
              if (voice) { fallback = true; spokenText = options.englishFallbackText; }
            }
            if (!voice) {
              finish({ ...base, status: "text-only", message: message(`No ${locale} voice is available. Install a matching voice or read the text response.`, "ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ಹೊಂದುವ ಕನ್ನಡ ಧ್ವನಿಯನ್ನು ಸ್ಥಾಪಿಸಿ ಅಥವಾ ಹೊಂದುವ ಸಾಧನ ಬಳಸಿ. ಈಗ ಉತ್ತರವನ್ನು ಪರದೆಯಲ್ಲಿ ಓದಿ.") });
              return;
            }
            const utterance = env.createUtterance(spokenText);
            utterance.voice = voice;
            utterance.lang = voice.lang;
            utterance.rate = Math.max(0.5, Math.min(1.5, options.rate ?? 1));
            const result = { text: spokenText, locale: voice.lang, fallback };
            utterance.onstart = () => { if (token === generation) notify?.("speaking"); };
            utterance.onend = () => { if (token === generation) finish({ ...result, status: "spoken" }); };
            utterance.onerror = event => {
              if (token === generation) finish({ ...result, status: "error", message: message(`Speech synthesis failed (${event.error}). Display the text response.`, "ಉತ್ತರವನ್ನು ಧ್ವನಿಯಲ್ಲಿ ಓದಲು ಆಗಲಿಲ್ಲ. ಪರದೆಯ ಉತ್ತರವನ್ನು ಓದಿ ಮತ್ತು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.") });
            };
            // Broken browser synthesis implementations occasionally omit end events.
            watchdog = setTimeout(() => {
              if (token === generation) {
                env.synthesis.cancel();
                finish({ ...result, status: "error", message: message("Speech synthesis timed out. Display the text response.", "ಧ್ವನಿ ಓದುವ ಸಮಯ ಮೀರಿದೆ. ಪರದೆಯ ಉತ್ತರವನ್ನು ಓದಿ ಮತ್ತು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.") });
              }
            }, Math.max(15_000, spokenText.length * 160));
            env.synthesis.speak(utterance);
          } catch {
            if (token === generation) finish({ ...base, status: "error", message: message("Audio could not be started safely. Display the text response and use typed input.", "ಮೈಕ್ರೊಫೋನ್ ನಿಲ್ಲದ ಕಾರಣ ಧ್ವನಿ ಪ್ರಾರಂಭಿಸಲು ಆಗಲಿಲ್ಲ. ಪರದೆಯ ಉತ್ತರವನ್ನು ಓದಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.") });
            else localRelease?.();
          }
        })();
      });
    },
  };
}

export type Speaker = ReturnType<typeof createSpeaker>;
let defaultSpeaker: Speaker | undefined;
const speaker = () => defaultSpeaker ??= createSpeaker();
export const speak = (text: string, options?: SpeakOptions): Promise<SpeakResult> => speaker().speak(text, options);
export const stopSpeaking = (): void => speaker().stopSpeaking();
export const isSpeaking = (): boolean => speaker().isSpeaking;
