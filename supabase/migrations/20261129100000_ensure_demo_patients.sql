-- Deployment migrations do not automatically execute supabase/seed.sql.
-- Ensure the registered fictional demo patients exist in hosted projects too.
-- Preserve every existing patient and visit; never overwrite a matching ID.
insert into public.patients (id, name, village)
values
  ('P101', 'Meena', 'Hosahalli'),
  ('P102', 'Lakshmi', 'Byrasandra'),
  ('P103', 'Savitha', 'Doddakere')
on conflict (id) do nothing;
