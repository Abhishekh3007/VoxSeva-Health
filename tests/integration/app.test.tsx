// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import App from "../../src/App";
import { createDemoRepository } from "../../src/repository/demo";

afterEach(cleanup);

describe("application startup", () => {
  it("keeps English available and updates the active conversation language", async () => {
    render(<App repository={createDemoRepository(new IDBFactory())} notice="Demo mode" />);
    fireEvent.change(screen.getByRole("combobox", { name: "ಭಾಷೆ" }), { target: { value: "en-IN" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /^Begin visit/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /^Begin visit/ }));
    expect(screen.getByText("Welcome! Say the registered patient's ID, for example P102.")).toBeTruthy();
    expect(screen.getByLabelText("Manual correction or response")).toBeTruthy();
  });
  it("shows the welcome workflow, local mode, and fictional patient matches", async () => {
    render(<App repository={createDemoRepository(new IDBFactory())} notice="Demo mode" />);
    expect((screen.getByRole("combobox", { name: "ಭಾಷೆ" }) as HTMLSelectElement).value).toBe("kn-IN");
    expect(screen.getByRole("heading", { name: "ಹೊಸ ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ" })).toBeTruthy();
    expect(screen.getAllByText("ಸ್ಥಳೀಯ ಡೆಮೊ").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ }));
    expect(await screen.findByText("Lakshmi")).toBeTruthy();
    expect(screen.getByText("P102")).toBeTruthy();
  });

  it("completes a manually entered visit and only shows success after IndexedDB saves it", async () => {
    const repository = createDemoRepository(new IDBFactory());
    const { unmount } = render(<App repository={repository} notice="Demo mode" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /^ಭೇಟಿ ಪ್ರಾರಂಭಿಸಿ/ }));
    const patient = await screen.findByRole("button", { name: /Lakshmi/ });
    fireEvent.click(patient);
    fireEvent.click(await screen.findByRole("button", { name: /Lakshmi/ }));

    const send = (text: string) => {
      const input = screen.getByLabelText("ಟೈಪ್ ಮೂಲಕ ಉತ್ತರ ಅಥವಾ ತಿದ್ದುಪಡಿ");
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    };

    send("BP 120 by 80, sugar 110, fasting, follow-up 2099-12-04");
    send("Yes");
    expect(screen.getByRole("heading", { name: "ಉಳಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ" })).toBeTruthy();
    send("Yes");
    send("ಭೇಟಿಯ ವಿವರಗಳನ್ನು ಉಳಿಸಿ");

    expect(await screen.findByRole("heading", { name: "ಭೇಟಿಯ ವಿವರಗಳು ಉಳಿದಿವೆ" })).toBeTruthy();
    expect(await repository.listVisits("P102")).toHaveLength(1);
    unmount();

    render(<App repository={repository} notice="Demo mode" />);
    expect(await screen.findByText("1 ಉಳಿದಿವೆ")).toBeTruthy();
  });
});
