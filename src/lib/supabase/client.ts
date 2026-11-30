import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isSecretKey } from "../../shared/secretKey";

type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      patients: {
        Row: { id: string; name: string; village: string; created_at: string };
        Insert: { id: string; name: string; village: string; created_at?: string };
        Update: { id?: string; name?: string; village?: string; created_at?: string };
        Relationships: [];
      };
      visits: {
        Row: {
          id: string;
          owner_id: string;
          patient_id: string;
          visit_date: string;
          bp_systolic: number | null;
          bp_diastolic: number | null;
          glucose_value: number | null;
          glucose_context: string | null;
          follow_up_date: string | null;
          visit_notes: string | null;
          client_submission_id: string;
          verified_at: string;
          created_at: string;
          category: "household" | "maternal-newborn" | "immunisation" | null;
          observations: string | null;
          counselling: string | null;
          services: string | null;
          referral: string | null;
          accompaniment: string | null;
          correction_of: string | null;
          verification_id: string | null;
          request_payload: Json | null;
        };
        Insert: {
          id?: string;
          owner_id: string;
          patient_id: string;
          visit_date: string;
          bp_systolic?: number | null;
          bp_diastolic?: number | null;
          glucose_value?: number | null;
          glucose_context?: string | null;
          follow_up_date?: string | null;
          visit_notes?: string | null;
          client_submission_id: string;
          verified_at: string;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "visits_patient_id_fkey";
            columns: ["patient_id"];
            isOneToOne: false;
            referencedRelation: "patients";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_active_asha: { Args: Record<string, never>; Returns: boolean };
      resolve_registry_patient: { Args: { p_id: string }; Returns: boolean };
      verify_registry_patient: { Args: { p_id: string; p_name: string; p_submission_id: string }; Returns: Json };
      submit_verified_visit: { Args: { p_visit: Json }; Returns: Database["public"]["Tables"]["visits"]["Row"] };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfiguration = {
  hasUrl: Boolean(url),
  hasPublishableKey: Boolean(publishableKey),
  isComplete: Boolean(url && publishableKey),
  isMissing: !url && !publishableKey,
};

function initializeClient(): { client: SupabaseClient<Database> | null; error?: string } {
  if (!url || !publishableKey) return { client: null };
  try {
    if (isSecretKey(publishableKey)) throw new Error("Use a browser-safe publishable key.");
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Use an HTTP or HTTPS project URL.");
    return { client: createClient<Database>(url, publishableKey, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
    }) };
  } catch {
    return { client: null, error: "Supabase configuration is invalid. Check the project URL and browser-safe publishable key, or choose Local Demo Mode." };
  }
}

const initialized = initializeClient();
export const supabaseClient = initialized.client;
export const supabaseInitializationError = initialized.error;

export type { Json };
