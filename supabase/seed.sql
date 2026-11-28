-- Fictional hackathon demo profiles only; never use real patient information.
insert into public.patients (id, name, village)
values
  ('P101', 'Meena', 'Hosahalli'),
  ('P102', 'Lakshmi', 'Byrasandra'),
  ('P103', 'Savitha', 'Doddakere')
on conflict (id) do update
set name = excluded.name, village = excluded.village;
