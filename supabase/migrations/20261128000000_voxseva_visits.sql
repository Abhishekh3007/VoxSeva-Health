create table if not exists public.patients (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  village text not null check (length(trim(village)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  patient_id text not null references public.patients (id),
  visit_date date not null,
  bp_systolic integer,
  bp_diastolic integer,
  glucose_value numeric,
  glucose_context text,
  follow_up_date date,
  client_submission_id uuid not null,
  verified_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint visits_bp_pair check (
    (bp_systolic is null and bp_diastolic is null)
    or (bp_systolic between 40 and 300 and bp_diastolic between 20 and 200 and bp_systolic > bp_diastolic)
  ),
  constraint visits_glucose_range check (glucose_value is null or glucose_value between 1 and 2000),
  constraint visits_has_measurement check (bp_systolic is not null or glucose_value is not null),
  constraint visits_glucose_context check (
    glucose_context is null or glucose_context in ('fasting', 'random', 'after-food')
  ),
  constraint visits_follow_up_date check (follow_up_date is null or follow_up_date >= visit_date),
  constraint visits_owner_submission_unique unique (owner_id, client_submission_id)
);

alter table public.patients enable row level security;
alter table public.visits enable row level security;

drop policy if exists "Authenticated users can read fictional patients" on public.patients;
create policy "Authenticated users can read fictional patients"
  on public.patients for select
  to authenticated
  using (true);

drop policy if exists "Users can read their own visits" on public.visits;
create policy "Users can read their own visits"
  on public.visits for select
  to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "Users can create their own visits" on public.visits;
create policy "Users can create their own visits"
  on public.visits for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

revoke all on public.patients from public, anon, authenticated;
revoke all on public.visits from public, anon, authenticated;
grant select on public.patients to authenticated;
grant select, insert on public.visits to authenticated;
