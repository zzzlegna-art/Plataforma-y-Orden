-- Tests execute only against an isolated CI database.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
do $$
declare
  a uuid := auth.uid();
  o uuid := '10000000-0000-4000-8000-000000000001';
  c uuid := '10000000-0000-4000-8000-000000000002';
  f uuid := '10000000-0000-4000-8000-000000000003';
  p jsonb := '{"version":1,"pasos":[]}'::jsonb;
  r jsonb;
begin
  r := public.nexora_guardar_operacion(a,o,p);
  if r->>'replayed' is distinct from 'false' then raise exception 'FIRST_WRITE_FAILED'; end if;
  r := public.nexora_guardar_operacion(a,o,p);
  if r->>'replayed' is distinct from 'true' then raise exception 'REPLAY_FAILED'; end if;
  if (select writes from public.fixture_inventory where actor_id=a) <> 1 then raise exception 'DUPLICATE_WRITE'; end if;
  begin
    perform public.nexora_guardar_operacion(a,o,p||'{"other":true}'::jsonb);
    raise exception 'REUSED_ID_ACCEPTED';
  exception when raise_exception then if sqlerrm <> 'NEXORA_OPERACION_ID_REUTILIZADO' then raise; end if; end;
  if public.nexora_resolver_operacion(a,o)->>'status' is distinct from 'confirmed' then raise exception 'CONFIRMED_NOT_RECOVERED'; end if;
  if public.nexora_resolver_operacion(a,c)->>'status' is distinct from 'cancelled' then raise exception 'CANCEL_FAILED'; end if;
  begin
    perform public.nexora_guardar_operacion(a,c,p);
    raise exception 'LATE_REQUEST_ACCEPTED';
  exception when raise_exception then if sqlerrm <> 'NEXORA_OPERACION_CANCELADA' then raise; end if; end;
  begin
    perform public.nexora_guardar_operacion(a,f,p||'{"fail":"yes"}'::jsonb);
    raise exception 'INVALID_WRITE_ACCEPTED';
  exception when raise_exception then if sqlerrm <> 'FIXTURE_REJECTED' then raise; end if; end;
  if exists (select 1 from nexora_internal.operation_receipts where operation_id=f) then raise exception 'FALSE_RECEIPT'; end if;
  if (select writes from public.fixture_inventory where actor_id=a) <> 1 then raise exception 'FAILED_WRITE_NOT_ROLLED_BACK'; end if;
  if public.nexora_resolver_operacion(a,f)->>'status' is distinct from 'cancelled' then raise exception 'FAILED_WRITE_NOT_CANCELLED'; end if;
  begin
    perform public.nexora_resolver_operacion('00000000-0000-4000-8000-000000000002',o);
    raise exception 'OTHER_ACTOR_ACCEPTED';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
do $$
begin
  if exists (select 1 from nexora_internal.operation_receipts where actor_id <> auth.uid()) then raise exception 'OTHER_RECEIPT_VISIBLE'; end if;
  if public.nexora_resolver_operacion(auth.uid(),'10000000-0000-4000-8000-000000000001')->>'status' is distinct from 'cancelled' then raise exception 'ACTOR_SCOPE_FAILED'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
do $$ begin
  begin
    perform public.nexora_guardar_operacion(auth.uid(),'10000000-0000-4000-8000-000000000004','{"version":1,"pasos":[]}'::jsonb);
    raise exception 'INACTIVE_ACTOR_ACCEPTED';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon','public.nexora_guardar_operacion(uuid,uuid,jsonb)','execute')
    or has_function_privilege('anon','public.nexora_resolver_operacion(uuid,uuid)','execute')
    or has_table_privilege('authenticated','nexora_internal.operation_receipts','update')
    or has_table_privilege('authenticated','nexora_internal.operation_receipts','delete')
    then raise exception 'UNEXPECTED_PRIVILEGE'; end if;
end $$;
select 'operation receipt SQL checks passed' as result;
