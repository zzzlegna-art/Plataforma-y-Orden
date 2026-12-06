-- Reforzar la reserva al insertar pedidos directamente en estado preparado.
CREATE OR REPLACE FUNCTION public.bodega_validar_asignacion_unidad()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
declare
  v_estado text;
  v_serial text;
  v_estado_pedido text;
begin
  if new.unit_id is null then
    return new;
  end if;
  if exists (select 1 from public.bodega_order_item_units where id = new.id) then
    return new;
  end if;
  select status, serial into v_estado, v_serial
    from public.bodega_units
   where id = new.unit_id
     for update;
  if not found then
    raise exception 'BODEGA_UNIDAD_NO_DISPONIBLE:%', new.unit_id;
  end if;
  select o.status into v_estado_pedido
    from public.bodega_order_items oi
    join public.bodega_orders o on o.id = oi.order_id
   where oi.id = new.order_item_id;
  if v_estado_pedido in ('en_preparacion', 'preparado', 'despachado')
    and v_estado <> 'en_bodega' then
    raise exception 'BODEGA_UNIDAD_NO_DISPONIBLE:%', v_serial;
  end if;
  if v_estado_pedido in ('en_preparacion', 'preparado', 'despachado') and exists (
    select 1
      from public.bodega_order_item_units x
      join public.bodega_order_items xi on xi.id = x.order_item_id
      join public.bodega_orders xo on xo.id = xi.order_id
     where x.unit_id = new.unit_id
       and x.id <> new.id
       and xo.status in ('en_preparacion', 'preparado')
  ) then
    raise exception 'BODEGA_UNIDAD_YA_ASIGNADA:%', v_serial;
  end if;
  return new;
end;
$function$;
