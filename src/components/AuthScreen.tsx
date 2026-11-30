import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../lib/supabase/client";
import type { Language } from "../shared/contracts";

interface AuthScreenProps {
  client: SupabaseClient<Database> | null;
  configurationError?: string;
  onUseLocalDemo?: () => void;
}
export default function AuthScreen({ client, configurationError, onUseLocalDemo }: AuthScreenProps) {
  const [language, setLanguage] = useState<Language>("kn-IN");
  const t = (en: string, kn: string) => language === "kn-IN" ? kn : en;
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function signIn(event: FormEvent) {
    event.preventDefault(); setError(""); setBusy(true);
    try {
      if (!client) throw new Error(configurationError ?? "Supabase is not configured.");
      const { error: failure } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (failure) throw failure;
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Sign-in failed"); }
    finally { setBusy(false); }
  }
  return <main className="auth-page" lang={language}><section className="auth-card">
    <h1>VoxSeva Health</h1>
    <label>{t("Language", "ಭಾಷೆ")} <select value={language} onChange={e => setLanguage(e.target.value as Language)}>
      <option value="kn-IN">ಕನ್ನಡ</option><option value="en-IN">English</option>
    </select></label>
    <h2>{t("Approved ASHA worker sign-in", "ಅನುಮೋದಿತ ಆಶಾ ಕಾರ್ಯಕರ್ತೆ ಪ್ರವೇಶ")}</h2>
    <p>{t("Connected mode requires an active, administrator-approved ASHA account. Ask your administrator for access. Patients have no accounts.",
      "ಸಂಪರ್ಕಿತ ಮೋಡ್‌ಗೆ ನಿರ್ವಾಹಕರಿಂದ ಅನುಮೋದಿತ ಸಕ್ರಿಯ ಆಶಾ ಖಾತೆ ಅಗತ್ಯ. ಪ್ರವೇಶಕ್ಕಾಗಿ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ. ರೋಗಿಗಳಿಗೆ ಖಾತೆಗಳಿಲ್ಲ.")}</p>
    <form className="auth-form" onSubmit={e => void signIn(e)}>
      <label htmlFor="auth-email">{t("Email address", "ಇಮೇಲ್ ವಿಳಾಸ")}</label>
      <input id="auth-email" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} />
      <label htmlFor="auth-password">{t("Password", "ಪಾಸ್‌ವರ್ಡ್")}</label>
      <input id="auth-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} />
      <button className="button button-primary" disabled={busy}>{t("Sign in", "ಪ್ರವೇಶಿಸಿ")}</button>
    </form>
    {(error || configurationError) && <p role="alert">{error || configurationError}</p>}
    {onUseLocalDemo && <button className="button button-outline" onClick={onUseLocalDemo}>{t("Choose fictional Local Demo Mode (no keys)", "ಕಲ್ಪಿತ ಸ್ಥಳೀಯ ಡೆಮೊ ಆಯ್ಕೆ ಮಾಡಿ (ಕೀ ಬೇಡ)")}</button>}
  </section></main>;
}
