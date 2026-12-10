-- =====================================================================
-- Michimi Mayoristas (B2B) — 3/3: carrito, checkout dividido por distribuidor,
-- subpedidos con máquina de estados, entregas, pagos directos, facturas y comisiones.
--
--  * Un carrito por sucursal; en el checkout nace una orden y un subpedido por distribuidor.
--  * Cada subpedido guarda una foto (snapshot) inmutable: precio, producto, vendedor legal,
--    condiciones y dirección. Cambios posteriores de catálogo, precio o territorio no la tocan.
--  * Si el precio cambió desde que el comprador vio el resumen, el checkout se frena (PRECIO_CAMBIO).
--  * La misma clave de idempotencia nunca crea dos pedidos.
--  * Nunca se reasigna un subpedido a otro distribuidor.
--  * El pago lo cobra el distribuidor; un pago declarado no está verificado hasta que él lo verifica.
--  * Los registros financieros no se borran: se corrigen con reversos.
-- =====================================================================

-- ---------- Carrito ---------------------------------------------------
create table b2b_carts (
  id         uuid primary key default gen_random_uuid(),
  branch_id  uuid not null unique references b2b_branches(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create table b2b_cart_items (
  cart_id  uuid not null references b2b_carts(id) on delete cascade,
  offer_id uuid not null references b2b_offers(id) on delete cascade,
  qty      integer not null check (qty between 1 and 100000),
  added_at timestamptz not null default now(),
  primary key (cart_id, offer_id)
);

-- ---------- Órdenes y subpedidos -------------------------------------
create type b2b_order_status as enum ('DRAFT','VALIDATING','AWAITING_CONFIRMATION','CONFIRMED','PROCESSING','PARTIALLY_COMPLETED','COMPLETED',
                                      'CANCELLED','PARTIALLY_CANCELLED','REQUIRES_ATTENTION','FAILED');
create type b2b_suborder_status as enum ('CREATED','SENT_TO_DISTRIBUTOR','ACCEPTED','PREPARING','READY_FOR_DISPATCH','DISPATCHED','IN_DELIVERY','DELIVERED',
                                         'REJECTED','CANCELLED','PARTIALLY_ACCEPTED','PARTIALLY_DELIVERED','DELIVERY_FAILED','RETURN_REQUESTED','RETURNED');
create type b2b_payment_status as enum ('DECLARED','PROOF_RECEIVED','VERIFIED','REJECTED','REFUNDED');

create table b2b_orders (
  id              uuid primary key default gen_random_uuid(),
  number          bigint generated always as identity unique,
  retailer_id     uuid not null references b2b_organizations(id),
  branch_id       uuid not null references b2b_branches(id),
  status          b2b_order_status not null default 'CONFIRMED',
  currency        text not null default 'PYG' references currencies(code),
  total_amount    bigint not null check (total_amount >= 0),
  idempotency_key text not null,
  quote_hash      text not null,
  notes           text,
  branch_snapshot jsonb not null,
  placed_by       uuid not null references profiles(id),
  placed_at       timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (retailer_id, idempotency_key)
);
create index b2b_orders_branch_idx on b2b_orders (branch_id, placed_at desc);

create table b2b_suborders (
  id                  uuid primary key default gen_random_uuid(),
  order_id            uuid not null references b2b_orders(id),
  order_number        bigint not null,     -- el distribuidor no lee la orden completa: el número viaja acá
  distributor_id      uuid not null references b2b_organizations(id),   -- vendedor legal; nunca cambia
  retailer_id         uuid not null references b2b_organizations(id),
  status              b2b_suborder_status not null default 'CREATED',
  subtotal            bigint not null check (subtotal >= 0),
  delivery_fee        bigint not null default 0 check (delivery_fee >= 0),
  total               bigint not null check (total >= 0),
  seller_snapshot     jsonb not null,     -- razón social, RUC, nombre comercial al confirmar
  conditions_snapshot jsonb not null,     -- pedido mínimo, envío, plazo, medios de pago al confirmar
  branch_snapshot     jsonb not null,     -- dirección, contacto y ubicación de entrega
  estimated_delivery  date,
  carrier             text,
  tracking_code       text,
  reject_reason       text,
  respond_by          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (order_id, distributor_id)
);
create index b2b_suborders_dist_idx on b2b_suborders (distributor_id, status, created_at desc);
create index b2b_suborders_order_idx on b2b_suborders (order_id);

create table b2b_order_items (
  id            uuid primary key default gen_random_uuid(),
  suborder_id   uuid not null references b2b_suborders(id),
  offer_id      uuid references b2b_offers(id) on delete set null,
  variant_id    uuid references b2b_variants(id),
  agreement_id  uuid references b2b_agreements(id),
  qty           integer not null check (qty > 0),
  delivered_qty integer check (delivered_qty >= 0),
  unit_price    bigint not null check (unit_price > 0),
  base_price    bigint not null,
  price_rule_id uuid,
  price_scope   text not null,
  tax_rate      smallint not null,
  line_total    bigint not null,
  snapshot      jsonb not null,         -- nombre, presentación, marca, SKU, código de barras
  check (delivered_qty is null or delivered_qty <= qty)
);
create index b2b_order_items_sub_idx on b2b_order_items (suborder_id);

-- Las fotos comerciales no se editan nunca (QA-010, QA-016).
create function b2b_freeze_snapshot() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'b2b_order_items' then
    if (new.qty, new.unit_price, new.base_price, new.price_rule_id, new.tax_rate, new.line_total, new.snapshot, new.suborder_id, new.offer_id, new.variant_id)
       is distinct from (old.qty, old.unit_price, old.base_price, old.price_rule_id, old.tax_rate, old.line_total, old.snapshot, old.suborder_id, old.offer_id, old.variant_id) then
      raise exception 'SNAPSHOT_INMUTABLE';
    end if;
  elsif tg_table_name = 'b2b_suborders' then
    if (new.order_id, new.order_number, new.distributor_id, new.retailer_id, new.subtotal, new.delivery_fee, new.total, new.seller_snapshot, new.conditions_snapshot, new.branch_snapshot)
       is distinct from (old.order_id, old.order_number, old.distributor_id, old.retailer_id, old.subtotal, old.delivery_fee, old.total, old.seller_snapshot, old.conditions_snapshot, old.branch_snapshot) then
      raise exception 'SNAPSHOT_INMUTABLE';
    end if;
    new.updated_at := now();
  elsif tg_table_name = 'b2b_orders' then
    if (new.retailer_id, new.branch_id, new.total_amount, new.idempotency_key, new.branch_snapshot, new.placed_by)
       is distinct from (old.retailer_id, old.branch_id, old.total_amount, old.idempotency_key, old.branch_snapshot, old.placed_by) then
      raise exception 'SNAPSHOT_INMUTABLE';
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger b2b_freeze_items before update on b2b_order_items for each row execute function b2b_freeze_snapshot();
create trigger b2b_freeze_suborders before update on b2b_suborders for each row execute function b2b_freeze_snapshot();
create trigger b2b_freeze_orders before update on b2b_orders for each row execute function b2b_freeze_snapshot();
create function b2b_no_delete() returns trigger language plpgsql as $$ begin raise exception 'NO_SE_BORRA: corregí con un reverso o un cambio de estado'; end $$;
create trigger b2b_keep_orders before delete on b2b_orders for each row execute function b2b_no_delete();
create trigger b2b_keep_suborders before delete on b2b_suborders for each row execute function b2b_no_delete();
create trigger b2b_keep_items before delete on b2b_order_items for each row execute function b2b_no_delete();

-- ---------- Máquina de estados del subpedido (§9.5) -------------------
-- side: quién puede hacer el paso. 'sistema' solo lo usa el checkout.
create table b2b_suborder_transitions (
  from_status b2b_suborder_status not null,
  to_status   b2b_suborder_status not null,
  side        text not null check (side in ('distribuidor','minorista','operador','sistema')),
  needs_reason boolean not null default false,
  primary key (from_status, to_status, side)
);
insert into b2b_suborder_transitions values
  ('CREATED','SENT_TO_DISTRIBUTOR','sistema',false),
  ('SENT_TO_DISTRIBUTOR','ACCEPTED','distribuidor',false),
  ('SENT_TO_DISTRIBUTOR','REJECTED','distribuidor',true),
  ('SENT_TO_DISTRIBUTOR','CANCELLED','minorista',true),
  ('SENT_TO_DISTRIBUTOR','CANCELLED','operador',true),
  ('ACCEPTED','PREPARING','distribuidor',false),
  ('ACCEPTED','CANCELLED','distribuidor',true),
  ('ACCEPTED','CANCELLED','operador',true),
  ('PREPARING','READY_FOR_DISPATCH','distribuidor',false),
  ('PREPARING','CANCELLED','distribuidor',true),
  ('READY_FOR_DISPATCH','DISPATCHED','distribuidor',false),
  ('DISPATCHED','IN_DELIVERY','distribuidor',false),
  ('DISPATCHED','DELIVERED','distribuidor',false),
  ('DISPATCHED','DELIVERED','minorista',false),
  ('IN_DELIVERY','DELIVERED','distribuidor',false),
  ('IN_DELIVERY','DELIVERED','minorista',false),
  ('DISPATCHED','PARTIALLY_DELIVERED','distribuidor',true),
  ('IN_DELIVERY','PARTIALLY_DELIVERED','distribuidor',true),
  ('DISPATCHED','DELIVERY_FAILED','distribuidor',true),
  ('IN_DELIVERY','DELIVERY_FAILED','distribuidor',true),
  ('DELIVERY_FAILED','DISPATCHED','distribuidor',false),
  ('DELIVERY_FAILED','CANCELLED','distribuidor',true),
  ('DELIVERY_FAILED','CANCELLED','operador',true),
  ('DELIVERED','RETURN_REQUESTED','minorista',true),
  ('PARTIALLY_DELIVERED','RETURN_REQUESTED','minorista',true),
  ('RETURN_REQUESTED','RETURNED','distribuidor',false),
  ('RETURN_REQUESTED','DELIVERED','distribuidor',true);
-- PARTIALLY_ACCEPTED existe en el tipo pero no tiene transiciones: la aceptación parcial
-- es una decisión pendiente (docs/b2b/DECISIONS.md, P-05).

create table b2b_suborder_history (
  id          bigint generated always as identity primary key,
  suborder_id uuid not null references b2b_suborders(id),
  from_status b2b_suborder_status,
  to_status   b2b_suborder_status not null,
  side        text not null,
  actor       uuid,
  reason      text,
  at          timestamptz not null default now()
);
create index b2b_suborder_history_idx on b2b_suborder_history (suborder_id, at);

create table b2b_delivery_events (
  id            bigint generated always as identity primary key,
  suborder_id   uuid not null references b2b_suborders(id),
  kind          text not null check (kind in ('nota','despacho','en_camino','entregado','entrega_parcial','fallida','evidencia')),
  note          text,
  evidence_path text,
  actor         uuid default auth.uid(),
  at            timestamptz not null default now()
);

-- Estado de la orden principal a partir de sus subpedidos.
create function b2b_order_rollup(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; n_dead int; n_done int; n_attn int; n_moving int; v b2b_order_status;
begin
  select count(*),
         count(*) filter (where status in ('REJECTED','CANCELLED')),
         count(*) filter (where status in ('REJECTED','CANCELLED','DELIVERED','PARTIALLY_DELIVERED','RETURNED')),
         count(*) filter (where status in ('DELIVERY_FAILED','RETURN_REQUESTED')),
         count(*) filter (where status not in ('CREATED','SENT_TO_DISTRIBUTOR'))
    into n, n_dead, n_done, n_attn, n_moving
    from b2b_suborders where order_id = p_order;
  v := case
    when n_dead = n then 'CANCELLED'
    when n_done = n and n_dead > 0 then 'PARTIALLY_CANCELLED'
    when n_done = n then 'COMPLETED'
    when n_attn > 0 then 'REQUIRES_ATTENTION'
    when n_done > 0 then 'PARTIALLY_COMPLETED'
    when n_moving > 0 then 'PROCESSING'
    else 'CONFIRMED' end;
  update b2b_orders set status = v where id = p_order and status is distinct from v;
end $$;

-- ---------- Notificaciones dentro de la plataforma --------------------
create table b2b_notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references profiles(id) on delete cascade,
  title      text not null,
  body       text not null,
  url        text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index b2b_notifications_user_idx on b2b_notifications (user_id, created_at desc);

-- Avisa a los miembros de una organización que tienen cierto permiso (in-app + push).
create function b2b_notify_org(p_org uuid, p_perm text, p_title text, p_body text, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select distinct m.user_id from b2b_members m join b2b_role_permissions rp on rp.role = m.role
            where m.org_id = p_org and rp.permission = p_perm loop
    insert into b2b_notifications (user_id, title, body, url) values (u, p_title, p_body, p_url);
    begin perform send_push(u, p_title, p_body, p_url, 'b2b'); exception when others then null; end;
  end loop;
end $$;

-- ---------- Cambio de estado (único camino) ---------------------------
create function b2b_suborder_transition(p_suborder uuid, p_to b2b_suborder_status, p_reason text default null)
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
  update b2b_suborders set status = p_to, reject_reason = case when p_to = 'REJECTED' then p_reason else reject_reason end where id = s.id;
  insert into b2b_suborder_history (suborder_id, from_status, to_status, side, actor, reason) values (s.id, s.status, p_to, t.side, auth.uid(), p_reason);
  -- Stock declarado: vuelve si el subpedido no se entrega.
  if p_to in ('REJECTED','CANCELLED') then
    update b2b_offers o set stock_qty = o.stock_qty + i.qty from b2b_order_items i
     where i.suborder_id = s.id and i.offer_id = o.id and o.stock_qty is not null;
  end if;
  if p_to in ('DELIVERED') then
    update b2b_order_items set delivered_qty = qty where suborder_id = s.id and delivered_qty is null;
  end if;
  if p_to in ('DELIVERED','PARTIALLY_DELIVERED') then perform b2b_commission_charge(s.id); end if;
  if p_to = 'RETURNED' then perform b2b_commission_reverse(s.id, 'Devolución'); end if;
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

-- Entrega parcial: el distribuidor informa lo entregado por línea (LOG-009).
create function b2b_suborder_deliver_partial(p_suborder uuid, p_lines jsonb, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare l jsonb;
begin
  if not exists (select 1 from b2b_suborders where id = p_suborder and b2b_has_perm(distributor_id, 'logistics.manage')) then raise exception 'NO_PERMITIDO'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    update b2b_order_items set delivered_qty = (l->>'delivered_qty')::int where id = (l->>'item_id')::uuid and suborder_id = p_suborder;
  end loop;
  update b2b_order_items set delivered_qty = 0 where suborder_id = p_suborder and delivered_qty is null;
  perform b2b_suborder_transition(p_suborder, 'PARTIALLY_DELIVERED', p_reason);
end $$;

-- ---------- Cotización y checkout (§9.2) ------------------------------
-- Valida el carrito de la sucursal y lo agrupa por distribuidor. El hash resume precios y
-- condiciones: el checkout exige el mismo hash que vio el comprador (ORD-010).
create function b2b_cart_quote(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_territory uuid; v_ready boolean; v_groups jsonb; v_total bigint; v_ok boolean; v_hash text;
begin
  if not b2b_can_branch(p_branch, 'orders.view') then raise exception 'NO_PERMITIDO'; end if;
  v_ready := b2b_branch_ready(p_branch);
  select territory_id into v_territory from b2b_branches where id = p_branch;
  with lines as (
    select ci.offer_id, ci.qty, o.distributor_id, d.trade_name, d.legal_name, d.ruc, d.ruc_dv, d.status d_status,
           o.status o_status, o.available, o.stock_qty, o.min_qty, o.multiple, o.valid_from, o.valid_to, o.lead_days, o.distributor_sku,
           v.id variant_id, v.master_sku, v.presentation, v.barcode, v.tax_rate, v.status v_status, p.name product_name, p.status p_status,
           br.id brand_id, br.name brand_name, br.status br_status,
           pr.unit_price, pr.base_price, pr.rule_id, pr.scope,
           case when v_territory is null then null else b2b_authorized(o.distributor_id, br.id, v_territory) end agreement_id
      from b2b_carts c join b2b_cart_items ci on ci.cart_id = c.id
      join b2b_offers o on o.id = ci.offer_id
      join b2b_organizations d on d.id = o.distributor_id
      join b2b_variants v on v.id = o.variant_id
      join b2b_products p on p.id = v.product_id
      join b2b_brands br on br.id = p.brand_id
      left join lateral b2b_resolve_price(p_branch, o.id, ci.qty) pr on true
     where c.branch_id = p_branch
  ), checked as (
    select l.*, array_remove(array[
      case when l.agreement_id is null then 'SIN_COBERTURA' end,
      case when l.d_status <> 'aprobada' or l.o_status <> 'publicada' or l.v_status <> 'activo' or l.p_status <> 'activo' or l.br_status <> 'activo'
                or now() < l.valid_from or (l.valid_to is not null and now() >= l.valid_to) then 'NO_DISPONIBLE' end,
      case when not l.available or (l.stock_qty is not null and l.stock_qty < l.qty) then 'SIN_STOCK' end,
      case when l.unit_price is null then 'SIN_PRECIO' end,
      case when l.qty < l.min_qty then 'MINIMO' end,
      case when l.qty % l.multiple <> 0 then 'MULTIPLO' end
    ], null) problems from lines l
  ), groups as (
    select c.distributor_id, c.trade_name, c.legal_name, c.ruc, c.ruc_dv,
           sum(c.qty * coalesce(c.unit_price, 0))::bigint subtotal,
           max(c.lead_days) lead_days,
           jsonb_agg(jsonb_build_object('offer_id', c.offer_id, 'variant_id', c.variant_id, 'product_name', c.product_name, 'presentation', c.presentation,
                     'brand_name', c.brand_name, 'qty', c.qty, 'unit_price', c.unit_price, 'line_total', c.qty * coalesce(c.unit_price, 0),
                     'price_scope', c.scope, 'min_qty', c.min_qty, 'multiple', c.multiple, 'problems', to_jsonb(c.problems)) order by c.product_name, c.presentation) lines,
           bool_and(cardinality(c.problems) = 0) lines_ok
      from checked c group by c.distributor_id, c.trade_name, c.legal_name, c.ruc, c.ruc_dv
  ), priced as (
    select g.*, s.min_order_amount, s.delivery_days, s.response_hours, s.notes cond_notes,
           case when s.free_delivery_from is not null and g.subtotal >= s.free_delivery_from then 0 else coalesce(s.delivery_fee, 0) end delivery_fee,
           coalesce(s.min_order_amount, 0) <= g.subtotal min_ok,
           (select coalesce(jsonb_agg(jsonb_build_object('kind', pm.kind, 'instructions', pm.instructions) order by pm.kind), '[]'::jsonb)
              from b2b_payment_methods pm where pm.distributor_id = g.distributor_id and pm.active) payment_methods
      from groups g left join b2b_distributor_settings s on s.distributor_id = g.distributor_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'distributor_id', p.distributor_id, 'trade_name', p.trade_name, 'subtotal', p.subtotal, 'delivery_fee', p.delivery_fee,
           'total', p.subtotal + p.delivery_fee, 'min_order_amount', coalesce(p.min_order_amount, 0), 'min_ok', p.min_ok,
           'delivery_days', p.delivery_days, 'lead_days', p.lead_days, 'response_hours', coalesce(p.response_hours, 24),
           'payment_methods', p.payment_methods, 'notes', p.cond_notes, 'lines', p.lines, 'ok', p.lines_ok and p.min_ok) order by p.trade_name), '[]'::jsonb),
         coalesce(sum(p.subtotal + p.delivery_fee), 0)::bigint,
         coalesce(bool_and(p.lines_ok and p.min_ok), false)
    into v_groups, v_total, v_ok from priced p;
  v_hash := md5(v_groups::text);
  return jsonb_build_object('branch_id', p_branch, 'branch_ready', v_ready, 'groups', v_groups, 'total', v_total,
                            'ok', v_ok and v_ready and jsonb_array_length(v_groups) > 0, 'hash', v_hash);
end $$;

create function b2b_checkout(p_branch uuid, p_quote_hash text, p_idempotency_key text, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_org uuid; v_existing uuid; q jsonb; g jsonb; l jsonb; v_order uuid; v_sub uuid; b b2b_branches;
        v_branch_snap jsonb; v_number bigint; o b2b_offers; pr record;
begin
  if not b2b_can_branch(p_branch, 'orders.place') then raise exception 'NO_PERMITIDO'; end if;
  if coalesce(trim(p_idempotency_key), '') = '' then raise exception 'IDEMPOTENCIA_REQUERIDA'; end if;
  select * into b from b2b_branches where id = p_branch;
  v_org := b.org_id;
  -- QA-015: reintentar con la misma clave devuelve el mismo pedido.
  perform pg_advisory_xact_lock(hashtextextended('b2b_checkout:' || v_org::text || ':' || p_idempotency_key, 0));
  select id into v_existing from b2b_orders where retailer_id = v_org and idempotency_key = p_idempotency_key;
  if v_existing is not null then return v_existing; end if;

  if not b2b_branch_ready(p_branch) then raise exception 'SUCURSAL_NO_LISTA: la sucursal necesita ubicación validada y el comercio aprobado'; end if;
  -- Bloqueamos las ofertas del carrito para que precio y stock no cambien mientras confirmamos.
  perform 1 from b2b_offers where id in (select ci.offer_id from b2b_cart_items ci join b2b_carts c on c.id = ci.cart_id where c.branch_id = p_branch) for update;
  q := b2b_cart_quote(p_branch);
  if jsonb_array_length(q->'groups') = 0 then raise exception 'CARRITO_VACIO'; end if;
  if not (q->>'ok')::boolean then raise exception 'CARRITO_CON_PROBLEMAS: revisá el carrito'; end if;
  if q->>'hash' is distinct from p_quote_hash then raise exception 'PRECIO_CAMBIO: cambiaron precios o condiciones; revisá y confirmá de nuevo'; end if;

  v_branch_snap := jsonb_build_object('name', b.name, 'address', b.address, 'region', b.region, 'city', b.city, 'neighborhood', b.neighborhood,
                     'lat', st_y(b.location::geometry), 'lng', st_x(b.location::geometry), 'contact_name', b.contact_name,
                     'contact_phone', b.contact_phone, 'delivery_notes', b.delivery_notes, 'opening_hours', b.opening_hours,
                     'retailer', (select jsonb_build_object('legal_name', legal_name, 'trade_name', trade_name, 'ruc', ruc, 'ruc_dv', ruc_dv) from b2b_organizations where id = v_org));
  insert into b2b_orders (retailer_id, branch_id, total_amount, idempotency_key, quote_hash, notes, branch_snapshot, placed_by)
  values (v_org, p_branch, (q->>'total')::bigint, p_idempotency_key, p_quote_hash, p_notes, v_branch_snap, auth.uid())
  returning id, number into v_order, v_number;

  for g in select * from jsonb_array_elements(q->'groups') loop
    insert into b2b_suborders (order_id, order_number, distributor_id, retailer_id, subtotal, delivery_fee, total, seller_snapshot, conditions_snapshot, branch_snapshot,
                               estimated_delivery, respond_by)
    select v_order, v_number, d.id, v_org, (g->>'subtotal')::bigint, (g->>'delivery_fee')::bigint, (g->>'total')::bigint,
           jsonb_build_object('legal_name', d.legal_name, 'trade_name', d.trade_name, 'ruc', d.ruc, 'ruc_dv', d.ruc_dv, 'phone', d.phone, 'email', d.email),
           g - 'lines' - 'ok' - 'min_ok' - 'subtotal' - 'total' - 'distributor_id' - 'trade_name',
           v_branch_snap, current_date + coalesce((g->>'lead_days')::int, 1),
           now() + make_interval(hours => coalesce((g->>'response_hours')::int, 24))
      from b2b_organizations d where d.id = (g->>'distributor_id')::uuid
    returning id into v_sub;
    for l in select * from jsonb_array_elements(g->'lines') loop
      select * into o from b2b_offers where id = (l->>'offer_id')::uuid;
      select * into pr from b2b_resolve_price(p_branch, o.id, (l->>'qty')::int);
      insert into b2b_order_items (suborder_id, offer_id, variant_id, agreement_id, qty, unit_price, base_price, price_rule_id, price_scope, tax_rate, line_total, snapshot)
      select v_sub, o.id, v.id,
             b2b_authorized(o.distributor_id, p.brand_id, b.territory_id),
             (l->>'qty')::int, pr.unit_price, pr.base_price, pr.rule_id, pr.scope, v.tax_rate, (l->>'qty')::int * pr.unit_price,
             jsonb_build_object('product_name', p.name, 'presentation', v.presentation, 'unit', v.unit, 'units_per_pack', v.units_per_pack,
                                'brand', br.name, 'master_sku', v.master_sku, 'distributor_sku', o.distributor_sku, 'barcode', v.barcode, 'currency', o.currency)
        from b2b_variants v join b2b_products p on p.id = v.product_id join b2b_brands br on br.id = p.brand_id
       where v.id = o.variant_id;
      if o.stock_qty is not null then
        update b2b_offers set stock_qty = stock_qty - (l->>'qty')::int where id = o.id;
      end if;
    end loop;
    insert into b2b_suborder_history (suborder_id, from_status, to_status, side, actor) values (v_sub, null, 'CREATED', 'sistema', auth.uid());
    update b2b_suborders set status = 'SENT_TO_DISTRIBUTOR' where id = v_sub;
    insert into b2b_suborder_history (suborder_id, from_status, to_status, side, actor) values (v_sub, 'CREATED', 'SENT_TO_DISTRIBUTOR', 'sistema', auth.uid());
    -- El minorista pasa a ser cliente del distribuidor (sin segmento ni grupo hasta que él lo asigne).
    insert into b2b_distributor_customers (distributor_id, retailer_id) values ((g->>'distributor_id')::uuid, v_org) on conflict do nothing;
    perform b2b_notify_org((g->>'distributor_id')::uuid, 'suborders.view', 'Nuevo pedido ' || v_number,
                           (select trade_name from b2b_organizations where id = v_org) || ' — ₲ ' || to_char((g->>'total')::bigint, 'FM999G999G999G999'),
                           '/mayoristas/distribuidor/pedidos/' || v_sub);
  end loop;
  delete from b2b_cart_items where cart_id = (select id from b2b_carts where branch_id = p_branch);
  perform b2b_log('checkout', 'b2b_orders', v_order::text, v_org, jsonb_build_object('total', q->'total', 'subpedidos', jsonb_array_length(q->'groups')));
  return v_order;
end $$;

-- ---------- Pagos directos al distribuidor (§10) ----------------------
create type b2b_payment_kind as enum ('transferencia','qr','efectivo_contra_entrega','pos','enlace_pago','credito');
create table b2b_payment_methods (
  id             uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references b2b_organizations(id) on delete cascade,
  kind           b2b_payment_kind not null,
  instructions   text,            -- cuenta, alias, condiciones de crédito
  active         boolean not null default true,
  unique (distributor_id, kind)
);

create table b2b_payments (
  id            uuid primary key default gen_random_uuid(),
  suborder_id   uuid not null references b2b_suborders(id),
  distributor_id uuid not null references b2b_organizations(id),   -- beneficiario
  amount        bigint not null check (amount > 0),
  currency      text not null default 'PYG',
  kind          b2b_payment_kind not null,
  reference     text,
  proof_path    text,
  status        b2b_payment_status not null default 'DECLARED',
  declared_by   uuid references profiles(id),
  declared_at   timestamptz not null default now(),
  verified_by   uuid references profiles(id),
  verified_at   timestamptz,
  reject_reason text
);
create index b2b_payments_sub_idx on b2b_payments (suborder_id);
create trigger b2b_keep_payments before delete on b2b_payments for each row execute function b2b_no_delete();
create trigger b2b_audit_payments after insert or update on b2b_payments for each row execute function b2b_audit_trigger();

-- El comercio (o el distribuidor, si cobró en mano) declara el pago. Nunca nace verificado (QA-013).
create function b2b_declare_payment(p_suborder uuid, p_amount bigint, p_kind b2b_payment_kind, p_reference text default null, p_proof_path text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare s b2b_suborders; v_id uuid;
begin
  select * into s from b2b_suborders where id = p_suborder;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not (exists (select 1 from b2b_orders o where o.id = s.order_id and b2b_can_branch(o.branch_id, 'payments.declare'))
          or b2b_has_perm(s.distributor_id, 'payments.verify')) then raise exception 'NO_PERMITIDO'; end if;
  if s.status in ('REJECTED','CANCELLED','CREATED') then raise exception 'SUBPEDIDO_NO_COBRABLE'; end if;
  insert into b2b_payments (suborder_id, distributor_id, amount, kind, reference, proof_path, status, declared_by)
  values (s.id, s.distributor_id, p_amount, p_kind, p_reference, p_proof_path,
          (case when p_proof_path is not null then 'PROOF_RECEIVED' else 'DECLARED' end)::b2b_payment_status, auth.uid())
  returning id into v_id;
  perform b2b_notify_org(s.distributor_id, 'payments.verify', 'Pago declarado', '₲ ' || to_char(p_amount, 'FM999G999G999G999') || ' por ' || p_kind::text,
                         '/mayoristas/distribuidor/pedidos/' || s.id);
  return v_id;
end $$;

create function b2b_review_payment(p_payment uuid, p_status b2b_payment_status, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p b2b_payments;
begin
  select * into p from b2b_payments where id = p_payment for update;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not b2b_has_perm(p.distributor_id, 'payments.verify') then raise exception 'NO_PERMITIDO'; end if;
  if p_status not in ('VERIFIED','REJECTED','REFUNDED') then raise exception 'ESTADO_INVALIDO'; end if;
  if p_status = 'REFUNDED' and p.status <> 'VERIFIED' then raise exception 'ESTADO_INVALIDO'; end if;
  if p_status in ('VERIFIED','REJECTED') and p.status not in ('DECLARED','PROOF_RECEIVED') then raise exception 'ESTADO_INVALIDO'; end if;
  if p_status = 'REJECTED' and coalesce(trim(p_reason), '') = '' then raise exception 'MOTIVO_REQUERIDO'; end if;
  update b2b_payments set status = p_status, verified_by = auth.uid(), verified_at = now(), reject_reason = p_reason where id = p.id;
end $$;

-- ---------- Factura (la emite el distribuidor) ------------------------
create table b2b_invoice_refs (
  id          uuid primary key default gen_random_uuid(),
  suborder_id uuid not null references b2b_suborders(id),
  distributor_id uuid not null references b2b_organizations(id),
  number      text not null,          -- 001-001-0000123
  timbrado    text,
  cdc         text,                   -- código de control SIFEN, si es electrónica
  issued_on   date not null,
  amount      bigint,
  file_path   text,
  created_by  uuid references profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (distributor_id, number)
);

-- ---------- Comisiones del marketplace (§10.5) ------------------------
create table b2b_commission_rules (
  id             uuid primary key default gen_random_uuid(),
  distributor_id uuid references b2b_organizations(id),   -- null = regla general
  pct_bp         integer not null default 0 check (pct_bp between 0 and 5000),  -- 200 = 2 %
  fixed_amount   bigint not null default 0 check (fixed_amount >= 0),
  starts_on      date not null default current_date,
  ends_on        date,
  active         boolean not null default true,
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now()
);
create trigger b2b_audit_commission_rules after insert or update or delete on b2b_commission_rules for each row execute function b2b_audit_trigger();

create table b2b_commission_records (
  id             uuid primary key default gen_random_uuid(),
  suborder_id    uuid not null references b2b_suborders(id),
  distributor_id uuid not null references b2b_organizations(id),
  rule_id        uuid references b2b_commission_rules(id),
  rule_snapshot  jsonb not null,
  base_amount    bigint not null,
  amount         bigint not null,        -- negativo en un reverso
  currency       text not null default 'PYG',
  kind           text not null check (kind in ('cargo','reverso')),
  reverses_id    uuid references b2b_commission_records(id),
  settlement     text not null default 'pendiente' check (settlement in ('pendiente','facturada','liquidada')),
  note           text,
  created_at     timestamptz not null default now()
);
create unique index b2b_commission_one_charge on b2b_commission_records (suborder_id) where kind = 'cargo';
create unique index b2b_commission_one_reverse on b2b_commission_records (reverses_id) where kind = 'reverso';
create trigger b2b_keep_commissions before delete on b2b_commission_records for each row execute function b2b_no_delete();
create function b2b_commission_guard() returns trigger language plpgsql as $$
begin
  if (new.suborder_id, new.distributor_id, new.rule_id, new.rule_snapshot, new.base_amount, new.amount, new.kind, new.reverses_id)
     is distinct from (old.suborder_id, old.distributor_id, old.rule_id, old.rule_snapshot, old.base_amount, old.amount, old.kind, old.reverses_id) then
    raise exception 'SNAPSHOT_INMUTABLE: corregí con un reverso';
  end if;
  return new;
end $$;
create trigger b2b_commission_guard before update on b2b_commission_records for each row execute function b2b_commission_guard();

-- Base de cálculo provisoria: lo entregado (cantidad entregada × precio), sin envío.
-- Es la decisión pendiente P-06 de docs/b2b/DECISIONS.md.
create function b2b_commission_charge(p_suborder uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s b2b_suborders; r b2b_commission_rules; v_base bigint;
begin
  select * into s from b2b_suborders where id = p_suborder;
  if exists (select 1 from b2b_commission_records where suborder_id = s.id and kind = 'cargo') then return; end if;
  select * into r from b2b_commission_rules
   where active and (distributor_id = s.distributor_id or distributor_id is null)
     and s.created_at::date between starts_on and coalesce(ends_on, 'infinity'::date)
   order by (distributor_id is null), starts_on desc limit 1;
  if r.id is null then return; end if;
  select coalesce(sum(coalesce(delivered_qty, qty) * unit_price), 0) into v_base from b2b_order_items where suborder_id = s.id;
  insert into b2b_commission_records (suborder_id, distributor_id, rule_id, rule_snapshot, base_amount, amount, kind)
  values (s.id, s.distributor_id, r.id, to_jsonb(r), v_base, (v_base * r.pct_bp + 5000) / 10000 + r.fixed_amount, 'cargo');
end $$;

create function b2b_commission_reverse(p_suborder uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare c b2b_commission_records;
begin
  select * into c from b2b_commission_records where suborder_id = p_suborder and kind = 'cargo';
  if c.id is null or exists (select 1 from b2b_commission_records where reverses_id = c.id) then return; end if;
  insert into b2b_commission_records (suborder_id, distributor_id, rule_id, rule_snapshot, base_amount, amount, kind, reverses_id, note)
  values (c.suborder_id, c.distributor_id, c.rule_id, c.rule_snapshot, -c.base_amount, -c.amount, 'reverso', c.id, p_note);
end $$;

-- ---------- RLS ------------------------------------------------------
alter table b2b_carts enable row level security;
alter table b2b_cart_items enable row level security;
alter table b2b_orders enable row level security;
alter table b2b_suborders enable row level security;
alter table b2b_order_items enable row level security;
alter table b2b_suborder_transitions enable row level security;
alter table b2b_suborder_history enable row level security;
alter table b2b_delivery_events enable row level security;
alter table b2b_notifications enable row level security;
alter table b2b_payment_methods enable row level security;
alter table b2b_payments enable row level security;
alter table b2b_invoice_refs enable row level security;
alter table b2b_commission_rules enable row level security;
alter table b2b_commission_records enable row level security;

create function b2b_can_see_suborder(p_suborder uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from b2b_suborders s join b2b_orders o on o.id = s.order_id where s.id = p_suborder
                 and (b2b_has_perm(s.distributor_id, 'suborders.view') or b2b_can_branch(o.branch_id, 'orders.view') or b2b_is_operator()));
$$;

create policy "comercio usa su carrito" on b2b_carts for all using (b2b_can_branch(branch_id, 'orders.place')) with check (b2b_can_branch(branch_id, 'orders.place'));
create policy "comercio arma su carrito" on b2b_cart_items for all
  using (exists (select 1 from b2b_carts c where c.id = cart_id and b2b_can_branch(c.branch_id, 'orders.place')))
  with check (exists (select 1 from b2b_carts c where c.id = cart_id and b2b_can_branch(c.branch_id, 'orders.place')));

-- Órdenes: solo el comercio (y el operador). El distribuidor ve únicamente su subpedido.
create policy "comercio ve sus órdenes" on b2b_orders for select using (b2b_can_branch(branch_id, 'orders.view') or b2b_is_operator());
create policy "partes ven el subpedido" on b2b_suborders for select using (b2b_can_see_suborder(id));
create policy "distribuidor carga envío" on b2b_suborders for update using (b2b_has_perm(distributor_id, 'logistics.manage')) with check (b2b_has_perm(distributor_id, 'logistics.manage'));
create function b2b_suborder_field_guard() returns trigger language plpgsql set search_path = public as $$
-- Sin security definer a propósito: current_user tiene que ser el rol de la API.
begin
  if current_user in ('authenticated','anon') then
    -- Por UPDATE directo solo se cargan datos de envío; el estado pasa por b2b_suborder_transition.
    if new.status is distinct from old.status or new.reject_reason is distinct from old.reject_reason or new.respond_by is distinct from old.respond_by then
      raise exception 'USAR_TRANSICION';
    end if;
  end if;
  return new;
end $$;
create trigger b2b_suborder_field_guard before update on b2b_suborders for each row execute function b2b_suborder_field_guard();

create policy "partes ven los ítems" on b2b_order_items for select using (b2b_can_see_suborder(suborder_id));
create policy "transiciones públicas" on b2b_suborder_transitions for select using (true);
create policy "partes ven el historial" on b2b_suborder_history for select using (b2b_can_see_suborder(suborder_id));
create policy "partes ven la entrega" on b2b_delivery_events for select using (b2b_can_see_suborder(suborder_id));
create policy "distribuidor registra la entrega" on b2b_delivery_events for insert with check (
  exists (select 1 from b2b_suborders s where s.id = suborder_id and b2b_has_perm(s.distributor_id, 'logistics.manage')) and actor = auth.uid());
create policy "mis avisos" on b2b_notifications for select using (user_id = auth.uid());
create policy "marco mis avisos" on b2b_notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Los medios de pago los ve quien compra (comercio aprobado) y el distribuidor los gestiona.
create policy "medios de pago visibles" on b2b_payment_methods for select using (
  b2b_is_member(distributor_id) or b2b_is_operator()
  or exists (select 1 from b2b_members m join b2b_organizations o on o.id = m.org_id where m.user_id = auth.uid() and o.kind = 'minorista' and o.status = 'aprobada'));
create policy "distribuidor gestiona medios de pago" on b2b_payment_methods for all using (b2b_has_perm(distributor_id, 'payments.verify')) with check (b2b_has_perm(distributor_id, 'payments.verify'));
create policy "partes ven pagos" on b2b_payments for select using (b2b_can_see_suborder(suborder_id));
create policy "partes ven facturas" on b2b_invoice_refs for select using (b2b_can_see_suborder(suborder_id));
create policy "distribuidor carga facturas" on b2b_invoice_refs for insert with check (
  b2b_has_perm(distributor_id, 'payments.verify') and exists (select 1 from b2b_suborders s where s.id = suborder_id and s.distributor_id = b2b_invoice_refs.distributor_id));
create policy "operador gestiona comisiones" on b2b_commission_rules for all using (b2b_is_operator()) with check (b2b_is_operator());
create policy "distribuidor ve su regla" on b2b_commission_rules for select using (distributor_id is not null and b2b_has_perm(distributor_id, 'commissions.view'));
create policy "distribuidor ve sus comisiones" on b2b_commission_records for select using (b2b_has_perm(distributor_id, 'commissions.view') or b2b_is_operator());
create policy "operador liquida comisiones" on b2b_commission_records for update using (b2b_is_operator()) with check (b2b_is_operator());

-- Clientes del distribuidor con los datos mínimos para atenderlos (§17.2): sin su historial en otros distribuidores.
create function b2b_my_customers(p_distributor uuid)
returns table (retailer_id uuid, trade_name text, legal_name text, ruc text, ruc_dv smallint, segment text, group_id uuid, blocked boolean, since timestamptz)
language sql stable security definer set search_path = public as $$
  select c.retailer_id, o.trade_name, o.legal_name, o.ruc, o.ruc_dv, c.segment, c.group_id, c.blocked, c.created_at
    from b2b_distributor_customers c join b2b_organizations o on o.id = c.retailer_id
   where c.distributor_id = p_distributor and b2b_is_member(p_distributor)
   order by o.trade_name;
$$;

-- ---------- Permisos de ejecución ------------------------------------
-- Postgres da EXECUTE a PUBLIC por defecto: lo sacamos de todo lo b2b_ y habilitamos solo lo necesario.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'b2b\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function
  b2b_is_operator(), b2b_is_member(uuid), b2b_has_perm(uuid, text), b2b_org_approved(uuid), b2b_can_branch(uuid, text),
  b2b_can_edit_brand_catalog(uuid), b2b_can_propose_for_brand(uuid, uuid), b2b_can_see_suborder(uuid), b2b_ruc_dv(text),
  b2b_territory_chain(uuid), b2b_branch_ready(uuid),
  b2b_register_org(b2b_org_kind, text, text, text, smallint, text, text, text),
  b2b_set_org_status(uuid, b2b_org_status, text, b2b_ruc_status),
  b2b_add_member(uuid, text, text, uuid), b2b_remove_member(uuid, uuid, text),
  b2b_verify_branch_location(uuid),
  b2b_save_agreement(uuid, uuid, uuid, uuid, date, date, b2b_agreement_status, boolean, text, text), b2b_approve_exception(uuid),
  b2b_catalog(uuid, text, text, uuid, integer, integer), b2b_coverage(uuid),
  b2b_cart_quote(uuid), b2b_checkout(uuid, text, text, text),
  b2b_suborder_transition(uuid, b2b_suborder_status, text), b2b_suborder_deliver_partial(uuid, jsonb, text),
  b2b_declare_payment(uuid, bigint, b2b_payment_kind, text, text), b2b_review_payment(uuid, b2b_payment_status, text),
  b2b_my_customers(uuid), b2b_distributors_directory()
to authenticated;
grant execute on function b2b_ruc_dv(text), b2b_is_operator(), b2b_is_member(uuid), b2b_has_perm(uuid, text), b2b_can_edit_brand_catalog(uuid) to anon;  -- usadas por las políticas de catálogo público

-- Lo comercial no se lee como anónimo aunque RLS ya lo filtre (defensa en profundidad).
revoke all on b2b_organizations, b2b_members, b2b_audit, b2b_branches, b2b_agreements, b2b_offers, b2b_distributor_settings,
  b2b_customer_groups, b2b_distributor_customers, b2b_price_rules, b2b_coverage_requests, b2b_carts, b2b_cart_items, b2b_orders,
  b2b_suborders, b2b_order_items, b2b_suborder_history, b2b_delivery_events, b2b_notifications, b2b_payment_methods, b2b_payments,
  b2b_invoice_refs, b2b_commission_rules, b2b_commission_records from anon;
-- Lo que solo cambia por RPC no admite escritura directa.
revoke insert, update, delete on b2b_audit, b2b_agreements, b2b_orders, b2b_order_items, b2b_suborder_history, b2b_payments,
  b2b_commission_records, b2b_suborder_transitions, b2b_roles, b2b_role_permissions, b2b_organizations, b2b_members from authenticated;
grant update on b2b_organizations to authenticated;   -- datos de contacto (el trigger protege el resto)
grant update (settlement) on b2b_commission_records to authenticated;
