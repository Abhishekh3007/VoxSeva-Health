import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
          client_submission_id: string;
          verified_at: string;
          created_at: string;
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
    Functions: Record<string, never>;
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

export const supabaseClient: SupabaseClient<Database> | null =
  url && publishableKey
    ? createClient<Database>(url, publishableKey, {
        auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
      })
    : null;

export type { Json };
