-- =====================================================================
-- Michimi Mayoristas (B2B) — 1/3: organizaciones, roles, auditoría y geografía
-- Especificación: docs/b2b/ESPECIFICACION.md. Decisiones: docs/b2b/DECISIONS.md
--
-- Reglas que este archivo hace cumplir en la base (no solo en la interfaz):
--  * Cada dato comercial pertenece a una organización y solo lo ven sus miembros
--    (RLS). El contexto sale de auth.uid(), nunca de un id que mande el cliente.
--  * Los permisos salen del rol del miembro (b2b_role_permissions).
--  * Lo crítico queda en b2b_audit, que nadie puede editar ni borrar.
-- Todas las tablas usan el prefijo b2b_ para convivir con el C2C sin tocarlo.
-- =====================================================================

create extension if not exists postgis with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------- Tipos ----------------------------------------------------
create type b2b_org_kind   as enum ('operador','fabricante','distribuidor','minorista');
create type b2b_org_status as enum ('pendiente','aprobada','suspendida','rechazada');
create type b2b_ruc_status as enum ('sin_verificar','verificado','no_verificable','invalido');

-- ---------- Roles y permisos ----------------------------------------
-- Nombres de rol tal cual la especificación (§3.2). Permisos en minúscula con punto.
create table b2b_roles (
  role  text primary key,
  kind  b2b_org_kind not null,
  label text not null
);
insert into b2b_roles values
  ('super_admin','operador','Administrador general'),('operations_admin','operador','Operaciones'),
  ('commercial_admin','operador','Comercial'),('support_agent','operador','Soporte'),
  ('finance_analyst','operador','Finanzas'),('catalog_analyst','operador','Catálogo'),
  ('read_only_auditor','operador','Auditor (solo lectura)'),
  ('brand_owner','fabricante','Dueño de marca'),('brand_manager','fabricante','Gerente de marca'),
  ('brand_analyst','fabricante','Analista'),('brand_catalog_editor','fabricante','Editor de catálogo'),
  ('distributor_owner','distribuidor','Dueño'),('distributor_admin','distribuidor','Administrador'),
  ('sales_manager','distribuidor','Gerente de ventas'),('sales_rep','distribuidor','Vendedor'),
  ('order_operator','distribuidor','Operador de pedidos'),('logistics_operator','distribuidor','Logística'),
  ('finance_operator','distribuidor','Finanzas'),('catalog_manager','distribuidor','Catálogo'),
  ('territory_manager','distribuidor','Territorios'),('read_only_user','distribuidor','Solo lectura'),
  ('retailer_owner','minorista','Dueño'),('retailer_admin','minorista','Administrador'),
  ('branch_manager','minorista','Encargado de sucursal'),('buyer','minorista','Comprador'),
  ('branch_viewer','minorista','Solo lectura de sucursal');

create table b2b_role_permissions (
  role       text not null references b2b_roles(role),
  permission text not null,
  primary key (role, permission)
);
insert into b2b_role_permissions
select r, p from (values
  -- organización y equipo
  ('distributor_owner','org.manage'),('distributor_admin','org.manage'),
  ('retailer_owner','org.manage'),('retailer_admin','org.manage'),
  ('brand_owner','org.manage'),
  ('distributor_owner','members.manage'),('distributor_admin','members.manage'),
  ('retailer_owner','members.manage'),('retailer_admin','members.manage'),('brand_owner','members.manage'),
  -- minorista
  ('retailer_owner','branches.manage'),('retailer_admin','branches.manage'),('branch_manager','branches.manage'),
  ('retailer_owner','orders.place'),('retailer_admin','orders.place'),('branch_manager','orders.place'),('buyer','orders.place'),
  ('retailer_owner','orders.view'),('retailer_admin','orders.view'),('branch_manager','orders.view'),('buyer','orders.view'),('branch_viewer','orders.view'),
  ('retailer_owner','payments.declare'),('retailer_admin','payments.declare'),('branch_manager','payments.declare'),('buyer','payments.declare'),
  -- distribuidor
  ('distributor_owner','catalog.manage'),('distributor_admin','catalog.manage'),('catalog_manager','catalog.manage'),
  ('distributor_owner','prices.manage'),('distributor_admin','prices.manage'),('sales_manager','prices.manage'),
  ('distributor_owner','customers.manage'),('distributor_admin','customers.manage'),('sales_manager','customers.manage'),
  ('distributor_owner','suborders.process'),('distributor_admin','suborders.process'),('sales_manager','suborders.process'),('order_operator','suborders.process'),
  ('distributor_owner','logistics.manage'),('distributor_admin','logistics.manage'),('logistics_operator','logistics.manage'),('order_operator','logistics.manage'),
  ('distributor_owner','payments.verify'),('distributor_admin','payments.verify'),('finance_operator','payments.verify'),
  ('distributor_owner','suborders.view'),('distributor_admin','suborders.view'),('sales_manager','suborders.view'),('sales_rep','suborders.view'),
  ('order_operator','suborders.view'),('logistics_operator','suborders.view'),('finance_operator','suborders.view'),('read_only_user','suborders.view'),
  ('distributor_owner','commissions.view'),('distributor_admin','commissions.view'),('finance_operator','commissions.view'),
  ('distributor_owner','territories.view'),('distributor_admin','territories.view'),('territory_manager','territories.view'),('sales_manager','territories.view'),
  -- fabricante
  ('brand_owner','brand.catalog'),('brand_manager','brand.catalog'),('brand_catalog_editor','brand.catalog'),
  ('brand_owner','agreements.manage'),('brand_manager','agreements.manage'),
  ('brand_owner','agreements.view'),('brand_manager','agreements.view'),('brand_analyst','agreements.view')
) as t(r, p);

-- ---------- Organizaciones ------------------------------------------
create table b2b_organizations (
  id           uuid primary key default gen_random_uuid(),
  kind         b2b_org_kind not null,
  legal_name   text not null check (char_length(legal_name) between 2 and 160),
  trade_name   text not null check (char_length(trade_name) between 2 and 120),
  ruc          text check (ruc ~ '^[0-9]{3,9}$'),
  ruc_dv       smallint check (ruc_dv between 0 and 9),
  ruc_status   b2b_ruc_status not null default 'sin_verificar',
  ruc_checked_at timestamptz,
  retail_type  text,             -- despensa, autoservicio, copetín, kiosco… (solo minoristas)
  phone        text,
  email        text,
  country      text not null default 'PY' references countries(code),
  status       b2b_org_status not null default 'pendiente',
  status_reason text,
  created_by   uuid not null references profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- Un RUC no puede registrarse dos veces para el mismo tipo de organización.
create unique index b2b_org_ruc_kind on b2b_organizations (kind, ruc) where ruc is not null and status <> 'rechazada';
create index b2b_org_status_idx on b2b_organizations (kind, status);

create table b2b_members (
  org_id     uuid not null references b2b_organizations(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  role       text not null references b2b_roles(role),
  branch_id  uuid,              -- null = todas las sucursales; la FK se agrega con b2b_branches
  created_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index b2b_members_user_idx on b2b_members (user_id);

-- El rol tiene que corresponder al tipo de organización.
create function b2b_check_member_role() returns trigger language plpgsql as $$
begin
  if (select kind from b2b_roles where role = new.role) <> (select kind from b2b_organizations where id = new.org_id) then
    raise exception 'ROL_INVALIDO: el rol % no corresponde a este tipo de organización', new.role;
  end if;
  return new;
end $$;
create trigger b2b_member_role before insert or update on b2b_members for each row execute function b2b_check_member_role();

-- ---------- Helpers de autorización ---------------------------------
create function b2b_is_operator() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
      or exists (select 1 from b2b_members m join b2b_organizations o on o.id = m.org_id
                 where m.user_id = auth.uid() and o.kind = 'operador' and o.status = 'aprobada');
$$;

create function b2b_is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from b2b_members where org_id = p_org and user_id = auth.uid());
$$;

create function b2b_has_perm(p_org uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from b2b_members m join b2b_role_permissions rp on rp.role = m.role
                 where m.org_id = p_org and m.user_id = auth.uid() and rp.permission = p_perm);
$$;

create function b2b_org_approved(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from b2b_organizations where id = p_org and status = 'aprobada');
$$;

-- ---------- Auditoría ------------------------------------------------
create table b2b_audit (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,
  org_id     uuid,
  action     text not null,
  entity     text not null,
  entity_id  text,
  data       jsonb
);
create index b2b_audit_entity_idx on b2b_audit (entity, entity_id, at desc);
create index b2b_audit_org_idx on b2b_audit (org_id, at desc);

create function b2b_log(p_action text, p_entity text, p_id text, p_org uuid, p_data jsonb default null) returns void
language sql security definer set search_path = public as $$
  insert into b2b_audit (actor, org_id, action, entity, entity_id, data) values (auth.uid(), p_org, p_action, p_entity, p_id, p_data);
$$;

-- Trigger genérico: guarda antes/después de cada cambio en tablas sensibles.
create function b2b_audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_row jsonb; v_org uuid;
begin
  v_row := to_jsonb(coalesce(new, old));
  v_org := coalesce((v_row->>'org_id')::uuid, (v_row->>'distributor_id')::uuid, (v_row->>'retailer_id')::uuid);
  insert into b2b_audit (actor, org_id, action, entity, entity_id, data)
  values (auth.uid(), v_org, lower(tg_op), tg_table_name, coalesce(v_row->>'id', v_row->>'org_id'),
          case tg_op when 'UPDATE' then jsonb_build_object('antes', to_jsonb(old), 'despues', to_jsonb(new))
                     when 'DELETE' then jsonb_build_object('antes', to_jsonb(old))
                     else jsonb_build_object('despues', to_jsonb(new)) end);
  return coalesce(new, old);
end $$;
create trigger b2b_audit_orgs after insert or update or delete on b2b_organizations for each row execute function b2b_audit_trigger();
create trigger b2b_audit_members after insert or update or delete on b2b_members for each row execute function b2b_audit_trigger();

-- ---------- RUC (Paraguay) ------------------------------------------
-- Dígito verificador módulo 11 que usa la DNIT. Solo valida el formato:
-- la consulta al servicio oficial de RUC queda en un adaptador aparte (API Key de la DNIT).
create function b2b_ruc_dv(p_ruc text) returns smallint language plpgsql immutable as $$
declare total int := 0; k int := 2; i int; r int;
begin
  if p_ruc !~ '^[0-9]+$' then return null; end if;
  for i in reverse char_length(p_ruc)..1 loop
    total := total + substr(p_ruc, i, 1)::int * k;
    k := case when k = 11 then 2 else k + 1 end;
  end loop;
  r := total % 11;
  return case when r > 1 then 11 - r else 0 end;
end $$;

-- ---------- Geografía ------------------------------------------------
create type b2b_territory_level as enum ('pais','departamento','distrito','localidad','zona');
create table b2b_territories (
  id        uuid primary key default gen_random_uuid(),
  country   text not null references countries(code),
  level     b2b_territory_level not null,
  name      text not null,
  code      text not null unique,          -- PY, PY-ASU, PY-11, PY-11-LUQUE…
  parent_id uuid references b2b_territories(id),
  boundary  extensions.geometry(MultiPolygon, 4326),   -- polígono opcional (se carga cuando haya datos oficiales)
  active    boolean not null default true,
  created_at timestamptz not null default now(),
  check ((level = 'pais') = (parent_id is null))
);
create index b2b_territories_parent_idx on b2b_territories (parent_id);
create index b2b_territories_boundary_idx on b2b_territories using gist (boundary);

-- Paraguay y sus 18 primeras divisiones (Asunción + 17 departamentos), con los mismos
-- nombres que packages/core/src/countries.ts. Distritos y polígonos se cargan después
-- desde fuentes oficiales: no se inventan.
insert into b2b_territories (country, level, name, code) values ('PY','pais','Paraguay','PY');
insert into b2b_territories (country, level, name, code, parent_id)
select 'PY', 'departamento', n, c, (select id from b2b_territories where code = 'PY') from (values
  ('Asunción','PY-ASU'),('Concepción','PY-1'),('San Pedro','PY-2'),('Cordillera','PY-3'),('Guairá','PY-4'),
  ('Caaguazú','PY-5'),('Caazapá','PY-6'),('Itapúa','PY-7'),('Misiones','PY-8'),('Paraguarí','PY-9'),
  ('Alto Paraná','PY-10'),('Central','PY-11'),('Ñeembucú','PY-12'),('Amambay','PY-13'),('Canindeyú','PY-14'),
  ('Presidente Hayes','PY-15'),('Alto Paraguay','PY-16'),('Boquerón','PY-19')
) as t(n, c);

-- El territorio y todos sus antecesores (incluido él mismo), del más chico al más grande.
create function b2b_territory_chain(p_territory uuid) returns table (id uuid, depth int)
language sql stable set search_path = public as $$
  with recursive up as (
    select t.id, t.parent_id, 0 as depth from b2b_territories t where t.id = p_territory
    union all
    select t.id, t.parent_id, up.depth + 1 from b2b_territories t join up on t.id = up.parent_id
  ) select id, depth from up;
$$;

-- ---------- RLS ------------------------------------------------------
alter table b2b_roles enable row level security;
alter table b2b_role_permissions enable row level security;
alter table b2b_organizations enable row level security;
alter table b2b_members enable row level security;
alter table b2b_audit enable row level security;
alter table b2b_territories enable row level security;

create policy "roles públicos" on b2b_roles for select using (true);
create policy "permisos públicos" on b2b_role_permissions for select using (true);
create policy "territorios públicos" on b2b_territories for select using (true);
create policy "operador gestiona territorios" on b2b_territories for all using (b2b_is_operator()) with check (b2b_is_operator());

create policy "miembros ven su organización" on b2b_organizations for select using (b2b_is_member(id) or b2b_is_operator());
-- Los datos de contacto se editan; tipo, estado y verificación de RUC no (trigger abajo).
create policy "administradores editan su organización" on b2b_organizations for update
  using (b2b_has_perm(id, 'org.manage') or b2b_is_operator()) with check (b2b_has_perm(id, 'org.manage') or b2b_is_operator());

create function b2b_guard_org_update() returns trigger language plpgsql set search_path = public as $$
-- Sin security definer a propósito: current_user tiene que ser el rol de la API.
begin
  if current_user in ('authenticated','anon') and not b2b_is_operator() then
    new.kind := old.kind; new.status := old.status; new.status_reason := old.status_reason;
    new.ruc_status := old.ruc_status; new.ruc_checked_at := old.ruc_checked_at; new.created_by := old.created_by;
    if new.ruc is distinct from old.ruc or new.ruc_dv is distinct from old.ruc_dv then
      raise exception 'RUC_BLOQUEADO: el RUC solo lo cambia el operador';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger b2b_org_guard before update on b2b_organizations for each row execute function b2b_guard_org_update();

create policy "miembros ven su equipo" on b2b_members for select using (user_id = auth.uid() or b2b_is_member(org_id) or b2b_is_operator());
create policy "auditoría solo operador" on b2b_audit for select using (b2b_is_operator());

-- ---------- RPC: alta de organización -------------------------------
-- Cualquiera con cuenta puede solicitar el alta. Queda pendiente hasta que el operador
-- la apruebe (ADM-003/004). Quien la crea queda como dueño.
create function b2b_register_org(p_kind b2b_org_kind, p_legal_name text, p_trade_name text, p_ruc text,
                                 p_ruc_dv smallint, p_phone text, p_email text, p_retail_type text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_role text;
begin
  if auth.uid() is null then raise exception 'SIN_SESION'; end if;
  if p_kind = 'operador' then raise exception 'NO_PERMITIDO'; end if;
  if p_ruc is null or p_ruc !~ '^[0-9]{3,9}$' then raise exception 'RUC_FORMATO: ingresá el RUC sin puntos ni dígito verificador'; end if;
  if p_ruc_dv is distinct from b2b_ruc_dv(p_ruc) then raise exception 'RUC_DV: el dígito verificador no corresponde a ese RUC'; end if;
  if exists (select 1 from b2b_organizations where kind = p_kind and ruc = p_ruc and status <> 'rechazada') then
    raise exception 'RUC_DUPLICADO: ese RUC ya está registrado';
  end if;
  insert into b2b_organizations (kind, legal_name, trade_name, ruc, ruc_dv, phone, email, retail_type, created_by)
  values (p_kind, trim(p_legal_name), trim(p_trade_name), p_ruc, p_ruc_dv, p_phone, p_email,
          case when p_kind = 'minorista' then p_retail_type end, auth.uid())
  returning id into v_org;
  v_role := case p_kind when 'fabricante' then 'brand_owner' when 'distribuidor' then 'distributor_owner' else 'retailer_owner' end;
  insert into b2b_members (org_id, user_id, role) values (v_org, auth.uid(), v_role);
  return v_org;
end $$;

-- El operador aprueba, rechaza o suspende (con motivo) y marca el resultado del RUC.
create function b2b_set_org_status(p_org uuid, p_status b2b_org_status, p_reason text default null,
                                   p_ruc_status b2b_ruc_status default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  if p_status in ('rechazada','suspendida') and coalesce(trim(p_reason), '') = '' then raise exception 'MOTIVO_REQUERIDO'; end if;
  update b2b_organizations set status = p_status, status_reason = p_reason,
         ruc_status = coalesce(p_ruc_status, ruc_status),
         ruc_checked_at = case when p_ruc_status is not null then now() else ruc_checked_at end
   where id = p_org;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
end $$;

-- Invitar o quitar miembros: por email de una cuenta Michimi existente.
create function b2b_add_member(p_org uuid, p_email text, p_role text, p_branch uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not (b2b_has_perm(p_org, 'members.manage') or b2b_is_operator()) then raise exception 'NO_PERMITIDO'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'SIN_CUENTA: esa persona tiene que crear su cuenta en Michimi primero'; end if;
  insert into b2b_members (org_id, user_id, role, branch_id) values (p_org, v_user, p_role, p_branch)
  on conflict (org_id, user_id, role) do update set branch_id = excluded.branch_id;
end $$;

create function b2b_remove_member(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (b2b_has_perm(p_org, 'members.manage') or b2b_is_operator()) then raise exception 'NO_PERMITIDO'; end if;
  if p_role in ('distributor_owner','retailer_owner','brand_owner')
     and (select count(*) from b2b_members where org_id = p_org and role = p_role) <= 1 then
    raise exception 'ULTIMO_DUENO: la organización necesita al menos un dueño';
  end if;
  delete from b2b_members where org_id = p_org and user_id = p_user and role = p_role;
end $$;
