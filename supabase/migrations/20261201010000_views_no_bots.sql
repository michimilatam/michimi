-- Visitas: además del filtro en el navegador, la base descarta pedidos de robots por su user-agent.
create or replace function record_listing_event(p_listing uuid, p_kind text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare v_seller uuid; v_key text; v_ua text;
begin
  if p_kind not in ('view','share') then return; end if;
  begin
    v_ua := coalesce(current_setting('request.headers', true)::json ->> 'user-agent', '');
  exception when others then v_ua := '';
  end;
  if p_kind = 'view' and (v_ua ~* '(bot|crawl|spider|slurp|preview|headless|lighthouse|puppeteer|playwright|selenium|python|curl|wget|httpclient|java/|go-http|facebookexternalhit|whatsapp|telegram|discord)') then
    return;
  end if;
  select seller_id into v_seller from listings where id = p_listing and deleted_at is null;
  if v_seller is null or v_seller = auth.uid() then return; end if;   -- el dueño no suma visitas
  v_key := coalesce(auth.uid()::text, left(coalesce(p_key, 'anon'), 64));
  insert into listing_events (listing_id, kind, viewer_key) values (p_listing, p_kind, v_key)
  on conflict do nothing;
end $$;
grant execute on function record_listing_event(uuid, text, text) to anon, authenticated;
