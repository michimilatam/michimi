-- Mayoristas (P-16): reporte de cobertura para marcas, agregado por departamento.
-- La marca ve cuántos distribuidores la cubren, cuántos comercios activos hay, cuántos le compraron
-- en los últimos 90 días y cuántos pidieron cobertura. Nunca ve ventas ni clientes de cada distribuidor.

create function b2b_brand_coverage(p_org uuid)
returns table (territory_id uuid, department text, distributors int, active_retailers int, buying_retailers_90d int, open_requests int)
language sql stable security definer set search_path = public as $$
  with mine as (select id from b2b_brands where manufacturer_id = p_org),
  deps as (select t.id, t.name from b2b_territories t where t.level = 'departamento' and t.active and t.country = 'PY'),
  -- sucursales verificadas de comercios aprobados, con su departamento
  br as (
    select b.id, b.org_id, d.id dep from b2b_branches b join b2b_organizations o on o.id = b.org_id and o.status = 'aprobada'
      join deps d on d.id in (select c.id from b2b_territory_chain(b.territory_id) c)
     where b.territory_id is not null and b.location_verified_at is not null
  )
  select d.id, d.name,
    (select count(distinct a.distributor_id)::int from b2b_agreements a
      where a.brand_id in (select id from mine) and a.status = 'activo' and (not a.is_exception or a.approved_at is not null)
        and current_date >= a.starts_on and (a.ends_on is null or current_date <= a.ends_on)
        and (a.territory_id in (select c.id from b2b_territory_chain(d.id) c)
             or d.id in (select c.id from b2b_territory_chain(a.territory_id) c))),
    (select count(distinct br.org_id)::int from br where br.dep = d.id),
    (select count(distinct br.org_id)::int from br
       join b2b_orders o on o.branch_id = br.id and o.placed_at > now() - interval '90 days'
       join b2b_suborders s on s.order_id = o.id and s.status not in ('REJECTED','CANCELLED')
       join b2b_order_items i on i.suborder_id = s.id
       join b2b_variants v on v.id = i.variant_id
       join b2b_products p on p.id = v.product_id and p.brand_id in (select id from mine)
      where br.dep = d.id),
    (select count(*)::int from b2b_coverage_requests r join br on br.id = r.branch_id
      where br.dep = d.id and r.status = 'abierta' and r.brand_id in (select id from mine))
  from deps d
  where b2b_has_perm(p_org, 'agreements.view') or b2b_is_operator()
  order by d.name;
$$;
revoke execute on function b2b_brand_coverage(uuid) from public, anon;
grant execute on function b2b_brand_coverage(uuid) to authenticated;
