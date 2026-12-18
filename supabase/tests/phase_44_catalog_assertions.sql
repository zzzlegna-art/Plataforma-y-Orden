-- Separate statements/transactions deliberately ensure row versions change.
do $$ begin
  if has_function_privilege('anon', 'public.nexora_history_fingerprints()', 'EXECUTE') then
    raise exception 'anonymous fingerprint access';
  end if;
end $$;
set role authenticated;
set "request.jwt.claim.sub" = '11111111-1111-1111-1111-111111111111';
set "test.staff" = 'false';
do $$ begin
  if public.nexora_history_fingerprints() is not null then raise exception 'non-staff access'; end if;
end $$;
set "test.staff" = 'true';
create temp table baseline as select public.nexora_history_fingerprints() as value;
do $$ declare v jsonb; k text; begin
  select value into v from baseline;
  if (select count(*) from jsonb_object_keys(v)) <> 7 then raise exception 'wrong fingerprint count'; end if;
  foreach k in array array['movements','serialesPrevios','productTypes','brands','products','customers','tecnicos'] loop
    if (v->k->>'count')::int is distinct from 1 or not coalesce(v->k->>'token' ~ '^[a-f0-9]{64}$', false) then
      raise exception 'invalid or unauthorized fingerprint %', k;
    end if;
  end loop;
end $$;
reset role;
update public.bodega_products set name = 'hidden updated' where id = '00000000-0000-0000-0000-000000000002';
set role authenticated;
do $$ begin
  if public.nexora_history_fingerprints() is distinct from (select value from baseline) then raise exception 'hidden rows leaked'; end if;
end $$;
reset role;
update public.bodega_products set name = 'visible updated' where id = '00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$ declare v jsonb; old jsonb; begin
  select value into old from baseline;
  select public.nexora_history_fingerprints() into v;
  if v->'products' = old->'products' or v - 'products' is distinct from old - 'products' then raise exception 'wrong invalidation'; end if;
  if (v->'products'->>'count')::int <> 1 then raise exception 'wrong updated count'; end if;
end $$;
reset role;
delete from public.bodega_products where id = '00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$ begin
  if (public.nexora_history_fingerprints()->'products'->>'count')::int is distinct from 0 then raise exception 'delete not detected'; end if;
end $$;
reset role;
insert into public.bodega_products values ('00000000-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','added');
set role authenticated;
do $$ begin
  if (public.nexora_history_fingerprints()->'products'->>'count')::int is distinct from 1 then raise exception 'insert not detected'; end if;
end $$;
set "request.jwt.claim.sub" = '';
do $$ begin
  if public.nexora_history_fingerprints() is not null then raise exception 'unauthenticated access'; end if;
end $$;
reset role;
select 'Phase 4.4 SQL assertions passed' as result;
