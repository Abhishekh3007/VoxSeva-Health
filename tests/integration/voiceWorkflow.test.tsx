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
  await waitFor(() => expect(screen.getByRole("button", { name: /Begin visit/ }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: /Begin visit/ }));
}

async function say(text: string) {
  const microphone = screen.getByRole("button", { name: /^(Speak patient name|Start listening|Speak correction or confirmation)$/ });
  fireEvent.click(microphone);
  expect(Recognition.current.lang).toBe("en-IN");
  await act(async () => Recognition.current.deliver(text));
}

async function review() {
  await begin();
  await say("P102");
  await say("Yes");
  await say("BP 120/80, glucose 110, fasting, follow-up 2099-12-04");
  await say("Yes"); // Date confirmation is separate from the summary.
  expect(screen.getByRole("heading", { name: "Review before saving" })).toBeTruthy();
}

describe("real voice engine wired through React and persistence", () => {
  it.each(["IndexedDB", "Supabase SDK with mocked HTTP"])("completes P102 with a voice correction and retrieves the full visit after remount: %s", async mode => {
    const factory = new IDBFactory();
    const connected = connectedFixture();
    const repository = () => mode === "IndexedDB" ? createDemoRepository(factory) : connected.repository();
    const props = { notice: mode, supabaseClient: connected.client };
    const view = render(<App repository={repository()} {...props} />);
    await begin();
    await say("P102");
    await say("Save visit"); // Cannot bypass identity confirmation.
    expect(await repository().listVisits()).toEqual([]);
    await say("Yes");
    await say("BP 120/80, glucose 110, fasting, follow-up 2099-12-04");
    await say("Save visit"); // Cannot bypass date confirmation.
    expect(await repository().listVisits()).toEqual([]);
    await say("Yes");
    await say("Yes"); // Confirm original summary, then invalidate it with a correction.
    await say("Change sugar to 115");
    expect(screen.getByText("120 / 80 mmHg")).toBeTruthy();
    expect(screen.getByText("115 mg/dL")).toBeTruthy();
    expect(screen.getByText("Worker confirmation needed")).toBeTruthy();
    await say("Save visit");
    expect(await repository().listVisits()).toEqual([]);
    await say("Yes");
    await say("Save visit");
    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
    const [saved] = await repository().listVisits("P102");
    expect(saved).toMatchObject({ patientId: "P102", bp: { systolic: 120, diastolic: 80 },
      glucose: { value: 115, unit: "mg/dL" }, glucoseContext: "fasting", followUpDate: "2099-12-04" });
    expect(saved.confirmedAt).toBeTruthy();
    view.unmount();
    render(<App repository={repository()} {...props} />);
    expect(await screen.findByText("1 saved")).toBeTruthy();
    fireEvent.click(screen.getByText(/Recent visits/));
    fireEvent.click(screen.getByRole("button", { name: /Lakshmi.*120\/80/ }));
    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
    expect(screen.getByText(/115 mg\/dL/)).toBeTruthy();
    expect(screen.getByText(/4 Dec 2099|Dec 4, 2099/)).toBeTruthy();
    expect(await repository().getVisit(saved.id)).toEqual(saved);
  });

  it("shows a connected insert error, permits voice correction, and retries without stale values or duplicates", async () => {
    const connected = connectedFixture();
    render(<App repository={connected.repository()} supabaseClient={connected.client} notice="Connected" />);
    await review();
    await say("Yes");
    connected.rejectNextInsert();
    await say("Save visit");
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", expect.stringContaining("row-level security"));
    expect(screen.queryByRole("heading", { name: "Visit Saved Successfully" })).toBeNull();
    expect(connected.rows).toHaveLength(0);
    expect(screen.getByText("Retry saving the same confirmed visit")).toBeTruthy();
    await say("Change sugar to 115");
    expect(screen.queryByText("Retry saving the same confirmed visit")).toBeNull();
    await say("Save visit");
    expect(connected.rows).toHaveLength(0);
    await say("Yes");
    await say("Save visit");
    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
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
    await say("Save visit");
    const retry = await screen.findByRole("button", { name: "Retry saving the same confirmed visit" });
    fireEvent.click(retry);
    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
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
    await say("Save visit");
    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
    view.unmount();
    render(<App {...props()} />);
    expect(await screen.findByText("1 saved")).toBeTruthy();
    expect(screen.getAllByText("Local Demo Mode").length).toBeGreaterThan(0);
    expect(connected.fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use Supabase Connected Mode" }));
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
    await say("Save visit");
    expect(screen.getByRole("button", { name: "Make a correction" }).hasAttribute("disabled")).toBe(true);
    const input = screen.getByLabelText("Manual correction or response");
    expect(input.hasAttribute("disabled")).toBe(true);
    fireEvent.change(input, { target: { value: "Change sugar to 115" } });
    fireEvent.submit(input.closest("form")!);
    expect(save).toHaveBeenCalledTimes(1);
    await act(finishSave);
    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
    expect((await repository.listVisits())[0].glucose?.value).toBe(110);
  });
});
