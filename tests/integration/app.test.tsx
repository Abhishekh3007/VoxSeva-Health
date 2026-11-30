// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../src/App";
import { createDemoRepository } from "../../src/repository/demo";
import { connectedFixture } from "../support/connected";
import { begin, type } from "../support/ui";
afterEach(() => { cleanup(); window.localStorage.clear(); vi.restoreAllMocks(); });
describe("startup and access recovery", () => {
  it("retains the team's explicit local-demo fallback after a connected failure", async () => {
    const c = connectedFixture(); c.revoke();
    render(<App repository={c.repository()} localRepository={createDemoRepository(new IDBFactory())} supabaseClient={c.client} notice="Connected" />);
    await screen.findByRole("alert");
    expect(screen.getByRole("button",{name:/^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/}).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button",{name:"ಸ್ಥಳೀಯ ಡೆಮೊ ಆಯ್ಕೆ ಮಾಡಿ"}));
    await begin();
    expect(screen.queryByText("Lakshmi")).toBeNull();
    await type("P102"); expect(screen.queryByText("ಲಕ್ಷ್ಮಿ")).toBeNull();
    await type("yes"); expect(screen.queryByRole("heading",{name:"ಈ ಭೇಟಿಯ ಬಗ್ಗೆ ಹೇಳಿ"})).toBeNull();
  });
  it("retries access without changing mode and never loads the connected roster", async () => {
    const c = connectedFixture(), r = c.repository();
    const check = vi.spyOn(r,"checkAccess").mockRejectedValueOnce(new Error("Connection unavailable")).mockResolvedValue(undefined);
    const roster = vi.spyOn(r,"listPatients");
    render(<App repository={r} supabaseClient={c.client} notice="Connected" />);
    fireEvent.click(await screen.findByRole("button",{name:"ಪ್ರವೇಶ ಮತ್ತು ಇತಿಹಾಸವನ್ನು ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ"}));
    await waitFor(() => expect(screen.getByRole("button",{name:/^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/}).hasAttribute("disabled")).toBe(false));
    expect(check.mock.calls.length).toBeGreaterThan(1); expect(roster).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("offers English with typed fallback but typed confirmation cannot unlock submission", async () => {
    render(<App repository={createDemoRepository(new IDBFactory())} notice="Demo" />);
    await begin("en-IN");
    for (const text of ["P102","Lakshmi","household","None","skip","skip","skip","skip","skip","skip","skip","Confirm details"]) await type(text,"en-IN");
    expect(screen.getByRole("button",{name:"Save visit"}).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/Use the microphone to explicitly confirm/)).toBeTruthy();
  });
});
