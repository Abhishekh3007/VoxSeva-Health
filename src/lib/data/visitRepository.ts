import type { ConfirmedVisit, Visit, VisitRepository } from "../../shared/contracts";
import { supabaseConfiguration, supabaseClient } from "../supabase/client";
import { createLocalVisitRepository } from "./localRepository";
import { createSupabaseVisitRepository } from "./supabaseRepository";

export type { VisitRepository };
export type VisitSubmission = ConfirmedVisit;

export function createVisitRepository(): VisitRepository {
  if (supabaseConfiguration.isMissing) return createLocalVisitRepository();
  return createSupabaseVisitRepository(supabaseClient);
}

export type { ConfirmedVisit, Visit };
