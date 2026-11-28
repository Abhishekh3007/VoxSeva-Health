// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it } from "vitest";
import App from "../../src/App";
import { createDemoRepository } from "../../src/repository/demo";

afterEach(cleanup);

describe("application startup", () => {
  it("shows the app name, the demo label and the patients without any keys", async () => {
    render(<App repository={createDemoRepository(new IDBFactory())} notice="Demo mode" />);
    expect(screen.getByRole("heading", { name: "VoxSeva Health" })).toBeTruthy();
    expect(screen.getByText("Demo mode")).toBeTruthy();
    expect(await screen.findByText(/Lakshmamma/)).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });
});
