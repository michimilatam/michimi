-- =====================================================================
-- Mayoristas: el distribuidor maneja su catálogo (decisión de Luis, 11-dic-2026).
--  · Declara qué marcas maneja y en qué departamentos entrega: sus productos de esa marca
--    solo los ven los comercios de esos departamentos. Se guarda como acuerdo "autodeclarado",
--    así el catálogo, el carrito y los pedidos siguen funcionando igual. No hay exclusividad
--    entre autodeclarados: varios distribuidores pueden entregar la misma marca en un departamento.
--    Los acuerdos firmados por una marca (si se suma) siguen existiendo y tienen prioridad.
--  · Carga productos nuevos directo (marca, nombre, presentación, código de barras, precio):
--    quedan activos al instante; si el código de barras ya existe, se reutiliza el producto.
--  · El comercio puede repetir un pedido anterior: vuelve al carrito lo que sigue disponible.
-- =====================================================================

alter table b2b_agreements add column if not exists self_declared boolean not null default false;

alter table b2b_agreements drop constraint if exists b2b_exclusividad;
alter table b2b_agreements add constraint b2b_exclusividad exclude using gist (
  brand_id with =, territory_id with =, channel with =,
  daterange(starts_on, ends_on, '[]') with &&
) where (status = 'activo' and not is_exception and not self_declared);

create or replace function b2b_agreement_guard() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare v_conflict uuid;
begin
  if (select kind from b2b_organizations where id = new.distributor_id) <> 'distribuidor' then
    raise exception 'NO_ES_DISTRIBUIDOR';
  end if;
  if new.status = 'activo' then
    if not b2b_org_approved(new.distributor_id) then raise exception 'DISTRIBUIDOR_NO_APROBADO'; end if;
    if new.is_exception and new.approved_at is null then raise exception 'EXCEPCION_SIN_APROBAR: la excepción la aprueba el operador'; end if;
    if not new.is_exception and not new.self_declared then
      perform pg_advisory_xact_lock(hashtextextended('b2b_brand:' || new.brand_id::text || ':' || new.channel, 0));
      select a.id into v_conflict from b2b_agreements a
       where a.id <> new.id and a.brand_id = new.brand_id and a.channel = new.channel
         and a.status = 'activo' and not a.is_exception and not a.self_declared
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

-- El acuerdo firmado con la marca tiene prioridad sobre el autodeclarado.
create or replace function b2b_authorized(p_distributor uuid, p_brand uuid, p_territory uuid, p_on date default current_date, p_channel text default 'tradicional')
returns uuid language sql stable security definer set search_path = public as $$
  select a.id from b2b_agreements a
   where a.distributor_id = p_distributor and a.brand_id = p_brand and a.channel = p_channel and a.status = 'activo'
     and p_on between a.starts_on and coalesce(a.ends_on, 'infinity'::date)
     and (not a.is_exception or a.approved_at is not null)
     and a.territory_id in (select id from b2b_territory_chain(p_territory))
   order by a.self_declared, a.is_exception limit 1;
$$;

-- ---------- Marcas ----------------------------------------------------
create or replace function b2b_slugify(p text) returns text language sql immutable as $$
  select left(trim(both '-' from regexp_replace(lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')), '[^a-z0-9]+', '-', 'g')), 60);
$$;

-- Busca la marca por nombre o la crea (activa) para que el distribuidor pueda cargarla.
create function b2b_find_or_create_brand(p_distributor uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_slug text := b2b_slugify(p_name); v_id uuid;
begin
  if not b2b_has_perm(p_distributor, 'catalog.manage') then raise exception 'NO_PERMITIDO'; end if;
  if (select kind from b2b_organizations where id = p_distributor) <> 'distribuidor' then raise exception 'NO_ES_DISTRIBUIDOR'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 or v_slug = '' then raise exception 'MARCA_NOMBRE: escribí el nombre de la marca'; end if;
  select id into v_id from b2b_brands where slug = v_slug;
  if v_id is null then
    insert into b2b_brands (name, slug, status) values (left(trim(p_name), 80), v_slug, 'activo') returning id into v_id;
  end if;
  return v_id;
end $$;

-- Marcas que maneja el distribuidor y en qué departamentos entrega cada una.
create function b2b_distributor_brands(p_distributor uuid)
returns table (brand_id uuid, brand_name text, departments uuid[], pending boolean, signed boolean)
language sql stable security definer set search_path = public as $$
  select br.id, br.name,
         array_agg(distinct a.territory_id) filter (where a.status in ('activo','borrador')),
         bool_or(a.status = 'borrador'),
         bool_or(not a.self_declared and a.status = 'activo')
    from b2b_agreements a join b2b_brands br on br.id = a.brand_id
   where a.distributor_id = p_distributor and a.status in ('activo','borrador')
     and (b2b_is_member(p_distributor) or b2b_is_operator())
   group by br.id, br.name order by br.name;
$$;

-- Guarda los departamentos donde el distribuidor entrega una marca (reemplaza los autodeclarados).
-- Si la distribuidora todavía no está aprobada quedan en borrador y se activan al aprobarla.
create function b2b_set_brand_departments(p_distributor uuid, p_brand uuid, p_departments uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare v_status b2b_agreement_status; t uuid; n int := 0;
begin
  if not b2b_has_perm(p_distributor, 'catalog.manage') then raise exception 'NO_PERMITIDO'; end if;
  if exists (select 1 from unnest(coalesce(p_departments, '{}')) d where not exists (
       select 1 from b2b_territories x where x.id = d and x.level = 'departamento' and x.active)) then
    raise exception 'DEPARTAMENTO_INVALIDO';
  end if;
  v_status := case when b2b_org_approved(p_distributor) then 'activo' else 'borrador' end;
  update b2b_agreements set status = 'rescindido'
   where distributor_id = p_distributor and brand_id = p_brand and self_declared and status in ('activo','borrador')
     and not (territory_id = any(coalesce(p_departments, '{}')));
  foreach t in array coalesce(p_departments, '{}') loop
    if not exists (select 1 from b2b_agreements where distributor_id = p_distributor and brand_id = p_brand and territory_id = t
                    and status in ('activo','borrador')) then
      insert into b2b_agreements (brand_id, distributor_id, territory_id, starts_on, status, self_declared, created_by, notes)
      values (p_brand, p_distributor, t, current_date, v_status, true, auth.uid(), 'Autodeclarado por el distribuidor');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Al aprobar la distribuidora se activan sus marcas y departamentos cargados en revisión.
create function b2b_activate_self_coverage() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'distribuidor' and new.status = 'aprobada' and old.status is distinct from 'aprobada' then
    update b2b_agreements set status = 'activo' where distributor_id = new.id and self_declared and status = 'borrador';
  end if;
  return null;
end $$;
create trigger b2b_activate_self_coverage after update of status on b2b_organizations
  for each row execute function b2b_activate_self_coverage();

-- ---------- Alta de producto por el distribuidor -----------------------
create function b2b_create_product(p_distributor uuid, p_brand uuid, p_name text, p_category text, p_presentation text,
                                   p_unit text, p_units_per_pack int, p_barcode text, p_tax_rate smallint,
                                   p_price bigint, p_min int default 1, p_multiple int default 1, p_sku text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_variant uuid; v_product uuid; v_offer uuid; v_bar text := nullif(regexp_replace(coalesce(p_barcode, ''), '\D', '', 'g'), '');
begin
  if not b2b_has_perm(p_distributor, 'catalog.manage') then raise exception 'NO_PERMITIDO'; end if;
  if (select kind from b2b_organizations where id = p_distributor) <> 'distribuidor' then raise exception 'NO_ES_DISTRIBUIDOR'; end if;
  if coalesce(p_price, 0) <= 0 then raise exception 'PRECIO_INVALIDO'; end if;
  if v_bar is not null and v_bar !~ '^[0-9]{8,14}$' then raise exception 'CODIGO_BARRAS: el código de barras tiene entre 8 y 14 números'; end if;
  if v_bar is not null then select id into v_variant from b2b_variants where barcode = v_bar; end if;
  if v_variant is null then
    if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'PRODUCTO_NOMBRE: escribí el nombre del producto'; end if;
    if char_length(trim(coalesce(p_presentation, ''))) < 1 then raise exception 'PRESENTACION: escribí la presentación (por ejemplo, botella 2 L)'; end if;
    if not exists (select 1 from b2b_brands where id = p_brand) then raise exception 'NO_ENCONTRADO'; end if;
    insert into b2b_products (brand_id, name, category, status, proposed_by)
    values (p_brand, trim(p_name), p_category, 'activo', p_distributor) returning id into v_product;
    insert into b2b_variants (product_id, master_sku, presentation, unit, units_per_pack, barcode, tax_rate, status)
    values (v_product, 'D' || upper(substr(md5(gen_random_uuid()::text), 1, 11)), trim(p_presentation), coalesce(p_unit, 'unidad'),
            greatest(coalesce(p_units_per_pack, 1), 1), v_bar, coalesce(p_tax_rate, 10), 'activo')
    returning id into v_variant;
  end if;
  if exists (select 1 from b2b_offers where distributor_id = p_distributor and variant_id = v_variant) then
    raise exception 'YA_PUBLICADO: ese producto ya está en tu catálogo';
  end if;
  insert into b2b_offers (distributor_id, variant_id, base_price, min_qty, multiple, distributor_sku, status)
  values (p_distributor, v_variant, p_price, greatest(coalesce(p_min, 1), 1), greatest(coalesce(p_multiple, 1), 1), nullif(trim(coalesce(p_sku, '')), ''), 'publicada')
  returning id into v_offer;
  return v_offer;
end $$;

-- ---------- Repetir un pedido -----------------------------------------
-- Vuelve al carrito de la misma sucursal lo que sigue publicado; devuelve cuántos productos entraron
-- y cuántos quedaron afuera (sin stock o ya no publicados). Precio y cobertura se recalculan en el carrito.
create function b2b_repeat_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o b2b_orders; v_cart uuid; v_added int := 0; v_skipped int := 0; r record;
begin
  select * into o from b2b_orders where id = p_order;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not b2b_can_branch(o.branch_id, 'orders.place') then raise exception 'NO_PERMITIDO'; end if;
  select id into v_cart from b2b_carts where branch_id = o.branch_id;
  if v_cart is null then insert into b2b_carts (branch_id) values (o.branch_id) returning id into v_cart; end if;
  for r in select i.offer_id, sum(i.qty)::int qty, bool_and(f.status = 'publicada' and f.available and coalesce(f.stock_qty, 1) > 0) ok
             from b2b_order_items i join b2b_suborders s on s.id = i.suborder_id join b2b_offers f on f.id = i.offer_id
            where s.order_id = o.id group by i.offer_id loop
    if r.ok then
      insert into b2b_cart_items (cart_id, offer_id, qty) values (v_cart, r.offer_id, r.qty)
      on conflict (cart_id, offer_id) do update set qty = excluded.qty;
      v_added := v_added + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;
  return jsonb_build_object('added', v_added, 'skipped', v_skipped, 'branch_id', o.branch_id);
end $$;

revoke execute on function b2b_slugify(text), b2b_find_or_create_brand(uuid, text), b2b_distributor_brands(uuid),
  b2b_set_brand_departments(uuid, uuid, uuid[]), b2b_activate_self_coverage(),
  b2b_create_product(uuid, uuid, text, text, text, text, int, text, smallint, bigint, int, int, text),
  b2b_repeat_order(uuid) from public, anon;
grant execute on function b2b_find_or_create_brand(uuid, text), b2b_distributor_brands(uuid),
  b2b_set_brand_departments(uuid, uuid, uuid[]),
  b2b_create_product(uuid, uuid, text, text, text, text, int, text, smallint, bigint, int, int, text),
  b2b_repeat_order(uuid) to authenticated;
revoke execute on function b2b_activate_self_coverage() from authenticated;
notify pgrst, 'reload schema';
