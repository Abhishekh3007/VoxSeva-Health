import type { SpeechFailure } from "../shared/contracts";
import type { RecognitionLocale } from "./types";
import { audioCoordinator, type AudioCoordinator } from "./audio";

// Structural definitions keep this adapter independent of vendor typings.
export interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string; confidence?: number }; length: number }>;
}
export interface RecognitionEngine {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionConstructor = new () => RecognitionEngine;
export type RecognitionStatus = "idle" | "starting" | "listening" | "stopping" | "error";
export interface RecognitionProblem {
  code: SpeechFailure;
  message: string;
  consecutiveFailures: number;
  recommendManualCorrection: boolean;
}
export interface RecognitionState {
  status: RecognitionStatus;
  locale: RecognitionLocale;
  error?: RecognitionProblem;
}
export interface SpeechOptions {
  locale: RecognitionLocale;
  onTranscript: (transcript: string) => void;
  onStateChange?: (state: RecognitionState) => void;
  onError?: (error: RecognitionProblem) => void;
}
export interface SpeechEnvironment {
  Recognition?: RecognitionConstructor;
  secureContext?: boolean;
  online?: boolean;
  microphoneAvailable?: boolean;
}

function browserEnvironment(): SpeechEnvironment {
  if (typeof window === "undefined") return {};
  const host = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return { Recognition: host.SpeechRecognition ?? host.webkitSpeechRecognition,
    secureContext: window.isSecureContext, online: navigator.onLine,
    microphoneAvailable: !!navigator.mediaDevices?.getUserMedia };
}

export function detectMicrophoneCapability(environment: SpeechEnvironment = browserEnvironment()): {
  supported: boolean; microphoneAvailable: boolean; secureContext: boolean; online: boolean; message: string;
} {
  const secureContext = environment.secureContext === true;
  const supported = !!environment.Recognition && secureContext;
  return { supported, microphoneAvailable: environment.microphoneAvailable === true,
    secureContext, online: environment.online !== false,
    message: !secureContext ? "Microphone recognition needs HTTPS or localhost. Typed input is available."
      : !environment.Recognition ? "Speech recognition is unavailable in this browser. Use typed input or a supported browser."
      : environment.online === false ? "The selected browser recognition engine may need the internet and may not work offline."
      : "Speech recognition is available. Browser permission and a working microphone are still required." };
}

const messages: Record<SpeechFailure, string> = {
  unsupported: "Speech recognition is unavailable. Use HTTPS or localhost in a supported browser, or use typed input.",
  "permission-denied": "Microphone permission was denied. Allow microphone access in browser site settings, then press Listen again, or type the response.",
  "no-speech": "No speech was detected. Check the microphone and repeat when listening starts.",
  network: "The selected browser recognition engine may need the internet and may not work offline. Check your connection or type the response.",
  unknown: "Speech recognition failed. Check the microphone, retry, or type the response.",
};
export function mapRecognitionError(error: string): SpeechFailure {
  if (["not-allowed", "service-not-allowed", "permission-denied"].includes(error)) return "permission-denied";
  if (error === "no-speech") return "no-speech";
  if (error === "network") return "network";
  if (error === "language-not-supported") return "unsupported";
  return "unknown";
}

export function createSpeechController(environment?: SpeechEnvironment, coordinator: AudioCoordinator = audioCoordinator) {
  let state: RecognitionState = { status: "idle", locale: "en-IN" };
  let engine: RecognitionEngine | undefined;
  let options: SpeechOptions | undefined;
  let failures = 0;
  let ending: Promise<void> | undefined;
  let resolveEnd: (() => void) | undefined;
  let rejectEnd: ((error: Error) => void) | undefined;
  let abortTimer: ReturnType<typeof setTimeout> | undefined;
  let intentionalStop = false;
  let suppressResults = false;
  let receivedFinal = false;
  let failedThisAttempt = false;
  let disposed = false;
  const publish = (status: RecognitionStatus, error?: RecognitionProblem) => {
    state = { status, locale: state.locale, ...(error ? { error } : {}) };
    options?.onStateChange?.({ ...state });
  };
  const report = (code: SpeechFailure) => {
    failedThisAttempt = true;
    failures++;
    const problem = { code, message: messages[code] + (failures >= 2 ? " Two attempts failed. Please use manual correction or typed input." : ""),
      consecutiveFailures: failures, recommendManualCorrection: failures >= 2 };
    publish("error", problem);
    options?.onError?.(problem);
  };
  const finish = () => {
    if (abortTimer) clearTimeout(abortTimer);
    const current = engine;
    engine = undefined;
    if (current) current.onstart = current.onresult = current.onerror = current.onend = null;
    const done = resolveEnd;
    resolveEnd = undefined;
    rejectEnd = undefined;
    ending = undefined;
    if (state.status !== "error") publish("idle");
    done?.();
  };
  const stop = (abort: boolean): Promise<void> => {
    if (!engine) return Promise.resolve();
    intentionalStop = true;
    if (abort) suppressResults = true;
    if (ending) { if (abort) { try { engine.abort(); } catch { /* wait for onend */ } } return ending; }
    const pending = new Promise<void>((resolve, reject) => { resolveEnd = resolve; rejectEnd = reject; });
    ending = pending;
    publish("stopping");
    try { if (abort) engine.abort(); else engine.stop(); }
    catch { report("unknown"); }
    // Do not falsely release the microphone gate if the engine never stops.
    if (engine) abortTimer = setTimeout(() => {
      if (engine) {
        report("unknown");
        rejectEnd?.(new Error("Recognition did not stop. Synthesized speech has been blocked."));
      }
    }, 3000);
    return pending;
  };
  const unregister = coordinator.registerMicrophone(() => stop(true));
  return {
    getState: (): RecognitionState => ({ ...state, error: state.error && { ...state.error } }),
    startListening(next: SpeechOptions): boolean {
      if (disposed || coordinator.speaking || engine) return false;
      options = next;
      state = { status: "idle", locale: next.locale };
      if (!["kn-IN", "hi-IN", "en-IN"].includes(next.locale)) { report("unsupported"); return false; }
      const env = environment ?? browserEnvironment();
      if (!detectMicrophoneCapability(env).supported || !env.Recognition) { report("unsupported"); return false; }
      if (env.online === false) { report("network"); return false; }
      intentionalStop = suppressResults = receivedFinal = failedThisAttempt = false;
      let recognition: RecognitionEngine;
      try { recognition = new env.Recognition(); }
      catch { report("unknown"); return false; }
      engine = recognition;
      recognition.lang = next.locale; // Explicit locale; no automatic mixed-language claim.
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        if (coordinator.speaking || suppressResults) { void stop(true).catch(() => {}); return; }
        if (!intentionalStop) publish("listening");
      };
      const delivered = new Set<number>();
      recognition.onresult = event => {
        if (suppressResults || coordinator.speaking || failedThisAttempt) return;
        const final: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (!result.isFinal || delivered.has(i)) continue;
          delivered.add(i);
          if (result[0]?.transcript.trim()) final.push(result[0].transcript.trim());
        }
        if (final.length) {
          receivedFinal = true;
          failures = 0;
          // Ignore confidence: implementations often report zero or unreliable scores.
          next.onTranscript(final.join(" "));
        }
      };
      recognition.onerror = event => {
        if (intentionalStop && event.error === "aborted") return;
        if (!failedThisAttempt) report(mapRecognitionError(event.error));
      };
      recognition.onend = () => {
        if (!receivedFinal && !intentionalStop && !failedThisAttempt) report("no-speech");
        finish();
      };
      publish("starting");
      try { recognition.start(); return true; }
      catch (error) {
        report(error instanceof Error && error.name === "NotAllowedError" ? "permission-denied" : "unknown");
        finish();
        return false;
      }
    },
    /** Graceful stop delivers final captured speech. Audio coordination uses abort. */
    stopListening: () => stop(false),
    abortListening: () => stop(true),
    async dispose() {
      disposed = true;
      try { await stop(true); } finally { unregister(); }
    },
  };
}

export type SpeechController = ReturnType<typeof createSpeechController>;
let defaultController: SpeechController | undefined;
const controller = () => defaultController ??= createSpeechController();
export const startListening = (options: SpeechOptions): boolean => controller().startListening(options);
export const stopListening = (): Promise<void> => controller().stopListening();
export const getRecognitionState = (): RecognitionState => controller().getState();
