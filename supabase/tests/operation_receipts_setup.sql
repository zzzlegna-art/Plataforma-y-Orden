-- Isolated CI database only: fixtures, no real inventory or accounts.
create role anon nologin;
create role authenticated nologin;
create schema auth;
grant usage on schema auth to authenticated, anon;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
create function public.bodega_is_staff() returns boolean language sql stable as $$
  select auth.uid() in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
$$;
create table public.fixture_inventory(actor_id uuid primary key, writes integer not null default 0);
insert into public.fixture_inventory values ('00000000-0000-4000-8000-000000000001',0),('00000000-0000-4000-8000-000000000002',0);
alter table public.fixture_inventory enable row level security;
grant select, update on public.fixture_inventory to authenticated;
create policy own_inventory on public.fixture_inventory to authenticated using (actor_id=auth.uid()) with check (actor_id=auth.uid());
create function public.nexora_guardar_con_version(p_cambios jsonb) returns jsonb language plpgsql security invoker as $$
begin
  perform pg_advisory_xact_lock(78192346);
  update public.fixture_inventory set writes=writes+1 where actor_id=auth.uid();
  if p_cambios->>'fail'='yes' then raise exception 'FIXTURE_REJECTED'; end if;
  return '{"ok":true}'::jsonb;
end;
$$;
revoke all on function public.nexora_guardar_con_version(jsonb) from public,anon;
grant execute on function public.nexora_guardar_con_version(jsonb) to authenticated;
