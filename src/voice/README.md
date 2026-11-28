# Voice engine integration and QA handoff

This module owns recognition, synthesis, deterministic parsing, and the conversation
reducer. It makes no backend calls and requires no API keys. Patient data comes only
from the supplied `Patient[]`; the repository's fictional seed remains unchanged.

## Exported entry points

```ts
// conversation.ts: imports all app-wide types from ../shared/contracts.ts
createSession(language?: Language, submissionId?: string): VoiceSession
processTurn(session: ConversationSession, transcript: string,
  patients: Patient[], nowISO: string): VoiceTurnResult
processRecognitionFailure(session: ConversationSession,
  failure: SpeechFailure): VoiceTurnResult

// parser.ts: runs in Node or a browser without microphone access
normalizeTranscript(text: string): string
parseUtterance(raw: string): ParsedUtterance

// speech.ts: these functions share a lazily constructed browser controller
detectMicrophoneCapability(environment?: SpeechEnvironment): {
  supported: boolean; microphoneAvailable: boolean;
  secureContext: boolean; online: boolean; message: string
}
startListening(options: SpeechOptions): boolean
stopListening(): Promise<void>
getRecognitionState(): RecognitionState
createSpeechController(environment?: SpeechEnvironment,
  coordinator?: AudioCoordinator): SpeechController // inferred return type

// speaker.ts
speak(text: string, options?: SpeakOptions): Promise<SpeakResult>
stopSpeaking(): void
isSpeaking(): boolean
selectVoice(voices: readonly SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice | undefined
createSpeaker(environment?: SpeakerEnvironment,
  coordinator?: AudioCoordinator): Speaker // inferred return type
```

Factory controllers additionally expose `abortListening()` and `dispose()`.
Factories accept injected browser engines for automated testing. The default
factories and top-level functions use the same audio coordinator. If injecting a
custom coordinator, pass that exact instance to both factories.

## Frontend integration (Developer 2)

1. Initialize once per visit with `createSession(language)`. This creates the
   submission UUID outside the pure reducer. Preserve it across corrections and
   save retries. Use a new session/UUID for the next visit after saving.
2. Pass finalized recognition transcripts or explicitly typed input to
   `processTurn(currentSession, transcript, patients, new Date().toISOString())`.
   Keep a current session reference to serialize turns and avoid stale React closures.
3. Store the **entire returned session**, including `voice`. Do not reconstruct
   it from just the shared fields or discard the extension between turns.
4. Display `reply` and call `speak(reply, { locale: session.language })`. The
   default regional fallback is text-only; display `SpeakResult.message` when present.
5. If `action?.type === "SAVE_VISIT"`, call the existing repository once with
   `action.visit`. `confirmedVisit` contains the same object for shared-contract
   compatibility: **consume one signal, not both**. A spoken `Save visit` is the
   final explicit save confirmation, after a separate read-back `Yes`.
6. Retain `action.metadata`. Follow-up date, glucose context, and raw dictated
   observations are outside the current shared persistence contract. The existing
   repository validator strips unknown fields. Persisting this metadata needs a
   team-approved contract/schema change; do not claim it was stored by the current
   repository. `observations` is an utterance log, including corrections, not an
   authoritative list of measurements. Structured draft values are authoritative.
7. The reducer ends at `SAVE_REQUESTED` (`status: "processing"`). Only the app
   sets `status: "saved"` after persistence succeeds and speaks a success reply.
   A failed save must retain and retry the **same** returned action/submission ID;
   replaying `Save visit` does not emit another action. Do not announce success
   merely because the voice module requested saving.
8. On recognition failure, pass the real `SpeechFailure` to
   `processRecognitionFailure`, display its reply, and retain its session.
   Never turn an error into a simulated transcript. After two failed attempts,
   the module recommends typed input/manual correction and retains previous data.
9. Route manual edits through typed correction commands as well. Any numeric or
   date edit requires confirmation again. The save guard checks a snapshot of the
   reviewed data to reject external draft edits made after confirmation.

Example wiring, independent of React rendering:

```ts
import { createSession, processTurn, processRecognitionFailure } from "./conversation";
import { startListening } from "./speech";
import { speak } from "./speaker";

let currentSession = createSession("en-IN");

// Invoke from a user gesture. patients is supplied by the app's repository.
function listen() {
  startListening({
    locale: "en-IN", // choose kn-IN, hi-IN, or en-IN explicitly
    onTranscript(transcript) {
      const result = processTurn(currentSession, transcript, patients, new Date().toISOString());
      currentSession = result.session;
      display(result.reply, result.candidates);
      void speak(result.reply, { locale: currentSession.language });
      if (result.action) queueSave(result.action); // frontend owns persistence
    },
    onError(error) {
      const result = processRecognitionFailure(currentSession, error.code);
      currentSession = result.session;
      display(result.reply);
    },
  });
}
```

`display`, `queueSave`, and `patients` above belong to the host app. Do not
automatically restart listening during speech. The audio gate aborts recognition,
suppresses late transcripts, and waits for `onend` before synthesis. Listening must
be explicitly restarted after speech. A stop timeout blocks speech and returns an
error; it never pretends the microphone has stopped. A normal `stopListening()`
allows the browser to deliver its last final result; `abortListening()` discards it.

## Shared-contract boundary (Developer 3)

No changes were made to [contracts.ts](../shared/contracts.ts). `VoiceSession`
extends `ConversationSession`; `VoiceTurnResult` extends `TurnResult`. Stage,
clarification, review confirmation, follow-up, and glucose context live in the
voice extension in [types.ts](./types.ts).

`Language` currently permits `kn-IN` and `en-IN`. The recognition and synthesis
adapters independently accept `hi-IN` too, without casting Hindi into that shared
type. Hindi conversation prompts/intent vocabulary are not implemented. Kannada
and English commands are supported; some dynamic summaries and error prompts use
English medical terms. Locale selection does **not** translate transcript content.

## Commands and example flow

Intent names use lowercase snake case to retain the existing parser test contract:
`start_visit`, `patient_name`, `yes`, `no`, `record_visit`, `correct_value`,
`save_visit`, `cancel`, `retry`; `unknown` denotes unrecognized input.

With fictional patient Lakshmi/P102 supplied by the host and clock
`2026-11-28T10:00:00+05:30`:

| Worker input | Assistant behavior |
|---|---|
| Start patient visit | Ask which patient |
| Lakshmi | Read back matching patient name, ID, village; ask Yes/No |
| Yes, correct | Ask for observations |
| BP 120 by 80, sugar 110, next follow-up Friday | Ask fasting/random/after food |
| Random | Ask to confirm Friday, 2026-12-04 |
| Yes | Read back patient, visit date, BP, glucose/context, follow-up |
| Change sugar to 115 | Update glucose; read back and require confirmation |
| Yes | Mark full summary confirmed; ask for Save visit |
| Save visit | Return one save action; wait for app persistence result |

The actual repository seed uses Lakshmamma/p001; examples/tests supply Lakshmi
explicitly and do not create or insert patients. An exact name match is preferred;
otherwise partial names can return multiple candidates. Speak the unique patient
ID to disambiguate. Every selection still needs a separate identity confirmation.

Other examples:

- `ಇವತ್ತು ಲಕ್ಷ್ಮಿ ಅವರಿಗೆ BP 120 by 80, sugar 110 ಇದೆ`
- `ರಕ್ತದೊತ್ತಡ 120/80` or `ಬಿಪಿ ೧೨೦/೮೦`
- `BP ನೂರ ಇಪ್ಪತ್ತು by ಎಂಬತ್ತು, ಸಕ್ಕರೆ ನೂರ ಹತ್ತು`
- `BP one hundred twenty over eighty, glucose one hundred ten`
- `Change BP to 125 by 82`
- `Change follow-up to 2026-12-04`
- `Note patient reports tiredness` (stored as an observation utterance)
- `ಹೌದು`, `ಇಲ್ಲ`, `ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ`, `ಉಳಿಸಿ`, `Cancel`, `Retry`

Glucose is explicitly interpreted as mg/dL; unsupported units request clarification
rather than conversion. No diagnosis, treatment, or clinical range interpretation is
performed. Ambiguous alternatives, duplicate measurements, incomplete BP pairs,
negated readings, and nonpositive values cannot silently replace a valid reading.
Common English and Kannada number words/digits work; arbitrary Kannada compound
numbers and uncertain phrases such as `one twenty` require repetition.

The visit date defaults to today's **Asia/Kolkata** date from the supplied clock and
is included in the required summary confirmation. `Friday` resolves to the coming
Friday and always requires its own dated confirmation. `next Friday`, a same-day
weekday, ambiguous numeric dates, past follow-up dates, and impossible dates request
an exact `YYYY-MM-DD`. Calendar operations do not depend on the device timezone.

## Automated test matrix and handoff to Developer 3

Tests remain inside the owned directory. Run the combined suite from the repository:

```sh
npm run typecheck
npm exec vitest -- run --config src/voice/vitest.config.ts
npm run build
```

To integrate into the shared test layout, Developer 3 should move
[voice.test.ts](./voice.test.ts) into `tests/unit/voice.test.ts`, change its relative
voice imports to `../../src/voice/...` and its shared import to
`../../src/shared/contracts`, enable `PARSER_READY` in the existing parser test,
and replace the corresponding voice todos. The original test configuration only
discovers `tests/`; the voice config discovers both locations without changing it.

| Required scenario | Example | Expected result |
|---|---|---|
| English BP | BP 120 over 80 | 120/80 extracted |
| Mixed dictation | ಇವತ್ತು ಲಕ್ಷ್ಮಿ ಅವರಿಗೆ BP 120 by 80, sugar 110 ಇದೆ | Both fields extracted |
| Correct patient | Lakshmi, then Yes | P102 only after confirmation |
| Multiple patients | Laksh | Candidate list; ask patient ID |
| Glucose context | sugar 110 | Ask fasting/random/after food |
| Correction | Change sugar to 115 | Invalidate review and reconfirm |
| Ambiguous values | sugar 110 or 115; BP 120 | Retain previous values; ask specific question |
| Missing follow-up | BP 120/80, sugar 110 random | Ask date, then confirm resolved date |
| Unsupported command | Order a pizza | Give supported command example |
| Premature save | Save visit before review | No action or confirmedVisit |

Additional tests cover Kannada number words, explicit dates, Kolkata midnight,
negation, repeated save suppression, immutable/deterministic processing, patient
rejection, manual-edit guards, recognition permissions, final-result filtering,
unreliable confidence, speech cancellation, no-speech retry, offline engines, audio
gating, and unavailable regional voices. Simulated engine events are **not live
speech recognition**. Real device checks remain manual.

## Browser limitations and manual acceptance

- Use HTTPS or localhost. Recognition availability and microphone permission are
  separate capabilities; `getUserMedia` availability does not guarantee permission.
- Chromium commonly exposes `webkitSpeechRecognition`; support varies across
  devices, browsers, OS versions, and enterprise policies. Firefox typically lacks
  this recognition API. Safari and mobile browsers require device testing.
- Browser recognition commonly uses a remote service and may fail without network
  access. No offline guarantee is made. This module does not upload audio itself.
- Choose `kn-IN`, `hi-IN`, or `en-IN` explicitly for every recognition start.
  Browser locale support varies. Mixed-language accuracy depends on that selected
  engine; the parser only tolerates vocabulary in the transcript it actually returns.
- Speech voice availability is OS/browser dependent and may load asynchronously.
  If no matching regional voice exists, display text. For an English spoken
  fallback, pass `fallback: "english"` and a real `englishFallbackText`; Kannada
  text is never intentionally read through an English voice. Monitor `SpeakResult`.
- Start audio from a user gesture. There is no automatic microphone restart and no
  echo cancellation claim. Use the provided shared gate for both adapters.
- Manually verify on Chrome desktop and Android: real microphone permission allow
  and deny, Kannada and English dictation, offline error, speaker cancellation,
  absence of assistant echo, and the full patient/correction/save flow. Verify actual
  persistence success/failure through the host UI. These live checks are not claimed
  as completed by the automated mock tests.
