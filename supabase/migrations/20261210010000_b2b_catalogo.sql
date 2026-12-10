-- =====================================================================
-- Michimi Mayoristas (B2B) — 2/3: sucursales, catálogo maestro, acuerdos
-- con exclusividad territorial, ofertas y motor de precios privados.
--
--  * La sucursal geolocalizada y validada es el contexto de cobertura y precio.
--  * Un solo distribuidor primario activo por marca + territorio + canal + período,
--    también entre territorios que se contienen (país ⊃ departamento ⊃ distrito).
--  * El precio base y las reglas de precio nunca se leen directo: el minorista
--    solo recibe su precio resuelto por b2b_catalog / b2b_resolve_price.
-- =====================================================================

-- ---------- Sucursales del minorista --------------------------------
create table b2b_branches (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references b2b_organizations(id) on delete cascade,
  name                 text not null check (char_length(name) between 2 and 80),
  address              text not null check (char_length(address) between 5 and 200),
  region               text not null,          -- departamento (nombres de countries.ts)
  city                 text not null,          -- distrito / ciudad declarada
  neighborhood         text,
  location             extensions.geography(Point, 4326),
  lat                  double precision generated always as (extensions.st_y(location::extensions.geometry)) stored,
  lng                  double precision generated always as (extensions.st_x(location::extensions.geometry)) stored,
  location_verified_at timestamptz,
  location_verified_by uuid references profiles(id),
  territory_id         uuid references b2b_territories(id),
  contact_name         text,
  contact_phone        text,
  delivery_notes       text,
  opening_hours        text,
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index b2b_branches_org_idx on b2b_branches (org_id);
alter table b2b_members add constraint b2b_members_branch_fk foreign key (branch_id) references b2b_branches(id) on delete cascade;

-- Mover el punto o cambiar el departamento anula la validación: hay que volver a validar.
create function b2b_branch_guard() returns trigger language plpgsql set search_path = public, extensions as $$
-- Sin security definer a propósito: current_user tiene que ser el rol de la API.
begin
  if (select kind from b2b_organizations where id = new.org_id) <> 'minorista' then
    raise exception 'SOLO_MINORISTAS: solo un comercio minorista tiene sucursales';
  end if;
  if tg_op = 'UPDATE' then
    if current_user in ('authenticated','anon') and not b2b_is_operator() then
      new.location_verified_at := old.location_verified_at; new.location_verified_by := old.location_verified_by;
      new.territory_id := old.territory_id; new.org_id := old.org_id;
    end if;
    if new.location is distinct from old.location or new.region is distinct from old.region then
      new.location_verified_at := null; new.location_verified_by := null; new.territory_id := null;
    end if;
  elsif current_user in ('authenticated','anon') then
    new.location_verified_at := null; new.location_verified_by := null; new.territory_id := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger b2b_branch_guard before insert or update on b2b_branches for each row execute function b2b_branch_guard();

-- ¿Puedo actuar sobre esta sucursal con este permiso? Respeta miembros limitados a una sucursal.
create function b2b_can_branch(p_branch uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from b2b_branches b
                 join b2b_members m on m.org_id = b.org_id and m.user_id = auth.uid() and (m.branch_id is null or m.branch_id = b.id)
                 join b2b_role_permissions rp on rp.role = m.role and rp.permission = p_perm
                 where b.id = p_branch);
$$;

-- El territorio más chico que contiene el punto (por polígono); si todavía no hay
-- polígonos cargados, el departamento declarado. Se fija al validar la ubicación.
create function b2b_resolve_territory(p_branch uuid) returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(
    (select t.id from b2b_territories t, b2b_branches b
      where b.id = p_branch and t.active and t.boundary is not null and b.location is not null
        and st_contains(t.boundary, b.location::geometry)
      order by t.level desc limit 1),
    (select t.id from b2b_territories t join b2b_branches b on b.id = p_branch
      where t.level = 'departamento' and t.active and t.name = b.region and t.country = 'PY'));
$$;

-- RET-006: el operador valida la ubicación (revisa el punto en el mapa) y fija el territorio.
create function b2b_verify_branch_location(p_branch uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_t uuid;
begin
  if not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  if (select location from b2b_branches where id = p_branch) is null then raise exception 'SIN_GPS: la sucursal no tiene ubicación'; end if;
  v_t := b2b_resolve_territory(p_branch);
  if v_t is null then raise exception 'SIN_TERRITORIO: no se pudo ubicar la sucursal en un territorio'; end if;
  update b2b_branches set location_verified_at = now(), location_verified_by = auth.uid(), territory_id = v_t where id = p_branch;
  perform b2b_log('verificar_ubicacion', 'b2b_branches', p_branch::text, (select org_id from b2b_branches where id = p_branch), jsonb_build_object('territorio', v_t));
  return v_t;
end $$;

-- Lista para comprar: sucursal activa, ubicación validada y comercio aprobado.
create function b2b_branch_ready(p_branch uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from b2b_branches b join b2b_organizations o on o.id = b.org_id
                 where b.id = p_branch and b.active and b.location_verified_at is not null
                   and b.territory_id is not null and o.status = 'aprobada');
$$;

-- ---------- Catálogo maestro -----------------------------------------
create table b2b_categories (
  slug     text primary key,
  label    text not null,
  position smallint not null default 0
);
insert into b2b_categories values
  ('bebidas','Bebidas',1),('almacen','Almacén',2),('lacteos','Lácteos y frescos',3),('fiambreria','Fiambrería',4),
  ('congelados','Congelados',5),('panificados','Panificados',6),('golosinas','Golosinas y snacks',7),
  ('limpieza','Limpieza',8),('higiene','Higiene personal',9),('mascotas','Mascotas',10),('bazar','Bazar y descartables',11),('otros','Otros',99);

create type b2b_catalog_status as enum ('propuesto','activo','suspendido');

create table b2b_brands (
  id              uuid primary key default gen_random_uuid(),
  manufacturer_id uuid references b2b_organizations(id),     -- null hasta que la marca se sume
  name            text not null check (char_length(name) between 1 and 80),
  slug            text not null unique check (slug ~ '^[a-z0-9-]{1,60}$'),
  logo_path       text,
  status          b2b_catalog_status not null default 'propuesto',
  created_at      timestamptz not null default now()
);

create table b2b_products (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references b2b_brands(id),
  name        text not null check (char_length(name) between 2 and 140),
  description text,
  category    text not null references b2b_categories(slug),
  attributes  jsonb not null default '{}'::jsonb,
  status      b2b_catalog_status not null default 'propuesto',
  proposed_by uuid references b2b_organizations(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  search      tsvector generated always as (to_tsvector('spanish', coalesce(name,'') || ' ' || coalesce(description,''))) stored
);
create index b2b_products_brand_idx on b2b_products (brand_id);
create index b2b_products_search_idx on b2b_products using gin (search);

-- Variante = presentación vendible (botella 2 L, pack x6, caja x12…). Las ofertas apuntan acá.
create table b2b_variants (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references b2b_products(id) on delete cascade,
  master_sku     text not null unique check (master_sku ~ '^[A-Za-z0-9._-]{2,40}$'),
  presentation   text not null,                -- "Botella 2 L", "Pack x 6 unidades"
  unit           text not null default 'unidad' check (unit in ('unidad','pack','caja','fardo','bolsa','kg','litro','docena','display')),
  units_per_pack integer not null default 1 check (units_per_pack >= 1),
  barcode        text unique check (barcode ~ '^[0-9]{8,14}$'),
  tax_rate       smallint not null default 10 check (tax_rate in (0,5,10)),   -- IVA Paraguay
  weight_g       integer check (weight_g > 0),
  image_path     text,
  status         b2b_catalog_status not null default 'propuesto',
  created_at     timestamptz not null default now()
);
create index b2b_variants_product_idx on b2b_variants (product_id);

-- ---------- Acuerdos de distribución (exclusividad) ------------------
create type b2b_agreement_status as enum ('borrador','activo','suspendido','vencido','rescindido');
create table b2b_agreements (
  id              uuid primary key default gen_random_uuid(),
  brand_id        uuid not null references b2b_brands(id),
  distributor_id  uuid not null references b2b_organizations(id),
  territory_id    uuid not null references b2b_territories(id),
  channel         text not null default 'tradicional',     -- canal tradicional: despensas, autoservicios, copetines…
  starts_on       date not null,
  ends_on         date,                                    -- null = sin vencimiento
  status          b2b_agreement_status not null default 'borrador',
  is_exception    boolean not null default false,          -- distribuidor adicional, requiere aprobación del operador
  exception_reason text,
  approved_by     uuid references profiles(id),
  approved_at     timestamptz,
  notes           text,
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  check (not is_exception or coalesce(trim(exception_reason), '') <> ''),
  -- QA-007 a nivel base: mismo territorio exacto, períodos superpuestos → rechazado.
  constraint b2b_exclusividad exclude using gist (
    brand_id with =, territory_id with =, channel with =,
    daterange(starts_on, ends_on, '[]') with &&
  ) where (status = 'activo' and not is_exception)
);
create index b2b_agreements_lookup_idx on b2b_agreements (brand_id, channel, status);
create index b2b_agreements_dist_idx on b2b_agreements (distributor_id);

-- Exclusividad entre territorios anidados (un acuerdo nacional choca con uno departamental)
-- y validaciones de activación. Un candado por marca evita activaciones concurrentes.
create function b2b_agreement_guard() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_conflict uuid;
begin
  if (select kind from b2b_organizations where id = new.distributor_id) <> 'distribuidor' then
    raise exception 'NO_ES_DISTRIBUIDOR';
  end if;
  if new.status = 'activo' then
    if not b2b_org_approved(new.distributor_id) then raise exception 'DISTRIBUIDOR_NO_APROBADO'; end if;
    if new.is_exception and new.approved_at is null then raise exception 'EXCEPCION_SIN_APROBAR: la excepción la aprueba el operador'; end if;
    if not new.is_exception then
      perform pg_advisory_xact_lock(hashtextextended('b2b_brand:' || new.brand_id::text || ':' || new.channel, 0));
      select a.id into v_conflict from b2b_agreements a
       where a.id <> new.id and a.brand_id = new.brand_id and a.channel = new.channel
         and a.status = 'activo' and not a.is_exception
         and daterange(a.starts_on, a.ends_on, '[]') && daterange(new.starts_on, new.ends_on, '[]')
         and (a.territory_id in (select id from b2b_territory_chain(new.territory_id))
              or new.territory_id in (select id from b2b_territory_chain(a.territory_id)))
       limit 1;
      if v_conflict is not null then
        raise exception 'EXCLUSIVIDAD: ya hay un distribuidor primario activo para esa marca en ese territorio (acuerdo %)', v_conflict;
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger b2b_agreement_guard before insert or update on b2b_agreements for each row execute function b2b_agreement_guard();
create trigger b2b_audit_agreements after insert or update or delete on b2b_agreements for each row execute function b2b_audit_trigger();

-- ¿Este distribuidor está autorizado hoy para esta marca en el territorio de la sucursal?
create function b2b_authorized(p_distributor uuid, p_brand uuid, p_territory uuid, p_on date default current_date, p_channel text default 'tradicional')
returns uuid language sql stable security definer set search_path = public as $$
  select a.id from b2b_agreements a
   where a.distributor_id = p_distributor and a.brand_id = p_brand and a.channel = p_channel and a.status = 'activo'
     and p_on between a.starts_on and coalesce(a.ends_on, 'infinity'::date)
     and (not a.is_exception or a.approved_at is not null)
     and a.territory_id in (select id from b2b_territory_chain(p_territory))
   order by a.is_exception limit 1;
$$;

-- Distribuidores aprobados (solo nombre) para que una marca o el operador elijan a quién autorizar.
create function b2b_distributors_directory()
returns table (id uuid, trade_name text, legal_name text)
language sql stable security definer set search_path = public as $$
  select o.id, o.trade_name, o.legal_name from b2b_organizations o
   where o.kind = 'distribuidor' and o.status = 'aprobada'
     and (b2b_is_operator() or exists (select 1 from b2b_members m join b2b_organizations f on f.id = m.org_id
                                        where m.user_id = auth.uid() and f.kind = 'fabricante' and f.status = 'aprobada'))
   order by o.trade_name;
$$;

-- Marca o operador crean el acuerdo; activarlo pasa por el guard de exclusividad.
create function b2b_save_agreement(p_id uuid, p_brand uuid, p_distributor uuid, p_territory uuid, p_starts date, p_ends date,
                                   p_status b2b_agreement_status, p_is_exception boolean default false, p_reason text default null,
                                   p_channel text default 'tradicional')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_maker uuid;
begin
  select manufacturer_id into v_maker from b2b_brands where id = p_brand;
  if not (b2b_is_operator() or (v_maker is not null and b2b_has_perm(v_maker, 'agreements.manage'))) then
    raise exception 'NO_PERMITIDO';
  end if;
  if p_id is null then
    insert into b2b_agreements (brand_id, distributor_id, territory_id, channel, starts_on, ends_on, status, is_exception, exception_reason, created_by)
    values (p_brand, p_distributor, p_territory, p_channel, p_starts, p_ends, p_status, p_is_exception, p_reason, auth.uid())
    returning id into v_id;
  else
    update b2b_agreements set territory_id = p_territory, starts_on = p_starts, ends_on = p_ends, status = p_status,
           is_exception = p_is_exception, exception_reason = p_reason, channel = p_channel
     where id = p_id and brand_id = p_brand and distributor_id = p_distributor returning id into v_id;
    if v_id is null then raise exception 'NO_ENCONTRADO'; end if;
  end if;
  return v_id;
end $$;

create function b2b_approve_exception(p_agreement uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  update b2b_agreements set approved_by = auth.uid(), approved_at = now() where id = p_agreement and is_exception;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
end $$;

-- ---------- Ofertas del distribuidor ---------------------------------
create type b2b_offer_status as enum ('borrador','publicada','pausada');
create table b2b_offers (
  id              uuid primary key default gen_random_uuid(),
  distributor_id  uuid not null references b2b_organizations(id),
  variant_id      uuid not null references b2b_variants(id),
  distributor_sku text,
  external_key    text,                        -- clave estable para importación idempotente
  base_price      bigint not null check (base_price > 0),   -- guaraníes, IVA incluido
  currency        text not null default 'PYG' references currencies(code),
  price_visibility text not null default 'todos' check (price_visibility in ('todos','solo_clientes')),
  min_qty         integer not null default 1 check (min_qty >= 1),
  multiple        integer not null default 1 check (multiple >= 1),
  stock_qty       integer check (stock_qty >= 0),           -- null = no informa stock
  available       boolean not null default true,
  lead_days       smallint not null default 1 check (lead_days between 0 and 60),
  valid_from      timestamptz not null default now(),
  valid_to        timestamptz,
  status          b2b_offer_status not null default 'borrador',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (distributor_id, variant_id),
  unique (distributor_id, external_key)
);
create index b2b_offers_variant_idx on b2b_offers (variant_id) where status = 'publicada';

create function b2b_offer_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select kind from b2b_organizations where id = new.distributor_id) <> 'distribuidor' then raise exception 'NO_ES_DISTRIBUIDOR'; end if;
  if tg_op = 'UPDATE' then new.distributor_id := old.distributor_id; new.variant_id := old.variant_id; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger b2b_offer_guard before insert or update on b2b_offers for each row execute function b2b_offer_guard();
create trigger b2b_audit_offers after insert or update or delete on b2b_offers for each row execute function b2b_audit_trigger();

-- Condiciones comerciales del distribuidor (pedido mínimo, envío, medios de pago).
create table b2b_distributor_settings (
  distributor_id     uuid primary key references b2b_organizations(id) on delete cascade,
  min_order_amount   bigint not null default 0 check (min_order_amount >= 0),
  delivery_fee       bigint not null default 0 check (delivery_fee >= 0),
  free_delivery_from bigint check (free_delivery_from >= 0),
  delivery_days      text,          -- "Lunes a viernes", "Martes y jueves"
  cutoff_time        time,
  response_hours     smallint not null default 24 check (response_hours between 1 and 168),
  notes              text,
  updated_at         timestamptz not null default now()
);

-- ---------- Clientes del distribuidor y precios privados -------------
create table b2b_customer_groups (
  id             uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references b2b_organizations(id) on delete cascade,
  name           text not null,
  unique (distributor_id, name)
);

create table b2b_distributor_customers (
  distributor_id uuid not null references b2b_organizations(id) on delete cascade,
  retailer_id    uuid not null references b2b_organizations(id) on delete cascade,
  segment        text,
  group_id       uuid references b2b_customer_groups(id) on delete set null,
  sales_rep_id   uuid references profiles(id),
  blocked        boolean not null default false,
  created_at     timestamptz not null default now(),
  primary key (distributor_id, retailer_id)
);

create type b2b_price_scope as enum ('sucursal','cliente','grupo','segmento','todos');
create type b2b_price_kind  as enum ('precio_fijo','descuento_pct','descuento_monto');
create table b2b_price_rules (
  id             uuid primary key default gen_random_uuid(),
  distributor_id uuid not null references b2b_organizations(id) on delete cascade,
  scope          b2b_price_scope not null,
  branch_id      uuid references b2b_branches(id) on delete cascade,
  retailer_id    uuid references b2b_organizations(id) on delete cascade,
  group_id       uuid references b2b_customer_groups(id) on delete cascade,
  segment        text,
  offer_id       uuid references b2b_offers(id) on delete cascade,   -- regla para una oferta
  category       text references b2b_categories(slug),               -- o para una categoría (null y null = todas)
  kind           b2b_price_kind not null,
  value          bigint not null check (value > 0),   -- precio en ₲, % en puntos básicos (1000 = 10 %), o monto en ₲
  min_qty        integer not null default 1 check (min_qty >= 1),   -- descuento por volumen
  starts_at      timestamptz not null default now(),
  ends_at        timestamptz,
  active         boolean not null default true,
  label          text,
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now(),
  check ((scope = 'sucursal') = (branch_id is not null)),
  check ((scope = 'cliente')  = (retailer_id is not null)),
  check ((scope = 'grupo')    = (group_id is not null)),
  check ((scope = 'segmento') = (segment is not null)),
  check (kind <> 'precio_fijo' or offer_id is not null),
  check (kind <> 'descuento_pct' or value <= 9000),
  check (offer_id is null or category is null),
  check (ends_at is null or ends_at > starts_at)
);
create index b2b_price_rules_dist_idx on b2b_price_rules (distributor_id, active);
create trigger b2b_audit_price_rules after insert or update or delete on b2b_price_rules for each row execute function b2b_audit_trigger();

-- Motor único de precios (§8). Precedencia: sucursal > cliente > grupo > segmento > promoción general > precio base.
-- Dentro del mismo nivel gana la regla más específica (oferta > categoría > todas) y, si empatan, la más barata.
-- Devuelve null si el minorista no tiene precio autorizado: en ese caso no puede comprar.
create function b2b_resolve_price(p_branch uuid, p_offer uuid, p_qty integer default 1)
returns table (unit_price bigint, base_price bigint, rule_id uuid, scope text)
language sql stable security definer set search_path = public as $$
  with ctx as (
    select o.id offer_id, o.distributor_id, o.base_price, o.price_visibility, p.category,
           b.id branch_id, b.org_id retailer_id, c.segment, c.group_id, c.blocked,
           (c.retailer_id is not null) is_customer
      from b2b_offers o
      join b2b_variants v on v.id = o.variant_id
      join b2b_products p on p.id = v.product_id
      join b2b_branches b on b.id = p_branch
      left join b2b_distributor_customers c on c.distributor_id = o.distributor_id and c.retailer_id = b.org_id
     where o.id = p_offer
  ), candidates as (
    select r.id, r.scope::text sc,
           case r.scope when 'sucursal' then 1 when 'cliente' then 2 when 'grupo' then 3 when 'segmento' then 4 else 5 end prec,
           case when r.offer_id is not null then 1 when r.category is not null then 2 else 3 end spec,
           case r.kind when 'precio_fijo' then r.value
                       when 'descuento_pct' then ctx.base_price - (ctx.base_price * r.value + 5000) / 10000
                       else ctx.base_price - r.value end price
      from b2b_price_rules r, ctx
     where r.distributor_id = ctx.distributor_id and r.active
       and now() >= r.starts_at and (r.ends_at is null or now() < r.ends_at)
       and coalesce(p_qty, 1) >= r.min_qty
       and (r.offer_id = ctx.offer_id or (r.offer_id is null and (r.category is null or r.category = ctx.category)))
       and case r.scope when 'sucursal' then r.branch_id = ctx.branch_id
                        when 'cliente'  then r.retailer_id = ctx.retailer_id
                        when 'grupo'    then r.group_id = ctx.group_id
                        when 'segmento' then r.segment = ctx.segment
                        else true end
  )
  select x.price, ctx.base_price, x.id, x.sc from ctx,
    lateral (select * from candidates where price > 0 order by prec, spec, price limit 1) x
   where not ctx.blocked is true
  union all
  select ctx.base_price, ctx.base_price, null, 'base' from ctx
   where not ctx.blocked is true
     and (ctx.price_visibility = 'todos' or ctx.is_customer)
     and not exists (select 1 from candidates where price > 0)
  limit 1;
$$;

-- ---------- Catálogo para una sucursal (§5.4) ------------------------
-- Solo ofertas de distribuidores autorizados en el territorio de la sucursal, publicadas,
-- vigentes y con precio autorizado para ese minorista. Nunca expone el precio base ni las reglas.
create function b2b_catalog(p_branch uuid, p_q text default null, p_category text default null, p_brand uuid default null,
                            p_limit integer default 60, p_offset integer default 0)
returns table (offer_id uuid, variant_id uuid, product_id uuid, product_name text, presentation text, unit text, units_per_pack integer,
               barcode text, image_path text, category text, brand_id uuid, brand_name text,
               distributor_id uuid, distributor_name text, unit_price bigint, currency text, price_scope text,
               min_qty integer, multiple integer, available boolean, stock_qty integer, lead_days smallint)
language plpgsql stable security definer set search_path = public as $$
declare v_territory uuid;
begin
  if not b2b_can_branch(p_branch, 'orders.view') then raise exception 'NO_PERMITIDO'; end if;
  select territory_id into v_territory from b2b_branches where id = p_branch and location_verified_at is not null;
  if v_territory is null then return; end if;   -- sin ubicación validada no hay cobertura
  return query
  select o.id, v.id, p.id, p.name, v.presentation, v.unit, v.units_per_pack, v.barcode, v.image_path, p.category,
         br.id, br.name, d.id, d.trade_name, pr.unit_price, o.currency, pr.scope,
         o.min_qty, o.multiple, (o.available and coalesce(o.stock_qty, 1) > 0), o.stock_qty, o.lead_days
    from b2b_offers o
    join b2b_organizations d on d.id = o.distributor_id and d.status = 'aprobada'
    join b2b_variants v on v.id = o.variant_id and v.status = 'activo'
    join b2b_products p on p.id = v.product_id and p.status = 'activo'
    join b2b_brands br on br.id = p.brand_id and br.status = 'activo'
    cross join lateral b2b_resolve_price(p_branch, o.id, o.min_qty) pr
   where o.status = 'publicada' and now() >= o.valid_from and (o.valid_to is null or now() < o.valid_to)
     and b2b_authorized(o.distributor_id, br.id, v_territory) is not null
     and (p_q is null or p.search @@ websearch_to_tsquery('spanish', p_q) or v.barcode = p_q or br.name ilike '%' || p_q || '%')
     and (p_category is null or p.category = p_category)
     and (p_brand is null or br.id = p_brand)
   order by p.name, v.presentation, d.trade_name
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Marcas con y sin cobertura para la sucursal (para mostrar "sin cobertura" y pedirla).
create function b2b_coverage(p_branch uuid)
returns table (brand_id uuid, brand_name text, covered boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_territory uuid;
begin
  if not b2b_can_branch(p_branch, 'orders.view') then raise exception 'NO_PERMITIDO'; end if;
  select territory_id into v_territory from b2b_branches where id = p_branch and location_verified_at is not null;
  return query
  select br.id, br.name, v_territory is not null and exists (
           select 1 from b2b_agreements a where a.brand_id = br.id and a.status = 'activo'
              and current_date between a.starts_on and coalesce(a.ends_on, 'infinity'::date)
              and (not a.is_exception or a.approved_at is not null)
              and a.territory_id in (select id from b2b_territory_chain(v_territory)))
    from b2b_brands br where br.status = 'activo' order by br.name;
end $$;

create table b2b_coverage_requests (
  id         uuid primary key default gen_random_uuid(),
  branch_id  uuid not null references b2b_branches(id) on delete cascade,
  brand_id   uuid references b2b_brands(id),
  note       text,
  status     text not null default 'abierta' check (status in ('abierta','atendida','descartada')),
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- RLS ------------------------------------------------------
alter table b2b_branches enable row level security;
alter table b2b_categories enable row level security;
alter table b2b_brands enable row level security;
alter table b2b_products enable row level security;
alter table b2b_variants enable row level security;
alter table b2b_agreements enable row level security;
alter table b2b_offers enable row level security;
alter table b2b_distributor_settings enable row level security;
alter table b2b_customer_groups enable row level security;
alter table b2b_distributor_customers enable row level security;
alter table b2b_price_rules enable row level security;
alter table b2b_coverage_requests enable row level security;

-- Sucursales: el comercio (respetando miembros limitados a una sucursal) y el operador.
-- Los distribuidores no leen sucursales: reciben la dirección en el snapshot del subpedido.
create policy "comercio ve sus sucursales" on b2b_branches for select using (b2b_can_branch(id, 'orders.view') or b2b_can_branch(id, 'branches.manage') or b2b_is_operator());
create policy "comercio crea sucursales" on b2b_branches for insert with check (b2b_has_perm(org_id, 'branches.manage') or b2b_is_operator());
create policy "comercio edita sucursales" on b2b_branches for update using (b2b_can_branch(id, 'branches.manage') or b2b_is_operator()) with check (b2b_has_perm(org_id, 'branches.manage') or b2b_is_operator());

-- Catálogo maestro: público lo activo; lo propuesto lo ven quien lo propuso, la marca y el operador.
create policy "categorías públicas" on b2b_categories for select using (true);
create policy "operador categorías" on b2b_categories for all using (b2b_is_operator()) with check (b2b_is_operator());
create policy "marcas públicas" on b2b_brands for select using (status = 'activo' or b2b_is_operator() or (manufacturer_id is not null and b2b_is_member(manufacturer_id)));
create policy "operador marcas" on b2b_brands for all using (b2b_is_operator()) with check (b2b_is_operator());
create policy "fabricante edita su marca" on b2b_brands for update using (manufacturer_id is not null and b2b_has_perm(manufacturer_id, 'brand.catalog'))
  with check (manufacturer_id is not null and b2b_has_perm(manufacturer_id, 'brand.catalog') and status = (select s.status from b2b_brands s where s.id = b2b_brands.id));

create function b2b_can_edit_brand_catalog(p_brand uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select b2b_is_operator() or exists (select 1 from b2b_brands b where b.id = p_brand and b.manufacturer_id is not null and b2b_has_perm(b.manufacturer_id, 'brand.catalog'));
$$;
-- Un distribuidor puede proponer productos de marcas que distribuye (quedan 'propuesto' hasta revisión).
create function b2b_can_propose_for_brand(p_brand uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select b2b_has_perm(p_org, 'catalog.manage') and exists (select 1 from b2b_agreements a where a.brand_id = p_brand and a.distributor_id = p_org and a.status = 'activo');
$$;

create policy "productos públicos" on b2b_products for select using (status = 'activo' or b2b_can_edit_brand_catalog(brand_id) or (proposed_by is not null and b2b_is_member(proposed_by)));
create policy "marca u operador gestionan productos" on b2b_products for all using (b2b_can_edit_brand_catalog(brand_id)) with check (b2b_can_edit_brand_catalog(brand_id));
create policy "distribuidor propone productos" on b2b_products for insert with check (status = 'propuesto' and proposed_by is not null and b2b_can_propose_for_brand(brand_id, proposed_by));

create policy "variantes públicas" on b2b_variants for select using (status = 'activo' or exists (select 1 from b2b_products p where p.id = product_id and (b2b_can_edit_brand_catalog(p.brand_id) or (p.proposed_by is not null and b2b_is_member(p.proposed_by)))));
create policy "marca u operador gestionan variantes" on b2b_variants for all
  using (exists (select 1 from b2b_products p where p.id = product_id and b2b_can_edit_brand_catalog(p.brand_id)))
  with check (exists (select 1 from b2b_products p where p.id = product_id and b2b_can_edit_brand_catalog(p.brand_id)));
create policy "distribuidor propone variantes" on b2b_variants for insert with check (status = 'propuesto' and exists (
  select 1 from b2b_products p where p.id = product_id and p.proposed_by is not null and b2b_can_propose_for_brand(p.brand_id, p.proposed_by)));

-- Acuerdos: las partes y el operador. Se escriben solo por RPC.
create policy "partes ven el acuerdo" on b2b_agreements for select using (
  b2b_is_operator() or b2b_is_member(distributor_id)
  or exists (select 1 from b2b_brands b where b.id = brand_id and b.manufacturer_id is not null and b2b_has_perm(b.manufacturer_id, 'agreements.view')));

-- Ofertas, condiciones, clientes y precios: solo el distribuidor dueño y el operador.
create policy "distribuidor ve sus ofertas" on b2b_offers for select using (b2b_is_member(distributor_id) or b2b_is_operator());
create policy "distribuidor carga ofertas" on b2b_offers for insert with check (b2b_has_perm(distributor_id, 'catalog.manage'));
create policy "distribuidor edita ofertas" on b2b_offers for update using (b2b_has_perm(distributor_id, 'catalog.manage')) with check (b2b_has_perm(distributor_id, 'catalog.manage'));
create policy "distribuidor borra borradores" on b2b_offers for delete using (b2b_has_perm(distributor_id, 'catalog.manage') and status = 'borrador');

create policy "distribuidor ve condiciones" on b2b_distributor_settings for select using (b2b_is_member(distributor_id) or b2b_is_operator());
create policy "distribuidor edita condiciones" on b2b_distributor_settings for all using (b2b_has_perm(distributor_id, 'org.manage')) with check (b2b_has_perm(distributor_id, 'org.manage'));

create policy "distribuidor ve grupos" on b2b_customer_groups for select using (b2b_is_member(distributor_id) or b2b_is_operator());
create policy "distribuidor gestiona grupos" on b2b_customer_groups for all using (b2b_has_perm(distributor_id, 'customers.manage')) with check (b2b_has_perm(distributor_id, 'customers.manage'));
create policy "distribuidor ve clientes" on b2b_distributor_customers for select using (b2b_is_member(distributor_id) or b2b_is_operator());
create policy "distribuidor gestiona clientes" on b2b_distributor_customers for all using (b2b_has_perm(distributor_id, 'customers.manage')) with check (b2b_has_perm(distributor_id, 'customers.manage'));

create policy "distribuidor ve precios" on b2b_price_rules for select using (b2b_has_perm(distributor_id, 'prices.manage') or b2b_is_operator());
create policy "distribuidor gestiona precios" on b2b_price_rules for all using (b2b_has_perm(distributor_id, 'prices.manage')) with check (b2b_has_perm(distributor_id, 'prices.manage'));

create policy "comercio pide cobertura" on b2b_coverage_requests for insert with check (b2b_can_branch(branch_id, 'orders.view'));
create policy "comercio y operador ven pedidos de cobertura" on b2b_coverage_requests for select using (b2b_can_branch(branch_id, 'orders.view') or b2b_is_operator());
create policy "operador atiende cobertura" on b2b_coverage_requests for update using (b2b_is_operator()) with check (b2b_is_operator());
