import { useEffect, useMemo, useRef, useState } from "react";
import type { ConfirmedVisit, Patient, Visit, VisitRepository } from "./shared/contracts";
import { createSession, processRecognitionFailure, processTurn } from "./voice/conversation";
import type { VoiceSession } from "./voice/types";
import { createSpeechController, detectMicrophoneCapability, type SpeechController } from "./voice/speech";
import { speak } from "./voice/speaker";
import "./styles/app.css";

type Screen = "welcome" | "patient" | "capture" | "review" | "success";

interface AppProps {
  repository: VisitRepository;
  localRepository?: VisitRepository;
  notice: string;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function asDate(value?: string): string {
  if (!value) return "Not recorded";
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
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

export default function App({ repository: initialRepository, localRepository, notice }: AppProps) {
  const [repository, setRepository] = useState(initialRepository);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [screen, setScreen] = useState<Screen>("welcome");
  const [language, setLanguage] = useState<"en-IN" | "kn-IN">("en-IN");
  const [session, setSession] = useState<VoiceSession>(() => createSession("en-IN"));
  const [reply, setReply] = useState("Your visit notes stay private and are saved only after review.");
  const [transcript, setTranscript] = useState("");
  const [typedTurn, setTypedTurn] = useState("");
  const [patientQuery, setPatientQuery] = useState("");
  const [candidates, setCandidates] = useState<Patient[]>([]);
  const [savedVisit, setSavedVisit] = useState<Visit | null>(null);
  const [pendingVisit, setPendingVisit] = useState<ConfirmedVisit | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [speechState, setSpeechState] = useState("idle");
  const [speechNotice, setSpeechNotice] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const sessionRef = useRef(session);
  const patientsRef = useRef(patients);
  const repositoryRef = useRef(repository);
  const speechController = useRef<SpeechController | null>(null);
  const capability = useMemo(() => detectMicrophoneCapability(), []);

  sessionRef.current = session;
  patientsRef.current = patients;
  repositoryRef.current = repository;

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
    setLoading(true);
    Promise.all([repository.listPatients(), repository.listVisits()])
      .then(([patientRows, visitRows]) => {
        if (!active) return;
        setPatients(patientRows);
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
  }, [repository]);

  const sayReply = (text: string) => {
    void speak(text, {
      locale: sessionRef.current.language,
      onStateChange: (state) => setSpeaking(state === "speaking" || state === "preparing"),
    }).then((result) => {
      if (result.message) setSpeechNotice(result.message);
    });
  };

  const saveConfirmedVisit = async (visit: ConfirmedVisit) => {
    setPendingVisit(visit);
    setBusy(true);
    setError("");
    try {
      const saved = await repositoryRef.current.saveVisit(visit);
      setPendingVisit(null);
      setSavedVisit(saved);
      const savedSession = { ...sessionRef.current, status: "saved" as const };
      sessionRef.current = savedSession;
      setSession(savedSession);
      setScreen("success");
      setReply("Visit Saved Successfully");
      sayReply("Visit Saved Successfully");
      void repositoryRef.current.listVisits().then(setVisits).catch((refreshError: unknown) => {
        setError(`Visit saved successfully, but recent history could not be refreshed: ${messageOf(refreshError)}`);
      });
    } catch (saveError) {
      setError(messageOf(saveError));
    } finally {
      setBusy(false);
    }
  };

  const applyTurn = (value: string, fromVoice = false, announce = fromVoice) => {
    const result = processTurn(sessionRef.current, value, patientsRef.current, new Date().toISOString());
    sessionRef.current = result.session;
    setSession(result.session);
    setReply(result.reply);
    setError("");
    setCandidates(result.candidates ?? []);
    setScreen(stageScreen(result.session));
    if (fromVoice) setTranscript(value);
    if (result.action?.type === "SAVE_VISIT") {
      void saveConfirmedVisit({
        ...result.action.visit,
        glucoseContext: result.action.metadata.glucoseContext,
        followUpDate: result.action.metadata.followUpDate,
      });
    } else if (announce) {
      sayReply(result.reply);
    }
  };

  const beginVisit = () => {
    const newSession = createSession(language);
    sessionRef.current = newSession;
    setSession(newSession);
    setTranscript("");
    setCandidates([]);
    setSavedVisit(null);
    setPendingVisit(null);
    applyTurn("Start patient visit", false, true);
  };

  const listen = () => {
    const controller = speechController.current;
    if (!controller) {
      setSpeechNotice("The microphone is not ready yet. Please try again.");
      return;
    }
    if (speechState === "listening" || speechState === "starting") {
      void controller.stopListening().catch((stopError: unknown) => setError(messageOf(stopError)));
      return;
    }
    setSpeechNotice("");
    const started = controller.startListening({
      locale: sessionRef.current.language,
      onTranscript: (spoken) => applyTurn(spoken, true),
      onStateChange: (next) => setSpeechState(next.status),
      onError: (problem) => {
        const result = processRecognitionFailure(sessionRef.current, problem.code);
        sessionRef.current = result.session;
        setSession(result.session);
        setReply(result.reply);
        setSpeechNotice(problem.message);
      },
    });
    if (!started && controller.getState().error) {
      setSpeechNotice(controller.getState().error!.message);
    }
  };

  const submitTypedTurn = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = typedTurn.trim();
    if (!value) return;
    setTypedTurn("");
    applyTurn(value);
  };

  const changeRepository = () => {
    if (!localRepository) return;
    setRepository(localRepository);
    setLoading(true);
    setScreen("welcome");
    const newSession = createSession(language);
    setSession(newSession);
    sessionRef.current = newSession;
    setSavedVisit(null);
    setPendingVisit(null);
    setError("");
    setReply("Local Demo Mode is active. Visits are stored in this browser.");
  };

  const confirmSelectedPatient = (patient: Patient) => {
    if (sessionRef.current.voice.stage === "PATIENT_SELECTION") {
      applyTurn(patient.nameEn, false, true);
      return;
    }
    applyTurn("Yes", false, true);
  };

  const saveAfterReview = () => {
    if (sessionRef.current.voice.stage === "REVIEW" && !sessionRef.current.voice.reviewConfirmed) {
      applyTurn("Yes", false, true);
      return;
    }
    applyTurn("Save visit");
  };

  const openSavedVisit = async (id: string) => {
    setBusy(true);
    setError("");
    try {
      const visit = await repository.getVisit(id);
      if (!visit) throw new Error("That saved visit could not be found.");
      setSavedVisit(visit);
      setScreen("success");
    } catch (loadError) {
      setError(messageOf(loadError));
    } finally {
      setBusy(false);
    }
  };

  const matchingPatients = patients.filter((patient) => {
    const query = patientQuery.trim().normalize("NFC").toLowerCase();
    return !query || patient.name.normalize("NFC").toLowerCase().includes(query) ||
      patient.nameEn.normalize("NFC").toLowerCase().includes(query) ||
      patient.id.toLowerCase().includes(query) || patient.village.toLowerCase().includes(query);
  });
  const selectedPatient = patients.find((patient) => patient.id === session.draft.patientId);
  const isListening = speechState === "listening" || speechState === "starting";
  const isLocalMode = repository.mode === "demo";
  const storageLabel = isLocalMode ? "Local Demo Mode" : "Supabase Connected Mode";
  const modeNotice = isLocalMode ? "Visits are saved privately in this browser." : notice;
  const isReviewConfirmed = session.voice.reviewConfirmed;

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setScreen("welcome"); }} aria-label="VoxSeva Health home">
          <span className="brand-mark" aria-hidden="true">v</span>
          <span><strong>VoxSeva</strong><small>community health</small></span>
        </a>
        <span className={`storage-badge ${isLocalMode ? "storage-local" : "storage-connected"}`}>
          <span className="status-dot" aria-hidden="true" />{storageLabel}
        </span>
      </header>

      <div className="content-wrap">
        <div className="welcome-line">
          <span className="eyebrow">SCALER × WISPR HEALTH PROTOTYPE</span>
          <span className="privacy-note"><span aria-hidden="true">⌑</span> Fictional data only · No audio stored</span>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <div><strong>We couldn’t complete that request.</strong><p>{error}</p></div>
            {repository.mode === "supabase" && localRepository && (
              <button className="button button-outline alert-action" onClick={changeRepository}>Choose Local Demo Mode</button>
            )}
          </div>
        )}
        {loading && <p className="loading-line" role="status">Loading fictional patients and saved visits…</p>}
        {!loading && patients.length === 0 && !error && (
          <div className="alert alert-error" role="alert">No patient profiles are available in this storage mode.</div>
        )}

        {screen === "welcome" && (
          <section className="welcome-layout" aria-labelledby="welcome-title">
            <div className="welcome-card">
              <div className="welcome-copy">
                <span className="eyebrow green-eyebrow">A calmer way to document care</span>
                <h1 id="welcome-title">Your voice.<br /><span>Clear care notes.</span></h1>
                <p>Speak naturally in Kannada or English. We’ll organize the visit, read it back, and save only after you confirm.</p>
                <ul className="benefit-list">
                  <li><span>✓</span> Keep your attention with the patient</li>
                  <li><span>✓</span> Review every value before saving</li>
                  <li><span>✓</span> Your recordings are never stored</li>
                </ul>
              </div>
              <div className="voice-start">
                <div className={`voice-orb-wrap ${isListening ? "orb-active" : ""} ${speaking ? "orb-speaking" : ""}`}>
                  <span className="orb-ring orb-ring-one" />
                  <span className="orb-ring orb-ring-two" />
                  <button className="voice-orb" type="button" onClick={beginVisit} disabled={loading || patients.length === 0} aria-label="Start a new voice visit">
                    <span className="mic-icon" aria-hidden="true">●</span>
                  </button>
                </div>
                <h2>Start a new visit</h2>
                <p>Tap to begin. No patient details are saved until you review.</p>
                <button className="button button-primary start-button" onClick={beginVisit} disabled={loading || patients.length === 0}>Begin visit <span aria-hidden="true">→</span></button>
                <label className="language-select">
                  <span>Conversation language</span>
                  <select value={language} onChange={(event) => {
                    const next = event.target.value as "en-IN" | "kn-IN";
                    setLanguage(next);
                    if (session.voice.stage === "IDLE") setSession(createSession(next));
                  }}>
                    <option value="en-IN">English</option>
                    <option value="kn-IN">ಕನ್ನಡ · Kannada</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="mode-info">
              <span className="mode-info-icon" aria-hidden="true">{isLocalMode ? "⌂" : "✓"}</span>
              <div><strong>{storageLabel}</strong><p>{modeNotice}</p></div>
            </div>

            <section className="recent-section" aria-labelledby="recent-heading">
              <div className="section-heading">
                <div><span className="eyebrow">YOUR WORKSPACE</span><h2 id="recent-heading">Recent visits</h2></div>
                <span className="count-pill">{visits.length} saved</span>
              </div>
              {visits.length === 0 ? (
                <div className="empty-history"><span aria-hidden="true">♡</span><p>Your confirmed visits will appear here.</p></div>
              ) : (
                <div className="recent-list">
                  {visits.slice(0, 4).map((visit) => {
                    const patient = patients.find((item) => item.id === visit.patientId);
                    return (
                      <button className="recent-visit" key={visit.id} onClick={() => void openSavedVisit(visit.id)}>
                        <span className="avatar">{initials(patient?.nameEn ?? "V")}</span>
                        <span className="recent-person"><strong>{patient?.nameEn ?? visit.patientId}</strong><small>{patient?.village ?? "Patient"} · {asDate(visit.visitDate)}</small></span>
                        <span className="recent-result">{visit.bp ? `${visit.bp.systolic}/${visit.bp.diastolic}` : `${visit.glucose?.value} mg/dL`}</span>
                        <span className="chevron" aria-hidden="true">›</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </section>
        )}

        {screen === "patient" && (
          <section className="workflow-card" aria-labelledby="patient-title">
            <WorkflowHeader step={1} title="Who are you visiting?" description="Find a patient by name, village, or patient ID." />
            <div className="voice-prompt">
              <span className="prompt-icon" aria-hidden="true">✦</span><p>{reply}</p>
              <button className={`mini-mic ${isListening ? "mini-mic-active" : ""}`} onClick={listen} aria-label={isListening ? "Stop listening" : "Listen for response"}>{isListening ? "Ⅱ" : "●"}</button>
            </div>
            <label className="search-field">
              <span className="sr-only">Search fictional patients</span>
              <span aria-hidden="true">⌕</span>
              <input value={patientQuery} onChange={(event) => setPatientQuery(event.target.value)} placeholder="Search a name, village, or ID" autoComplete="off" />
            </label>
            <div className="patient-list">
              {(candidates.length ? candidates : matchingPatients).map((patient) => {
                const selected = patient.id === session.draft.patientId;
                return (
                  <button className={`patient-option ${selected ? "patient-selected" : ""}`} key={patient.id} onClick={() => confirmSelectedPatient(patient)}>
                    <span className="avatar">{initials(patient.nameEn)}</span>
                    <span className="patient-main"><strong>{patient.nameEn}</strong><span lang="kn">{patient.name}</span></span>
                    <span className="patient-location">{patient.village}<small>{patient.id}</small></span>
                    <span className={`select-mark ${selected ? "select-mark-on" : ""}`} aria-hidden="true">{selected ? "✓" : "›"}</span>
                  </button>
                );
              })}
              {!matchingPatients.length && !candidates.length && <p className="empty-hint">No matching fictional patient. Try another spelling or patient ID.</p>}
            </div>
            <div className="screen-footer"><button className="text-button" onClick={() => setScreen("welcome")}>← Exit visit</button></div>
          </section>
        )}

        {screen === "capture" && (
          <section className="workflow-card" aria-labelledby="capture-title">
            <WorkflowHeader step={2} title="Tell us about this visit" description={`Recording for ${selectedPatient?.nameEn ?? "selected patient"} · ${asDate(session.draft.visitDate)}`} />
            <div className="capture-layout">
              <div className="capture-left">
                <div className={`capture-orb ${isListening ? "capture-orb-active" : ""} ${speaking ? "capture-orb-speaking" : ""}`} aria-hidden="true">
                  <span className="orb-wave wave-a" /><span className="orb-wave wave-b" />
                  <span className="capture-mic">●</span>
                </div>
                <p className="capture-status">{isListening ? "Listening…" : speaking ? "Speaking…" : "Ready when you are"}</p>
                <button className={`button ${isListening ? "button-stop" : "button-primary"}`} onClick={listen} disabled={!capability.supported && !isListening}>
                  {isListening ? "Stop listening" : "Start listening"}
                </button>
                <p className="small-muted">You can speak in short phrases. Tap again to listen after each reply.</p>
                {!capability.supported && <p className="inline-notice" role="status">{capability.message}</p>}
              </div>
              <div className="capture-right">
                <div className="section-heading compact-heading"><div><span className="eyebrow">VISIT NOTES</span><h2>Captured so far</h2></div><span className="live-pill"><i /> Live</span></div>
                <div className="transcript-box">
                  <span className="transcript-label">LATEST TRANSCRIPTION</span>
                  <p>{transcript || "Your spoken words will appear here. No audio is recorded or stored."}</p>
                </div>
                <div className="measurement-grid">
                  <MeasurementCard label="Blood pressure" value={session.draft.bp ? `${session.draft.bp.systolic}/${session.draft.bp.diastolic}` : "— / —"} unit="mmHg" />
                  <MeasurementCard label="Blood glucose" value={session.draft.glucose ? String(session.draft.glucose.value) : "—"} unit="mg/dL" />
                  <MeasurementCard label="Glucose context" value={session.voice.glucoseContext ?? "Not recorded"} unit="" />
                  <MeasurementCard label="Follow-up" value={session.voice.followUpDate ?? "Not recorded"} unit="" />
                </div>
                <div className="assistant-reply"><span aria-hidden="true">✦</span><p>{reply}</p></div>
              </div>
            </div>
            <ManualTurnForm value={typedTurn} onChange={setTypedTurn} onSubmit={submitTypedTurn} />
            {speechNotice && <p className="inline-notice" role="status">{speechNotice}</p>}
            <div className="screen-footer"><button className="text-button" onClick={() => setScreen("patient")}>← Change patient</button></div>
          </section>
        )}

        {screen === "review" && (
          <section className="workflow-card" aria-labelledby="review-title">
            <WorkflowHeader step={3} title="Review before saving" description="Check every detail with the patient. Nothing is saved yet." />
            <div className="review-summary">
              <div className="review-patient">
                <span className="avatar avatar-large">{initials(selectedPatient?.nameEn ?? "V")}</span>
                <div><span className="eyebrow">PATIENT</span><h2>{selectedPatient?.nameEn ?? session.draft.patientId}</h2><p>{selectedPatient?.village} · {session.draft.patientId}</p></div>
                <span className="verified-tag">✓ Identity confirmed</span>
              </div>
              <div className="review-grid">
                <ReviewField label="Visit date" value={asDate(session.draft.visitDate)} />
                <ReviewField label="Blood pressure" value={session.draft.bp ? `${session.draft.bp.systolic} / ${session.draft.bp.diastolic} mmHg` : "Not recorded"} />
                <ReviewField label="Blood glucose" value={session.draft.glucose ? `${session.draft.glucose.value} mg/dL` : "Not recorded"} />
                <ReviewField label="Test context" value={session.voice.glucoseContext ?? "Not recorded"} />
                <ReviewField label="Follow-up date" value={asDate(session.voice.followUpDate)} />
              </div>
              <div className={`confirmation-status ${isReviewConfirmed ? "confirmation-done" : ""}`}>
                <span aria-hidden="true">{isReviewConfirmed ? "✓" : "!"}</span>
                <div><strong>{isReviewConfirmed ? "Summary confirmed" : "Worker confirmation needed"}</strong><p>{isReviewConfirmed ? "Your confirmed values are ready to save." : "Read the summary aloud, then confirm verbally or use the button below."}</p></div>
              </div>
            </div>
            <div className="voice-prompt review-prompt"><span className="prompt-icon" aria-hidden="true">✦</span><p>{reply}</p><button className={`mini-mic ${isListening ? "mini-mic-active" : ""}`} onClick={listen} aria-label={isListening ? "Stop listening" : "Listen for response"}>{isListening ? "Ⅱ" : "●"}</button></div>
            <ManualTurnForm value={typedTurn} onChange={setTypedTurn} onSubmit={submitTypedTurn} />
            {error && pendingVisit && (
              <button className="button button-outline retry-save" disabled={busy} onClick={() => void saveConfirmedVisit(pendingVisit)}>
                {busy ? "Retrying save…" : "Retry saving the same confirmed visit"}
              </button>
            )}
            <div className="workflow-actions">
              <button className="text-button" onClick={() => setScreen("capture")}>← Make a correction</button>
              <button className="button button-primary" disabled={busy} onClick={saveAfterReview}>
                {busy ? "Saving securely…" : isReviewConfirmed ? "Save visit" : "Confirm details"}
                <span aria-hidden="true">→</span>
              </button>
            </div>
            <p className="consent-note">This fictional record is saved only after confirmation. No voice recording is retained.</p>
          </section>
        )}

        {screen === "success" && savedVisit && (
          <section className="success-card" aria-labelledby="success-title">
            <div className="success-check" aria-hidden="true"><span>✓</span></div>
            <span className="eyebrow green-eyebrow">RECORD COMPLETE</span>
            <h1 id="success-title">Visit Saved Successfully</h1>
            <p className="success-intro">The confirmed visit is now available in {isLocalMode ? "this browser" : "your Supabase workspace"}.</p>
            <div className="success-record">
              <div className="record-heading"><span className="avatar">{initials(patients.find((patient) => patient.id === savedVisit.patientId)?.nameEn ?? "V")}</span><div><span className="eyebrow">PATIENT</span><strong>{patients.find((patient) => patient.id === savedVisit.patientId)?.nameEn ?? savedVisit.patientId}</strong></div><span className="verified-tag">Saved</span></div>
              <div className="success-measurements">
                {savedVisit.bp && <ReviewField label="Blood pressure" value={`${savedVisit.bp.systolic} / ${savedVisit.bp.diastolic} mmHg`} />}
                {savedVisit.glucose && <ReviewField label="Blood glucose" value={`${savedVisit.glucose.value} mg/dL${savedVisit.glucoseContext ? ` · ${savedVisit.glucoseContext}` : ""}`} />}
                <ReviewField label="Visit date" value={asDate(savedVisit.visitDate)} />
                <ReviewField label="Next follow-up" value={asDate(savedVisit.followUpDate)} />
              </div>
            </div>
            <button className="button button-primary new-visit-button" onClick={beginVisit}>Start another visit <span aria-hidden="true">→</span></button>
            <button className="text-button" onClick={() => setScreen("welcome")}>Back to workspace</button>
          </section>
        )}

        {screen !== "welcome" && (
          <div className="storage-caption"><span className="status-dot" aria-hidden="true" />{storageLabel}<span>·</span> Fictional prototype</div>
        )}
        {speechNotice && screen !== "capture" && <p className="speech-banner" role="status">{speechNotice}</p>}
      </div>
      <footer className="footer"><span>VoxSeva Health</span><span>Fictional data prototype · Not for clinical use</span></footer>
    </main>
  );
}

function WorkflowHeader({ step, title, description }: { step: number; title: string; description: string }) {
  return (
    <div className="workflow-header">
      <div className="step-track" aria-label={`Step ${step} of 3`}>
        {[1, 2, 3].map((item) => <span className={item <= step ? "step-on" : ""} key={item}>{item < step ? "✓" : item}</span>)}
      </div>
      <span className="eyebrow">VISIT DOCUMENTATION · STEP {step} OF 3</span>
      <h1>{title}</h1><p>{description}</p>
    </div>
  );
}

function MeasurementCard({ label, value, unit }: { label: string; value: string; unit: string }) {
  return <div className="measurement-card"><span>{label}</span><strong>{value}</strong>{unit && <small>{unit}</small>}</div>;
}

function ReviewField({ label, value }: { label: string; value: string }) {
  return <div className="review-field"><span>{label}</span><strong>{value}</strong></div>;
}

function ManualTurnForm({ value, onChange, onSubmit }: { value: string; onChange: (value: string) => void; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  return (
    <form className="typed-turn" onSubmit={onSubmit}>
      <label htmlFor="typed-turn">Manual correction or response</label>
      <div><input id="typed-turn" value={value} onChange={(event) => onChange(event.target.value)} placeholder={'Type a response, e.g. “Change sugar to 115”'} /><button className="button button-outline" type="submit">Send</button></div>
      <small>Typing is a fallback. Use the same words you would speak.</small>
    </form>
  );
}
