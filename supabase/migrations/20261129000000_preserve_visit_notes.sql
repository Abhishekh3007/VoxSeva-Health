-- Additive: existing visits and access policies remain intact.
alter table public.visits add column if not exists visit_notes text;
alter table public.visits add constraint visits_notes_length
  check (visit_notes is null or length(visit_notes) <= 10000);
