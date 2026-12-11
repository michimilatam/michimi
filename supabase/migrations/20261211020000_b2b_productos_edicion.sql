-- Mayoristas: fotos de productos, edición completa y borrado por el distribuidor,
-- y catálogo sin precios para comercios en revisión (con ficha del producto).
--
-- Fotos: rutas del bucket público listing-photos (carpeta del usuario que sube: <uid>/b2b/...).
-- b2b_variants.images guarda las rutas en orden; image_path queda como la primera (la usa el catálogo).
--
-- Quién edita el producto (nombre, marca, categoría, presentación, fotos…): el distribuidor que lo cargó,
-- mientras ningún otro distribuidor lo venda y la marca no lo administre. Precio, stock, mínimo y estado
-- de su oferta los edita siempre.

alter table b2b_variants add column if not exists images text[] not null default '{}'
  check (cardinality(images) <= 8);
update b2b_variants set images = array[image_path] where image_path is not null and cardinality(images) = 0;

-- ¿Este distribuidor es dueño del producto de esta variante?
create or replace function b2b_owns_product(p_distributor uuid, p_variant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from b2b_variants v join b2b_products p on p.id = v.product_id join b2b_brands b on b.id = p.brand_id
     where v.id = p_variant and p.proposed_by = p_distributor and b.manufacturer_id is null
       and not exists (select 1 from b2b_offers o where o.variant_id = v.id and o.distributor_id <> p_distributor)
       and (select count(*) from b2b_variants v2 where v2.product_id = p.id) = 1);
$$;

-- ---------- Productos del distribuidor (panel) --------------------------
create or replace function b2b_my_offers(p_distributor uuid)
returns table (offer_id uuid, variant_id uuid, product_id uuid, product_name text, description text, category text,
               brand_id uuid, brand_name text, presentation text, unit text, units_per_pack integer, barcode text,
               tax_rate smallint, images text[], master_sku text, distributor_sku text, base_price bigint,
               min_qty integer, multiple integer, stock_qty integer, status b2b_offer_status, can_edit_product boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not b2b_is_member(p_distributor) and not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  return query
  select o.id, v.id, p.id, p.name, p.description, p.category, b.id, b.name, v.presentation, v.unit, v.units_per_pack, v.barcode,
         v.tax_rate, v.images, v.master_sku, o.distributor_sku, o.base_price, o.min_qty, o.multiple, o.stock_qty, o.status,
         b2b_owns_product(p_distributor, v.id)
    from b2b_offers o join b2b_variants v on v.id = o.variant_id join b2b_products p on p.id = v.product_id join b2b_brands b on b.id = p.brand_id
   where o.distributor_id = p_distributor
   order by b.name, p.name, v.presentation;
end $$;

-- ---------- Editar producto y oferta ------------------------------------
create or replace function b2b_update_product(p_offer uuid, p_brand uuid, p_name text, p_description text, p_category text,
  p_presentation text, p_unit text, p_units_per_pack int, p_barcode text, p_tax_rate smallint, p_images text[],
  p_price bigint, p_min int, p_multiple int, p_stock int, p_sku text, p_status b2b_offer_status)
returns boolean language plpgsql security definer set search_path = public as $$
declare o b2b_offers; v_owner boolean; v_product uuid; v_bar text := nullif(regexp_replace(coalesce(p_barcode, ''), '\D', '', 'g'), '');
begin
  select * into o from b2b_offers where id = p_offer;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not b2b_has_perm(o.distributor_id, 'catalog.manage') then raise exception 'NO_PERMITIDO'; end if;
  if coalesce(p_price, 0) <= 0 then raise exception 'PRECIO_INVALIDO'; end if;
  if p_status not in ('publicada', 'pausada') then raise exception 'ESTADO_INVALIDO'; end if;
  update b2b_offers set base_price = p_price, min_qty = greatest(coalesce(p_min, 1), 1), multiple = greatest(coalesce(p_multiple, 1), 1),
         stock_qty = case when p_stock is null then null else greatest(p_stock, 0) end,
         distributor_sku = nullif(trim(coalesce(p_sku, '')), ''), status = p_status, updated_at = now()
   where id = p_offer;

  v_owner := b2b_owns_product(o.distributor_id, o.variant_id);
  if not v_owner then return false; end if;   -- solo se actualizó la oferta
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'PRODUCTO_NOMBRE: escribí el nombre del producto'; end if;
  if char_length(trim(coalesce(p_presentation, ''))) < 1 then raise exception 'PRESENTACION: escribí la presentación (por ejemplo, botella 2 L)'; end if;
  if v_bar is not null and v_bar !~ '^[0-9]{8,14}$' then raise exception 'CODIGO_BARRAS: el código de barras tiene entre 8 y 14 números'; end if;
  if v_bar is not null and exists (select 1 from b2b_variants where barcode = v_bar and id <> o.variant_id) then
    raise exception 'CODIGO_BARRAS: ese código de barras ya es de otro producto';
  end if;
  if not exists (select 1 from b2b_categories where slug = p_category) then raise exception 'CATEGORIA_INVALIDA'; end if;
  if p_brand is null or not exists (select 1 from b2b_agreements a where a.brand_id = p_brand and a.distributor_id = o.distributor_id
                                      and a.status in ('activo', 'borrador')) then
    raise exception 'MARCA_NO_TUYA: primero agregá la marca en “Marcas y zonas”';
  end if;
  if cardinality(coalesce(p_images, '{}')) > 8 then raise exception 'DEMASIADAS_FOTOS: hasta 8 fotos por producto'; end if;
  if exists (select 1 from unnest(coalesce(p_images, '{}'::text[])) as x(path)
              where x.path !~ ('^' || auth.uid()::text || '/b2b/[A-Za-z0-9._-]+$')
                and not exists (select 1 from b2b_variants v where v.id = o.variant_id and x.path = any (v.images))) then
    raise exception 'FOTO_INVALIDA';
  end if;

  select product_id into v_product from b2b_variants where id = o.variant_id;
  update b2b_products set brand_id = p_brand, name = trim(p_name), description = nullif(trim(coalesce(p_description, '')), ''),
         category = p_category, updated_at = now()
   where id = v_product;
  update b2b_variants set presentation = trim(p_presentation), unit = coalesce(p_unit, 'unidad'),
         units_per_pack = greatest(coalesce(p_units_per_pack, 1), 1), barcode = v_bar, tax_rate = coalesce(p_tax_rate, 10),
         images = coalesce(p_images, '{}'), image_path = (coalesce(p_images, '{}'))[1]
   where id = o.variant_id;
  return true;
end $$;

-- ---------- Borrar un producto del catálogo -----------------------------
-- Borra la oferta (los pedidos viejos guardan su copia y quedan intactos; carritos, propuestas y
-- precios especiales de esa oferta se borran con ella). Si el producto era suyo y nadie lo pidió nunca,
-- también borra el producto. Devuelve las fotos que quedaron sin uso para que la app las borre del storage.
create or replace function b2b_delete_offer(p_offer uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o b2b_offers; v_owner boolean; v_product uuid; v_images text[] := '{}'; v_deleted boolean := false;
begin
  select * into o from b2b_offers where id = p_offer;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not b2b_has_perm(o.distributor_id, 'catalog.manage') then raise exception 'NO_PERMITIDO'; end if;
  v_owner := b2b_owns_product(o.distributor_id, o.variant_id);
  delete from b2b_offers where id = p_offer;
  if v_owner and not exists (select 1 from b2b_order_items where variant_id = o.variant_id) then
    select product_id, images into v_product, v_images from b2b_variants where id = o.variant_id;
    delete from b2b_products where id = v_product;   -- la variante se borra en cascada
    v_deleted := true;
  end if;
  return jsonb_build_object('product_deleted', v_deleted, 'images', to_jsonb(case when v_deleted then v_images else '{}'::text[] end));
end $$;

-- ---------- Catálogo para la sucursal -----------------------------------
-- Comercio en revisión o sucursal sin ubicación validada: ve los productos de su departamento sin precio.
-- Comercio aprobado con ubicación validada: igual que antes (solo ofertas con precio para él).
create or replace function b2b_catalog_core(p_branch uuid, p_q text, p_category text, p_brand uuid, p_variant uuid,
                                            p_limit integer, p_offset integer)
returns table (offer_id uuid, variant_id uuid, product_id uuid, product_name text, presentation text, unit text, units_per_pack integer,
               barcode text, image_path text, category text, brand_id uuid, brand_name text,
               distributor_id uuid, distributor_name text, unit_price bigint, currency text, price_scope text,
               min_qty integer, multiple integer, available boolean, stock_qty integer, lead_days smallint,
               description text, images text[], tax_rate smallint)
language plpgsql stable security definer set search_path = public as $$
declare v_territory uuid; v_ready boolean;
begin
  if not b2b_can_branch(p_branch, 'orders.view') then raise exception 'NO_PERMITIDO'; end if;
  v_ready := b2b_branch_ready(p_branch);
  select coalesce(b.territory_id, (select t.id from b2b_territories t where t.level = 'departamento' and t.active and t.name = b.region limit 1))
    into v_territory from b2b_branches b where b.id = p_branch;
  if v_territory is null then return; end if;
  return query
  select o.id, v.id, p.id, p.name, v.presentation, v.unit, v.units_per_pack, v.barcode, coalesce(v.images[1], v.image_path), p.category,
         br.id, br.name, d.id, d.trade_name,
         case when v_ready then pr.unit_price end, o.currency, case when v_ready then pr.scope end,
         o.min_qty, o.multiple, (o.available and coalesce(o.stock_qty, 1) > 0), o.stock_qty, o.lead_days,
         p.description, v.images, v.tax_rate
    from b2b_offers o
    join b2b_organizations d on d.id = o.distributor_id and d.status = 'aprobada'
    join b2b_variants v on v.id = o.variant_id and v.status = 'activo'
    join b2b_products p on p.id = v.product_id and p.status = 'activo'
    join b2b_brands br on br.id = p.brand_id and br.status = 'activo'
    left join lateral b2b_resolve_price(p_branch, o.id, o.min_qty) pr on v_ready
   where o.status = 'publicada' and now() >= o.valid_from and (o.valid_to is null or now() < o.valid_to)
     and b2b_authorized(o.distributor_id, br.id, v_territory) is not null
     and (not v_ready or pr.unit_price is not null)
     and (p_variant is null or v.id = p_variant)
     and (p_q is null or p.search @@ websearch_to_tsquery('spanish', p_q) or v.barcode = p_q or br.name ilike '%' || p_q || '%')
     and (p_category is null or p.category = p_category)
     and (p_brand is null or br.id = p_brand)
   order by p.name, v.presentation, d.trade_name
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create or replace function b2b_catalog(p_branch uuid, p_q text default null, p_category text default null, p_brand uuid default null,
                                       p_limit integer default 60, p_offset integer default 0)
returns table (offer_id uuid, variant_id uuid, product_id uuid, product_name text, presentation text, unit text, units_per_pack integer,
               barcode text, image_path text, category text, brand_id uuid, brand_name text,
               distributor_id uuid, distributor_name text, unit_price bigint, currency text, price_scope text,
               min_qty integer, multiple integer, available boolean, stock_qty integer, lead_days smallint)
language sql stable security definer set search_path = public as $$
  select c.offer_id, c.variant_id, c.product_id, c.product_name, c.presentation, c.unit, c.units_per_pack, c.barcode, c.image_path,
         c.category, c.brand_id, c.brand_name, c.distributor_id, c.distributor_name, c.unit_price, c.currency, c.price_scope,
         c.min_qty, c.multiple, c.available, c.stock_qty, c.lead_days
    from b2b_catalog_core(p_branch, p_q, p_category, p_brand, null, p_limit, p_offset) c;
$$;

-- Ficha del producto: una fila por distribuidor que lo ofrece a la sucursal.
create or replace function b2b_catalog_item(p_branch uuid, p_variant uuid)
returns table (offer_id uuid, variant_id uuid, product_id uuid, product_name text, presentation text, unit text, units_per_pack integer,
               barcode text, image_path text, category text, brand_id uuid, brand_name text,
               distributor_id uuid, distributor_name text, unit_price bigint, currency text, price_scope text,
               min_qty integer, multiple integer, available boolean, stock_qty integer, lead_days smallint,
               description text, images text[], tax_rate smallint)
language sql stable security definer set search_path = public as $$
  select * from b2b_catalog_core(p_branch, null, null, null, p_variant, 50, 0);
$$;

-- Marcas con y sin cobertura: usa también el departamento declarado si la ubicación no está validada.
create or replace function b2b_coverage(p_branch uuid)
returns table (brand_id uuid, brand_name text, covered boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_territory uuid;
begin
  if not b2b_can_branch(p_branch, 'orders.view') then raise exception 'NO_PERMITIDO'; end if;
  select coalesce(b.territory_id, (select t.id from b2b_territories t where t.level = 'departamento' and t.active and t.name = b.region limit 1))
    into v_territory from b2b_branches b where b.id = p_branch;
  return query
  select br.id, br.name, v_territory is not null and exists (
           select 1 from b2b_agreements a where a.brand_id = br.id and a.status = 'activo'
              and current_date between a.starts_on and coalesce(a.ends_on, 'infinity'::date)
              and (not a.is_exception or a.approved_at is not null)
              and a.territory_id in (select id from b2b_territory_chain(v_territory)))
    from b2b_brands br where br.status = 'activo' order by br.name;
end $$;

revoke execute on function b2b_owns_product(uuid, uuid), b2b_my_offers(uuid),
  b2b_update_product(uuid, uuid, text, text, text, text, text, int, text, smallint, text[], bigint, int, int, int, text, b2b_offer_status),
  b2b_delete_offer(uuid), b2b_catalog_core(uuid, text, text, uuid, uuid, integer, integer), b2b_catalog_item(uuid, uuid) from public, anon;
revoke execute on function b2b_owns_product(uuid, uuid), b2b_catalog_core(uuid, text, text, uuid, uuid, integer, integer) from authenticated;
grant execute on function b2b_my_offers(uuid),
  b2b_update_product(uuid, uuid, text, text, text, text, text, int, text, smallint, text[], bigint, int, int, int, text, b2b_offer_status),
  b2b_delete_offer(uuid), b2b_catalog_item(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
