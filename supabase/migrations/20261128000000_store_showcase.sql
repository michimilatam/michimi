-- Vitrina: el admin publica los productos encontrados en la web de un comercio que todavía no reclamó su tienda.
-- Se ven en la tienda y en el buscador, con la leyenda "Producto encontrado en la web", sin poder consultar ni ofertar.
-- Cuando el comercio reclama, la tienda y las publicaciones pasan a ser suyas y se habilitan los botones.

alter table listings add column if not exists web_source text;

-- El seller_id pasa al dueño solo si el comercio ya tiene dueño (una tienda en vitrina todavía no tiene).
create or replace function set_store_seller() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid;
begin
  if new.store_id is not null then
    if not exists (select 1 from store_members where store_id = new.store_id and user_id = auth.uid())
       and current_user in ('authenticated','anon') then
      raise exception 'No sos parte de ese comercio';
    end if;
    select user_id into v_owner from store_members where store_id = new.store_id and role = 'dueño';
    if v_owner is not null then new.seller_id := v_owner; end if;
  end if;
  return new;
end $$;

-- Nadie puede abrir chat (ni ofertar) sobre un producto de vitrina.
create or replace function block_showcase_conversation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from listings where id = new.listing_id and web_source is not null) then
    raise exception 'Este producto fue encontrado en la web del comercio y todavía no se vende por Michimi';
  end if;
  return new;
end $$;
drop trigger if exists block_showcase_conversation on conversations;
create trigger block_showcase_conversation before insert on conversations for each row execute function block_showcase_conversation();

-- Mostrar: crea la tienda (sin dueño) y publica los productos pendientes con precio.
create or replace function showcase_store(p_code text) returns integer
language plpgsql security definer set search_path = public as $$
declare v store_invites; v_store uuid; p store_products; v_id uuid; v_desc text; n integer := 0; i integer;
begin
  if not is_admin() then raise exception 'Solo administradores'; end if;
  select * into v from store_invites where code = p_code for update;
  if v.code is null then raise exception 'Código inválido'; end if;
  if v.status in ('reclamada','descartada') then raise exception 'La invitación ya fue reclamada o descartada'; end if;
  v_store := v.store_id;
  if v_store is null then
    if exists (select 1 from stores where slug = v.slug) then raise exception 'La dirección de la tienda ya está en uso'; end if;
    insert into stores (slug, name, website, instagram, phone, city)
    values (v.slug, v.name, v.website, v.instagram, v.phone, v.city) returning id into v_store;
    update store_invites set store_id = v_store where code = p_code;
  end if;
  for p in select * from store_products where invite_code = p_code and status = 'pendiente'
             and coalesce(price_amount, 0) > 0 and cardinality(image_urls) > 0 loop
    v_desc := trim(coalesce(p.description, ''));
    if char_length(v_desc) < 20 then v_desc := trim(p.title || '. ' || v_desc); v_desc := rpad(v_desc, greatest(char_length(v_desc), 20), '.'); end if;
    insert into listings (seller_id, store_id, kind, price_type, title, description, category, subcategory, condition,
                          price_amount, currency, country, city, attributes, web_source)
    values (auth.uid(), v_store, 'producto', 'fijo', left(rpad(trim(p.title), greatest(char_length(trim(p.title)), 6), '.'), 90), left(v_desc, 4000), p.category, p.subcategory, 'nuevo',
            p.price_amount, p.currency, 'PY', coalesce(nullif(v.city, ''), 'Asunción'), '{}',
            coalesce(nullif(p.source_url, ''), v.website, v.name))
    returning id into v_id;
    for i in 1 .. least(cardinality(p.image_urls), 6) loop
      insert into listing_photos (listing_id, path, position) values (v_id, p.image_urls[i], i - 1);
    end loop;
    update store_products set status = 'publicado', listing_id = v_id where id = p.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Ocultar: saca la vitrina (si el comercio todavía no reclamó) y deja el catálogo como estaba.
create or replace function hide_showcase(p_code text) returns integer
language plpgsql security definer set search_path = public as $$
declare v store_invites; n integer;
begin
  if not is_admin() then raise exception 'Solo administradores'; end if;
  select * into v from store_invites where code = p_code for update;
  if v.store_id is null or exists (select 1 from store_members where store_id = v.store_id) then
    raise exception 'No hay vitrina para ocultar';
  end if;
  update store_products set status = 'pendiente', listing_id = null
   where invite_code = p_code and listing_id in (select id from listings where store_id = v.store_id and web_source is not null);
  delete from listings where store_id = v.store_id and web_source is not null;
  get diagnostics n = row_count;
  update store_invites set store_id = null where code = p_code;
  delete from stores where id = v.store_id;
  return n;
end $$;

-- Reclamar: si la tienda ya está en vitrina, el comercio se queda con ella y con sus publicaciones.
create or replace function claim_store(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare v store_invites; v_uid uuid := auth.uid(); v_store uuid;
begin
  if v_uid is null then raise exception 'Tenés que ingresar para reclamar la tienda'; end if;
  select * into v from store_invites where code = p_code for update;
  if v.code is null then raise exception 'Código inválido'; end if;
  if v.status = 'descartada' then raise exception 'Esta invitación ya no está vigente'; end if;
  if v.status = 'reclamada' then
    if exists (select 1 from store_members where store_id = v.store_id and user_id = v_uid) then return v.slug; end if;
    raise exception 'Esta tienda ya fue reclamada. Pedile al dueño que te sume al equipo.';
  end if;
  if v.store_id is not null and not exists (select 1 from store_members where store_id = v.store_id) then
    v_store := v.store_id;
    insert into store_members (store_id, user_id, role) values (v_store, v_uid, 'dueño');
    update listings set seller_id = v_uid, web_source = null where store_id = v_store;
  else
    if exists (select 1 from stores where slug = v.slug) then raise exception 'La dirección de la tienda ya está en uso'; end if;
    insert into stores (slug, name, website, instagram, phone, city)
    values (v.slug, v.name, v.website, v.instagram, v.phone, v.city) returning id into v_store;
    insert into store_members (store_id, user_id, role) values (v_store, v_uid, 'dueño');
  end if;
  update store_invites set status = 'reclamada', claimed_by = v_uid, claimed_at = now(), store_id = v_store where code = p_code;
  return v.slug;
end $$;

revoke execute on function showcase_store(text), hide_showcase(text) from anon;
grant execute on function showcase_store(text), hide_showcase(text) to authenticated;

-- La vista previa sigue mostrando los productos aunque estén en vitrina.
create or replace function store_preview(p_code text)
returns table (name text, slug text, city text, website text, instagram text, phone text,
               id uuid, title text, price_amount bigint, currency text, subcategory text, image text)
language sql security definer set search_path = public stable as $$
  select i.name, i.slug, i.city, i.website, i.instagram, i.phone,
         p.id, p.title, p.price_amount, p.currency, p.subcategory, p.image_urls[1]
  from store_invites i
  left join store_products p on p.invite_code = i.code
    and (p.status = 'pendiente' or (p.status = 'publicado' and i.status <> 'reclamada'))
  where i.code = p_code and i.status <> 'descartada'
  order by p.created_at
  limit 600;
$$;
create or replace function store_preview_product(p_code text, p_id uuid)
returns table (store_name text, slug text, city text, title text, description text, price_amount bigint,
               currency text, category text, subcategory text, image_urls text[], source_url text)
language sql security definer set search_path = public stable as $$
  select i.name, i.slug, i.city, p.title, p.description, p.price_amount, p.currency, p.category, p.subcategory, p.image_urls, p.source_url
  from store_invites i join store_products p on p.invite_code = i.code
  where i.code = p_code and p.id = p_id and i.status <> 'descartada'
    and (p.status = 'pendiente' or (p.status = 'publicado' and i.status <> 'reclamada'));
$$;
notify pgrst, 'reload schema';

-- Conteos del catálogo para el panel (evita el tope de 1000 filas de la API).
create or replace function admin_catalog_counts()
returns table (invite_code text, pend bigint, ok bigint, mostrables bigint)
language sql security definer set search_path = public stable as $$
  select invite_code, count(*) filter (where status='pendiente'), count(*) filter (where status='publicado'),
         count(*) filter (where status='pendiente' and coalesce(price_amount,0)>0 and cardinality(image_urls)>0)
  from store_products where is_admin() group by invite_code;
$$;
grant execute on function admin_catalog_counts() to authenticated;
notify pgrst, 'reload schema';
