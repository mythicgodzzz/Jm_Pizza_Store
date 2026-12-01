-- JM Pizza Store: run once in Supabase > SQL Editor
update profiles set is_admin = true where email = 'jeemrevalde6@gmail.com';

create or replace function public.is_admin() returns boolean
language sql security definer set search_path = public stable as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;

do $$ declare p record; begin
  for p in select policyname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('profiles','reservations','menu_items')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;

alter table profiles enable row level security;
alter table reservations enable row level security;
alter table menu_items enable row level security;

create policy "profiles read" on profiles for select using (id = auth.uid() or is_admin());
create policy "profiles insert own" on profiles for insert with check (id = auth.uid() and is_admin = false);
create policy "profiles admin update" on profiles for update using (is_admin());
create policy "profiles admin delete" on profiles for delete using (is_admin());

create policy "reservations read" on reservations for select
  using (email = (auth.jwt() ->> 'email') or is_admin());
create policy "reservations insert" on reservations for insert
  with check (email = (auth.jwt() ->> 'email'));
create policy "reservations admin update" on reservations for update using (is_admin());
create policy "reservations admin delete" on reservations for delete using (is_admin());

create policy "menu read" on menu_items for select using (true);
create policy "menu admin write" on menu_items for all using (is_admin()) with check (is_admin());

create or replace function public.admin_delete_user(target uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  delete from auth.users where id = target;
end $$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

alter publication supabase_realtime add table reservations;
