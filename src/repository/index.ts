import type { VisitRepository } from "../shared/contracts";
import { createDemoRepository } from "./demo";

const supabaseConfigured = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);

// Developer 2: when supabaseConfigured is true, return the Supabase repository here and
// change the notice.
export function createRepository(): VisitRepository {
  return createDemoRepository();
}

export const storageNotice = supabaseConfigured
  ? "Demo mode: Supabase settings were found, but the connection is not built yet. Records stay in this browser only."
  : "Demo mode: fictional patients. Records stay in this browser only.";
