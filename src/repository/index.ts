import type { VisitRepository } from "../shared/contracts";
import { supabaseConfiguration } from "../lib/supabase/client";
import { createLocalVisitRepository } from "../lib/data/localRepository";
import { createSupabaseVisitRepository } from "../lib/data/supabaseRepository";
import { supabaseClient } from "../lib/supabase/client";

export function createRepository(): VisitRepository {
  if (supabaseConfiguration.isMissing) return createLocalVisitRepository();
  return createSupabaseVisitRepository(supabaseClient);
}

export const storageNotice = supabaseConfiguration.isMissing
  ? "Local Demo Mode"
  : supabaseConfiguration.isComplete
    ? "Supabase Connected Mode"
    : "Supabase configuration is incomplete. Set both public settings or choose Local Demo Mode.";
