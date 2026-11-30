import { useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { ConfirmedVisit, Patient, Visit, VisitRepository } from "./shared/contracts";
import AuthScreen from "./components/AuthScreen";
import { supabaseClient as defaultSupabaseClient } from "./lib/supabase/client";
import { createSession, processRecognitionFailure, processTurn } from "./voice/conversation";
import type { VoiceSession } from "./voice/types";
import { createSpeechController, detectMicrophoneCapability, type SpeechController } from "./voice/speech";
import { getVoiceCapability, speak, stopSpeaking } from "./voice/speaker";
import "./styles/app.css";
import { translate } from "./shared/localization";
import { VerificationRequiredError } from "./shared/submissionError";
import type { Language } from "./shared/contracts";

type Screen = "welcome" | "patient" | "capture" | "review" | "success";
const MODE_PREFERENCE = "voxseva.persistenceMode";

interface AppProps {
  repository: VisitRepository;
  localRepository?: VisitRepository;
  notice: string;
  supabaseClient?: typeof defaultSupabaseClient;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function asDate(value?: string, language: Language = "en-IN"): string {
  if (!value) return translate(language, "Not recorded");
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(language, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function initials(name: string): string {
  return name.trim().slice(0, 1).toLocaleUpperCase();
}

function stageScreen(session: VoiceSession): Screen {
  if (session.status === "saved") return "success";
  if (session.voice.stage === "PATIENT_SELECTION" || session.voice.stage === "PATIENT_CONFIRMATION") return "patient";
  if (session.voice.stage === "VISIT_CAPTURE" || session.voice.stage === "CLARIFICATION") return "capture";
  if (session.voice.stage === "REVIEW" || session.voice.stage === "SAVE_REQUESTED") return "review";
  return "welcome";
}

export default function App({ repository: initialRepository, localRepository, notice, supabaseClient = defaultSupabaseClient }: AppProps) {
  const [repository, setRepository] = useState(() => {
    try {
      if (localRepository && window.localStorage.getItem(MODE_PREFERENCE) === "demo") return localRepository;
    } catch { /* Storage preference is optional; IndexedDB remains authoritative. */ }
    return initialRepository;
  });
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(initialRepository.mode !== "supabase");
  const [authError, setAuthError] = useState("");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [screen, setScreen] = useState<Screen>("welcome");
  const [language, setLanguage] = useState<"en-IN" | "kn-IN">("kn-IN");
  const t = (text: string) => translate(language, text);
  const [session, setSession] = useState<VoiceSession>(() => createSession("kn-IN"));
  const [reply, setReply] = useState("ಪರಿಶೀಲಿಸಿ ದೃಢಪಡಿಸಿದ ಬಳಿಕವೇ ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿಯುತ್ತವೆ.");
  const [transcript, setTranscript] = useState("");
  const [typedTurn, setTypedTurn] = useState("");
  const [accessReady, setAccessReady] = useState(false);
  const [savedVisit, setSavedVisit] = useState<Visit | null>(null);
  const [pendingVisit, setPendingVisit] = useState<ConfirmedVisit | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [speechState, setSpeechState] = useState("idle");
  const [speechNotice, setSpeechNotice] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  useEffect(() => {
    const update = () => setVoiceAvailable(getVoiceCapability(language));
    update();
    window.speechSynthesis?.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis?.removeEventListener("voiceschanged", update);
  }, [language]);
  const sessionRef = useRef(session);
  const saveInFlight = useRef(false);
  const turnInFlight = useRef(false);
  const accessRef = useRef({ repository, userId: authSession?.user.id });
  const speechController = useRef<SpeechController | null>(null);
  const capability = useMemo(() => detectMicrophoneCapability(), []);

  sessionRef.current = session;
  accessRef.current = { repository, userId: authSession?.user.id };

  useEffect(() => {
    const controller = createSpeechController();
    speechController.current = controller;
    return () => {
      speechController.current = null;
      void controller.dispose();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setAccessReady(false);
    if (repository.mode !== "supabase") {
      setAuthSession(null);
      setAuthError("");
      setAuthReady(true);
      return () => { active = false; };
    }

    setAuthReady(false);
    if (!supabaseClient) {
      setAuthSession(null);
      setAuthError(notice);
      setAuthReady(true);
      return () => { active = false; };
    }
    const client = supabaseClient;

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (session?.user.is_anonymous) {
        setAuthSession(null);
        window.setTimeout(() => { void client.auth.signOut(); }, 0);
      } else {
        setAuthSession(session);
        setAuthError("");
      }
    });

    void client.auth.getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return;
        if (sessionError) {
          setAuthError(`Could not check your sign-in: ${sessionError.message}`);
          setAuthSession(null);
          return;
        }
        if (data.session?.user.is_anonymous) {
          setAuthSession(null);
          void client.auth.signOut();
          return;
        }
        setAuthSession(data.session);
        setAuthError("");
      })
      .catch((sessionError: unknown) => {
        if (active) setAuthError(messageOf(sessionError));
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [repository.mode, notice, supabaseClient]);

  const authenticatedUserId = authSession?.user.id;

  useEffect(() => {
    if (repository.mode !== "supabase") return;
    stopSpeaking();
    void speechController.current?.abortListening().catch(() => {});
    const newSession = createSession(language);
    sessionRef.current = newSession;
    setSession(newSession);
    setScreen("welcome");
    setSavedVisit(null);
    setPendingVisit(null);
    setTranscript("");
  }, [repository.mode, authenticatedUserId]);

  useEffect(() => {
    let active = true;
    if (repository.mode === "supabase" && (!authReady || !authenticatedUserId)) {
      setAccessReady(false);
      if (authReady) {
        setPatients([]);
        setVisits([]);
        setLoading(false);
      }
      return () => { active = false; };
    }
    if (repository.mode === "supabase") {
      setPatients([]);
      setVisits([]);
    }
    setLoading(true);
    setAccessReady(false);
    repository.checkAccess().then(() => repository.listVisits())
      .then((visitRows) => {
        if (!active) return;
        setAccessReady(true);
        setVisits(visitRows);
        setError("");
      })
      .catch((loadError: unknown) => {
        if (active) setError(messageOf(loadError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [repository, authReady, authenticatedUserId, loadAttempt]);

  const sayReply = (text: string) => {
    void speak(text, {
      locale: sessionRef.current.language,
      onStateChange: (state) => setSpeaking(state === "speaking" || state === "preparing"),
    }).then((result) => {
      if (result.message) setSpeechNotice(result.message);
    });
  };

  const stopAudio = () => {
    stopSpeaking();
    void speechController.current?.abortListening().catch(() => {});
  };

  const goHome = () => {
    if (saveInFlight.current || turnInFlight.current || pendingVisit) return;
    stopAudio();
    setScreen("welcome");
  };

  const saveConfirmedVisit = async (visit: ConfirmedVisit) => {
    if (saveInFlight.current) return;
    saveInFlight.current = true;
    const access = accessRef.current;
    const isCurrentAccess = () => access.repository === accessRef.current.repository && access.userId === accessRef.current.userId;
    setPendingVisit(visit);
    setBusy(true);
    setError("");
    try {
      const saved = await access.repository.saveVisit(visit);
      if (!isCurrentAccess()) return;
      setPendingVisit(null);
      setSavedVisit(saved);
      const savedSession = { ...sessionRef.current, status: "saved" as const };
      sessionRef.current = savedSession;
      setSession(savedSession);
      setScreen("success");
      setReply(t("Visit Saved Successfully"));
      sayReply(t("Visit Saved Successfully"));
      void access.repository.listVisits().then((rows) => {
        if (isCurrentAccess()) setVisits(rows);
      }).catch((refreshError: unknown) => {
        if (isCurrentAccess()) setError(`Visit saved successfully, but recent history could not be refreshed: ${messageOf(refreshError)}`);
      });
    } catch (saveError) {
      if (!isCurrentAccess()) return;
      setError(messageOf(saveError));
      if (saveError instanceof VerificationRequiredError) {
        const retrySession: VoiceSession = structuredClone(sessionRef.current);
        retrySession.patientConfirmed = false;
        delete retrySession.draft.verificationId;
        retrySession.voice.stage = "PATIENT_SELECTION";
        retrySession.voice.reviewConfirmed = false;
        delete retrySession.voice.confirmedAt;
        delete retrySession.voice.confirmedSnapshot;
        delete retrySession.voice.patient;
        sessionRef.current = retrySession;
        setSession(retrySession); setPatients([]); setPendingVisit(null); setScreen("patient");
        const message = language === "kn-IN" ? "ಪರಿಶೀಲನೆಯ ಅವಧಿ ಮುಗಿದಿದೆ. ವಿವರಗಳು ಉಳಿದಿವೆ. ಅದೇ ರೋಗಿಯ ಐಡಿ ಮತ್ತು ಹೆಸರು ಮತ್ತೆ ಹೇಳಿ, ನಂತರ ಧ್ವನಿಯಲ್ಲಿ ದೃಢಪಡಿಸಿ." : "Verification expired. Your draft is retained. Repeat the same patient ID and name, then confirm aloud again.";
        setReply(message); sayReply(message);
        return;
      }
      const retrySession: VoiceSession = {
        ...sessionRef.current, status: "confirming",
        voice: { ...sessionRef.current.voice, stage: "REVIEW" },
      };
      sessionRef.current = retrySession;
      setSession(retrySession);
      setScreen("review");
      const failureReply = language === "kn-IN" ? "ಉಳಿದಿದೆಯೇ ಎಂಬುದು ದೃಢವಾಗಿಲ್ಲ. ಇದೇ ಸಲ್ಲಿಕೆಯನ್ನು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. ಉಳಿದ ನಂತರ ತಿದ್ದುಪಡಿ ದಾಖಲೆ ಸೇರಿಸಬಹುದು." : "Save outcome is uncertain. Retry the same submission. Once saved, add a linked correction if needed.";
      setReply(failureReply);
      sayReply(failureReply);
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  };

  const applyTurn = async (value: string, fromVoice = false, announce = true) => {
    if (saveInFlight.current || turnInFlight.current || pendingVisit) return;
    turnInFlight.current = true;
    setBusy(true);
    const access = accessRef.current;
    try {
      const result = await processTurn(sessionRef.current, value, repository, new Date().toISOString(), fromVoice ? "voice" : "typed");
      if (access.repository !== accessRef.current.repository || access.userId !== accessRef.current.userId) return;
      sessionRef.current = result.session;
      setSession(result.session);
      setReply(result.reply);
      setError("");
      if (result.session.voice.patient) setPatients([result.session.voice.patient]);
      setScreen(stageScreen(result.session));
      if (fromVoice) setTranscript(value);
      if (result.action?.type === "SAVE_VISIT") {
        await saveConfirmedVisit(result.action.visit);
      } else if (announce) {
        sayReply(result.reply);
      }
    } catch (failure) {
      if (access.repository === accessRef.current.repository && access.userId === accessRef.current.userId) setError(messageOf(failure));
    } finally { turnInFlight.current = false; setBusy(false); }
  };

  const beginVisit = (correctionOf?: string) => {
    if (saveInFlight.current || turnInFlight.current || pendingVisit || !accessReady) return;
    stopAudio();
    const newSession = createSession(language);
    if (correctionOf) newSession.draft.correctionOf = correctionOf;
    sessionRef.current = newSession;
    setSession(newSession);
    setTranscript("");
    setSavedVisit(null);
    setPendingVisit(null);
    applyTurn("Start patient visit", false, true);
  };

  const listen = () => {
    if (saveInFlight.current || turnInFlight.current || pendingVisit) return;
    const controller = speechController.current;
    if (!controller) {
      setSpeechNotice(language === "kn-IN" ? "ಮೈಕ್ರೊಫೋನ್ ಇನ್ನೂ ಸಿದ್ಧವಾಗಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ." : "The microphone is not ready yet. Please try again.");
      return;
    }
    if (speechState === "listening" || speechState === "starting") {
      void controller.stopListening().catch((stopError: unknown) => setError(messageOf(stopError)));
      return;
    }
    setSpeechNotice("");
    stopSpeaking();
    const started = controller.startListening({
      locale: sessionRef.current.language,
      onTranscript: (spoken) => { void applyTurn(spoken, true); },
      onStateChange: (next) => setSpeechState(next.status),
      onError: (problem) => {
        const result = processRecognitionFailure(sessionRef.current, problem.code);
        sessionRef.current = result.session;
        setSession(result.session);
        setReply(result.reply);
        setSpeechNotice(result.reply);
      },
    });
    if (!started && controller.getState().error) {
      setSpeechNotice(processRecognitionFailure(sessionRef.current, controller.getState().error!.code).reply);
    }
  };

  const submitTypedTurn = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = typedTurn.trim();
    if (!value) return;
    setTypedTurn("");
    applyTurn(value);
  };

  const chooseRepository = (nextRepository: VisitRepository) => {
    if (saveInFlight.current || turnInFlight.current || pendingVisit) return;
    stopAudio();
    try {
      if (nextRepository.mode === "demo") window.localStorage.setItem(MODE_PREFERENCE, "demo");
      else window.localStorage.removeItem(MODE_PREFERENCE);
    } catch { /* A disabled localStorage must not prevent choosing a repository. */ }
    setRepository(nextRepository);
    setPatients([]);
    setVisits([]);
    setTranscript("");
    setTypedTurn("");
    setLoading(true);
    setScreen("welcome");
    const newSession = createSession(language);
    setSession(newSession);
    sessionRef.current = newSession;
    setSavedVisit(null);
    setPendingVisit(null);
    setError("");
    setReply(language === "kn-IN" ? nextRepository.mode === "demo" ? "ಸ್ಥಳೀಯ ಡೆಮೊ ಸಿದ್ಧವಾಗಿದೆ. ಭೇಟಿಗಳು ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಉಳಿಯುತ್ತವೆ." : "ಸುಪಾಬೇಸ್ ಸಂಪರ್ಕಿತ ಮೋಡ್ ಸಿದ್ಧವಾಗಿದೆ." : nextRepository.mode === "demo" ? "Local Demo Mode is active. Visits are stored in this browser." : "Supabase Connected Mode is active.");
  };
  const changeRepository = () => { if (localRepository) chooseRepository(localRepository); };

  const signOut = async () => {
    if (!supabaseClient || turnInFlight.current || saveInFlight.current || pendingVisit) return;
    stopAudio();
    setBusy(true);
    setError("");
    try {
      const { error: signOutError } = await supabaseClient.auth.signOut();
      if (signOutError) throw signOutError;
      setScreen("welcome");
      setSavedVisit(null);
      setSession(createSession(language));
    } catch (signOutError) {
      setError(`Could not sign out: ${messageOf(signOutError)}`);
    } finally {
      setBusy(false);
    }
  };

  const openSavedVisit = async (id: string) => {
    if (saveInFlight.current || turnInFlight.current || pendingVisit) return;
    stopAudio();
    const access = accessRef.current;
    setBusy(true);
    setError("");
    try {
      const visit = await repository.getVisit(id);
      if (access.repository !== accessRef.current.repository || access.userId !== accessRef.current.userId) return;
      if (!visit) throw new Error("That saved visit could not be found.");
      setSavedVisit(visit);
      setReply(t("Visit Saved Successfully"));
      setScreen("success");
    } catch (loadError) {
      setError(messageOf(loadError));
    } finally {
      setBusy(false);
    }
  };

  const selectedPatient = patients.find((patient) => patient.id === session.draft.patientId);
  const isListening = speechState === "listening" || speechState === "starting";
  const isLocalMode = repository.mode === "demo";
  const storageLabel = isLocalMode ? t("Local Demo Mode") : t("Supabase Connected Mode");
  const modeNotice = isLocalMode ? (language === "kn-IN" ? "ಕಲ್ಪಿತ ಸ್ಥಳೀಯ ಡೆಮೊ · ಕೀ ಬೇಡ · ಭೇಟಿಗಳು ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಮಾತ್ರ ಉಳಿಯುತ್ತವೆ." : "Fictional Local Demo Mode · No keys · Visits stay in this browser.") : notice;
  const isReviewConfirmed = session.voice.reviewConfirmed;

  if (repository.mode === "supabase" && !authReady) {
    return <main className="auth-page"><p className="loading-line" role="status">{t("Checking your secure sign-in…")}</p></main>;
  }
  if (repository.mode === "supabase" && !authSession) {
    return <AuthScreen client={supabaseClient} configurationError={authError || undefined} onUseLocalDemo={localRepository ? changeRepository : undefined} />;
  }

  return (
    <main className="app-shell" lang={language}>
      <header className="topbar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); goHome(); }} aria-label="VoxSeva Health home">
          <span className="brand-mark" aria-hidden="true">v</span>
          <span><strong>VoxSeva</strong><small>{t("community health")}</small></span>
        </a>
        <div className="topbar-actions">
          <span className={`storage-badge ${isLocalMode ? "storage-local" : "storage-connected"}`}>
            <span className="status-dot" aria-hidden="true" />{storageLabel}
          </span>
          {isLocalMode && initialRepository.mode === "supabase" && <button type="button" className="signout-button" disabled={busy} onClick={() => chooseRepository(initialRepository)}>{t("Use Supabase Connected Mode")}</button>}
          {authSession && (
            <>
              <span className="account-email">{authSession.user.email ?? "Asha worker"}</span>
              <button type="button" className="signout-button" onClick={() => void signOut()} disabled={busy}>{t("Sign out")}</button>
            </>
          )}
        </div>
      </header>

      <div className="content-wrap">
        <div className="chat-page-heading">
          <div><span className="eyebrow">SCALER × WISPR HEALTH PROTOTYPE</span><h1>{t("Your voice visit workspace")}</h1></div>
          <label className="chat-language">
            <span>{t("Language")}</span>
            <select value={language} disabled={busy || Boolean(pendingVisit) || (screen !== "welcome" && screen !== "success")} onChange={(event) => {
              const next = event.target.value as "en-IN" | "kn-IN";
              setLanguage(next);
              if (screen === "welcome" || screen === "success") {
                const nextSession = createSession(next);
                sessionRef.current = nextSession;
                setSession(nextSession);
              }
            }}>
              <option value="en-IN">English</option>
              <option value="kn-IN">ಕನ್ನಡ · Kannada</option>
            </select>
          </label>
        </div>
        <p className="privacy-note"><span aria-hidden="true">⌑</span> {t("Fictional data only · Voice recordings are never stored")}</p>

        {error && (
          <div className="alert alert-error" role="alert">
            <div><button type="button" className="button button-outline" disabled={busy} onClick={() => setLoadAttempt(attempt => attempt + 1)}>{language === "kn-IN" ? "ಪ್ರವೇಶ ಮತ್ತು ಇತಿಹಾಸವನ್ನು ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ" : "Retry access and history"}</button><strong>{t("We couldn’t complete that request.")}</strong><p>{language === "kn-IN" ? "ದಾಖಲೆ ಉಳಿದಿದೆ ಎಂದು ದೃಢಪಡಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ ಅಥವಾ ಮಾಹಿತಿ ತರಲು ಆಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಮತ್ತು ಖಾತೆಯ ಪ್ರವೇಶ ಪರಿಶೀಲಿಸಿ, ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. ವಿವರಗಳನ್ನು ತಿದ್ದಿದರೆ ಮತ್ತೆ ದೃಢಪಡಿಸಿ." : error}</p>{language === "kn-IN" && <details><summary>ದೋಷದ ತಾಂತ್ರಿಕ ವಿವರಗಳು</summary><p>{error}</p></details>}</div>
            {repository.mode === "supabase" && localRepository && (
              <button className="button button-outline alert-action" onClick={changeRepository}>{t("Choose Local Demo Mode")}</button>
            )}
          </div>
        )}
        {loading && <p className="loading-line" role="status">{t("Loading fictional patients and saved visits…")}</p>}


        <p className="inline-notice" role="status">{language === "kn-IN"
          ? voiceAvailable ? "ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಲಭ್ಯವಿದೆ. ನಿಜವಾದ ಧ್ವನಿ ಪರೀಕ್ಷೆ ಮಾಡಲು ಸಹಾಯಕನ ಉತ್ತರ ಕೇಳಿ." : "ಈ ಸಾಧನದಲ್ಲಿ ಕನ್ನಡ ಧ್ವನಿ ಲಭ್ಯವಿಲ್ಲ. ಕನ್ನಡ ಧ್ವನಿಯನ್ನು ಸ್ಥಾಪಿಸಿ ಅಥವಾ ಹೊಂದುವ ಸಾಧನ ಬಳಸಿ. ಈಗ ಉತ್ತರಗಳು ಪಠ್ಯವಾಗಿ ಮಾತ್ರ ಕಾಣಿಸುತ್ತವೆ."
          : voiceAvailable ? "An English voice is available on this device." : "No matching English voice is installed. Replies are text only."}</p>
        {!capability.supported && <p className="inline-notice">{language === "kn-IN" ? "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ಸುರಕ್ಷಿತ ಸಂಪರ್ಕವಿರುವ ಬೆಂಬಲಿತ ಬ್ರೌಸರ್ ಬಳಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ." : capability.message}</p>}
        <section className="chat-workspace" aria-labelledby="workspace-title">
          <div className="chat-workspace-header">
            <div className="assistant-avatar" aria-hidden="true">✦</div>
            <div><span className="eyebrow green-eyebrow">{t("VOICE ASSISTANT")}</span><h2 id="workspace-title">{t("VoxSeva Visit Assistant")}</h2><p>{t("Speak naturally. Review every detail before saving.")}</p></div>
            <span className={`assistant-status ${isListening ? "assistant-status-live" : ""}`}><i />{isListening ? t("Listening") : speaking ? t("Speaking") : t("Ready")}</span>
          </div>

          <div className="chat-conversation" aria-live="polite">
            <div className="chat-message assistant-message"><span className="chat-message-icon" aria-hidden="true">✦</span><p>
              {screen === "welcome" ? (language === "kn-IN" ? "ನಮಸ್ಕಾರ! ವಾಕ್ಸ್‌ಸೇವಾ ಹೆಲ್ತ್‌ಗೆ ಸ್ವಾಗತ. ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ ಗುಂಡಿ ಒತ್ತಿ, ನಂತರ ನೋಂದಾಯಿತ ರೋಗಿಯ ಐಡಿ ಹೇಳಿ. ಪರಿಶೀಲಿಸಿ ದೃಢಪಡಿಸಿದ ಬಳಿಕವೇ ವಿವರಗಳನ್ನು ಉಳಿಸುತ್ತೇವೆ." : "Namaste! Tap Begin visit, then say the registered patient ID. I’ll help capture and review the visit before saving.") : reply}
            </p></div>
            {transcript && <div className="chat-message worker-message"><p>{transcript}</p></div>}
          </div>

          {screen === "welcome" && (
            <div className="chat-start">
              <div className={`voice-orb-wrap ${isListening ? "orb-active" : ""} ${speaking ? "orb-speaking" : ""}`}>
                <span className="orb-ring orb-ring-one" /><span className="orb-ring orb-ring-two" />
                <button className="voice-orb" type="button" onClick={() => beginVisit()} disabled={loading || !accessReady || busy || Boolean(pendingVisit)} aria-label={language === "kn-IN" ? "ಹೊಸ ಧ್ವನಿ ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ" : "Start a new voice visit"}><span className="mic-icon" aria-hidden="true">●</span></button>
              </div>
              <h3>{t("Start a new visit")}</h3>
              <p>{t("Tap to begin. No patient details are saved until you review.")}</p>
              <button className="button button-primary start-button" onClick={() => beginVisit()} disabled={loading || !accessReady || busy || Boolean(pendingVisit)}>{t("Begin visit")} <span aria-hidden="true">→</span></button>
            </div>
          )}

          {screen === "patient" && (<div className="chat-stage"><h3>{language === "kn-IN" ? "ರೋಗಿಯ ಗುರುತು ಪರಿಶೀಲನೆ" : "Verify patient identity"}</h3><p>{language === "kn-IN" ? "ಮೊದಲು ಈಗಿರುವ ಐಡಿ, ನಂತರ ರೋಗಿಯ ಹೆಸರು ಹೇಳಿ." : "Say the existing ID first, then the registered name."}</p><button className="button button-outline" type="button" onClick={listen} disabled={busy}>{isListening ? t("Stop listening") : t("Start listening")}</button></div>)}

          {screen === "capture" && (
            <div className="chat-stage">
              <h3>{t("Tell me about this visit")}</h3>
              <p className="stage-help">{language === "kn-IN" ? "ರೋಗಿ: " : "Patient: "} <strong>{(language === "kn-IN" ? selectedPatient?.name : selectedPatient?.nameEn) ?? t("Selected patient")}</strong> · {asDate(session.draft.visitDate, language)}</p>
              <div className="chat-capture">
                <div className={`capture-orb ${isListening ? "capture-orb-active" : ""} ${speaking ? "capture-orb-speaking" : ""}`} aria-hidden="true"><span className="orb-wave wave-a" /><span className="orb-wave wave-b" /><span className="capture-mic">●</span></div>
                <p className="capture-status">{isListening ? t("Listening…") : speaking ? t("Speaking…") : t("Ready when you are")}</p>
                <button className={`button ${isListening ? "button-stop" : "button-primary"}`} onClick={listen} disabled={busy || Boolean(pendingVisit)}>{isListening ? t("Stop listening") : t("Start listening")}</button>
                {!capability.supported && <p className="inline-notice" role="status">{language === "kn-IN" ? "ಮೈಕ್ರೊಫೋನ್ ಗುರುತಿಸುವಿಕೆ ಲಭ್ಯವಿಲ್ಲ. ಬೆಂಬಲಿತ ಬ್ರೌಸರ್ ಅಥವಾ ಟೈಪ್ ಮಾಡುವ ಆಯ್ಕೆ ಬಳಸಿ." : capability.message}</p>}
              </div>
              <div className="transcript-box"><span className="transcript-label">{t("LATEST TRANSCRIPTION")}</span><p>{transcript || t("Your spoken words will appear here. No audio is recorded or stored.")}</p></div>
              <div className="measurement-grid">
                <MeasurementCard label={t("Blood pressure")} value={session.draft.bp ? `${session.draft.bp.systolic}/${session.draft.bp.diastolic}` : "— / —"} unit="mmHg" />
                <MeasurementCard label={t("Blood glucose")} value={session.draft.glucose ? String(session.draft.glucose.value) : "—"} unit="mg/dL" />
                <MeasurementCard label={t("Glucose context")} value={t(session.voice.glucoseContext ?? "Not recorded")} unit="" />
                <MeasurementCard label={t("Follow-up")} value={session.voice.followUpDate ?? t("Not recorded")} unit="" />
              </div>
            </div>
          )}

          {screen === "review" && (
            <div className="chat-stage">
              <h3>{t("Review before saving")}</h3>
              <p className="stage-help">{t("Check each detail with the patient. Nothing is saved yet.")}</p>
              <div className="review-summary">
                <div className="review-patient">
                  <span className="avatar avatar-large">{initials(selectedPatient?.nameEn ?? "V")}</span>
                  <div><span className="eyebrow">{t("PATIENT")}</span><h2>{selectedPatient?.nameEn ?? session.draft.patientId}</h2><p>{selectedPatient?.village} · {session.draft.patientId}</p></div>
                  <span className="verified-tag">{t("✓ Identity confirmed")}</span>
                </div>
                <div className="review-grid">
                  {(["category", "observations", "counselling", "services", "referral", "accompaniment"] as const).map(key => <ReviewField key={key} label={t(key)} value={t(session.draft[key] ?? "Not recorded")} />)}
                  <ReviewField label={t("Visit date")} value={asDate(session.draft.visitDate, language)} />
                  <ReviewField label={t("Blood pressure")} value={session.draft.bp ? `${session.draft.bp.systolic} / ${session.draft.bp.diastolic} mmHg` : t("Not recorded")} />
                  <ReviewField label={t("Blood glucose")} value={session.draft.glucose ? `${session.draft.glucose.value} mg/dL` : t("Not recorded")} />
                  <ReviewField label={t("Test context")} value={t(session.voice.glucoseContext ?? "Not recorded")} />
                  <ReviewField label={t("Follow-up date")} value={asDate(session.voice.followUpDate, language)} />
                  <ReviewField label={t("Visit notes (unstructured)")} value={session.draft.visitNotes ?? t("None")} />
                </div>
                <div className={`confirmation-status ${isReviewConfirmed ? "confirmation-done" : ""}`}>
                  <span aria-hidden="true">{isReviewConfirmed ? "✓" : "!"}</span>
                  <div><strong>{isReviewConfirmed ? t("Summary confirmed") : t("Worker confirmation needed")}</strong><p>{isReviewConfirmed ? t("Your confirmed values are ready to save.") : (language === "kn-IN" ? "ವಿವರಗಳನ್ನು ಧ್ವನಿಯಲ್ಲಿ ದೃಢಪಡಿಸಿ, ನಂತರ ಪ್ರತ್ಯೇಕವಾಗಿ ಸಲ್ಲಿಸಿ." : "Confirm the details aloud, then give a separate submit command.")}</p></div>
                </div>
              </div>
              {pendingVisit && <button className="button button-outline retry-save" disabled={busy} onClick={() => void saveConfirmedVisit(pendingVisit)}>{busy ? t("Retrying save…") : t("Retry saving the same confirmed visit")}</button>}
              <div className="workflow-actions">
                <button className="text-button" disabled={busy || Boolean(pendingVisit)} onClick={() => void applyTurn("change observations")}>{t("Make a correction")}</button>
                <button className={`button ${isListening ? "button-stop" : "button-outline"}`} type="button" onClick={listen} disabled={busy || Boolean(pendingVisit)}>{isListening ? t("Stop listening") : t("Speak correction or confirmation")}</button>
                <button className="button button-primary" disabled={busy || !isReviewConfirmed || Boolean(pendingVisit)} onClick={() => void applyTurn("Submit visit")}>{t("Save visit")}</button>
              </div>
              <p className="consent-note">{t("This fictional record is saved only after confirmation. No voice recording is retained.")}</p>
            </div>
          )}

          {screen === "success" && savedVisit && (
            <div className="chat-stage saved-stage">
              <div className="success-check" aria-hidden="true"><span>✓</span></div>
              <h3>{t("Visit Saved Successfully")}</h3>
              <p className="stage-help">{language === "kn-IN" ? `ದೃಢಪಡಿಸಿದ ಭೇಟಿ ${isLocalMode ? "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ" : "ನಿಮ್ಮ ಸುಪಾಬೇಸ್ ಖಾತೆಯಲ್ಲಿ"} ಲಭ್ಯವಿದೆ.` : `The confirmed visit is now available in ${isLocalMode ? "this browser" : "your Supabase account"}.`}</p>
              <div className="success-record">
                <p>{savedVisit.patientId} · {patients.find(patient => patient.id === savedVisit.patientId)?.village}</p>
                <div className="record-heading"><span className="avatar">{initials(patients.find((patient) => patient.id === savedVisit.patientId)?.nameEn ?? "V")}</span><div><span className="eyebrow">{t("PATIENT")}</span><strong>{patients.find((patient) => patient.id === savedVisit.patientId)?.nameEn ?? savedVisit.patientId}</strong></div><span className="verified-tag">{t("Saved")}</span></div>
                <div className="success-measurements">
                  {(["category", "observations", "counselling", "services", "referral", "accompaniment"] as const).map(key => <ReviewField key={key} label={t(key)} value={t(savedVisit[key] ?? "Not recorded")} />)}
                  {savedVisit.correctionOf && <ReviewField label={t("Correction of")} value={savedVisit.correctionOf} />}
                  <ReviewField label={t("Saved record ID")} value={savedVisit.id} />
                  <ReviewField label={t("Saved at")} value={savedVisit.savedAt} />
                  {savedVisit.bp && <ReviewField label={t("Blood pressure")} value={`${savedVisit.bp.systolic} / ${savedVisit.bp.diastolic} mmHg`} />}
                  {savedVisit.glucose && <ReviewField label={t("Blood glucose")} value={`${savedVisit.glucose.value} mg/dL${savedVisit.glucoseContext ? ` · ${t(savedVisit.glucoseContext)}` : ""}`} />}
                  <ReviewField label={t("Visit date")} value={asDate(savedVisit.visitDate, language)} />
                  <ReviewField label={t("Next follow-up")} value={asDate(savedVisit.followUpDate, language)} />
                  <ReviewField label={t("Visit notes (unstructured)")} value={savedVisit.visitNotes ?? t("None")} />
                </div>
              </div>
              <button className="button button-primary new-visit-button" onClick={() => beginVisit()}>{t("Start another visit")} <span aria-hidden="true">→</span></button>
              <button className="button button-outline" onClick={() => beginVisit(savedVisit.id)}>{t("Add linked correction")}</button>
            </div>
          )}

          {screen !== "welcome" && screen !== "success" && (
            <ManualTurnForm language={language} value={typedTurn} onChange={setTypedTurn} onSubmit={submitTypedTurn} disabled={busy || Boolean(pendingVisit)} />
          )}
          {speechNotice && <p className="inline-notice" role="status">{speechNotice}</p>}
          <div className="chat-workspace-footer">
            <span className="storage-caption"><span className="status-dot" aria-hidden="true" />{storageLabel} · {language === "kn-IN" ? "ಕಲ್ಪಿತ ಮಾದರಿ" : "Fictional prototype"}</span>
            {screen !== "welcome" && screen !== "success" && <button className="text-button" disabled={busy} onClick={goHome}>{t("Exit visit")}</button>}
          </div>
        </section>

        <details className="chat-history">
          <summary>{t("Recent visits")} <span>{language === "kn-IN" ? `${visits.length} ಉಳಿದಿವೆ` : `${visits.length} saved`}</span></summary>
          {visits.length === 0 ? <p className="empty-hint">{t("Your confirmed visits will appear here.")}</p> : (
            <div className="recent-list">
              {visits.slice(0, 8).map((visit) => {
                const patient = patients.find((item) => item.id === visit.patientId);
                return (
                  <button className="recent-visit" key={visit.id} disabled={busy} onClick={() => void openSavedVisit(visit.id)}>
                    <span className="avatar">{initials(patient?.nameEn ?? "V")}</span>
                    <span className="recent-person"><strong>{patient?.nameEn ?? visit.patientId}</strong><small>{patient?.village ?? "Patient"} · {asDate(visit.visitDate, language)}</small></span>
                    <span className="recent-result">{t(visit.category ?? "Visit")}</span>
                    <span className="chevron" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>
          )}
        </details>
        <div className="mode-info"><span className="mode-info-icon" aria-hidden="true">{isLocalMode ? "⌂" : "✓"}</span><div><strong>{storageLabel}</strong><p>{modeNotice}</p></div></div>
      </div>
      <footer className="footer"><span>VoxSeva Health</span><span>{t("Fictional data prototype · Not for clinical use")}</span></footer>
    </main>
  );
}

function MeasurementCard({ label, value, unit }: { label: string; value: string; unit: string }) {
  return <div className="measurement-card"><span>{label}</span><strong>{value}</strong>{unit && <small>{unit}</small>}</div>;
}

function ReviewField({ label, value }: { label: string; value: string }) {
  return <div className="review-field"><span>{label}</span><strong>{value}</strong></div>;
}

function ManualTurnForm({ language, value, onChange, onSubmit, disabled }: { language: Language; value: string; onChange: (value: string) => void; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void; disabled: boolean }) {
  const t = (text: string) => translate(language, text);
  return (
    <form className="typed-turn" onSubmit={onSubmit}>
      <label htmlFor="typed-turn">{t("Manual correction or response")}</label>
      <div><input id="typed-turn" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} placeholder={language === "kn-IN" ? "ಉದಾ: ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು" : 'Type a response, e.g. “Change sugar to 115”'} /><button className="button button-outline" type="submit" disabled={disabled}>{t("Send")}</button></div>
      <small>{t("Typing is a fallback. Use the same words you would speak.")}</small>
    </form>
  );
}
