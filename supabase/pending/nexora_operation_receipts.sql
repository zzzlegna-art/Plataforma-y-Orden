-- Pending migration for phase 1.2. Apply only with the validated phase 1 release.
-- Receipts and inventory changes share one PostgreSQL transaction.
create schema if not exists nexora_internal;
revoke all on schema nexora_internal from public, anon, authenticated;
grant usage on schema nexora_internal to authenticated;

create table nexora_internal.operation_receipts (
  actor_id uuid not null,
  operation_id uuid not null,
  status text not null check (status in ('confirmed','cancelled')),
  payload_hash bytea,
  created_at timestamptz not null default now(),
  primary key (actor_id, operation_id),
  check ((status = 'confirmed' and payload_hash is not null and octet_length(payload_hash) = 32)
      or (status = 'cancelled' and payload_hash is null))
);
alter table nexora_internal.operation_receipts enable row level security;
revoke all on table nexora_internal.operation_receipts from public, anon, authenticated;
grant select, insert on table nexora_internal.operation_receipts to authenticated;
create policy receipt_read_own on nexora_internal.operation_receipts for select to authenticated
  using (actor_id = (select auth.uid()) and (select public.bodega_is_staff()));
create policy receipt_insert_own on nexora_internal.operation_receipts for insert to authenticated
  with check (actor_id = (select auth.uid()) and (select public.bodega_is_staff()));

create function public.nexora_guardar_operacion(p_actor uuid, p_operacion uuid, p_cambios jsonb)
returns jsonb
language plpgsql security invoker set search_path = '' set statement_timeout = '55s'
as $$
declare
  v_hash bytea;
  v_receipt nexora_internal.operation_receipts%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor or not public.bodega_is_staff() then
    raise exception 'BODEGA_FORBIDDEN' using errcode = '42501';
  end if;
  if p_operacion is null or p_cambios is null
     or jsonb_typeof(p_cambios -> 'pasos') is distinct from 'array'
     or p_cambios ->> 'version' is distinct from '1'
     or octet_length(p_cambios::text) > 64000000 then
    raise exception 'BODEGA_CAMBIOS_INVALIDOS';
  end if;
  v_hash := sha256(convert_to(p_cambios::text, 'UTF8'));
  -- Same transaction lock as nexora_guardar_con_version. A delayed request
  -- cannot pass a cancellation or another confirmation of this operation.
  perform pg_advisory_xact_lock(78192346);
  select * into v_receipt from nexora_internal.operation_receipts
    where actor_id = p_actor and operation_id = p_operacion;
  if found then
    if v_receipt.status = 'cancelled' then
      raise exception 'NEXORA_OPERACION_CANCELADA';
    end if;
    if v_receipt.payload_hash is distinct from v_hash then
      raise exception 'NEXORA_OPERACION_ID_REUTILIZADO';
    end if;
    return jsonb_build_object('ok', true, 'operation_id', p_operacion,
      'status', 'confirmed', 'replayed', true);
  end if;
  -- Do not elevate privileges: the existing version checks and RLS still apply.
  v_result := public.nexora_guardar_con_version(p_cambios);
  if v_result -> 'ok' is distinct from 'true'::jsonb then
    raise exception 'BODEGA_CAMBIOS_NO_CONFIRMADOS';
  end if;
  insert into nexora_internal.operation_receipts(actor_id,operation_id,status,payload_hash)
    values (p_actor,p_operacion,'confirmed',v_hash);
  return jsonb_build_object('ok', true, 'operation_id', p_operacion,
    'status', 'confirmed', 'replayed', false);
end;
$$;
revoke all on function public.nexora_guardar_operacion(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.nexora_guardar_operacion(uuid,uuid,jsonb) to authenticated;

-- A missing receipt alone is not proof of failure. Seal a missing operation
-- as cancelled under the same lock, so a late original request cannot commit.
create function public.nexora_resolver_operacion(p_actor uuid, p_operacion uuid)
returns jsonb
language plpgsql security invoker set search_path = '' set statement_timeout = '55s'
as $$
declare v_status text;
begin
  if auth.uid() is null or auth.uid() is distinct from p_actor or not public.bodega_is_staff() then
    raise exception 'BODEGA_FORBIDDEN' using errcode = '42501';
  end if;
  if p_operacion is null then raise exception 'BODEGA_CAMBIOS_INVALIDOS'; end if;
  perform pg_advisory_xact_lock(78192346);
  select status into v_status from nexora_internal.operation_receipts
    where actor_id = p_actor and operation_id = p_operacion;
  if not found then
    insert into nexora_internal.operation_receipts(actor_id,operation_id,status)
      values (p_actor,p_operacion,'cancelled');
    v_status := 'cancelled';
  end if;
  return jsonb_build_object('operation_id',p_operacion,'status',v_status);
end;
$$;
revoke all on function public.nexora_resolver_operacion(uuid,uuid) from public, anon, authenticated;
grant execute on function public.nexora_resolver_operacion(uuid,uuid) to authenticated;
