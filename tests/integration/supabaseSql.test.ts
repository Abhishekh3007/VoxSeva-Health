// Real PostgreSQL engine (PGlite), actual migrations; Supabase auth roles/JWT are stand-ins.
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import appPatients from "../../src/data/patients.json";
const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", C = "33333333-3333-4333-8333-333333333333";
let db: PGlite, legacyId: string;
let patientsAfterMigrations: { id: string; name: string }[];
const read = (file: string) => readFileSync("supabase/migrations/" + file, "utf8");
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub', '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;`);
  await db.query("insert into auth.users values ($1),($2),($3)", [A,B,C]);
  for (const file of readdirSync("supabase/migrations").sort()) {
    if (file.startsWith("20261130")) {
      const result = await db.query<{ id: string }>(`insert into public.visits(owner_id,patient_id,visit_date,bp_systolic,bp_diastolic,client_submission_id,verified_at)
        values ($1,'P102','2026-01-15',120,null,$2,now()) returning id`, [A,crypto.randomUUID()]);
      legacyId = result.rows[0].id;
    }
    await db.exec(read(file));
  }
  patientsAfterMigrations = (await db.query<{ id: string; name: string }>("select id,name from patients order by id")).rows;
  await db.query("insert into public.asha_workers(user_id,active) values ($1,true),($2,true),($3,false)", [A,B,C]);
}, 60000);
afterAll(async () => { await db?.close(); });
async function asRole<T>(user: string | null, sql: string, params: unknown[] = [], anonymous = false) {
  return db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user, is_anonymous: anonymous })]);
    await tx.exec("set local role " + (user ? "authenticated" : "anon"));
    return (await tx.query<T>(sql, params)).rows;
  });
}
async function proof(user = A, patient = "P102", name = "ಲಕ್ಷ್ಮಿ", submission = crypto.randomUUID()) {
  const rows = await asRole<{ result: { verificationId: string } | null }>(user, "select public.verify_registry_patient($1,$2,$3) result", [patient,name,submission]);
  return { result: rows[0].result, submission };
}
async function payload(user = A) {
  const p = await proof(user);
  return { submissionId: p.submission, verificationId: p.result!.verificationId, patientId: "P102",
    visitDate: "2026-11-30", category: "household", observations: "No fever reported",
    confirmedAt: "2026-11-30T10:00:00Z", confirmationSource: "voice" };
}
const submit = async (v: object, user = A) => (await asRole<{ result: { id: string; owner_id: string; created_at: string; correction_of: string } }>(user, "select to_jsonb(public.submit_verified_visit($1::jsonb)) result", [JSON.stringify(v)]))[0].result;
describe("migration preservation", () => {
  it("provisions the fictional patients without a separate seed command", () => {
    expect(patientsAfterMigrations).toEqual(appPatients.map(p => ({ id: p.id, name: p.nameEn })));
  });
  it("replays the team patient migration without overwriting an existing patient", async () => {
    await db.exec("update patients set village = 'Existing village' where id = 'P102'");
    await db.exec(read("20261129100000_ensure_demo_patients.sql"));
    expect((await db.query<{ village: string }>("select village from patients where id = 'P102'")).rows[0].village).toBe("Existing village");
  });
  it("preserves legacy rows including half-BP and removes the deletion cascade", async () => {
    expect((await db.query("select * from visits where id = $1", [legacyId])).rows).toHaveLength(1);
    await expect(db.query("delete from auth.users where id = $1", [A])).rejects.toThrow(/foreign key/);
    expect((await db.query("select * from visits where id = $1", [legacyId])).rows).toHaveLength(1);
  });
  it("enables RLS on every public table", async () => {
    const { rows } = await db.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'");
    expect(rows.length).toBeGreaterThan(4); expect(rows.every(r => r.relrowsecurity)).toBe(true);
  });
});
describe("approved workers and scoped verification", () => {
  it.each([null,C])("rejects unapproved or signed-out identity access: %s", async user => {
    await expect(asRole(user, "select public.resolve_registry_patient('P102')")).rejects.toThrow(/membership|permission denied/);
  });
  it("rejects an anonymous auth session even if its ID is approved", async () => {
    await expect(asRole(A,"select public.resolve_registry_patient('P102')",[],true)).rejects.toThrow(/membership/);
  });
  it.each(["P102", "P one zero two", "ಪಿ ಒಂದು ಸೊನ್ನೆ ಎರಡು", "ಪಿ ೧೦೨", "Patient ID P 102"])("normalizes a single ID server-side: %s", async id => {
    expect(await asRole(A,"select public.resolve_registry_patient($1) found",[id])).toEqual([{found:true}]);
  });
  it.each(["P102 or P103", "P999", "P1023", "Lakshmi"])("does not resolve %s", async id => {
    expect(await asRole(A,"select public.resolve_registry_patient($1) found",[id])).toEqual([{found:false}]);
  });
  it.each(["Meena","yes","ಹೌದು","Laksh","ಲಕ್ಷ್ಮ"])("rejects wrong or incomplete name %s after a valid ID", async name => {
    expect((await proof(A,"P102",name)).result).toBeNull();
  });
  it.each(["Lakshmi","ಲಕ್ಷ್ಮೀ","Laxmi"])("accepts seeded alias %s", async name => {
    expect((await proof(A,"P102",name)).result?.verificationId).toBeTruthy();
  });
  it.each(["select * from patients","select * from patient_name_variants","select * from patient_verifications",
    "insert into asha_workers(user_id,active) values ('44444444-4444-4444-8444-444444444444',true)",
    "update asha_workers set active=true","insert into visits(owner_id) values (auth.uid())",
    "update visits set observations='changed'","delete from visits"])("blocks direct bypass: %s", async sql => {
    await expect(asRole(A,sql)).rejects.toThrow(/permission denied/);
  });
  it("binds proof to worker, patient, and submission; expires unsaved proof", async () => {
    const v = await payload();
    await expect(submit(v,B)).rejects.toThrow(/verification/);
    await expect(submit({...v,patientId:"P101"})).rejects.toThrow(/verification/);
    await expect(submit({...v,submissionId:crypto.randomUUID()})).rejects.toThrow(/verification/);
    await db.query("update patient_verifications set expires_at=now()-interval '1 second' where id=$1",[v.verificationId]);
    await expect(submit(v)).rejects.toThrow(/verification/);
  });
  it("revokes reading, verification and saving immediately", async () => {
    const v = await payload(B);
    await db.query("update asha_workers set active=false where user_id=$1",[B]);
    try {
      expect(await asRole(B,"select * from visits")).toEqual([]);
      await expect(submit(v,B)).rejects.toThrow(/membership/);
      await expect(proof(B)).rejects.toThrow(/membership/);
    } finally { await db.query("update asha_workers set active=true where user_id=$1",[B]); }
  });
});
describe("server validated append-only writes", () => {
  it("saves without vitals, derives owner/time, isolates two workers and rejects unapproved reads", async () => {
    const v = await payload(), saved = await submit(v);
    expect(saved.owner_id).toBe(A); expect(Date.parse(saved.created_at)).not.toBeNaN();
    expect(await asRole(A,"select id from visits where id=$1",[saved.id])).toHaveLength(1);
    expect(await asRole(B,"select id from visits where id=$1",[saved.id])).toHaveLength(0);
    expect(await asRole(C,"select * from visits")).toHaveLength(0);
    const other = await submit(await payload(B),B); expect(other.owner_id).toBe(B);
    await expect(submit({...await payload(),owner_id:B})).rejects.toThrow(/Unexpected/);
  });
  it("returns the committed row for retries, rejects changed payloads even after proof expiry", async () => {
    const v = await payload(), first = await submit(v);
    await db.query("update patient_verifications set expires_at=now()-interval '1 second' where id=$1",[v.verificationId]);
    expect(await submit(v)).toEqual(first);
    await expect(submit({...v,observations:"different"})).rejects.toThrow(/different payload/);
    expect(await asRole(A,"select id from visits where client_submission_id=$1",[v.submissionId])).toHaveLength(1);
  });
  it.each([
    { bp: { systolic:120 } }, { bp:{systolic:120,diastolic:null} }, { bp:{systolic:80,diastolic:120} },
    { bp:{systolic:120.5,diastolic:80} }, { glucose:{value:110,unit:"mg/dL"} }, { glucoseContext:"fasting" },
    { glucose:{value:2500,unit:"mg/dL"},glucoseContext:"random" }, { category:"diagnosis" }, { observations:"" },
    { followUpDate:"2026-01-01" }, { confirmationSource:"typed" }, { visitDate:"2026-02-31" },
  ])("rejects invalid server payload %j", async change => {
    await expect(submit({...await payload(),...change})).rejects.toThrow();
  });
  it("enforces the repaired BP constraint even for privileged inserts", async () => {
    await expect(db.query(`insert into visits(owner_id,patient_id,visit_date,bp_systolic,client_submission_id,verified_at)
      values ($1,'P102','2026-11-30',120,$2,now())`,[A,crypto.randomUUID()])).rejects.toThrow(/visits_bp_pair/);
  });
  it("appends linked corrections without modifying originals; blocks cross-worker/patient links", async () => {
    const original = await submit(await payload());
    const corrected = await submit({...await payload(), correctionOf:original.id, observations:"Corrected report"});
    expect(corrected.correction_of).toBe(original.id);
    expect(await asRole(A,"select observations from visits where id=$1",[original.id])).toEqual([{observations:"No fever reported"}]);
    await expect(submit({...await payload(B),correctionOf:original.id},B)).rejects.toThrow(/Correction/);
    const p = await proof(A,"P101","Meena");
    await expect(submit({...await payload(),submissionId:p.submission,verificationId:p.result!.verificationId,patientId:"P101",correctionOf:original.id})).rejects.toThrow(/Correction/);
  });
});
