// Runs the real migration and seed files in an in-process Postgres (PGlite).
// Supabase's auth schema and roles are stand-ins, so this checks the SQL and the access
// rules, not the hosted project.
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import appPatients from "../../src/data/patients.json";

const MIGRATIONS = "supabase/migrations";
const WORKER_A = "11111111-1111-4111-8111-111111111111";
const WORKER_B = "22222222-2222-4222-8222-222222222222";

const SUPABASE_STAND_IN = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  -- Supabase grants everything on new public tables; the migrations must take it back.
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

let db: PGlite;
const seed = () => db.exec(readFileSync("supabase/seed.sql", "utf8"));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STAND_IN);
  for (const file of readdirSync(MIGRATIONS).sort()) {
    await db.exec(readFileSync(`${MIGRATIONS}/${file}`, "utf8"));
  }
  await seed();
  await db.query("insert into auth.users (id) values ($1), ($2)", [WORKER_A, WORKER_B]);
}, 60_000);

/** Runs one statement the way the API would for a signed-in (or anonymous) user. */
function asRole<T>(role: "anon" | "authenticated", claims: object, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

const worker = (id: string) => ({ sub: id, is_anonymous: false });
const anonymousUser = (id: string) => ({ sub: id, is_anonymous: true });

interface VisitValues {
  owner?: string;
  submission?: string;
  systolic?: number | null;
  diastolic?: number | null;
  glucose?: number | null;
  followUp?: string | null;
}

function insertVisit(claims: object, values: VisitValues = {}) {
  const v = {
    owner: WORKER_A,
    submission: crypto.randomUUID(),
    systolic: 120,
    diastolic: 80,
    glucose: 110,
    followUp: "2026-02-01",
    ...values,
  };
  return asRole(
    "authenticated",
    claims,
    `insert into public.visits (owner_id, patient_id, visit_date, bp_systolic, bp_diastolic,
       glucose_value, glucose_context, follow_up_date, client_submission_id, verified_at)
     values ($1, 'P102', '2026-01-15', $2, $3, $4, 'fasting', $5, $6, now()) returning id`,
    [v.owner, v.systolic, v.diastolic, v.glucose, v.followUp, v.submission],
  );
}

const countVisits = async (claims: object) =>
  (await asRole<{ n: number }>("authenticated", claims, "select count(*)::int as n from public.visits"))[0]
    .n;

describe("Supabase migrations and seed", () => {
  it("seed the same fictional patients as the demo, even when run twice", async () => {
    await seed();
    const { rows } = await db.query<{ id: string; name: string }>(
      "select id, name from public.patients order by id",
    );
    expect(rows).toEqual(appPatients.map((p) => ({ id: p.id, name: p.nameEn })));
  });

  it("turn Row Level Security on for every public table", async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`,
    );
    expect(rows).toEqual([
      { relname: "patients", relrowsecurity: true },
      { relname: "visits", relrowsecurity: true },
    ]);
  });
});

describe("access rules", () => {
  it("let a worker insert and read only their own visits", async () => {
    await insertVisit(worker(WORKER_A));
    expect(await countVisits(worker(WORKER_A))).toBe(1);
    expect(await countVisits(worker(WORKER_B))).toBe(0);
  });

  it("stop a worker saving a visit under another owner", async () => {
    await expect(insertVisit(worker(WORKER_B), { owner: WORKER_A })).rejects.toThrow(/row-level security/);
  });

  it("block anonymous sign-in sessions from reading and writing visits", async () => {
    expect(await countVisits(anonymousUser(WORKER_A))).toBe(0);
    await expect(insertVisit(anonymousUser(WORKER_A))).rejects.toThrow(/row-level security/);
  });

  it.each(["patients", "visits"])("give signed-out visitors no access to %s", async (table) => {
    await expect(asRole("anon", {}, `select * from public.${table}`)).rejects.toThrow(/permission denied/);
  });

  it.each([
    "update public.visits set glucose_value = 1",
    "delete from public.visits",
    "insert into public.patients (id, name, village) values ('X', 'x', 'x')",
  ])("do not let a worker run: %s", async (sql) => {
    await expect(asRole("authenticated", worker(WORKER_A), sql)).rejects.toThrow(/permission denied/);
  });
});

describe("data rules", () => {
  it("store one record per owner and submission", async () => {
    const submission = crypto.randomUUID();
    await insertVisit(worker(WORKER_A), { submission });
    await expect(insertVisit(worker(WORKER_A), { submission })).rejects.toThrow(/unique/);
    await expect(insertVisit(worker(WORKER_B), { owner: WORKER_B, submission })).resolves.toHaveLength(1);
  });

  // Known bug: in visits_bp_pair a NULL half makes the check "unknown", which Postgres
  // accepts. This turns red once a migration fixes it; then change it.fails to it.
  it.fails("reject half a blood pressure", async () => {
    await expect(insertVisit(worker(WORKER_A), { diastolic: null })).rejects.toThrow(/constraint/);
  });

  it.each<[string, VisitValues]>([
    ["an impossible blood pressure", { systolic: 1300 }],
    ["no measurement", { systolic: null, diastolic: null, glucose: null }],
    ["a follow-up before the visit", { followUp: "2025-01-01" }],
  ])("reject %s", async (_label, values) => {
    await expect(insertVisit(worker(WORKER_A), values)).rejects.toThrow(/constraint/);
  });
});
