import type { SupabaseClient } from "@supabase/supabase-js";
import type { Patient, Visit, VisitRepository } from "../../shared/contracts";
import { validateVisit } from "../../shared/validateVisit";
import { VerificationRequiredError } from "../../shared/submissionError";
import type { Database, Json } from "../supabase/client";

type VisitRow = Database["public"]["Tables"]["visits"]["Row"];

function databaseMessage(error: { message: string; code?: string }): string {
  if (error.code === "23505") return "This visit submission was already saved.";
  if (error.code === "23503") return "The selected patient is not available in the connected database.";
  return error.message;
}

function toVisit(row: VisitRow): Visit {
  return {
    id: row.id,
    submissionId: row.client_submission_id,
    patientId: row.patient_id,
    visitDate: row.visit_date,
    ...(row.bp_systolic !== null && row.bp_diastolic !== null
      ? { bp: { systolic: row.bp_systolic, diastolic: row.bp_diastolic } }
      : {}),
    ...(row.glucose_value !== null
      ? { glucose: { value: row.glucose_value, unit: "mg/dL" as const } }
      : {}),
    ...(row.glucose_context === "fasting" || row.glucose_context === "random" || row.glucose_context === "after-food"
      ? { glucoseContext: row.glucose_context }
      : {}),
    ...(row.follow_up_date ? { followUpDate: row.follow_up_date } : {}),
    ...(row.visit_notes ? { visitNotes: row.visit_notes } : {}),
    confirmedAt: row.verified_at,
    savedAt: row.created_at,
    ...(row.category ? { category: row.category } : {}),
    ...Object.fromEntries(["observations", "counselling", "services", "referral", "accompaniment"].flatMap(key => {
      const value = row[key as keyof VisitRow];
      return value ? [[key, value]] : [];
    })),
    ...(row.correction_of ? { correctionOf: row.correction_of } : {}),
    ...(row.verification_id ? { verificationId: row.verification_id, confirmationSource: "voice" as const } : {}),
  };
}

export function createSupabaseVisitRepository(client: SupabaseClient<Database> | null): VisitRepository {
  async function requireUser(): Promise<string> {
    if (!client) {
      throw new Error(
        "Supabase is partially configured. Set both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, or choose Local Demo Mode.",
      );
    }
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw new Error(`Could not check Supabase authentication: ${sessionError.message}`);
    const user = sessionData.session?.user;
    if (!user || user.is_anonymous) {
      throw new Error("Sign in with your Asha worker account to access Supabase visits.");
    }
    return user.id;
  }

  async function checkAccess(): Promise<void> {
    await requireUser();
    const { data, error } = await client!.rpc("is_active_asha", {});
    if (error) throw new Error(error.message);
    if (data !== true) throw new Error("Active ASHA membership required. Ask your administrator to approve your worker account.");
  }

  return {
    mode: "supabase",
    checkAccess,
    async resolvePatientId(id) {
      await requireUser();
      const { data, error } = await client!.rpc("resolve_registry_patient", { p_id: id });
      if (error) throw new Error(error.message);
      return data === true;
    },
    async verifyPatient(id, name, submissionId) {
      await requireUser();
      const { data, error } = await client!.rpc("verify_registry_patient", { p_id: id, p_name: name, p_submission_id: submissionId });
      if (error) throw new Error(error.message);
      return data as unknown as { patient: Patient; verificationId: string } | null;
    },
    async listPatients() { throw new Error("Registry browsing is disabled. Verify one patient ID and name."); },
    async searchPatients() { throw new Error("Registry browsing is disabled. Verify one patient ID and name."); },
    async getPatient() { throw new Error("Registry browsing is disabled. Verify one patient ID and name."); },

    async saveVisit(input) {
      const visit = validateVisit(input);
      if (!client) throw new Error("Supabase client is not configured.");
      await requireUser();
      const { data, error } = await client.rpc("submit_verified_visit", { p_visit: visit as unknown as Json })
        .abortSignal(AbortSignal.timeout(20_000));

      if (error) {
        if (error.code === "42501" && error.message === "Valid worker and patient verification required") {
          throw new VerificationRequiredError(error.message);
        }
        throw new Error(`Could not save visit: ${databaseMessage(error)}`);
      }
      if (!data) throw new Error("Supabase accepted the visit without returning its saved record.");
      return toVisit(data);
    },

    async listVisits(patientId) {
      await checkAccess();
      if (!client) throw new Error("Supabase client is not configured.");
      let query = client
        .from("visits")
        .select("*")
        .order("visit_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (patientId) query = query.eq("patient_id", patientId);
      const { data, error } = await query;
      if (error) throw new Error(`Could not load saved visits: ${error.message}`);
      return data.map(toVisit);
    },

    async getVisit(id) {
      await checkAccess();
      if (!client) throw new Error("Supabase client is not configured.");
      const { data, error } = await client.from("visits").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not load saved visit: ${error.message}`);
      return data ? toVisit(data) : null;
    },
  };
}
