create function public.nexora_history_fingerprints()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case when (select auth.uid()) is not null and (select public.bodega_is_staff()) then
    jsonb_build_object(
      'movements', (select jsonb_build_object('count',count(*),'token',encode(sha256(convert_to(coalesce(string_agg(id::text || ':' || xmin::text,',' order by id),''),'UTF8')),'hex')) from public.bodega_movements),
      'serialesPrevios', (select jsonb_build_object('count',count(*),'token',encode(sha256(convert_to(coalesce(string_agg(id::text || ':' || xmin::text,',' order by id),''),'UTF8')),'hex')) from public.bodega_previous_serials)
    )
  else null end;
$$;
revoke all on function public.nexora_history_fingerprints() from public, anon;
grant execute on function public.nexora_history_fingerprints() to authenticated;
comment on function public.nexora_history_fingerprints() is 'Read-only RLS-aware version tokens for in-memory history cache. No operational writes.';
