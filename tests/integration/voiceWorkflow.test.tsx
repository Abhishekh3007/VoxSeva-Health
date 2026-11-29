// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createDemoRepository } from "../../src/repository/demo";
import type { RecognitionEngine } from "../../src/voice/speech";
import { connectedFixture } from "../support/connected";

class Recognition implements RecognitionEngine {
  static current: Recognition;
  lang = ""; continuous = false; interimResults = false; maxAlternatives = 1;
  onstart: RecognitionEngine["onstart"] = null;
  onend: RecognitionEngine["onend"] = null;
  onresult: RecognitionEngine["onresult"] = null;
  onerror: RecognitionEngine["onerror"] = null;
  start() { Recognition.current = this; this.onstart?.(); }
  stop() { this.onend?.(); }
  abort() { this.onend?.(); }
  deliver(transcript: string) {
    this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript }, length: 1 }] });
    this.onend?.();
  }
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("SpeechRecognition", Recognition);
  vi.stubGlobal("isSecureContext", true);
});
afterEach(() => { cleanup(); window.localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function begin() {
  await waitFor(() => expect(screen.getByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ }));
}

async function say(text: string) {
  const microphone = screen.getByRole("button", { name: /^(ರೋಗಿಯ ಐಡಿ ಹೇಳಿ|ಮಾತನಾಡಲು ಒತ್ತಿ|ತಿದ್ದುಪಡಿ ಅಥವಾ ದೃಢೀಕರಣ ಹೇಳಿ)$/ });
  fireEvent.click(microphone);
  expect(Recognition.current.lang).toBe("kn-IN");
  await act(async () => Recognition.current.deliver(text));
}

async function review() {
  await begin();
  await say("P102");
  await say("Yes");
  await say("BP 120/80, glucose 110, fasting, follow-up 2099-12-04");
  await say("Yes"); // Date confirmation is separate from the summary.
  expect(screen.getByRole("heading", { name: "ಉಳಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ" })).toBeTruthy();
}

describe("simulated speech events wired through React and persistence", () => {
  it.each(["IndexedDB", "Supabase SDK with mocked HTTP"])("completes P102 with a voice correction and retrieves the full visit after remount: %s", async mode => {
    const factory = new IDBFactory();
    const connected = connectedFixture();
    const repository = () => mode === "IndexedDB" ? createDemoRepository(factory) : connected.repository();
    const props = { notice: mode, supabaseClient: connected.client };
    const view = render(<App repository={repository()} {...props} />);
    await begin();
    await say("ರೋಗಿಯ ಐಡಿ ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು");
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ"); // Cannot bypass identity confirmation.
    expect(await repository().listVisits()).toEqual([]);
    await say("ಹೌದು");
    await say("ಬಿಪಿ ನೂರ ಇಪ್ಪತ್ತು ಬೈ ಎಂಬತ್ತು, ಶುಗರ್ ನೂರ ಹತ್ತು, ಖಾಲಿ ಹೊಟ್ಟೆ, ಮುಂದಿನ ಭೇಟಿ 2099-12-04");
    await say("ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ");
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ"); // Cannot bypass date confirmation.
    expect(await repository().listVisits()).toEqual([]);
    await say("Yes");
    await say("Yes"); // Confirm original summary, then invalidate it with a correction.
    await say("ಶುಗರ್ ನೂರ ಹದಿನೈದು ಮಾಡು");
    expect(screen.getByText("120 / 80 mmHg")).toBeTruthy();
    expect(screen.getByText("115 mg/dL")).toBeTruthy();
    expect(screen.getByText("ಖಾಲಿ ಹೊಟ್ಟೆ")).toBeTruthy();
    expect(screen.queryByText("fasting")).toBeNull();
    expect(screen.getByText("ಆರೋಗ್ಯ ಕಾರ್ಯಕರ್ತೆಯ ದೃಢೀಕರಣ ಅಗತ್ಯ")).toBeTruthy();
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(await repository().listVisits()).toEqual([]);
    await say("Yes");
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    const [saved] = await repository().listVisits("P102");
    expect(saved).toMatchObject({ patientId: "P102", bp: { systolic: 120, diastolic: 80 },
      glucose: { value: 115, unit: "mg/dL" }, glucoseContext: "fasting", followUpDate: "2099-12-04", visitNotes: "ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ" });
    expect(saved.confirmedAt).toBeTruthy();
    view.unmount();
    render(<App repository={repository()} {...props} />);
    expect(await screen.findByText("1 ಉಳಿದಿವೆ")).toBeTruthy();
    fireEvent.click(screen.getByText(/ಇತ್ತೀಚಿನ ಭೇಟಿಗಳು/));
    fireEvent.click(screen.getByRole("button", { name: /Lakshmi.*120\/80/ }));
    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    expect(screen.getByText(/115 mg\/dL/)).toBeTruthy();
    expect(screen.getByText(/2099/)).toBeTruthy();
    expect(await repository().getVisit(saved.id)).toEqual(saved);
    expect(screen.getByText("ಟಿಪ್ಪಣಿ ರೋಗಿಗೆ ದಣಿವು ಇದೆ")).toBeTruthy();
  });

  it("shows a connected insert error, permits voice correction, and retries without stale values or duplicates", async () => {
    const connected = connectedFixture();
    render(<App repository={connected.repository()} supabaseClient={connected.client} notice="Connected" />);
    await review();
    await say("Yes");
    connected.rejectNextInsert();
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("row-level security"));
    expect(screen.queryByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeNull();
    expect(connected.rows).toHaveLength(0);
    expect(screen.getByText("ಇದೇ ದೃಢಪಡಿಸಿದ ಭೇಟಿಯನ್ನು ಮತ್ತೆ ಉಳಿಸಿ")).toBeTruthy();
    await say("Change sugar to 115");
    expect(screen.queryByText("ಇದೇ ದೃಢಪಡಿಸಿದ ಭೇಟಿಯನ್ನು ಮತ್ತೆ ಉಳಿಸಿ")).toBeNull();
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(connected.rows).toHaveLength(0);
    await say("Yes");
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    expect(connected.rows).toHaveLength(1);
    expect(connected.rows[0].glucose_value).toBe(115);
    const inserts = connected.fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    const ids = inserts.map(([, init]) => JSON.parse(String(init?.body)).client_submission_id);
    expect(new Set(ids).size).toBe(1);
  });

  it("retains the same submission when retrying a failed save without edits", async () => {
    const connected = connectedFixture();
    render(<App repository={connected.repository()} supabaseClient={connected.client} notice="Connected" />);
    await review();
    await say("Yes");
    connected.rejectNextInsert();
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    const retry = await screen.findByRole("button", { name: "ಇದೇ ದೃಢಪಡಿಸಿದ ಭೇಟಿಯನ್ನು ಮತ್ತೆ ಉಳಿಸಿ" });
    fireEvent.click(retry);
    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    expect(connected.rows).toHaveLength(1);
  });

  it("retains an explicit local-mode choice and its complete visit across remount with Supabase configured", async () => {
    const factory = new IDBFactory();
    const connected = connectedFixture();
    vi.spyOn(connected.client.auth, "getSession").mockResolvedValue({ data: { session: null }, error: null });
    const props = () => ({ repository: connected.repository(), localRepository: createDemoRepository(factory), supabaseClient: connected.client, notice: "Connected" });
    const view = render(<App {...props()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue with Local Demo Mode" }));
    await review();
    await say("Change sugar to 115");
    await say("Yes");
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    view.unmount();
    render(<App {...props()} />);
    expect(await screen.findByText("1 ಉಳಿದಿವೆ")).toBeTruthy();
    expect(screen.getAllByText("ಸ್ಥಳೀಯ ಡೆಮೊ").length).toBeGreaterThan(0);
    expect(connected.fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "ಸುಪಾಬೇಸ್ ಸಂಪರ್ಕಿತ ಮೋಡ್ ಬಳಸಿ" }));
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeTruthy();
  });

  it("blocks turns and navigation while a confirmed visit is being saved", async () => {
    const repository = createDemoRepository(new IDBFactory());
    const persist = repository.saveVisit.bind(repository);
    let finishSave!: () => Promise<void>;
    const save = vi.spyOn(repository, "saveVisit").mockImplementation(visit => new Promise(resolve => {
      finishSave = async () => resolve(await persist(visit));
    }));
    render(<App repository={repository} notice="Demo" />);
    await review();
    await say("Yes");
    await say("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");
    expect(screen.getByRole("button", { name: "ತಿದ್ದುಪಡಿ ಮಾಡಿ" }).hasAttribute("disabled")).toBe(true);
    const input = screen.getByLabelText("ಟೈಪ್ ಮೂಲಕ ಉತ್ತರ ಅಥವಾ ತಿದ್ದುಪಡಿ");
    expect(input.hasAttribute("disabled")).toBe(true);
    fireEvent.change(input, { target: { value: "Change sugar to 115" } });
    fireEvent.submit(input.closest("form")!);
    expect(save).toHaveBeenCalledTimes(1);
    await act(finishSave);
    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    expect((await repository.listVisits())[0].glucose?.value).toBe(110);
  });
});
