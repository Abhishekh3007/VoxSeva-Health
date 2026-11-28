drop policy if exists "Users can read their own visits" on public.visits;
create policy "Users can read their own visits"
  on public.visits for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

drop policy if exists "Users can create their own visits" on public.visits;
create policy "Users can create their own visits"
  on public.visits for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );
