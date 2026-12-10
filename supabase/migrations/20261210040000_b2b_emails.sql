-- Mayoristas: avisos por email (Resend, con send_email del C2C) además del aviso en la plataforma.
-- Sin la clave "resend_api_key" en Vault no sale nada (send_email no hace nada) y nada se bloquea.
-- Respeta profiles.email_notifications. Un email fallido nunca frena un pedido.

create function b2b_status_label(p b2b_suborder_status) returns text language sql immutable as $$
  select case p
    when 'CREATED' then 'Creado' when 'SENT_TO_DISTRIBUTOR' then 'Enviado al distribuidor' when 'ACCEPTED' then 'Aceptado'
    when 'PREPARING' then 'En preparación' when 'READY_FOR_DISPATCH' then 'Listo para despacho' when 'DISPATCHED' then 'Despachado'
    when 'IN_DELIVERY' then 'En reparto' when 'DELIVERED' then 'Entregado' when 'REJECTED' then 'Rechazado'
    when 'CANCELLED' then 'Cancelado' when 'PARTIALLY_ACCEPTED' then 'Aceptado en parte' when 'PARTIALLY_DELIVERED' then 'Entregado en parte'
    when 'DELIVERY_FAILED' then 'Entrega fallida' when 'RETURN_REQUESTED' then 'Devolución pedida' when 'RETURNED' then 'Devuelto' end;
$$;

-- Manda el mismo email a cada miembro de la organización con ese permiso (y, si se indica, de esa sucursal).
create function b2b_email_org(p_org uuid, p_perm text, p_subject text, p_body text, p_cta text, p_path text, p_branch uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select distinct u.email from b2b_members m
             join b2b_role_permissions rp on rp.role = m.role and rp.permission = p_perm
             join profiles p on p.id = m.user_id and p.email_notifications
             join auth.users u on u.id = m.user_id
            where m.org_id = p_org and (p_branch is null or m.branch_id is null or m.branch_id = p_branch) loop
    begin
      perform send_email(r.email, p_subject, email_layout(html_escape(p_subject), p_body, p_cta, 'https://www.michimi.com' || p_path));
    exception when others then null;
    end;
  end loop;
end $$;

-- Cada cambio de estado de un subpedido queda en el historial: de ahí salen los emails que importan.
create function b2b_email_suborder_change() returns trigger language plpgsql security definer set search_path = public as $$
declare s b2b_suborders; v_branch uuid; v_retailer text;
begin
  select * into s from b2b_suborders where id = new.suborder_id;
  select o.branch_id, coalesce(o.branch_snapshot->'retailer'->>'trade_name', o.branch_snapshot->>'name') into v_branch, v_retailer
    from b2b_orders o where o.id = s.order_id;
  if new.to_status = 'SENT_TO_DISTRIBUTOR' then
    perform b2b_email_org(s.distributor_id, 'suborders.process', 'Nuevo pedido ' || s.order_number || ' de ' || v_retailer,
      html_escape(v_retailer) || ' te hizo un pedido por <b>₲ ' || to_char(s.total, 'FM999G999G999G999') || '</b>. Aceptalo o rechazalo desde Michimi.',
      'Ver el pedido', '/mayoristas/distribuidor/pedidos/' || s.id);
  elsif new.side = 'minorista' and new.to_status in ('CANCELLED','RETURN_REQUESTED') then
    perform b2b_email_org(s.distributor_id, 'suborders.process', 'Pedido ' || s.order_number || ': ' || b2b_status_label(new.to_status),
      html_escape(v_retailer) || ' marcó el pedido como <b>' || b2b_status_label(new.to_status) || '</b>' || coalesce('. Motivo: ' || html_escape(new.reason), '') || '.',
      'Ver el pedido', '/mayoristas/distribuidor/pedidos/' || s.id);
  elsif new.side <> 'minorista' and new.to_status in ('ACCEPTED','PARTIALLY_ACCEPTED','REJECTED','CANCELLED','DISPATCHED','DELIVERY_FAILED','RETURNED') then
    perform b2b_email_org(s.retailer_id, 'orders.view', 'Tu pedido ' || s.order_number || ': ' || b2b_status_label(new.to_status),
      html_escape(s.seller_snapshot->>'trade_name') || ' marcó tu pedido como <b>' || b2b_status_label(new.to_status) || '</b>' || coalesce('. Motivo: ' || html_escape(new.reason), '') || '.',
      'Ver el pedido', '/mayoristas/pedidos/' || s.order_id, v_branch);
  end if;
  return new;
exception when others then
  return new;
end $$;
create trigger b2b_suborder_history_email after insert on b2b_suborder_history for each row execute function b2b_email_suborder_change();

-- "Te avisamos cuando quede aprobado": aviso en la plataforma y email a los dueños cuando el operador decide.
create function b2b_notify_org_status() returns trigger language plpgsql security definer set search_path = public as $$
declare v_title text; v_body text; v_perm text := 'org.manage';
begin
  if new.status = old.status or new.status not in ('aprobada','rechazada','suspendida') then return new; end if;
  v_title := case new.status when 'aprobada' then new.trade_name || ' ya está aprobada en Mayoristas'
                             when 'rechazada' then 'No pudimos aprobar ' || new.trade_name
                             else new.trade_name || ' quedó suspendida en Mayoristas' end;
  v_body := case new.status when 'aprobada' then 'Ya podés empezar a operar.' else coalesce('Motivo: ' || new.status_reason, '') end;
  perform b2b_notify_org(new.id, v_perm, v_title, v_body, '/mayoristas/panel');
  perform b2b_email_org(new.id, v_perm, v_title, html_escape(v_body), 'Ir a Mayoristas', '/mayoristas/panel');
  return new;
exception when others then
  return new;
end $$;
create trigger b2b_org_status_notify after update of status on b2b_organizations for each row execute function b2b_notify_org_status();

revoke execute on function b2b_status_label(b2b_suborder_status), b2b_email_org(uuid, text, text, text, text, text, uuid),
  b2b_email_suborder_change(), b2b_notify_org_status() from public, anon, authenticated;
