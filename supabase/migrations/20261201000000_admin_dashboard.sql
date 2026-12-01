-- Tablero de administración: métricas del sitio en un solo pedido (solo admins).
create or replace function admin_dashboard(p_days integer default 30) returns jsonb
language plpgsql security definer set search_path = public, auth stable as $$
declare
  d integer := greatest(1, least(coalesce(p_days, 30), 365));
  desde timestamptz := date_trunc('day', now()) - make_interval(days => d - 1);
  antes timestamptz := desde - make_interval(days => d);
  r jsonb;
begin
  if not is_admin() then raise exception 'Solo administradores'; end if;
  select jsonb_build_object(
    'dias', d,
    'kpis', jsonb_build_object(
      'usuarios', (select count(*) from profiles),
      'usuarios_nuevos', (select count(*) from auth.users where created_at >= desde),
      'usuarios_nuevos_prev', (select count(*) from auth.users where created_at >= antes and created_at < desde),
      'activos_7d', (select count(*) from auth.users where last_sign_in_at >= now() - interval '7 days'),
      'activos_30d', (select count(*) from auth.users where last_sign_in_at >= now() - interval '30 days'),
      'activos_periodo', (select count(*) from auth.users where last_sign_in_at >= desde),
      'publicaciones_activas', (select count(*) from listings where status = 'activa' and deleted_at is null),
      'publicaciones_usuarios', (select count(*) from listings where status = 'activa' and deleted_at is null and web_source is null and store_id is null),
      'publicaciones_tiendas', (select count(*) from listings where status = 'activa' and deleted_at is null and store_id is not null and web_source is null),
      'publicaciones_vitrina', (select count(*) from listings where status = 'activa' and deleted_at is null and web_source is not null),
      'publicaciones_nuevas', (select count(*) from listings where created_at >= desde),
      'publicaciones_nuevas_prev', (select count(*) from listings where created_at >= antes and created_at < desde),
      'visitas', (select count(*) from listing_events where kind = 'view' and day >= desde::date),
      'visitas_prev', (select count(*) from listing_events where kind = 'view' and day >= antes::date and day < desde::date),
      'visitantes', (select count(distinct viewer_key) from listing_events where kind = 'view' and day >= desde::date),
      'consultas', (select count(*) from conversations where created_at >= desde),
      'consultas_prev', (select count(*) from conversations where created_at >= antes and created_at < desde),
      'ofertas', (select count(*) from offers where created_at >= desde),
      'operaciones_completadas', (select count(*) from operations where status = 'completada' and completed_at >= desde),
      'tiendas', (select count(*) from stores where deleted_at is null),
      'tiendas_reclamadas', (select count(*) from store_invites where status = 'reclamada'),
      'invitaciones', (select count(*) from store_invites where status <> 'descartada'),
      'robots', (select coalesce(sum(visits), 0) from bot_visits where day >= desde::date),
      'robots_prev', (select coalesce(sum(visits), 0) from bot_visits where day >= antes::date and day < desde::date)
    ),
    'serie', (
      select jsonb_agg(jsonb_build_object(
        'dia', g.dia,
        'usuarios', (select count(*) from auth.users u where u.created_at::date = g.dia),
        'publicaciones', (select count(*) from listings l where l.created_at::date = g.dia),
        'visitas', (select count(*) from listing_events e where e.kind = 'view' and e.day = g.dia),
        'consultas', (select count(*) from conversations c where c.created_at::date = g.dia),
        'robots', (select coalesce(sum(b.visits), 0) from bot_visits b where b.day = g.dia),
        -- publicaciones que existían ese día (creadas antes y no borradas todavía)
        'total_publicaciones', (select count(*) from listings l where l.created_at::date <= g.dia
                                  and (l.deleted_at is null or l.deleted_at::date > g.dia))
      ) order by g.dia)
      from (select generate_series(desde::date, current_date, interval '1 day')::date as dia) g
    ),
    'top_vistos', (
      select coalesce(jsonb_agg(t order by t.visitas desc), '[]'::jsonb) from (
        select l.id, l.title, l.price_amount, l.currency, l.status, l.web_source is not null as vitrina,
               (select path from listing_photos p where p.listing_id = l.id order by position limit 1) as foto,
               count(*) as visitas
        from listing_events e join listings l on l.id = e.listing_id
        where e.kind = 'view' and e.day >= desde::date
        group by l.id order by count(*) desc limit 10) t
    ),
    'top_categorias', (
      select coalesce(jsonb_agg(t order by t.visitas desc), '[]'::jsonb) from (
        select l.category, count(*) as visitas
        from listing_events e join listings l on l.id = e.listing_id
        where e.kind = 'view' and e.day >= desde::date
        group by l.category order by count(*) desc limit 8) t
    ),
    'robots_por_tipo', (
      select coalesce(jsonb_agg(t order by t.visitas desc), '[]'::jsonb) from (
        select bot, sum(visits)::bigint as visitas from bot_visits where day >= desde::date
        group by bot order by sum(visits) desc) t
    ),
    'top_consultados', (
      select coalesce(jsonb_agg(t order by t.consultas desc), '[]'::jsonb) from (
        select l.id, l.title, count(*) as consultas
        from conversations c join listings l on l.id = c.listing_id
        where c.created_at >= desde
        group by l.id order by count(*) desc limit 5) t
    )
  ) into r;
  return r;
end $$;
revoke execute on function admin_dashboard(integer) from anon;
grant execute on function admin_dashboard(integer) to authenticated;
notify pgrst, 'reload schema';
