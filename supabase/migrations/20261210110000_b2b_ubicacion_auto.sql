-- Mayoristas (P-10): validación automática de la ubicación de la sucursal.
-- Si el GPS cae dentro del departamento que declaró el comercio, la sucursal queda validada sola
-- (sin esperar al operador). Si cae en otro departamento o fuera de los límites, queda para revisión manual
-- con el motivo a la vista. Requiere los límites de 20261210100000_b2b_limites_departamentos.sql.

alter table b2b_branches add column location_check text check (location_check in ('auto','operador','otro_departamento','sin_limite'));

-- Departamento que contiene el punto (null si no hay polígono que lo contenga).
create function b2b_department_at(p_location extensions.geography) returns b2b_territories
language sql stable security definer set search_path = public, extensions as $$
  select t.* from b2b_territories t
   where t.level = 'departamento' and t.active and t.boundary is not null and p_location is not null
     and st_contains(t.boundary, p_location::geometry)
   limit 1;
$$;

create function b2b_branch_auto_verify() returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare d b2b_territories; v_check text;
begin
  if new.location is null or new.location_verified_at is not null then return null; end if;
  d := b2b_department_at(new.location);
  if d.id is null then v_check := 'sin_limite';
  elsif d.name <> new.region then v_check := 'otro_departamento';
  else
    update b2b_branches set location_verified_at = now(), location_verified_by = null, location_check = 'auto',
           territory_id = coalesce(b2b_resolve_territory(new.id), d.id)
     where id = new.id;
    perform b2b_log('verificar_ubicacion_auto', 'b2b_branches', new.id::text, new.org_id, jsonb_build_object('territorio', d.id));
    return null;
  end if;
  update b2b_branches set location_check = v_check where id = new.id and location_check is distinct from v_check;
  return null;
exception when others then
  return null;   -- si algo falla, queda para validación manual
end $$;
create trigger b2b_branch_auto_verify after insert or update of location, region on b2b_branches
  for each row execute function b2b_branch_auto_verify();

-- La validación manual del operador queda marcada como tal.
create or replace function b2b_verify_branch_location(p_branch uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_t uuid;
begin
  if not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  if (select location from b2b_branches where id = p_branch) is null then raise exception 'SIN_GPS: la sucursal no tiene ubicación'; end if;
  v_t := b2b_resolve_territory(p_branch);
  if v_t is null then raise exception 'SIN_TERRITORIO: no se pudo ubicar la sucursal en un territorio'; end if;
  update b2b_branches set location_verified_at = now(), location_verified_by = auth.uid(), territory_id = v_t, location_check = 'operador' where id = p_branch;
  perform b2b_log('verificar_ubicacion', 'b2b_branches', p_branch::text, (select org_id from b2b_branches where id = p_branch), jsonb_build_object('territorio', v_t));
  return v_t;
end $$;

revoke execute on function b2b_department_at(extensions.geography), b2b_branch_auto_verify() from public, anon, authenticated;

-- Sucursales que hoy esperan validación: se revisan una vez con la regla nueva.
update b2b_branches set location = location where location is not null and location_verified_at is null;

notify pgrst, 'reload schema';
