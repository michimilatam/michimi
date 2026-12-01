-- Visitas de robots: no cuentan como visitas de personas, pero se miden aparte (por día y por robot).
create table if not exists bot_visits (
  day    date not null default current_date,
  bot    text not null,
  visits integer not null default 0,
  primary key (day, bot)
);
alter table bot_visits enable row level security;   -- sin políticas: solo vía funciones

create or replace function bot_name(p_ua text) returns text language sql immutable as $$
  select case
    when p_ua ~* 'googlebot|google-inspectiontool|adsbot-google|mediapartners|google' then 'Google'
    when p_ua ~* 'bingbot|bingpreview|msnbot' then 'Bing'
    when p_ua ~* 'facebookexternalhit|facebot|meta-external' then 'Facebook / Instagram'
    when p_ua ~* 'whatsapp' then 'WhatsApp'
    when p_ua ~* 'gptbot|oai-searchbot|chatgpt|claudebot|claude-|perplexity|ccbot|bytespider|amazonbot|applebot' then 'Bots de IA'
    when p_ua ~* 'yandex|baidu|duckduck|seznam|petal' then 'Otros buscadores'
    when p_ua ~* 'ahrefs|semrush|mj12|dotbot|dataforseo|serpstat' then 'Herramientas SEO'
    else 'Otros robots'
  end
$$;

create or replace function record_bot_visit(p_ua text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into bot_visits (day, bot, visits) values (current_date, bot_name(coalesce(p_ua, '')), 1)
  on conflict (day, bot) do update set visits = bot_visits.visits + 1;
end $$;
grant execute on function record_bot_visit(text) to anon, authenticated;

create or replace function record_listing_event(p_listing uuid, p_kind text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare v_seller uuid; v_key text; v_ua text;
begin
  if p_kind not in ('view','share') then return; end if;
  begin
    v_ua := coalesce(current_setting('request.headers', true)::json ->> 'user-agent', '');
  exception when others then v_ua := '';
  end;
  if p_kind = 'view' and v_ua ~* '(bot|crawl|spider|slurp|preview|headless|lighthouse|puppeteer|playwright|selenium|python|curl|wget|httpclient|java/|go-http|facebookexternalhit|whatsapp|telegram|discord)' then
    perform record_bot_visit(v_ua);
    return;
  end if;
  select seller_id into v_seller from listings where id = p_listing and deleted_at is null;
  if v_seller is null or v_seller = auth.uid() then return; end if;
  v_key := coalesce(auth.uid()::text, left(coalesce(p_key, 'anon'), 64));
  insert into listing_events (listing_id, kind, viewer_key) values (p_listing, p_kind, v_key)
  on conflict do nothing;
end $$;
grant execute on function record_listing_event(uuid, text, text) to anon, authenticated;

-- Las visitas anónimas del 30-nov y 1-dic (rastreo masivo antes del filtro) pasan a robots.
insert into bot_visits (day, bot, visits)
select day, 'Sin identificar (antes del filtro)', count(*)::int from listing_events
where kind = 'view' and day in ('2026-11-30', '2026-12-01') and viewer_key not in (select id::text from profiles)
group by day
on conflict (day, bot) do update set visits = bot_visits.visits + excluded.visits;
delete from listing_events
where kind = 'view' and day in ('2026-11-30', '2026-12-01') and viewer_key not in (select id::text from profiles);
