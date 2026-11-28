import type { SupabaseClient } from "@supabase/supabase-js";
import type { Patient, Visit, VisitRepository } from "../../shared/contracts";
import { validateVisit } from "../../shared/validateVisit";
import type { Database } from "../supabase/client";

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
    confirmedAt: row.verified_at,
    savedAt: row.created_at,
  };
}

function toPatient(row: { id: string; name: string; village: string }): Patient {
  return { id: row.id, name: row.name, nameEn: row.name, village: row.village };
}

export function createSupabaseVisitRepository(client: SupabaseClient<Database> | null): VisitRepository {
  let signingIn: Promise<string> | null = null;

  async function requireUser(): Promise<string> {
    if (!client) {
      throw new Error(
        "Supabase is partially configured. Set both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, or choose Local Demo Mode.",
      );
    }
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw new Error(`Could not check Supabase authentication: ${sessionError.message}`);
    if (sessionData.session) return sessionData.session.user.id;

    if (!signingIn) {
      signingIn = client.auth.signInAnonymously().then(({ data, error }) => {
        if (error) {
          throw new Error(
            `Anonymous Supabase sign-in failed: ${error.message}. Enable Anonymous Sign-Ins in the Supabase project's Auth settings.`,
          );
        }
        if (!data.user) throw new Error("Supabase anonymous sign-in completed without an authenticated user.");
        return data.user.id;
      });
    }
    try {
      return await signingIn;
    } finally {
      signingIn = null;
    }
  }

  async function listPatients(): Promise<Patient[]> {
    await requireUser();
    if (!client) throw new Error("Supabase client is not configured.");
    const { data, error } = await client.from("patients").select("id,name,village").order("name");
    if (error) throw new Error(`Could not load fictional patients: ${error.message}`);
    return data.map(toPatient);
  }

  async function loadVisitBySubmission(ownerId: string, submissionId: string): Promise<Visit | null> {
    if (!client) throw new Error("Supabase client is not configured.");
    const { data, error } = await client
      .from("visits")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("client_submission_id", submissionId)
      .maybeSingle();
    if (error) throw new Error(`Could not retrieve the existing visit: ${databaseMessage(error)}`);
    return data ? toVisit(data) : null;
  }

  return {
    mode: "supabase",

    async listPatients() {
      return listPatients();
    },

    async searchPatients(query) {
      const patients = await listPatients();
      const folded = query.trim().normalize("NFC").toLowerCase();
      return patients.filter(
        (patient) =>
          patient.name.normalize("NFC").toLowerCase().includes(folded) ||
          patient.nameEn.normalize("NFC").toLowerCase().includes(folded),
      );
    },

    async getPatient(id) {
      const patients = await listPatients();
      return patients.find((patient) => patient.id === id) ?? null;
    },

    async saveVisit(input) {
      const visit = validateVisit(input);
      if (!client) throw new Error("Supabase client is not configured.");
      const ownerId = await requireUser();
      const { data, error } = await client
        .from("visits")
        .insert({
          owner_id: ownerId,
          patient_id: visit.patientId,
          visit_date: visit.visitDate,
          bp_systolic: visit.bp?.systolic ?? null,
          bp_diastolic: visit.bp?.diastolic ?? null,
          glucose_value: visit.glucose?.value ?? null,
          glucose_context: visit.glucoseContext ?? null,
          follow_up_date: visit.followUpDate ?? null,
          client_submission_id: visit.submissionId,
          verified_at: visit.confirmedAt,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") {
          const existing = await loadVisitBySubmission(ownerId, visit.submissionId);
          if (existing) return existing;
        }
        throw new Error(`Could not save visit: ${databaseMessage(error)}`);
      }
      if (!data) throw new Error("Supabase accepted the visit without returning its saved record.");
      return toVisit(data);
    },

    async listVisits(patientId) {
      await requireUser();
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
      await requireUser();
      if (!client) throw new Error("Supabase client is not configured.");
      const { data, error } = await client.from("visits").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not load saved visit: ${error.message}`);
      return data ? toVisit(data) : null;
    },
  };
}
