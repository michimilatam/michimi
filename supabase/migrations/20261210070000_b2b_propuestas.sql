-- Mayoristas: pedidos tomados por el vendedor del distribuidor.
-- El vendedor arma una propuesta para la sucursal de un cliente suyo; el comercio la revisa y, si la acepta,
-- los productos pasan a su carrito y confirma la compra como siempre (precio y cobertura se recalculan).
-- Nada se compra sin que el comercio confirme.

insert into b2b_role_permissions (role, permission) values
  ('distributor_owner','proposals.create'),('distributor_admin','proposals.create'),('sales_manager','proposals.create'),('sales_rep','proposals.create')
on conflict do nothing;

create type b2b_proposal_status as enum ('pendiente','aceptada','descartada');

create table b2b_order_proposals (
  id             uuid primary key default gen_random_uuid(),
  number         bigint generated always as identity unique,
  distributor_id uuid not null references b2b_organizations(id),
  branch_id      uuid not null references b2b_branches(id) on delete cascade,
  retailer_id    uuid not null references b2b_organizations(id),
  note           text check (char_length(note) <= 500),
  status         b2b_proposal_status not null default 'pendiente',
  created_by     uuid not null references profiles(id),
  created_at     timestamptz not null default now(),
  decided_by     uuid references profiles(id),
  decided_at     timestamptz
);
create index b2b_order_proposals_branch_idx on b2b_order_proposals (branch_id, status, created_at desc);
create index b2b_order_proposals_dist_idx on b2b_order_proposals (distributor_id, created_at desc);

create table b2b_proposal_items (
  proposal_id uuid not null references b2b_order_proposals(id) on delete cascade,
  offer_id    uuid not null references b2b_offers(id) on delete cascade,
  qty         integer not null check (qty between 1 and 100000),
  primary key (proposal_id, offer_id)
);

alter table b2b_order_proposals enable row level security;
alter table b2b_proposal_items enable row level security;
-- Lo ven el distribuidor (sus miembros), la sucursal del comercio y el operador. Se escribe solo por RPC.
create policy "partes ven la propuesta" on b2b_order_proposals for select
  using (b2b_is_member(distributor_id) or b2b_can_branch(branch_id, 'orders.view') or b2b_is_operator());
create policy "partes ven los ítems de la propuesta" on b2b_proposal_items for select
  using (exists (select 1 from b2b_order_proposals p where p.id = proposal_id
                 and (b2b_is_member(p.distributor_id) or b2b_can_branch(p.branch_id, 'orders.view') or b2b_is_operator())));
revoke all on b2b_order_proposals, b2b_proposal_items from anon;
revoke insert, update, delete on b2b_order_proposals, b2b_proposal_items from authenticated;
create trigger b2b_audit_proposals after insert or update or delete on b2b_order_proposals for each row execute function b2b_audit_trigger();

-- Sucursales de mis clientes (solo lo necesario para elegir a quién proponer).
create function b2b_customer_branches(p_distributor uuid)
returns table (branch_id uuid, branch_name text, city text, region text, retailer_id uuid, trade_name text)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, b.city, b.region, o.id, o.trade_name
    from b2b_distributor_customers c
    join b2b_organizations o on o.id = c.retailer_id and o.status = 'aprobada'
    join b2b_branches b on b.org_id = o.id and b.location_verified_at is not null
   where c.distributor_id = p_distributor and not c.blocked and b2b_has_perm(p_distributor, 'proposals.create')
   order by o.trade_name, b.name;
$$;

-- p_items: [{"offer_id": "...", "qty": 12}, ...]
create function b2b_propose_order(p_distributor uuid, p_branch uuid, p_items jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_retailer uuid; v_id uuid; v_n int; v_number bigint; v_dist text;
begin
  if not b2b_has_perm(p_distributor, 'proposals.create') then raise exception 'NO_PERMITIDO'; end if;
  select b.org_id into v_retailer from b2b_branches b
    join b2b_distributor_customers c on c.retailer_id = b.org_id and c.distributor_id = p_distributor and not c.blocked
   where b.id = p_branch;
  if v_retailer is null then raise exception 'NO_ES_CLIENTE: esa sucursal no es de un cliente tuyo'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'PROPUESTA_VACIA'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
              where (i->>'qty') is null or (i->>'qty')::int < 1
                 or not exists (select 1 from b2b_offers o where o.id = (i->>'offer_id')::uuid and o.distributor_id = p_distributor)) then
    raise exception 'OFERTA_AJENA: hay productos que no son ofertas tuyas o cantidades inválidas';
  end if;
  insert into b2b_order_proposals (distributor_id, branch_id, retailer_id, note, created_by)
  values (p_distributor, p_branch, v_retailer, nullif(trim(p_note), ''), auth.uid()) returning id, number into v_id, v_number;
  insert into b2b_proposal_items (proposal_id, offer_id, qty)
  select v_id, (i->>'offer_id')::uuid, sum((i->>'qty')::int) from jsonb_array_elements(p_items) i group by 1, 2;
  get diagnostics v_n = row_count;
  select trade_name into v_dist from b2b_organizations where id = p_distributor;
  perform b2b_notify_org(v_retailer, 'orders.place', 'Propuesta de pedido de ' || v_dist,
    v_n || ' productos. Revisala y, si te sirve, pasala al carrito.', '/mayoristas/carrito?sucursal=' || p_branch);
  perform b2b_email_org(v_retailer, 'orders.place', 'Propuesta de pedido de ' || v_dist,
    html_escape(v_dist) || ' te armó un pedido de ' || v_n || ' productos' || coalesce(': “' || html_escape(left(p_note, 200)) || '”', '') || '. No se compra nada hasta que lo confirmes.',
    'Revisar la propuesta', '/mayoristas/carrito?sucursal=' || p_branch, p_branch);
  return v_id;
end $$;

-- El comercio acepta: los productos pasan a su carrito (la cantidad propuesta reemplaza la que había).
create function b2b_accept_proposal(p_proposal uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare p b2b_order_proposals; v_cart uuid;
begin
  select * into p from b2b_order_proposals where id = p_proposal for update;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not b2b_can_branch(p.branch_id, 'orders.place') then raise exception 'NO_PERMITIDO'; end if;
  if p.status <> 'pendiente' then raise exception 'PROPUESTA_CERRADA: esa propuesta ya se usó o se descartó'; end if;
  insert into b2b_carts (branch_id) values (p.branch_id) on conflict (branch_id) do update set updated_at = now() returning id into v_cart;
  insert into b2b_cart_items (cart_id, offer_id, qty)
  select v_cart, offer_id, qty from b2b_proposal_items where proposal_id = p.id
  on conflict (cart_id, offer_id) do update set qty = excluded.qty;
  update b2b_order_proposals set status = 'aceptada', decided_by = auth.uid(), decided_at = now() where id = p.id;
  return p.branch_id;
end $$;

create function b2b_dismiss_proposal(p_proposal uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p b2b_order_proposals;
begin
  select * into p from b2b_order_proposals where id = p_proposal for update;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not (b2b_can_branch(p.branch_id, 'orders.place') or b2b_has_perm(p.distributor_id, 'proposals.create')) then raise exception 'NO_PERMITIDO'; end if;
  if p.status <> 'pendiente' then raise exception 'PROPUESTA_CERRADA: esa propuesta ya se usó o se descartó'; end if;
  update b2b_order_proposals set status = 'descartada', decided_by = auth.uid(), decided_at = now() where id = p.id;
end $$;

-- Propuestas con nombres legibles, para cada lado (las tablas de organizaciones y sucursales no se cruzan por RLS).
create function b2b_branch_proposals(p_branch uuid)
returns table (id uuid, number bigint, distributor text, note text, created_at timestamptz, items jsonb)
language sql stable security definer set search_path = public as $$
  select p.id, p.number, d.trade_name, p.note, p.created_at,
         (select jsonb_agg(jsonb_build_object('product', pr.name, 'presentation', v.presentation, 'brand', br.name, 'qty', i.qty) order by pr.name)
            from b2b_proposal_items i join b2b_offers o on o.id = i.offer_id join b2b_variants v on v.id = o.variant_id
            join b2b_products pr on pr.id = v.product_id join b2b_brands br on br.id = pr.brand_id where i.proposal_id = p.id)
    from b2b_order_proposals p join b2b_organizations d on d.id = p.distributor_id
   where p.branch_id = p_branch and p.status = 'pendiente' and b2b_can_branch(p_branch, 'orders.view')
   order by p.created_at desc;
$$;

create function b2b_distributor_proposals(p_distributor uuid)
returns table (id uuid, number bigint, retailer text, branch text, status b2b_proposal_status, note text, created_at timestamptz, seller text, lines int)
language sql stable security definer set search_path = public as $$
  select p.id, p.number, r.trade_name, b.name, p.status, p.note, p.created_at, pf.display_name,
         (select count(*)::int from b2b_proposal_items i where i.proposal_id = p.id)
    from b2b_order_proposals p join b2b_organizations r on r.id = p.retailer_id join b2b_branches b on b.id = p.branch_id
    left join profiles pf on pf.id = p.created_by
   where p.distributor_id = p_distributor and b2b_is_member(p_distributor)
   order by p.created_at desc limit 100;
$$;

revoke execute on function b2b_branch_proposals(uuid), b2b_distributor_proposals(uuid) from public, anon;
grant execute on function b2b_branch_proposals(uuid), b2b_distributor_proposals(uuid) to authenticated;

revoke execute on function b2b_customer_branches(uuid), b2b_propose_order(uuid, uuid, jsonb, text),
  b2b_accept_proposal(uuid), b2b_dismiss_proposal(uuid) from public, anon;
grant execute on function b2b_customer_branches(uuid), b2b_propose_order(uuid, uuid, jsonb, text),
  b2b_accept_proposal(uuid), b2b_dismiss_proposal(uuid) to authenticated;

notify pgrst, 'reload schema';
