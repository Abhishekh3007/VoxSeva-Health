import { useState } from "react";
import type { FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/supabase/client";

type AuthMode = "signin" | "signup";

interface AuthScreenProps {
  client: SupabaseClient<Database> | null;
  configurationError?: string;
  onUseLocalDemo?: () => void;
}

export default function AuthScreen({ client, configurationError, onUseLocalDemo }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const submitCredentials = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setStatus("");
    if (!client) {
      setError(configurationError ?? "Supabase is not configured. Choose Local Demo Mode or add both public settings.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (mode === "signup" && password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await client.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setStatus("Account created. Check your email to confirm your address, then sign in.");
        } else {
          setStatus("Account created. Opening your workspace…");
        }
      } else {
        const { error: signInError } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    setError("");
    setStatus("");
    if (!client) {
      setError(configurationError ?? "Supabase is not configured. Choose Local Demo Mode or add both public settings.");
      return;
    }
    setBusy(true);
    try {
      const { error: oauthError } = await client.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (oauthError) throw oauthError;
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : "Google sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError("");
    setStatus("");
  };

  return (
    <main className="auth-page">
      <header className="auth-brand" aria-label="VoxSeva Health">
        <span className="brand-mark" aria-hidden="true">v</span>
        <span><strong>VoxSeva</strong><small>community health</small></span>
      </header>

      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-mark" aria-hidden="true">✦</div>
        <span className="eyebrow green-eyebrow">ASHA WORKER WORKSPACE</span>
        <p className="storage-badge storage-connected">Supabase Connected Mode · Sign-in required</p>
        <h1 id="auth-title">{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
        <p className="auth-intro">Sign in to securely continue your voice-first visit documentation.</p>

        <div className="auth-tabs" role="tablist" aria-label="Account options">
          <button type="button" role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "auth-tab auth-tab-active" : "auth-tab"} onClick={() => switchMode("signin")}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "auth-tab auth-tab-active" : "auth-tab"} onClick={() => switchMode("signup")}>Create account</button>
        </div>

        <button className="google-button" type="button" onClick={() => void signInWithGoogle()} disabled={busy}>
          <span className="google-g" aria-hidden="true">G</span>
          Continue with Google
        </button>
        <div className="auth-divider"><span>or continue with email</span></div>

        <form className="auth-form" onSubmit={(event) => void submitCredentials(event)}>
          <label htmlFor="auth-email">Email address</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            required
          />
          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 8 characters"
            minLength={8}
            required
          />
          {mode === "signup" && (
            <>
              <label htmlFor="auth-confirm-password">Confirm password</label>
              <input
                id="auth-confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Enter your password again"
                minLength={8}
                required
              />
            </>
          )}
          {error && <p className="auth-message auth-error" role="alert">{error}</p>}
          {status && <p className="auth-message auth-status" role="status">{status}</p>}
          <button className="button button-primary auth-submit" type="submit" disabled={busy || !client}>
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
            <span aria-hidden="true">→</span>
          </button>
        </form>

        {!client && configurationError && <p className="auth-message auth-error" role="alert">{configurationError}</p>}
        {onUseLocalDemo && (
          <button type="button" className="local-demo-link" onClick={onUseLocalDemo}>
            Continue with Local Demo Mode
          </button>
        )}
        <p className="auth-privacy">Fictional patient data only · Voice recordings are never stored.</p>
      </section>
      <footer className="auth-footer">VoxSeva Health · Fictional data prototype · Not for clinical use</footer>
    </main>
  );
}
