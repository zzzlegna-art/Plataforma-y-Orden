-- Synthetic isolated PostgreSQL test; no production connection or data.
create role authenticated nologin;
create role anon nologin;
create schema auth;
grant usage on schema auth to authenticated, anon;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create function public.bodega_is_staff() returns boolean language sql stable as $$
  select coalesce(current_setting('test.staff', true), '') = 'true';
$$;
create table public.bodega_movements (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_movements enable row level security;
create policy own_rows on public.bodega_movements for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_movements to authenticated;
insert into public.bodega_movements values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
create table public.bodega_previous_serials (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_previous_serials enable row level security;
create policy own_rows on public.bodega_previous_serials for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_previous_serials to authenticated;
insert into public.bodega_previous_serials values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
create table public.bodega_product_types (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_product_types enable row level security;
create policy own_rows on public.bodega_product_types for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_product_types to authenticated;
insert into public.bodega_product_types values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
create table public.bodega_brands (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_brands enable row level security;
create policy own_rows on public.bodega_brands for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_brands to authenticated;
insert into public.bodega_brands values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
create table public.bodega_products (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_products enable row level security;
create policy own_rows on public.bodega_products for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_products to authenticated;
insert into public.bodega_products values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
create table public.bodega_customers (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_customers enable row level security;
create policy own_rows on public.bodega_customers for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_customers to authenticated;
insert into public.bodega_customers values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
create table public.bodega_technicians (id uuid primary key, owner_id uuid not null, name text);
alter table public.bodega_technicians enable row level security;
create policy own_rows on public.bodega_technicians for select to authenticated using (owner_id = auth.uid());
grant select on public.bodega_technicians to authenticated;
insert into public.bodega_technicians values
  ('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'visible'),
  ('00000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'hidden');
