-- Mayoristas (P-04): devoluciones por línea con plazo.
-- El comercio pide la devolución hasta 48 horas después de la entrega y elige qué productos y cuántos.
-- El distribuidor la acepta (RETURNED) o la rechaza con motivo (vuelve a entregado).
-- La comisión se revierte en proporción a lo devuelto, no completa.

-- Plazo en horas (cambiarlo acá cambia la regla en todo el sistema).
create function b2b_return_hours() returns integer language sql immutable as $$ select 48 $$;

alter table b2b_suborders add column delivered_at timestamptz;
alter table b2b_order_items add column return_qty integer check (return_qty >= 0);
alter table b2b_order_items add column returned_qty integer check (returned_qty >= 0);
-- Entregas anteriores: la fecha sale del historial.
update b2b_suborders s set delivered_at = h.at
  from (select suborder_id, max(at) at from b2b_suborder_history where to_status in ('DELIVERED','PARTIALLY_DELIVERED') group by suborder_id) h
 where h.suborder_id = s.id and s.delivered_at is null;

-- Reverso proporcional: monto del cargo × (base devuelta / base cobrada).
create function b2b_commission_reverse_returned(p_suborder uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c b2b_commission_records; v_base bigint;
begin
  select * into c from b2b_commission_records where suborder_id = p_suborder and kind = 'cargo';
  if c.id is null or exists (select 1 from b2b_commission_records where reverses_id = c.id) then return; end if;
  select coalesce(sum(coalesce(returned_qty, 0) * unit_price), 0) into v_base from b2b_order_items where suborder_id = p_suborder;
  if v_base <= 0 then return; end if;
  v_base := least(v_base, c.base_amount);
  insert into b2b_commission_records (suborder_id, distributor_id, rule_id, rule_snapshot, base_amount, amount, kind, reverses_id, note)
  values (c.suborder_id, c.distributor_id, c.rule_id, c.rule_snapshot, -v_base,
          -case when v_base = c.base_amount or c.base_amount = 0 then c.amount else round(c.amount::numeric * v_base / c.base_amount)::bigint end,
          'reverso', c.id, case when v_base = c.base_amount then 'Devolución total' else 'Devolución parcial' end);
end $$;

create or replace function b2b_suborder_transition(p_suborder uuid, p_to b2b_suborder_status, p_reason text default null)
returns b2b_suborder_status language plpgsql security definer set search_path = public as $$
declare s b2b_suborders; v_side text; t b2b_suborder_transitions;
begin
  select * into s from b2b_suborders where id = p_suborder for update;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  -- ¿De qué lado actúa quien llama? Probamos en orden y nos quedamos con el primero que tenga la transición.
  select tr.* into t from b2b_suborder_transitions tr
   where tr.from_status = s.status and tr.to_status = p_to
     and ((tr.side = 'distribuidor' and (b2b_has_perm(s.distributor_id, case when p_to in ('DISPATCHED','IN_DELIVERY','DELIVERED','PARTIALLY_DELIVERED','DELIVERY_FAILED') then 'logistics.manage' else 'suborders.process' end)))
       or (tr.side = 'minorista' and exists (select 1 from b2b_orders o where o.id = s.order_id and b2b_can_branch(o.branch_id, 'orders.place')))
       or (tr.side = 'operador' and b2b_is_operator()))
   order by case tr.side when 'distribuidor' then 1 when 'minorista' then 2 else 3 end limit 1;
  if t.from_status is null then
    raise exception 'TRANSICION_INVALIDA: no se puede pasar de % a %', s.status, p_to;
  end if;
  if t.needs_reason and coalesce(trim(p_reason), '') = '' then raise exception 'MOTIVO_REQUERIDO'; end if;
  -- Devoluciones (P-04): el comercio las pide dentro del plazo desde la entrega.
  if p_to = 'RETURN_REQUESTED' then
    if s.delivered_at is null or now() > s.delivered_at + make_interval(hours => b2b_return_hours()) then
      raise exception 'PLAZO_DEVOLUCION: la devolución se pide hasta % horas después de la entrega', b2b_return_hours();
    end if;
    -- Sin detalle por línea, se entiende que devuelve todo lo entregado.
    if not exists (select 1 from b2b_order_items where suborder_id = s.id and coalesce(return_qty, 0) > 0) then
      update b2b_order_items set return_qty = coalesce(delivered_qty, qty) where suborder_id = s.id;
    end if;
  end if;
  update b2b_suborders set status = p_to, reject_reason = case when p_to = 'REJECTED' then p_reason else reject_reason end where id = s.id;
  insert into b2b_suborder_history (suborder_id, from_status, to_status, side, actor, reason) values (s.id, s.status, p_to, t.side, auth.uid(), p_reason);
  -- Stock declarado: vuelve si el subpedido no se entrega.
  if p_to in ('REJECTED','CANCELLED') then
    update b2b_offers o set stock_qty = o.stock_qty + i.qty from b2b_order_items i
     where i.suborder_id = s.id and i.offer_id = o.id and o.stock_qty is not null;
  end if;
  if p_to in ('DELIVERED') and s.status <> 'RETURN_REQUESTED' then
    update b2b_order_items set delivered_qty = qty where suborder_id = s.id and delivered_qty is null;
  end if;
  if p_to in ('DELIVERED','PARTIALLY_DELIVERED') and s.status <> 'RETURN_REQUESTED' then
    update b2b_suborders set delivered_at = now() where id = s.id;
  end if;
  -- Devolución rechazada: vuelve a entregado sin cantidades pendientes.
  if s.status = 'RETURN_REQUESTED' and p_to = 'DELIVERED' then
    update b2b_order_items set return_qty = null where suborder_id = s.id;
  end if;
  if p_to = 'RETURNED' then
    update b2b_order_items set returned_qty = return_qty where suborder_id = s.id;
  end if;
  if p_to in ('DELIVERED','PARTIALLY_DELIVERED') then perform b2b_commission_charge(s.id); end if;
  if p_to = 'RETURNED' then perform b2b_commission_reverse_returned(s.id); end if;
  perform b2b_order_rollup(s.order_id);
  if t.side = 'minorista' then
    perform b2b_notify_org(s.distributor_id, 'suborders.view', 'Pedido ' || s.order_number || ': ' || p_to::text,
                           coalesce(p_reason, 'El comercio actualizó el pedido.'), '/mayoristas/distribuidor/pedidos/' || s.id);
  else
    perform b2b_notify_org(s.retailer_id, 'orders.view', 'Tu pedido ' || s.order_number || ' de ' || (s.seller_snapshot->>'trade_name'),
                           'Estado: ' || p_to::text || coalesce(' — ' || p_reason, ''), '/mayoristas/pedidos/' || s.order_id);
  end if;
  return p_to;
end $$;

-- El comercio pide la devolución eligiendo líneas: p_lines = [{"item_id": "...", "qty": 2}, ...]
create function b2b_request_return(p_suborder uuid, p_lines jsonb, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare s b2b_suborders; l jsonb; v_max int; v_n int := 0;
begin
  select * into s from b2b_suborders where id = p_suborder for update;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not exists (select 1 from b2b_orders o where o.id = s.order_id and b2b_can_branch(o.branch_id, 'orders.place')) then raise exception 'NO_PERMITIDO'; end if;
  if s.status not in ('DELIVERED','PARTIALLY_DELIVERED') then raise exception 'TRANSICION_INVALIDA'; end if;
  update b2b_order_items set return_qty = null where suborder_id = s.id;
  for l in select * from jsonb_array_elements(p_lines) loop
    if coalesce((l->>'qty')::int, 0) <= 0 then continue; end if;
    select coalesce(delivered_qty, qty) into v_max from b2b_order_items where id = (l->>'item_id')::uuid and suborder_id = s.id;
    if v_max is null then raise exception 'NO_ENCONTRADO'; end if;
    if (l->>'qty')::int > v_max then raise exception 'DEVOLUCION_EXCEDE: no podés devolver más de lo que recibiste'; end if;
    update b2b_order_items set return_qty = (l->>'qty')::int where id = (l->>'item_id')::uuid;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'DEVOLUCION_VACIA: elegí al menos un producto'; end if;
  perform b2b_suborder_transition(p_suborder, 'RETURN_REQUESTED', p_reason);
end $$;

revoke execute on function b2b_commission_reverse_returned(uuid) from public, anon, authenticated;
revoke execute on function b2b_request_return(uuid, jsonb, text), b2b_return_hours() from public, anon;
grant execute on function b2b_request_return(uuid, jsonb, text), b2b_return_hours() to authenticated;

notify pgrst, 'reload schema';

-- La fecha de entrega (que abre el plazo de devolución) tampoco se cambia por UPDATE directo.
create or replace function b2b_suborder_field_guard() returns trigger language plpgsql set search_path = public as $$
-- Sin security definer a propósito: current_user tiene que ser el rol de la API.
begin
  if current_user in ('authenticated','anon') then
    -- Por UPDATE directo solo se cargan datos de envío; el estado pasa por b2b_suborder_transition.
    if new.status is distinct from old.status or new.reject_reason is distinct from old.reject_reason or new.respond_by is distinct from old.respond_by
       or new.delivered_at is distinct from old.delivered_at then
      raise exception 'USAR_TRANSICION';
    end if;
  end if;
  return new;
end $$;
