-- Additive upgrade. Existing visits, patient rows, and the team seed migration survive.
create table public.asha_workers (
  user_id uuid primary key references auth.users(id) on delete restrict,
  active boolean not null default false,
  approved_at timestamptz not null default now()
);
alter table public.asha_workers enable row level security;
revoke all on public.asha_workers from public, anon, authenticated;

create function public.is_active_asha() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
    and exists(select 1 from public.asha_workers where user_id = auth.uid() and active);
$$;
revoke all on function public.is_active_asha() from public, anon;
grant execute on function public.is_active_asha() to authenticated;

-- Private, explicit aliases for the fictional registry. Do not change registry names.
create table public.patient_name_variants (
  patient_id text not null references public.patients(id),
  name_variant text not null,
  primary key(patient_id, name_variant)
);
insert into public.patient_name_variants values
  ('P101','ಮೀನಾ'), ('P101','meena'), ('P101','mina'),
  ('P102','ಲಕ್ಷ್ಮಿ'), ('P102','ಲಕ್ಷ್ಮೀ'), ('P102','lakshmi'), ('P102','laxmi'),
  ('P103','ಸವಿತಾ'), ('P103','savitha'), ('P103','savita');
alter table public.patient_name_variants enable row level security;
revoke all on public.patient_name_variants from public, anon, authenticated;

create function public.normalize_registry_id(raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare value text; token text; digits text := ''; idx integer;
  words text[] := array['zero','one','two','three','four','five','six','seven','eight','nine'];
  kannada text[] := array['ಸೊನ್ನೆ','ಒಂದು','ಎರಡು','ಮೂರು','ನಾಲ್ಕು','ಐದು','ಆರು','ಏಳು','ಎಂಟು','ಒಂಬತ್ತು'];
begin
  value := lower(trim(translate(normalize(raw, NFC), '೦೧೨೩೪೫೬೭೮೯', '0123456789')));
  value := regexp_replace(value, '[.!?,]+$', '');
  value := regexp_replace(value, '^(patient[[:space:]]*(id)?|ರೋಗಿಯ[[:space:]]*ಐಡಿ|ರೋಗಿ[[:space:]]*ಐಡಿ)[[:space:]:：]*', '');
  value := regexp_replace(value, '^(ಪಿ|ಪೀ)[[:space:]]*', 'p ');
  if value !~ '^p([[:space:]]|[0-9])' then return null; end if;
  value := trim(substr(value, 2));
  foreach token in array regexp_split_to_array(value, '[[:space:]]+') loop
    if token ~ '^[0-9]+$' then digits := digits || token;
    else
      idx := array_position(words, token);
      if idx is null then idx := array_position(kannada, token); end if;
      if token in ('ಶೂನ್ಯ','ಸೊನ್ನ') then idx := 1; end if;
      if idx is null then return null; end if;
      digits := digits || (idx - 1)::text;
    end if;
  end loop;
  if digits !~ '^[0-9]{3}$' then return null; end if;
  return 'P' || digits;
end;
$$;
revoke all on function public.normalize_registry_id(text) from public, anon, authenticated;

create table public.patient_verifications (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references auth.users(id) on delete restrict,
  patient_id text not null references public.patients(id),
  submission_id uuid not null,
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '8 hours')
);
alter table public.patient_verifications enable row level security;
revoke all on public.patient_verifications from public, anon, authenticated;

drop policy if exists "Authenticated users can read fictional patients" on public.patients;
revoke all on public.patients from public, anon, authenticated;

create function public.resolve_registry_patient(p_id text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active_asha() then raise exception 'Active ASHA membership required' using errcode = '42501'; end if;
  return exists(select 1 from public.patients where id = public.normalize_registry_id(p_id));
end;
$$;

create function public.verify_registry_patient(p_id text, p_name text, p_submission_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare patient public.patients; token uuid; normalized_id text;
begin
  if not public.is_active_asha() then raise exception 'Active ASHA membership required' using errcode = '42501'; end if;
  normalized_id := public.normalize_registry_id(p_id);
  select p.* into patient from public.patients p where p.id = normalized_id
    and exists(select 1 from public.patient_name_variants n where n.patient_id = p.id
      and n.name_variant = lower(regexp_replace(trim(normalize(p_name, NFC)), '[[:space:]]+', ' ', 'g')));
  if not found then return null; end if;
  insert into public.patient_verifications(worker_id, patient_id, submission_id)
    values(auth.uid(), patient.id, p_submission_id) returning id into token;
  return jsonb_build_object('verificationId', token, 'patient', jsonb_build_object(
    'id', patient.id, 'name', case patient.id when 'P101' then 'ಮೀನಾ' when 'P102' then 'ಲಕ್ಷ್ಮಿ' when 'P103' then 'ಸವಿತಾ' else patient.name end,
    'nameEn', patient.name, 'village', patient.village));
end;
$$;

alter table public.visits drop constraint visits_owner_id_fkey;
alter table public.visits add constraint visits_owner_id_fkey foreign key(owner_id) references auth.users(id) on delete restrict;
alter table public.visits drop constraint visits_has_measurement;
alter table public.visits drop constraint visits_bp_pair;
-- NOT VALID preserves any historic half-BP rows; it still checks every new/changed row.
alter table public.visits add constraint visits_bp_pair check (
  (bp_systolic is null and bp_diastolic is null) or
  (bp_systolic is not null and bp_diastolic is not null and bp_systolic between 40 and 300
    and bp_diastolic between 20 and 200 and bp_systolic > bp_diastolic)
) not valid;
alter table public.visits add constraint visits_glucose_pair check (
  (glucose_value is null and glucose_context is null) or
  (glucose_value is not null and glucose_context is not null)
) not valid;
alter table public.visits
  add column category text check(category in ('household','maternal-newborn','immunisation')),
  add column observations text,
  add column counselling text,
  add column services text,
  add column referral text,
  add column accompaniment text,
  add column correction_of uuid references public.visits(id) on delete restrict,
  add column verification_id uuid references public.patient_verifications(id) on delete restrict,
  add column request_payload jsonb;

drop policy if exists "Users can create their own visits" on public.visits;
drop policy if exists "Users can read their own visits" on public.visits;
create policy "Active ASHA workers read own visits" on public.visits for select to authenticated
  using (owner_id = (select auth.uid()) and (select public.is_active_asha()));
revoke all on public.visits from public, anon, authenticated;
grant select on public.visits to authenticated;

create function public.submit_verified_visit(p_visit jsonb) returns public.visits
language plpgsql security definer set search_path = '' as $$
declare saved public.visits; proof public.patient_verifications; worker uuid := auth.uid();
  submission uuid; field text; correction uuid;
begin
  if not public.is_active_asha() then raise exception 'Active ASHA membership required' using errcode = '42501'; end if;
  if jsonb_typeof(p_visit) is distinct from 'object' then raise exception 'Visit must be an object'; end if;
  if exists(select 1 from jsonb_object_keys(p_visit) k where k not in
    ('submissionId','patientId','visitDate','confirmedAt','confirmationSource','category','observations',
     'counselling','services','referral','accompaniment','visitNotes','bp','glucose','glucoseContext',
     'followUpDate','correctionOf','verificationId')) then raise exception 'Unexpected visit field'; end if;
  submission := (p_visit->>'submissionId')::uuid;
  if submission is null then raise exception 'Submission ID required'; end if;
  -- Serialize concurrent retries, then compare the exact JSON payload (key order independent).
  perform pg_advisory_xact_lock(hashtextextended(worker::text || submission::text, 0));
  select * into saved from public.visits where owner_id = worker and client_submission_id = submission;
  if found then
    if saved.request_payload is distinct from p_visit then raise exception 'Submission ID already used with a different payload' using errcode = '22000'; end if;
    return saved;
  end if;
  select * into proof from public.patient_verifications where id = (p_visit->>'verificationId')::uuid
    and worker_id = worker and patient_id = p_visit->>'patientId' and submission_id = submission and expires_at > now();
  if not found then raise exception 'Valid worker and patient verification required' using errcode = '42501'; end if;
  if p_visit->>'confirmationSource' is distinct from 'voice' or nullif(p_visit->>'confirmedAt','') is null then raise exception 'Voice confirmation required'; end if;
  perform (p_visit->>'confirmedAt')::timestamptz;
  if coalesce(p_visit->>'category','') not in ('household','maternal-newborn','immunisation') then raise exception 'Visit category required'; end if;
  if nullif(trim(p_visit->>'observations'), '') is null then raise exception 'Reported observations required'; end if;
  foreach field in array array['observations','counselling','services','referral','accompaniment','visitNotes'] loop
    if p_visit ? field and (jsonb_typeof(p_visit->field) <> 'string' or length(p_visit->>field) > 10000) then raise exception 'Invalid text field: %', field; end if;
  end loop;
  if p_visit ? 'bp' and (jsonb_typeof(p_visit->'bp') <> 'object'
    or jsonb_typeof(p_visit#>'{bp,systolic}') is distinct from 'number'
    or jsonb_typeof(p_visit#>'{bp,diastolic}') is distinct from 'number'
    or (p_visit#>>'{bp,systolic}') !~ '^[0-9]+$' or (p_visit#>>'{bp,diastolic}') !~ '^[0-9]+$') then raise exception 'Invalid BP pair'; end if;
  if p_visit ? 'glucose' and (jsonb_typeof(p_visit->'glucose') <> 'object'
    or jsonb_typeof(p_visit#>'{glucose,value}') is distinct from 'number'
    or p_visit#>>'{glucose,unit}' is distinct from 'mg/dL') then raise exception 'Invalid glucose'; end if;
  if coalesce(p_visit->>'visitDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or (p_visit ? 'followUpDate' and coalesce(p_visit->>'followUpDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then raise exception 'Invalid date'; end if;
  correction := (p_visit->>'correctionOf')::uuid;
  if correction is not null and not exists(select 1 from public.visits where id = correction and owner_id = worker and patient_id = proof.patient_id)
    then raise exception 'Correction must link to your visit for the same patient' using errcode = '42501'; end if;
  insert into public.visits(owner_id, patient_id, visit_date, bp_systolic, bp_diastolic, glucose_value,
    glucose_context, follow_up_date, visit_notes, client_submission_id, verified_at, category, observations,
    counselling, services, referral, accompaniment, correction_of, verification_id, request_payload)
  values(worker, proof.patient_id, (p_visit->>'visitDate')::date,
    (p_visit#>>'{bp,systolic}')::integer, (p_visit#>>'{bp,diastolic}')::integer, (p_visit#>>'{glucose,value}')::numeric,
    p_visit->>'glucoseContext', (p_visit->>'followUpDate')::date, p_visit->>'visitNotes', submission, proof.verified_at,
    p_visit->>'category', p_visit->>'observations', p_visit->>'counselling', p_visit->>'services', p_visit->>'referral',
    p_visit->>'accompaniment', correction, proof.id, p_visit) returning * into saved;
  return saved;
end;
$$;

revoke all on function public.resolve_registry_patient(text), public.verify_registry_patient(text,text,uuid), public.submit_verified_visit(jsonb) from public, anon;
grant execute on function public.resolve_registry_patient(text), public.verify_registry_patient(text,text,uuid), public.submit_verified_visit(jsonb) to authenticated;
