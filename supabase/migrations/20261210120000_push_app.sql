-- =====================================================================
-- Avisos push en la app del celular (Expo Push, gratis). Cada celular
-- registra su token; send_push ahora manda a la web (Web Push, como antes)
-- y además a los celulares de la persona. Vale para Mensajes y Mayoristas.
-- =====================================================================
create table if not exists push_devices (
  token      text primary key check (token ~ '^Expo(nent)?PushToken\[[^\]]+\]$'),
  user_id    uuid not null references profiles(id) on delete cascade,
  platform   text check (platform in ('android','ios')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on push_devices (user_id);
alter table push_devices enable row level security;
drop policy if exists "mis celulares" on push_devices;
create policy "mis celulares" on push_devices for select using (user_id = auth.uid());
grant select on push_devices to authenticated;

-- El mismo celular puede pasar de una cuenta a otra: el token queda con quien ingresó último.
create or replace function register_push_device(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'NO_AUTORIZADO'; end if;
  insert into push_devices (token, user_id, platform) values (p_token, auth.uid(), p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

create or replace function unregister_push_device(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from push_devices where token = p_token and user_id = auth.uid();
end $$;
revoke execute on function register_push_device(text, text), unregister_push_device(text) from public, anon;
grant execute on function register_push_device(text, text), unregister_push_device(text) to authenticated;

create or replace function send_push(p_user uuid, p_title text, p_body text, p_url text, p_tag text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare k text; subs jsonb; msgs jsonb;
begin
  -- Celulares: un mensaje por token; la app abre p_url al tocar el aviso.
  select jsonb_agg(jsonb_build_object('to', token, 'title', p_title, 'body', p_body, 'sound', 'default',
                                      'channelId', 'default', 'data', jsonb_build_object('url', p_url)))
    into msgs from push_devices where user_id = p_user;
  if msgs is not null then
    begin
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
        body := msgs
      );
    exception when others then null;
    end;
  end if;

  -- Navegador (Web Push), igual que antes.
  select decrypted_secret into k from vault.decrypted_secrets where name = 'push_secret';
  if k is null then return; end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)) into subs
  from push_subscriptions where user_id = p_user;
  if subs is null then return; end if;
  perform net.http_post(
    url := 'https://www.michimi.com/api/push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', k),
    body := jsonb_build_object('subs', subs, 'title', p_title, 'body', p_body, 'url', p_url, 'tag', p_tag)
  );
end $$;
revoke execute on function send_push(uuid, text, text, text, text) from public, anon, authenticated;

-- Mayoristas: los avisos decían "ACCEPTED", "DISPATCHED"…; ahora en castellano (mismas etiquetas que los emails).
create or replace function b2b_notify_org(p_org uuid, p_perm text, p_title text, p_body text, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; v b2b_suborder_status; t text := p_title; b text := p_body;
begin
  for v in select e from unnest(enum_range(null::b2b_suborder_status)) e order by length(e::text) desc loop
    t := replace(t, v::text, b2b_status_label(v));
    b := replace(b, v::text, b2b_status_label(v));
  end loop;
  for u in select distinct m.user_id from b2b_members m join b2b_role_permissions rp on rp.role = m.role
            where m.org_id = p_org and rp.permission = p_perm loop
    insert into b2b_notifications (user_id, title, body, url) values (u, t, b, p_url);
    begin perform send_push(u, t, b, p_url, 'b2b'); exception when others then null; end;
  end loop;
end $$;
revoke execute on function b2b_notify_org(uuid, text, text, text, text) from public, anon, authenticated;
notify pgrst, 'reload schema';
