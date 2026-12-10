-- Mayoristas (P-01): pedidos que el distribuidor no respondió a tiempo.
-- Cada 30 minutos: al vencer el plazo se avisa al distribuidor (recordatorio), al comercio (puede cancelar)
-- y a los administradores de Michimi (para llamar al distribuidor). Un solo aviso por subpedido.

create table b2b_overdue_alerts (
  suborder_id uuid primary key references b2b_suborders(id),
  alerted_at  timestamptz not null default now()
);
alter table b2b_overdue_alerts enable row level security;   -- sin políticas: solo el sistema
revoke all on b2b_overdue_alerts from anon, authenticated;

create function b2b_overdue_sweep() returns integer language plpgsql security definer set search_path = public as $$
declare s record; n int := 0; v_admin record;
begin
  for s in select su.*, coalesce(o.branch_snapshot->'retailer'->>'trade_name', o.branch_snapshot->>'name') retailer_name, o.branch_id
             from b2b_suborders su join b2b_orders o on o.id = su.order_id
            where su.status = 'SENT_TO_DISTRIBUTOR' and su.respond_by < now()
              and not exists (select 1 from b2b_overdue_alerts a where a.suborder_id = su.id)
            order by su.respond_by limit 200 loop
    insert into b2b_overdue_alerts (suborder_id) values (s.id);
    n := n + 1;
    begin
      perform b2b_notify_org(s.distributor_id, 'suborders.process', 'Pedido ' || s.order_number || ' sin respuesta',
        s.retailer_name || ' espera que aceptes o rechaces el pedido. Ya pasó el plazo.', '/mayoristas/distribuidor/pedidos/' || s.id);
      perform b2b_email_org(s.distributor_id, 'suborders.process', 'Pedido ' || s.order_number || ' sin respuesta',
        html_escape(s.retailer_name) || ' espera que aceptes o rechaces el pedido. <b>Ya pasó el plazo de respuesta.</b>',
        'Responder el pedido', '/mayoristas/distribuidor/pedidos/' || s.id);
      perform b2b_notify_org(s.retailer_id, 'orders.view', 'Tu pedido ' || s.order_number || ' sigue sin respuesta',
        (s.seller_snapshot->>'trade_name') || ' no respondió a tiempo. Podés esperar o cancelar ese subpedido.', '/mayoristas/pedidos/' || s.order_id);
      perform b2b_email_org(s.retailer_id, 'orders.view', 'Tu pedido ' || s.order_number || ' sigue sin respuesta',
        html_escape(s.seller_snapshot->>'trade_name') || ' no respondió a tiempo. Podés esperar o cancelar ese subpedido desde Michimi.',
        'Ver el pedido', '/mayoristas/pedidos/' || s.order_id, s.branch_id);
      for v_admin in select u.email from profiles p join auth.users u on u.id = p.id where p.is_admin loop
        perform send_email(v_admin.email, 'Mayoristas: pedido ' || s.order_number || ' vencido',
          email_layout('Pedido ' || s.order_number || ' vencido',
            html_escape(s.seller_snapshot->>'trade_name') || ' no respondió el pedido de ' || html_escape(s.retailer_name) || '.',
            'Ver en el admin', 'https://www.michimi.com/admin?t=mayoristas'));
      end loop;
    exception when others then null;   -- un aviso fallido no frena el resto
    end;
  end loop;
  return n;
end $$;
revoke execute on function b2b_overdue_sweep() from public, anon, authenticated;

select cron.schedule('mayoristas-vencidos', '*/30 * * * *', 'select public.b2b_overdue_sweep()');
