// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AuthScreen from "../../src/components/AuthScreen";
import { connectedFixture } from "../support/connected";
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("offers only sign-in for approved workers with Kannada default and English selectable", async () => {
  const c = connectedFixture(), signIn = vi.spyOn(c.client.auth, "signInWithPassword").mockResolvedValue({ data: { user: c.session.user, session: c.session }, error: null });
  render(<AuthScreen client={c.client} onUseLocalDemo={() => {}} />);
  expect(screen.getByRole("heading", { name: "ಅನುಮೋದಿತ ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಪ್ರವೇಶ" })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "en-IN" } });
  expect(screen.queryByText(/Create account|Continue with Google/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "approved@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith({ email: "approved@example.test", password: "password123" }));
});
