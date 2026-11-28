// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import App from "../../src/App";
import { createDemoRepository } from "../../src/repository/demo";

afterEach(cleanup);

describe("application startup", () => {
  it("shows the welcome workflow, local mode, and fictional patient matches", async () => {
    render(<App repository={createDemoRepository(new IDBFactory())} notice="Demo mode" />);
    expect(screen.getByRole("heading", { name: "Your voice. Clear care notes." })).toBeTruthy();
    expect(screen.getAllByText("Local Demo Mode").length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole("button", { name: /Begin visit/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Begin visit/ }));
    expect(await screen.findByText("Lakshmi")).toBeTruthy();
    expect(screen.getByText("P102")).toBeTruthy();
  });

  it("completes a manually entered visit and only shows success after IndexedDB saves it", async () => {
    const repository = createDemoRepository(new IDBFactory());
    const { unmount } = render(<App repository={repository} notice="Demo mode" />);
    await waitFor(() => expect(screen.getByRole("button", { name: /Begin visit/ }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: /Begin visit/ }));
    const patient = await screen.findByRole("button", { name: /Lakshmi/ });
    fireEvent.click(patient);
    fireEvent.click(await screen.findByRole("button", { name: /Lakshmi/ }));

    const send = (text: string) => {
      const input = screen.getByLabelText("Manual correction or response");
      fireEvent.change(input, { target: { value: text } });
      fireEvent.submit(input.closest("form")!);
    };

    send("BP 120 by 80, sugar 110, fasting, follow-up 2099-12-04");
    send("Yes");
    expect(screen.getByRole("heading", { name: "Review before saving" })).toBeTruthy();
    send("Yes");
    send("Save visit");

    expect(await screen.findByRole("heading", { name: "Visit Saved Successfully" })).toBeTruthy();
    expect(await repository.listVisits("P102")).toHaveLength(1);
    unmount();

    render(<App repository={repository} notice="Demo mode" />);
    expect(await screen.findByText("1 saved")).toBeTruthy();
  });
});
