-- Mayoristas (P-07): liquidación mensual de comisiones.
-- El día 1 de cada mes se arma, por distribuidor, el resumen de los cargos y reversos pendientes hasta fin del mes anterior
-- (base: lo entregado con IVA incluido, P-06). El operador lo marca facturado (con el número de factura de Michimi) y cobrado.
-- Los registros no cambian de monto: solo pasan de pendiente a facturada y liquidada.

create type b2b_statement_status as enum ('abierta','facturada','cobrada','anulada');

create table b2b_commission_statements (
  id             uuid primary key default gen_random_uuid(),
  number         bigint generated always as identity unique,
  distributor_id uuid not null references b2b_organizations(id),
  period         date not null check (extract(day from period) = 1),   -- primer día del mes liquidado
  base_amount    bigint not null,
  amount         bigint not null,
  records        integer not null,
  status         b2b_statement_status not null default 'abierta',
  invoice_number text,
  invoiced_at    timestamptz,
  payment_ref    text,
  paid_at        timestamptz,
  note           text,
  created_at     timestamptz not null default now(),
  check (status not in ('facturada','cobrada') or invoice_number is not null)
);
-- Una liquidación vigente por distribuidor y mes (una anulada se puede rehacer).
create unique index b2b_statement_one_per_month on b2b_commission_statements (distributor_id, period) where status <> 'anulada';
alter table b2b_commission_records add column statement_id uuid references b2b_commission_statements(id);
create index b2b_commission_records_pending_idx on b2b_commission_records (distributor_id) where statement_id is null;

alter table b2b_commission_statements enable row level security;
create policy "distribuidor ve sus liquidaciones" on b2b_commission_statements for select using (b2b_has_perm(distributor_id, 'commissions.view') or b2b_is_operator());
revoke all on b2b_commission_statements from anon;
revoke insert, update, delete on b2b_commission_statements from authenticated;
create trigger b2b_audit_statements after insert or update or delete on b2b_commission_statements for each row execute function b2b_audit_trigger();

-- Arma las liquidaciones del mes p_period (cualquier día del mes). Toma todo lo pendiente sin liquidación
-- creado antes del fin de ese mes (incluye lo que quedó de meses anteriores). Si ya existe, no hace nada.
create function b2b_build_statements(p_period date) returns integer
language plpgsql security definer set search_path = public as $$
declare v_from date := date_trunc('month', p_period)::date; v_until timestamptz; d record; v_id uuid; n int := 0;
begin
  v_until := (v_from + interval '1 month') at time zone 'America/Asuncion';
  for d in select distributor_id, sum(base_amount) base, sum(amount) amt, count(*) cnt from b2b_commission_records
            where statement_id is null and settlement = 'pendiente' and created_at < v_until
            group by distributor_id loop
    if exists (select 1 from b2b_commission_statements where distributor_id = d.distributor_id and period = v_from and status <> 'anulada') then continue; end if;
    insert into b2b_commission_statements (distributor_id, period, base_amount, amount, records)
    values (d.distributor_id, v_from, d.base, d.amt, d.cnt) returning id into v_id;
    update b2b_commission_records set statement_id = v_id
     where distributor_id = d.distributor_id and statement_id is null and settlement = 'pendiente' and created_at < v_until;
    n := n + 1;
  end loop;
  return n;
end $$;

-- El operador puede armarlas a mano (por ejemplo, para un mes que quedó sin cerrar).
create function b2b_close_commission_month(p_period date) returns integer
language plpgsql security definer set search_path = public as $$
begin
  if not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  if date_trunc('month', p_period) >= date_trunc('month', now() at time zone 'America/Asuncion') then
    raise exception 'MES_ABIERTO: solo se liquidan meses terminados';
  end if;
  return b2b_build_statements(p_period);
end $$;

-- abierta → facturada (con número de factura) → cobrada (con referencia). anulada devuelve los registros a pendiente.
create function b2b_set_statement_status(p_statement uuid, p_status b2b_statement_status, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
declare st b2b_commission_statements; v_mes text;
begin
  if not b2b_is_operator() then raise exception 'NO_PERMITIDO'; end if;
  select * into st from b2b_commission_statements where id = p_statement for update;
  if not found then raise exception 'NO_ENCONTRADO'; end if;
  if not ((st.status = 'abierta' and p_status in ('facturada','anulada')) or (st.status = 'facturada' and p_status in ('cobrada','anulada'))) then
    raise exception 'TRANSICION_INVALIDA';
  end if;
  if p_status in ('facturada','cobrada','anulada') and coalesce(trim(p_ref), '') = '' then
    raise exception 'MOTIVO_REQUERIDO: escribí el número de factura, la referencia del cobro o el motivo';
  end if;
  v_mes := to_char(st.period, 'MM/YYYY');
  if p_status = 'facturada' then
    update b2b_commission_statements set status = 'facturada', invoice_number = trim(p_ref), invoiced_at = now() where id = st.id;
    update b2b_commission_records set settlement = 'facturada' where statement_id = st.id;
    perform b2b_notify_org(st.distributor_id, 'commissions.view', 'Liquidación de comisiones ' || v_mes,
      '₲ ' || to_char(st.amount, 'FM999G999G999G999') || ' · factura ' || trim(p_ref), '/mayoristas/distribuidor?org=' || st.distributor_id || '&t=comisiones');
    perform b2b_email_org(st.distributor_id, 'commissions.view', 'Liquidación de comisiones ' || v_mes,
      'La liquidación de ' || v_mes || ' es de <b>₲ ' || to_char(st.amount, 'FM999G999G999G999') || '</b> (' || st.records || ' movimientos). Factura de Michimi: <b>' || html_escape(trim(p_ref)) || '</b>.',
      'Ver el detalle', '/mayoristas/distribuidor?org=' || st.distributor_id || '&t=comisiones');
  elsif p_status = 'cobrada' then
    update b2b_commission_statements set status = 'cobrada', payment_ref = trim(p_ref), paid_at = now() where id = st.id;
    update b2b_commission_records set settlement = 'liquidada' where statement_id = st.id;
  else
    update b2b_commission_statements set status = 'anulada', note = trim(p_ref) where id = st.id;
    update b2b_commission_records set settlement = 'pendiente', statement_id = null where statement_id = st.id;
  end if;
end $$;

revoke execute on function b2b_build_statements(date) from public, anon, authenticated;
revoke execute on function b2b_close_commission_month(date), b2b_set_statement_status(uuid, b2b_statement_status, text) from public, anon;
grant execute on function b2b_close_commission_month(date), b2b_set_statement_status(uuid, b2b_statement_status, text) to authenticated;

-- Día 1 de cada mes, 06:00 UTC (03:00 en Paraguay): liquida el mes anterior.
select cron.schedule('mayoristas-liquidaciones', '0 6 1 * *', $$select public.b2b_build_statements((now() at time zone 'America/Asuncion' - interval '1 month')::date)$$);

notify pgrst, 'reload schema';
