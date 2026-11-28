// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import AuthScreen from "../../src/components/AuthScreen";
import type { Database } from "../../src/lib/supabase/client";

afterEach(cleanup);

function createAuthClient() {
  const auth = {
    signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
    signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    signInWithOAuth: vi.fn().mockResolvedValue({ data: { url: "https://accounts.google.test", provider: "google" }, error: null }),
  };
  return { client: { auth } as unknown as SupabaseClient<Database>, auth };
}

describe("Asha worker authentication", () => {
  it("enforces the eight-character minimum before email sign-in", async () => {
    const { client, auth } = createAuthClient();
    render(<AuthScreen client={client} />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "asha@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "short" } });
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);

    expect((await screen.findByRole("alert")).textContent).toContain("at least 8 characters");
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs in with a valid email and password", async () => {
    const { client, auth } = createAuthClient();
    render(<AuthScreen client={client} />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "asha@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "securepass8" } });
    fireEvent.click(screen.getByRole("button", { name: /Sign in/ }));

    await waitFor(() => expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "asha@example.test",
      password: "securepass8",
    }));
  });

  it("creates an email account and explains email confirmation", async () => {
    const { client, auth } = createAuthClient();
    render(<AuthScreen client={client} />);
    fireEvent.click(screen.getByRole("tab", { name: "Create account" }));
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "asha@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "securepass8" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "securepass8" } });
    fireEvent.click(screen.getByRole("button", { name: /Create account/ }));

    await waitFor(() => expect(auth.signUp).toHaveBeenCalledWith(expect.objectContaining({
      email: "asha@example.test",
      password: "securepass8",
    })));
    expect((await screen.findByRole("status")).textContent).toContain("Check your email");
  });

  it("rejects a mismatched signup confirmation", async () => {
    const { client, auth } = createAuthClient();
    render(<AuthScreen client={client} />);
    fireEvent.click(screen.getByRole("tab", { name: "Create account" }));
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "asha@example.test" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "securepass8" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "different8" } });
    fireEvent.submit(screen.getByLabelText("Confirm password").closest("form")!);

    expect((await screen.findByRole("alert")).textContent).toContain("passwords do not match");
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("starts Google OAuth using the app origin as its callback", async () => {
    const { client, auth } = createAuthClient();
    render(<AuthScreen client={client} />);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    await waitFor(() => expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: window.location.origin },
    }));
  });
});
