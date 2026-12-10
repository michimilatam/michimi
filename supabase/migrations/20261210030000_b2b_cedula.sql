-- Mayoristas: un comercio (minorista) sin RUC se registra con su cédula de identidad.
-- Distribuidores y marcas siguen necesitando RUC con dígito verificador.

alter table b2b_organizations add column ci text check (ci ~ '^[0-9]{5,9}$');
alter table b2b_organizations add constraint b2b_org_doc check (
  ruc is not null or (kind = 'minorista' and ci is not null) or kind = 'operador'
) not valid;   -- not valid: no revisa filas viejas (todas tienen RUC); sí las nuevas y las editadas
-- Una cédula no se registra dos veces como comercio.
create unique index b2b_org_ci_minorista on b2b_organizations (ci) where ci is not null and kind = 'minorista' and status <> 'rechazada';

-- La cédula, igual que el RUC, solo la cambia el operador.
create function b2b_guard_org_ci() returns trigger language plpgsql set search_path = public as $$
-- Sin security definer a propósito: current_user tiene que ser el rol de la API.
begin
  if current_user in ('authenticated','anon') and not b2b_is_operator() and new.ci is distinct from old.ci then
    raise exception 'CI_BLOQUEADA: la cédula solo la cambia el operador';
  end if;
  return new;
end $$;
create trigger b2b_org_guard_ci before update on b2b_organizations for each row execute function b2b_guard_org_ci();

-- Registro: RUC con DV, o (solo comercios) cédula sin DV.
drop function b2b_register_org(b2b_org_kind, text, text, text, smallint, text, text, text);
create function b2b_register_org(p_kind b2b_org_kind, p_legal_name text, p_trade_name text, p_ruc text,
                                 p_ruc_dv smallint, p_phone text, p_email text, p_retail_type text default null,
                                 p_ci text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_role text; v_ci text := nullif(trim(p_ci), '');
begin
  if auth.uid() is null then raise exception 'SIN_SESION'; end if;
  if p_kind = 'operador' then raise exception 'NO_PERMITIDO'; end if;
  if nullif(trim(p_ruc), '') is null then
    if p_kind <> 'minorista' then raise exception 'RUC_FORMATO: ingresá el RUC sin puntos ni dígito verificador'; end if;
    if v_ci is null or v_ci !~ '^[0-9]{5,9}$' then raise exception 'CI_FORMATO: ingresá la cédula solo con números'; end if;
    if exists (select 1 from b2b_organizations where kind = 'minorista' and ci = v_ci and status <> 'rechazada') then
      raise exception 'CI_DUPLICADA: esa cédula ya está registrada';
    end if;
    p_ruc := null; p_ruc_dv := null;
  else
    if p_ruc !~ '^[0-9]{3,9}$' then raise exception 'RUC_FORMATO: ingresá el RUC sin puntos ni dígito verificador'; end if;
    if p_ruc_dv is distinct from b2b_ruc_dv(p_ruc) then raise exception 'RUC_DV: el dígito verificador no corresponde a ese RUC'; end if;
    if exists (select 1 from b2b_organizations where kind = p_kind and ruc = p_ruc and status <> 'rechazada') then
      raise exception 'RUC_DUPLICADO: ese RUC ya está registrado';
    end if;
    v_ci := null;
  end if;
  insert into b2b_organizations (kind, legal_name, trade_name, ruc, ruc_dv, ci, phone, email, retail_type, created_by)
  values (p_kind, trim(p_legal_name), trim(p_trade_name), p_ruc, p_ruc_dv, v_ci, p_phone, p_email,
          case when p_kind = 'minorista' then p_retail_type end, auth.uid())
  returning id into v_org;
  v_role := case p_kind when 'fabricante' then 'brand_owner' when 'distribuidor' then 'distributor_owner' else 'retailer_owner' end;
  insert into b2b_members (org_id, user_id, role) values (v_org, auth.uid(), v_role);
  return v_org;
end $$;
revoke execute on function b2b_register_org(b2b_org_kind, text, text, text, smallint, text, text, text, text) from public, anon;
grant execute on function b2b_register_org(b2b_org_kind, text, text, text, smallint, text, text, text, text) to authenticated;

-- El pedido guarda también la cédula del comercio en su foto (snapshot) inmutable.
create function b2b_order_snapshot_ci() returns trigger language plpgsql set search_path = public as $$
begin
  if new.branch_snapshot ? 'retailer' then
    new.branch_snapshot := jsonb_set(new.branch_snapshot, '{retailer,ci}',
      coalesce(to_jsonb((select ci from b2b_organizations where id = new.retailer_id)), 'null'::jsonb));
  end if;
  return new;
end $$;
create trigger b2b_orders_snapshot_ci before insert on b2b_orders for each row execute function b2b_order_snapshot_ci();
revoke execute on function b2b_guard_org_ci(), b2b_order_snapshot_ci() from public, anon, authenticated;

-- Clientes del distribuidor: suma la cédula (cambia el tipo de retorno, por eso drop + create).
drop function b2b_my_customers(uuid);
create function b2b_my_customers(p_distributor uuid)
returns table (retailer_id uuid, trade_name text, legal_name text, ruc text, ruc_dv smallint, ci text, segment text, group_id uuid, blocked boolean, since timestamptz)
language sql stable security definer set search_path = public as $$
  select c.retailer_id, o.trade_name, o.legal_name, o.ruc, o.ruc_dv, o.ci, c.segment, c.group_id, c.blocked, c.created_at
    from b2b_distributor_customers c join b2b_organizations o on o.id = c.retailer_id
   where c.distributor_id = p_distributor and b2b_is_member(p_distributor)
   order by o.trade_name;
$$;
revoke execute on function b2b_my_customers(uuid) from public, anon;
grant execute on function b2b_my_customers(uuid) to authenticated;

notify pgrst, 'reload schema';
