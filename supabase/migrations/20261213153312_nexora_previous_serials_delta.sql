create function public.nexora_previous_serials_delta(p_known jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  with visible as materialized (
    select id, left(id::text,2) as bucket, id::text || ':' || xmin::text as version
    from public.bodega_previous_serials
  ), manifest as (
    select bucket, count(*) as n,
      encode(sha256(convert_to(string_agg(version,',' order by id),'UTF8')),'hex') as token
    from visible group by bucket
  ), changed as (
    select bucket,n from manifest where token is distinct from (p_known ->> bucket)
  )
  select case when (select auth.uid()) is not null and (select public.bodega_is_staff())
    and jsonb_typeof(p_known) = 'object' and pg_column_size(p_known) <= 32768 then
    jsonb_build_object(
      'count',(select count(*) from visible),
      'token',(select encode(sha256(convert_to(coalesce(string_agg(version,',' order by id),''),'UTF8')),'hex') from visible),
      'buckets',coalesce((select jsonb_object_agg(bucket,jsonb_build_object('count',n,'token',token)) from manifest),'{}'::jsonb),
      'rows',case when (select coalesce(sum(n),0) from changed) <= 1000
        then coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.bodega_previous_serials t join visible v on v.id=t.id join changed c on c.bucket=v.bucket),'[]'::jsonb)
        else null end
    ) else null end;
$$;
revoke all on function public.nexora_previous_serials_delta(jsonb) from public, anon;
grant execute on function public.nexora_previous_serials_delta(jsonb) to authenticated;
comment on function public.nexora_previous_serials_delta(jsonb) is 'Read-only bounded bucket delta, with RLS and full-read fallback.';
