-- =====================================================================
-- Tests de Michimi Mayoristas (B2B). Corre con tools/db-test.sh.
-- Todos los datos son FICTICIOS (empresas, marcas, RUC y precios inventados para el test).
-- Cubre los casos críticos QA-001 a QA-016 de la especificación (§23.1).
-- =====================================================================
\set ON_ERROR_STOP 1
create schema test;
grant usage on schema test to anon, authenticated;
create function test.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FALLA: %', msg; end if; end $$;
create function test.throws(stmt text, pattern text, msg text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if sqlerrm ilike '%' || pattern || '%' then return; end if;
    raise exception 'FALLA: % (error inesperado: %)', msg, sqlerrm;
  end;
  raise exception 'FALLA: % (no dio error)', msg;
end $$;
grant execute on all functions in schema test to anon, authenticated;

-- Emails: la "API de Resend" del test solo anota a quién y qué se mandaría.
create table test.mails (to_ text, subject text);
create table test.pushes (to_ text, title text, body text, url text);
grant insert on test.pushes to anon, authenticated;
insert into vault.secrets values ('resend_api_key', 'clave-ficticia');
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 1000)
returns bigint language sql as $$
  insert into test.mails select body->'to'->>0, body->>'subject' where url not like 'https://exp.host/%';
  insert into test.pushes select m->>'to', m->>'title', m->>'body', m->'data'->>'url' from jsonb_array_elements(case when url like 'https://exp.host/%' then body else '[]' end) m;
  select 1::bigint $$;
grant insert on test.mails to anon, authenticated;

-- ---------- Usuarios ficticios --------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a0','operador@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000d1','dist.a@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000d2','dist.b@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000d3','dist.c@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000f1','marca@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000c1','despensa.a@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000c2','despensa.b@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000c3','comprador.a1@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000c4','kiosco.ci@ficticio.test'),
  ('00000000-0000-0000-0000-0000000000d4','vendedor.a@ficticio.test');
update profiles set is_admin = true where id = '00000000-0000-0000-0000-0000000000a0';

-- RUC ficticios con su dígito verificador correcto
select b2b_ruc_dv('80000001') dv1, b2b_ruc_dv('80000002') dv2, b2b_ruc_dv('80000003') dv3, b2b_ruc_dv('80000004') dv4,
       b2b_ruc_dv('1234567') dv5, b2b_ruc_dv('2345678') dv6 \gset

-- ---------- QA-001 / QA-002: alta con RUC ------------------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.throws($$select b2b_register_org('minorista','Despensa A S.A.','Despensa A','1234567',$$ || ((:dv5 + 1) % 10) || $$::smallint,'0981000000','a@x.test','despensa')$$,
  'RUC_DV', 'QA-002 RUC con dígito verificador inválido se rechaza');
select test.throws($$select b2b_register_org('minorista','Despensa A S.A.','Despensa A','12.345','1','0981','a@x.test')$$, 'RUC_FORMATO', 'QA-002 RUC mal escrito');
select b2b_register_org('minorista','Despensa A S.A. (ficticia)','Despensa A','1234567',:dv5::smallint,'0981000001','a@ficticio.test','despensa') as org_ra \gset
select test.ok((select ruc_status = 'sin_verificar' and status = 'pendiente' from b2b_organizations where id = :'org_ra'), 'QA-001 el comercio queda pendiente de revisión');
select test.throws($$select b2b_register_org('minorista','Otra','Otra','1234567',$$ || :dv5 || $$::smallint,'0981','o@x.test')$$, 'RUC_DUPLICADO', 'RUC duplicado');
update b2b_organizations set status = 'aprobada', trade_name = 'Despensa A' where id = :'org_ra';
select test.ok((select status = 'pendiente' from b2b_organizations where id = :'org_ra'), 'el comercio no se aprueba solo');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select b2b_register_org('minorista','Despensa B S.R.L. (ficticia)','Despensa B','2345678',:dv6::smallint,'0981000002','b@ficticio.test','copetin') as org_rb \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
-- Push en la app: el celular de Distri A queda registrado; un token mal formado se rechaza.
select register_push_device('ExponentPushToken[dist-a-celu]', 'android');
select test.throws($$select register_push_device('cualquier-cosa', 'android')$$, 'push_devices_token_check', 'token push inválido se rechaza');
select test.ok((select count(*) = 1 from push_devices), 'cada uno ve solo sus celulares');
select b2b_register_org('distribuidor','Distribuidora A S.A. (ficticia)','Distri A','80000001',:dv1::smallint,'021000001','da@ficticio.test') as org_da \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select b2b_register_org('distribuidor','Distribuidora B S.A. (ficticia)','Distri B','80000002',:dv2::smallint,'021000002','db@ficticio.test') as org_db \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select b2b_register_org('distribuidor','Distribuidora C S.A. (ficticia)','Distri C','80000003',:dv3::smallint,'021000003','dc@ficticio.test') as org_dc \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select b2b_register_org('fabricante','Fábrica Ficticia S.A.','Fábrica Ficticia','80000004',:dv4::smallint,'021000004','f@ficticio.test') as org_mk \gset

-- ---------- Comercio con cédula en lugar de RUC ------------------------
select test.throws($$select b2b_register_org('distribuidor','Distri sin RUC','Distri sin RUC',null,null,'021','x@x.test',null,'1234567')$$, 'RUC_FORMATO', 'distribuidor sin RUC no se registra con cédula');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c4';
select test.throws($$select b2b_register_org('minorista','Kiosco','Kiosco',null,null,'0981','k@x.test','Kiosco',null)$$, 'CI_FORMATO', 'comercio sin RUC ni cédula se rechaza');
select test.throws($$select b2b_register_org('minorista','Kiosco','Kiosco','',null,'0981','k@x.test','Kiosco','12.34')$$, 'CI_FORMATO', 'cédula mal escrita se rechaza');
select b2b_register_org('minorista','Kiosco Ficticio','Kiosco Ficticio','',null,'0981000004','k@ficticio.test','Kiosco','3456789') as org_ci \gset
select test.ok((select ruc is null and ruc_dv is null and ci = '3456789' and status = 'pendiente' from b2b_organizations where id = :'org_ci'), 'comercio registrado con cédula, pendiente');
select test.throws($$select b2b_register_org('minorista','Otro','Otro',null,null,'0981','o@x.test','Kiosco','3456789')$$, 'CI_DUPLICADA', 'cédula duplicada se rechaza');
select test.throws($$update b2b_organizations set ci = '9999999' where id = '$$ || :'org_ci' || $$'$$, 'CI_BLOQUEADA', 'el comercio no cambia su cédula');
select test.throws($$update b2b_organizations set ci = null where id = '$$ || :'org_ci' || $$'$$, 'CI_BLOQUEADA', 'el comercio no borra su cédula');
reset role;
select test.throws($$update b2b_organizations set ci = null where id = '$$ || :'org_ci' || $$'$$, 'b2b_org_doc', 'un comercio no queda sin RUC ni cédula');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';

-- Un no operador no puede aprobar
select test.throws($$select b2b_set_org_status('$$ || :'org_ra' || $$','aprobada')$$, 'NO_PERMITIDO', 'solo el operador aprueba');

-- ---------- Operador aprueba y arma catálogo -------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
select b2b_set_org_status(id, 'aprobada', null, 'verificado') from b2b_organizations;
insert into b2b_brands (id, manufacturer_id, name, slug, status) values
  ('00000000-0000-0000-0000-00000000b001', :'org_mk', 'Marca Ficticia Uno', 'marca-ficticia-uno', 'activo'),
  ('00000000-0000-0000-0000-00000000b002', null, 'Marca Ficticia Dos', 'marca-ficticia-dos', 'activo'),
  ('00000000-0000-0000-0000-00000000b003', null, 'Marca Ficticia Tres', 'marca-ficticia-tres', 'activo');
insert into b2b_products (id, brand_id, name, category, status) values
  ('00000000-0000-0000-0000-00000000e001','00000000-0000-0000-0000-00000000b001','Gaseosa ficticia cola','bebidas','activo'),
  ('00000000-0000-0000-0000-00000000e002','00000000-0000-0000-0000-00000000b002','Yerba ficticia','almacen','activo'),
  ('00000000-0000-0000-0000-00000000e003','00000000-0000-0000-0000-00000000b003','Galletita ficticia','golosinas','activo');
insert into b2b_variants (id, product_id, master_sku, presentation, unit, units_per_pack, tax_rate, status) values
  ('00000000-0000-0000-0000-00000000a001','00000000-0000-0000-0000-00000000e001','FIC-COLA-2L-6','Pack 6 x 2 L','pack',6,10,'activo'),
  ('00000000-0000-0000-0000-00000000a002','00000000-0000-0000-0000-00000000e002','FIC-YERBA-500','Paquete 500 g','unidad',1,5,'activo'),
  ('00000000-0000-0000-0000-00000000a003','00000000-0000-0000-0000-00000000e003','FIC-GALL-100','Paquete 100 g','unidad',1,10,'activo');
select id as t_py from b2b_territories where code = 'PY' \gset
select id as t_central from b2b_territories where code = 'PY-11' \gset
select id as t_itapua from b2b_territories where code = 'PY-7' \gset

-- ---------- QA-007: exclusividad ------------------------------------
select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b001',:'org_da',:'t_py','2026-01-01',null,'activo') as ag_a \gset
select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b002',:'org_db',:'t_central','2026-01-01',null,'activo') as ag_b \gset
select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b003',:'org_dc',:'t_py','2026-01-01',null,'activo') as ag_c \gset
select test.throws($$select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b002','$$ || :'org_dc' || $$','$$ || :'t_central' || $$','2026-06-01',null,'activo')$$,
  'EXCLUSIVIDAD', 'QA-007 dos primarios en el mismo territorio');
select test.throws($$select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b001','$$ || :'org_db' || $$','$$ || :'t_central' || $$','2026-06-01','2027-01-01','activo')$$,
  'EXCLUSIVIDAD', 'QA-007 un acuerdo departamental choca con uno nacional');
-- Período que no se superpone: permitido (marca 2 en Central desde 2030 para otro distribuidor si el actual vence antes)
select test.throws($$select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b002','$$ || :'org_dc' || $$','$$ || :'t_central' || $$','2026-06-01',null,'activo',true,'Zona de frontera')$$,
  'EXCEPCION_SIN_APROBAR', 'QA-007 una excepción necesita aprobación');
select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b002',:'org_dc',:'t_central','2026-06-01',null,'borrador',true,'Cobertura complementaria (ficticia)') as ag_exc \gset
select b2b_approve_exception(:'ag_exc');
select b2b_save_agreement(:'ag_exc','00000000-0000-0000-0000-00000000b002',:'org_dc',:'t_central','2026-06-01',null,'activo',true,'Cobertura complementaria (ficticia)');
select test.ok((select count(*) = 2 from b2b_agreements where brand_id = '00000000-0000-0000-0000-00000000b002' and status = 'activo'), 'QA-007 excepción aprobada convive con el primario');
-- La volvemos a borrador para que el resto del test tenga un solo distribuidor por marca.
select b2b_save_agreement(:'ag_exc','00000000-0000-0000-0000-00000000b002',:'org_dc',:'t_central','2026-06-01',null,'rescindido',true,'Cobertura complementaria (ficticia)');
-- Comisión general 2 % (ficticia)
insert into b2b_commission_rules (pct_bp, starts_on) values (200, '2026-01-01');

-- La marca (fabricante) ve sus acuerdos; el distribuidor B no ve los del A.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select test.ok((select count(*) = 1 from b2b_agreements), 'la marca ve solo los acuerdos de su marca');
select test.ok((select count(*) = 3 from b2b_distributors_directory()), 'la marca ve el directorio de distribuidores');
select test.throws($$select b2b_save_agreement(null,'00000000-0000-0000-0000-00000000b002','$$ || :'org_dc' || $$','$$ || :'t_itapua' || $$','2026-01-01',null,'activo')$$, 'NO_PERMITIDO', 'una marca no firma acuerdos de otra marca');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) = 0 from b2b_distributors_directory()), 'un comercio no lista distribuidores');

-- ---------- Ofertas y precios del distribuidor ------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
insert into b2b_offers (id, distributor_id, variant_id, base_price, status, distributor_sku) values
  ('00000000-0000-0000-0000-0000000000f1', :'org_da', '00000000-0000-0000-0000-00000000a001', 120000, 'publicada', 'DA-001');
insert into b2b_price_rules (distributor_id, scope, retailer_id, offer_id, kind, value, label)
  values (:'org_da', 'cliente', :'org_ra', '00000000-0000-0000-0000-0000000000f1', 'precio_fijo', 110000, 'Precio especial ficticio');
insert into b2b_payment_methods (distributor_id, kind, instructions) values (:'org_da', 'transferencia', 'Cuenta ficticia');
insert into b2b_distributor_settings (distributor_id, min_order_amount, delivery_fee, free_delivery_from) values (:'org_da', 100000, 15000, 500000);
select test.throws($$insert into b2b_offers (distributor_id, variant_id, base_price) values ('$$ || :'org_db' || $$','00000000-0000-0000-0000-00000000a002',1)$$,
  'row-level security', 'un distribuidor no carga ofertas a nombre de otro');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
insert into b2b_offers (id, distributor_id, variant_id, base_price, status) values
  ('00000000-0000-0000-0000-0000000000f2', :'org_db', '00000000-0000-0000-0000-00000000a002', 50000, 'publicada');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
insert into b2b_offers (id, distributor_id, variant_id, base_price, status, min_qty, multiple, stock_qty) values
  ('00000000-0000-0000-0000-0000000000f3', :'org_dc', '00000000-0000-0000-0000-00000000a003', 10000, 'publicada', 6, 6, 100);
-- Descuento por volumen: 10 % desde 24 unidades, para todos los clientes
insert into b2b_price_rules (distributor_id, scope, offer_id, kind, value, min_qty) values (:'org_dc', 'todos', '00000000-0000-0000-0000-0000000000f3', 'descuento_pct', 1000, 24);

-- ---------- Sucursales -------------------------------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into b2b_branches (id, org_id, name, address, region, city, location) values
  ('00000000-0000-0000-0000-0000000000a1', :'org_ra', 'Casa central', 'Calle ficticia 123', 'Asunción', 'Luque', 'SRID=4326;POINT(-57.49 -25.27)'),
  ('00000000-0000-0000-0000-0000000000a2', :'org_ra', 'Sucursal 2', 'Calle ficticia 456', 'Central', 'Luque', 'SRID=4326;POINT(-57.48 -25.26)');
-- P-10: el GPS en Luque no coincide con "Asunción" declarado: queda para el operador, con el motivo.
select test.ok((select location_verified_at is null and location_check = 'otro_departamento' from b2b_branches where id = '00000000-0000-0000-0000-0000000000a1'), 'GPS fuera del departamento declarado: no se valida solo');
select test.ok((select location_verified_at is not null and location_check = 'auto' and territory_id = :'t_central' from b2b_branches where id = '00000000-0000-0000-0000-0000000000a2'), 'GPS dentro del departamento declarado: se valida solo');
update b2b_branches set location_verified_at = now() where id = '00000000-0000-0000-0000-0000000000a1';
select test.ok((select location_verified_at is null from b2b_branches where id = '00000000-0000-0000-0000-0000000000a1'), 'el comercio no puede autovalidar la ubicación');
update b2b_branches set location = 'SRID=4326;POINT(-57.60 -25.29)' where id = '00000000-0000-0000-0000-0000000000a2';
select test.ok((select location_verified_at is null and location_check = 'otro_departamento' from b2b_branches where id = '00000000-0000-0000-0000-0000000000a2'), 'mover el punto a Asunción anula la validación de Central');
update b2b_branches set location = 'SRID=4326;POINT(-57.48 -25.26)' where id = '00000000-0000-0000-0000-0000000000a2';
select test.ok((select location_verified_at is not null from b2b_branches where id = '00000000-0000-0000-0000-0000000000a2'), 'volver el punto a Central la valida de nuevo');
select test.ok((select bool_and(unit_price is null) is not false from b2b_catalog('00000000-0000-0000-0000-0000000000a1')), 'QA-003 sin ubicación validada no hay precios (11-dic: ve su departamento sin precios)');
insert into b2b_carts (id, branch_id) values ('00000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-0000000000a1');
insert into b2b_cart_items values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-0000000000f1', 2);
select test.throws($$select b2b_checkout('00000000-0000-0000-0000-0000000000a1','x','k-0')$$, 'SUCURSAL_NO_LISTA', 'QA-003 sin GPS validado no se confirma la compra');
select b2b_add_member(:'org_ra', 'comprador.a1@ficticio.test', 'buyer', '00000000-0000-0000-0000-0000000000a1');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
insert into b2b_branches (id, org_id, name, address, region, city, location) values
  ('00000000-0000-0000-0000-0000000000b1', :'org_rb', 'Copetín B', 'Ruta ficticia km 5', 'Itapúa', 'Encarnación', 'SRID=4326;POINT(-55.86 -27.33)');

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
select b2b_verify_branch_location(id) from b2b_branches;
select test.ok((select territory_id = :'t_central' and round(lat::numeric, 2) = -25.27 from b2b_branches where id = '00000000-0000-0000-0000-0000000000a1'), 'la sucursal queda en Central');
select test.ok((select location_check = 'operador' from b2b_branches where id = '00000000-0000-0000-0000-0000000000a1'), 'la validación manual queda marcada');
select test.ok((select count(*) = 18 from b2b_territories where level = 'departamento' and boundary is not null), 'los 18 departamentos tienen límites');
-- Capitales departamentales (coordenadas aproximadas) caen en su departamento.
reset role;
select test.ok((select bool_and((b2b_department_at(extensions.st_setsrid(extensions.st_makepoint(x, y), 4326)::extensions.geography)).code = c)
  from (values (-57.63, -25.28, 'PY-ASU'), (-54.61, -25.51, 'PY-10'), (-55.87, -27.33, 'PY-7'), (-57.43, -23.41, 'PY-1'),
               (-60.03, -22.35, 'PY-19'), (-55.73, -22.55, 'PY-13'), (-56.44, -25.78, 'PY-4'), (-58.30, -26.86, 'PY-12')) v(x, y, c)),
  'las capitales caen en su departamento');
set role authenticated;

-- ---------- QA-004 / QA-005 / QA-006: cobertura y precios privados -----
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select unit_price = 110000 from b2b_catalog('00000000-0000-0000-0000-0000000000a1') where offer_id = '00000000-0000-0000-0000-0000000000f1'), 'QA-005 el comercio A ve su precio privado');
select test.ok((select count(*) = 3 from b2b_catalog('00000000-0000-0000-0000-0000000000a1')), 'Central ve las tres marcas');
select test.ok((select count(*) = 0 from b2b_offers), 'QA-006 el comercio no lee ofertas ni precio base');
select test.ok((select count(*) = 0 from b2b_price_rules), 'QA-006 el comercio no lee reglas de precio');
select test.throws($$select * from b2b_catalog('00000000-0000-0000-0000-0000000000b1')$$, 'NO_PERMITIDO', 'QA-006 no puede consultar el catálogo de otro comercio');
select test.throws($$select b2b_resolve_price('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000f1')$$, 'permission denied', 'QA-006 el motor de precios no se llama directo');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select test.ok((select unit_price = 120000 from b2b_catalog('00000000-0000-0000-0000-0000000000b1') where offer_id = '00000000-0000-0000-0000-0000000000f1'), 'QA-005 el comercio B ve el precio base');
select test.ok((select count(*) = 0 from b2b_catalog('00000000-0000-0000-0000-0000000000b1') where brand_name = 'Marca Ficticia Dos'), 'QA-004 Itapúa no ve la marca sin cobertura');
select test.ok((select not covered from b2b_coverage('00000000-0000-0000-0000-0000000000b1') where brand_name = 'Marca Ficticia Dos'), 'QA-004 la marca figura sin cobertura');
insert into b2b_carts (id, branch_id) values ('00000000-0000-0000-0000-0000000000cb', '00000000-0000-0000-0000-0000000000b1');
insert into b2b_cart_items values ('00000000-0000-0000-0000-0000000000cb','00000000-0000-0000-0000-0000000000f2', 1);
select test.ok((select b2b_cart_quote('00000000-0000-0000-0000-0000000000b1')->'groups'->0->'lines'->0->'problems' ? 'SIN_COBERTURA'), 'QA-004 el carrito marca SIN_COBERTURA');
select b2b_cart_quote('00000000-0000-0000-0000-0000000000b1')->>'hash' as hb \gset
select test.throws($$select b2b_checkout('00000000-0000-0000-0000-0000000000b1','$$ || :'hb' || $$','k-b')$$, 'CARRITO_CON_PROBLEMAS', 'QA-004 fuera de cobertura no puede comprar');
insert into b2b_coverage_requests (branch_id, brand_id, note) values ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000b002','Queremos esta marca');

-- ---------- QA-012: miembro limitado a una sucursal --------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
select test.ok((select count(*) = 1 from b2b_branches), 'QA-012 el comprador de la sucursal 1 no ve la sucursal 2');
select test.throws($$select * from b2b_catalog('00000000-0000-0000-0000-0000000000a2')$$, 'NO_PERMITIDO', 'QA-012 ni su catálogo');

-- ---------- QA-008 / QA-015: carrito con tres distribuidores ------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
insert into b2b_cart_items values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-0000000000f2', 3);
insert into b2b_cart_items values ('00000000-0000-0000-0000-0000000000ca','00000000-0000-0000-0000-0000000000f3', 7);
select test.ok((select b2b_cart_quote('00000000-0000-0000-0000-0000000000a1')->>'ok' = 'false'), '7 no es múltiplo de 6');
update b2b_cart_items set qty = 24 where offer_id = '00000000-0000-0000-0000-0000000000f3';
select b2b_cart_quote('00000000-0000-0000-0000-0000000000a1') as quote \gset
select test.ok((:'quote'::jsonb->>'ok')::boolean, 'cotización válida');
select test.ok((select (g->>'subtotal')::bigint = 216000 from jsonb_array_elements(:'quote'::jsonb->'groups') g where g->>'trade_name' = 'Distri C'), 'descuento por volumen 10 % (24 × 9.000)');
select test.ok((select (g->>'delivery_fee')::bigint = 15000 from jsonb_array_elements(:'quote'::jsonb->'groups') g where g->>'trade_name' = 'Distri A'), 'costo de envío del distribuidor A');
select test.throws($$select b2b_checkout('00000000-0000-0000-0000-0000000000a1','hash-viejo','k-1')$$, 'PRECIO_CAMBIO', 'ORD-010 con otro resumen no se confirma');
select b2b_checkout('00000000-0000-0000-0000-0000000000a1', :'quote'::jsonb->>'hash', 'k-1', 'Entregar por la mañana') as order_id \gset
select test.ok((select count(*) = 3 from b2b_suborders where order_id = :'order_id'), 'QA-008 tres distribuidores generan tres subpedidos');
select test.ok((select count(*) = 0 from b2b_cart_items where cart_id = '00000000-0000-0000-0000-0000000000ca'), 'el carrito queda vacío');
select test.ok(b2b_checkout('00000000-0000-0000-0000-0000000000a1', 'cualquiera', 'k-1') = :'order_id', 'QA-015 la misma clave no duplica el pedido');
select test.ok((select branch_snapshot->'retailer' ? 'ci' from b2b_orders where id = :'order_id'), 'el pedido guarda la cédula (o null) del comercio');
select test.ok((select count(*) = 1 from b2b_orders), 'QA-015 sigue habiendo un solo pedido');
select id as sub_a from b2b_suborders where order_id = :'order_id' and distributor_id = :'org_da' \gset
select id as sub_b from b2b_suborders where order_id = :'order_id' and distributor_id = :'org_db' \gset
select id as sub_c from b2b_suborders where order_id = :'order_id' and distributor_id = :'org_dc' \gset
select test.ok((select unit_price = 110000 and price_scope = 'cliente' from b2b_order_items where suborder_id = :'sub_a'), 'ORD-019 el ítem guarda precio y regla aplicada');
reset role;
select test.ok((select stock_qty = 76 from b2b_offers where id = '00000000-0000-0000-0000-0000000000f3'), 'el stock declarado se descuenta');
select test.ok((select count(*) = 1 from test.mails where to_ = 'dist.a@ficticio.test' and subject like 'Nuevo pedido%'), 'el distribuidor recibe un email por pedido nuevo');
select test.ok((select count(*) = 3 from test.mails where subject like 'Nuevo pedido%'), 'un email por distribuidor, sin duplicar por la clave repetida');
select test.ok((select count(*) >= 1 from test.pushes where to_ = 'ExponentPushToken[dist-a-celu]' and title like 'Nuevo pedido%' and url like '/mayoristas/%'), 'push al celular de la distribuidora por pedido nuevo');
select test.ok((select count(*) = 0 from test.pushes where title ~ '[A-Z]{4,}_?[A-Z]*$' or body ~ 'SENT_TO_DISTRIBUTOR|ACCEPTED|DISPATCHED'), 'los avisos no muestran códigos de estado en inglés');
select test.ok((select count(*) >= 1 from test.mails where to_ = 'despensa.a@ficticio.test' and subject like '%ya está aprobada%'), 'el comercio recibe el email de aprobación');
select test.ok((select count(*) = 0 from test.mails where to_ = 'comprador.a1@ficticio.test' and subject like '%aprobada%'), 'el comprador de sucursal no recibe el email del dueño');
-- ---------- P-16: cobertura agregada para la marca ----------------------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select test.ok((select count(*) = 18 and min(distributors) = 1 and max(distributors) = 1 from b2b_brand_coverage(:'org_mk')), 'la marca ve un distribuidor en cada departamento (acuerdo nacional)');
select test.ok((select sum(active_retailers) >= 1 from b2b_brand_coverage(:'org_mk')), 'la marca ve comercios activos');
select test.ok((select sum(buying_retailers_90d) >= 1 from b2b_brand_coverage(:'org_mk')), 'la marca ve comercios que le compraron');
select test.ok((select sum(open_requests) = 0 from b2b_brand_coverage(:'org_mk')), 'las solicitudes de otra marca no cuentan');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select test.ok((select count(*) = 0 from b2b_brand_coverage(:'org_mk')), 'un distribuidor no ve la cobertura de la marca');

-- ---------- Pedidos tomados por el vendedor ----------------------------
select b2b_add_member(:'org_da', 'vendedor.a@ficticio.test', 'sales_rep');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d4';
select test.ok((select count(*) = 1 from b2b_customer_branches(:'org_da') where branch_id = '00000000-0000-0000-0000-0000000000a1'), 'el vendedor ve la sucursal de su cliente');
select test.ok((select count(*) = 0 from b2b_customer_branches(:'org_da') where branch_id = '00000000-0000-0000-0000-0000000000b1'), 'el vendedor no ve sucursales que no son clientes');
select test.throws($$select b2b_propose_order('$$ || :'org_da' || $$','00000000-0000-0000-0000-0000000000b1','[{"offer_id":"00000000-0000-0000-0000-0000000000f1","qty":6}]')$$, 'NO_ES_CLIENTE', 'no se propone a quien no es cliente');
select test.throws($$select b2b_propose_order('$$ || :'org_da' || $$','00000000-0000-0000-0000-0000000000a1','[{"offer_id":"00000000-0000-0000-0000-0000000000f2","qty":6}]')$$, 'OFERTA_AJENA', 'no se proponen ofertas de otro distribuidor');
select test.throws($$select b2b_propose_order('$$ || :'org_da' || $$','00000000-0000-0000-0000-0000000000a1','[]')$$, 'PROPUESTA_VACIA', 'propuesta vacía');
select b2b_propose_order(:'org_da', '00000000-0000-0000-0000-0000000000a1', '[{"offer_id":"00000000-0000-0000-0000-0000000000f1","qty":6}]', 'Lo de siempre') as prop1 \gset
select b2b_propose_order(:'org_da', '00000000-0000-0000-0000-0000000000a1', '[{"offer_id":"00000000-0000-0000-0000-0000000000f1","qty":2}]') as prop2 \gset
select test.throws($$select b2b_accept_proposal('$$ || :'prop1' || $$')$$, 'NO_PERMITIDO', 'el vendedor no acepta por el comercio');
select test.ok((select count(*) = 2 from b2b_distributor_proposals(:'org_da')), 'el distribuidor ve sus propuestas');
select test.ok((select count(*) = 0 from b2b_branch_proposals('00000000-0000-0000-0000-0000000000a1')), 'el vendedor no lee las propuestas como si fuera la sucursal');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.ok((select count(*) = 0 from b2b_order_proposals), 'otro distribuidor no ve la propuesta');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
select test.ok((select count(*) = 2 from b2b_order_proposals where status = 'pendiente'), 'el comprador de la sucursal ve las propuestas');
select test.ok((select jsonb_array_length(items) = 1 and distributor = 'Distri A' from b2b_branch_proposals('00000000-0000-0000-0000-0000000000a1') where id = :'prop1'), 'la sucursal ve la propuesta con nombres');
select test.ok((select count(*) = 0 from b2b_distributor_proposals(:'org_da')), 'el comercio no lee la lista del distribuidor');
select b2b_accept_proposal(:'prop1');
select test.ok((select qty = 6 from b2b_cart_items i join b2b_carts c on c.id = i.cart_id where c.branch_id = '00000000-0000-0000-0000-0000000000a1' and i.offer_id = '00000000-0000-0000-0000-0000000000f1'), 'aceptar pasa los productos al carrito');
select test.throws($$select b2b_accept_proposal('$$ || :'prop1' || $$')$$, 'PROPUESTA_CERRADA', 'una propuesta se acepta una sola vez');
select b2b_dismiss_proposal(:'prop2');
select test.ok((select status = 'descartada' from b2b_order_proposals where id = :'prop2'), 'el comercio descarta una propuesta');
delete from b2b_cart_items where cart_id = '00000000-0000-0000-0000-0000000000ca';
reset role;
select test.ok((select count(*) >= 1 from test.mails where to_ = 'despensa.a@ficticio.test' and subject like 'Propuesta de pedido%'), 'el comercio recibe el email de la propuesta');
set role authenticated;

-- ---------- QA-011: aislamiento entre distribuidores --------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.ok((select count(*) = 1 from b2b_suborders), 'QA-011 B ve solo su subpedido');
select test.ok((select count(*) = 0 from b2b_suborders where distributor_id = :'org_da'), 'QA-011 B no ve el subpedido de A');
select test.ok((select count(*) = 0 from b2b_order_items where suborder_id = :'sub_a'), 'QA-011 B no ve los ítems de A');
select test.ok((select count(*) = 0 from b2b_orders), 'QA-011 B no ve la orden completa del comercio');
select test.ok((select count(*) = 0 from b2b_offers where distributor_id = :'org_da'), 'QA-011 B no ve ofertas de A');
select test.ok((select count(*) = 0 from b2b_price_rules), 'QA-011 B no ve precios de A');
select test.ok((select count(*) = 0 from b2b_distributor_customers where distributor_id = :'org_da'), 'QA-011 B no ve clientes de A');
select test.ok((select count(*) = 0 from b2b_branches), 'QA-011 el distribuidor no lee sucursales');
select test.throws($$select b2b_suborder_transition('$$ || :'sub_a' || $$','ACCEPTED')$$, 'TRANSICION_INVALIDA', 'QA-011 B no puede aceptar el subpedido de A');
select test.ok((select count(*) = 1 from b2b_my_customers(:'org_db')), 'B ve a su cliente');
select test.ok((select count(*) = 0 from b2b_my_customers(:'org_da')), 'QA-011 B no ve los clientes de A');

-- ---------- QA-009: un rechazo no cancela los demás ---------------------
select test.throws($$select b2b_suborder_transition('$$ || :'sub_b' || $$','REJECTED')$$, 'MOTIVO_REQUERIDO', 'rechazar exige motivo');
select b2b_suborder_transition(:'sub_b', 'REJECTED', 'Sin stock (ficticio)');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) = 2 from b2b_suborders where order_id = :'order_id' and status = 'SENT_TO_DISTRIBUTOR'), 'QA-009 los otros dos siguen');
select test.ok((select status = 'PARTIALLY_COMPLETED' from b2b_orders where id = :'order_id'), 'QA-009 la orden queda parcialmente resuelta');
select test.ok((select count(*) > 0 from b2b_notifications where title like '%Distri B%'), 'el comercio recibe el aviso del rechazo');

-- ---------- Máquina de estados y entrega --------------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select test.throws($$select b2b_suborder_transition('$$ || :'sub_a' || $$','DELIVERED')$$, 'TRANSICION_INVALIDA', 'ORD-012 no se saltan estados');
select test.throws($$update b2b_suborders set status = 'DELIVERED' where id = '$$ || :'sub_a' || $$'$$, 'USAR_TRANSICION', 'el estado no se cambia por UPDATE');
select b2b_suborder_transition(:'sub_a', 'ACCEPTED');
select b2b_suborder_transition(:'sub_a', 'PREPARING');
select b2b_suborder_transition(:'sub_a', 'READY_FOR_DISPATCH');
update b2b_suborders set carrier = 'Reparto propio', tracking_code = 'R-1' where id = :'sub_a';
select b2b_suborder_transition(:'sub_a', 'DISPATCHED');

-- ---------- QA-010 / QA-016: snapshots ----------------------------------
update b2b_offers set base_price = 999999 where id = '00000000-0000-0000-0000-0000000000f1';
update b2b_price_rules set value = 1 where distributor_id = :'org_da';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
select b2b_save_agreement(:'ag_a','00000000-0000-0000-0000-00000000b001',:'org_da',:'t_py','2026-01-01','2026-01-31','vencido');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select unit_price = 110000 and line_total = 220000 from b2b_order_items where suborder_id = :'sub_a'), 'QA-010 el pedido conserva su precio');
select test.ok((select distributor_id = :'org_da' and seller_snapshot->>'trade_name' = 'Distri A' from b2b_suborders where id = :'sub_a'), 'QA-016 el vencimiento del acuerdo no cambia el pedido');
select test.ok((select count(*) = 0 from b2b_catalog('00000000-0000-0000-0000-0000000000a1') where brand_name = 'Marca Ficticia Uno'), 'acuerdo vencido: la marca deja de ofrecerse');
reset role;
select test.throws($$update b2b_order_items set unit_price = 1 where suborder_id = '$$ || :'sub_a' || $$'$$, 'SNAPSHOT_INMUTABLE', 'QA-010 ni siquiera el sistema reescribe el snapshot');
select test.throws($$delete from b2b_orders where id = '$$ || :'order_id' || $$'$$, 'NO_SE_BORRA', 'los pedidos no se borran');
set role authenticated;

-- El comercio confirma la recepción → comisión 2 % sobre lo entregado
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select b2b_suborder_transition(:'sub_a', 'DELIVERED');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select test.ok((select amount = 4400 and base_amount = 220000 from b2b_commission_records where suborder_id = :'sub_a' and kind = 'cargo'), 'FIN-008 comisión 2 % de 220.000');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.ok((select count(*) = 0 from b2b_commission_records), 'B no ve comisiones de A');

-- ---------- QA-014: entrega parcial -------------------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select b2b_suborder_transition(:'sub_c', 'ACCEPTED');
select b2b_suborder_transition(:'sub_c', 'PREPARING');
select b2b_suborder_transition(:'sub_c', 'READY_FOR_DISPATCH');
select b2b_suborder_transition(:'sub_c', 'DISPATCHED');
select id as item_c from b2b_order_items where suborder_id = :'sub_c' \gset
select b2b_suborder_deliver_partial(:'sub_c', jsonb_build_array(jsonb_build_object('item_id', :'item_c', 'delivered_qty', 18)), 'Faltaron 6 (ficticio)');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select status = 'PARTIALLY_DELIVERED' from b2b_suborders where id = :'sub_c'), 'QA-014 el subpedido refleja la entrega parcial');
select test.ok((select status = 'PARTIALLY_CANCELLED' from b2b_orders where id = :'order_id'), 'QA-014 la orden refleja el resultado (uno rechazado, dos entregados)');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select test.ok((select base_amount = 162000 from b2b_commission_records where suborder_id = :'sub_c'), 'comisión sobre lo efectivamente entregado (18 × 9.000)');

-- ---------- QA-013: pagos ----------------------------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select b2b_declare_payment(:'sub_a', 235000, 'transferencia', 'Transferencia ficticia 001') as pay_a \gset
select test.ok((select status = 'DECLARED' from b2b_payments where id = :'pay_a'), 'QA-013 el pago declarado no nace verificado');
select test.throws($$select b2b_review_payment('$$ || :'pay_a' || $$','VERIFIED')$$, 'NO_PERMITIDO', 'QA-013 el comercio no verifica su propio pago');
select test.throws($$select b2b_declare_payment('$$ || :'sub_b' || $$', 1000, 'qr')$$, 'SUBPEDIDO_NO_COBRABLE', 'no se paga un subpedido rechazado');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.throws($$select b2b_review_payment('$$ || :'pay_a' || $$','VERIFIED')$$, 'NO_PERMITIDO', 'QA-011 B no verifica pagos de A');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select b2b_review_payment(:'pay_a', 'VERIFIED');
select test.ok((select status = 'VERIFIED' from b2b_payments where id = :'pay_a'), 'el distribuidor verifica el pago');

-- ---------- Devolución: reverso de comisión -----------------------------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select b2b_suborder_transition(:'sub_a', 'RETURN_REQUESTED', 'Producto dañado (ficticio)');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select b2b_suborder_transition(:'sub_a', 'RETURNED');
select test.ok((select sum(amount) = 0 and count(*) = 2 from b2b_commission_records where suborder_id = :'sub_a'), 'FIN-009 la devolución genera un reverso, no un borrado');

-- ---------- P-04: devolución por línea con plazo -------------------------
reset role;
select id as item_c from b2b_order_items where suborder_id = :'sub_c' limit 1 \gset
select test.ok((select status = 'PARTIALLY_DELIVERED' and delivered_at is not null from b2b_suborders where id = :'sub_c'), 'la entrega guarda la fecha');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select test.throws($$update b2b_suborders set delivered_at = now() where id = '$$ || :'sub_c' || $$'$$, 'USAR_TRANSICION', 'la fecha de entrega no se cambia a mano');
reset role;
update b2b_suborders set delivered_at = now() - interval '49 hours' where id = :'sub_c';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.throws($$select b2b_request_return('$$ || :'sub_c' || $$','[{"item_id":"$$ || :'item_c' || $$","qty":6}]','Vencido (ficticio)')$$, 'PLAZO_DEVOLUCION', 'pasadas las 48 h no se pide devolución');
reset role;
update b2b_suborders set delivered_at = now() where id = :'sub_c';
set role authenticated;
select test.throws($$select b2b_request_return('$$ || :'sub_c' || $$','[{"item_id":"$$ || :'item_c' || $$","qty":19}]','Dañado (ficticio)')$$, 'DEVOLUCION_EXCEDE', 'no se devuelve más de lo recibido');
select test.throws($$select b2b_request_return('$$ || :'sub_c' || $$','[]','Dañado (ficticio)')$$, 'DEVOLUCION_VACIA', 'devolución sin productos');
select test.throws($$select b2b_request_return('$$ || :'sub_c' || $$','[{"item_id":"$$ || :'item_c' || $$","qty":6}]','')$$, 'MOTIVO_REQUERIDO', 'la devolución pide motivo');
select b2b_request_return(:'sub_c', ('[{"item_id":"' || :'item_c' || '","qty":6}]')::jsonb, 'Seis unidades dañadas (ficticio)');
select test.ok((select status = 'RETURN_REQUESTED' from b2b_suborders where id = :'sub_c'), 'el subpedido queda con devolución pedida');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select b2b_suborder_transition(:'sub_c', 'RETURNED');
select test.ok((select returned_qty = 6 from b2b_order_items where id = :'item_c'), 'se registra lo devuelto por línea');
select test.ok((select amount = -1080 and base_amount = -54000 from b2b_commission_records where suborder_id = :'sub_c' and kind = 'reverso'), 'la comisión se revierte solo por lo devuelto (6 × 9.000 × 2 %)');
select test.ok((select sum(amount) = 2160 from b2b_commission_records where suborder_id = :'sub_c'), 'queda la comisión de lo que se quedó el comercio');

-- ---------- Auditoría y anónimos ----------------------------------------
select test.ok((select count(*) = 0 from b2b_audit), 'la auditoría solo la lee el operador');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
select test.ok((select count(*) > 0 from b2b_audit where entity = 'b2b_agreements'), 'ADM-012 los acuerdos quedan auditados');
select test.ok((select count(*) > 0 from b2b_audit where entity = 'b2b_price_rules' and action = 'update'), 'los cambios de precio quedan auditados');
reset role;
set role anon;
select test.throws($$select count(*) from b2b_offers$$, 'permission denied', 'un anónimo no lee ofertas');
select test.throws($$select count(*) from b2b_organizations$$, 'permission denied', 'un anónimo no lee organizaciones');
select test.ok((select count(*) = 3 from b2b_brands), 'las marcas activas son públicas');
reset role;

-- ---------- P-07: liquidación mensual de comisiones ---------------------
select test.ok((select count(*) = 1 from cron.job where jobname = 'mayoristas-liquidaciones'), 'la liquidación mensual está programada');
select b2b_build_statements(now()::date) as n_st \gset
select test.ok(:n_st >= 1, 'se arma al menos una liquidación');
select test.ok(b2b_build_statements(now()::date) = 0, 'armarla de nuevo no duplica');
select test.ok((select count(*) = 0 from b2b_commission_records where statement_id is null and settlement = 'pendiente'), 'todo lo pendiente quedó en una liquidación');
select test.ok((select bool_and(s.amount = (select sum(amount) from b2b_commission_records r where r.statement_id = s.id)) from b2b_commission_statements s), 'el total coincide con sus movimientos');
select id as st_c from b2b_commission_statements where distributor_id = :'org_dc' \gset
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select test.ok((select count(*) = 1 from b2b_commission_statements), 'el distribuidor ve solo su liquidación');
select test.throws($$select b2b_set_statement_status('$$ || :'st_c' || $$','facturada','001-001-0000001')$$, 'NO_PERMITIDO', 'el distribuidor no factura');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.ok((select count(*) = 0 from b2b_commission_statements where distributor_id = :'org_dc'), 'otro distribuidor no la ve');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a0';
select test.throws($$select b2b_close_commission_month(now()::date)$$, 'MES_ABIERTO', 'el mes en curso no se liquida');
select test.throws($$select b2b_set_statement_status('$$ || :'st_c' || $$','facturada')$$, 'MOTIVO_REQUERIDO', 'facturar pide el número de factura');
select test.throws($$select b2b_set_statement_status('$$ || :'st_c' || $$','cobrada','x')$$, 'TRANSICION_INVALIDA', 'no se cobra sin facturar');
select b2b_set_statement_status(:'st_c', 'facturada', '001-001-0000001 (ficticia)');
select test.ok((select bool_and(settlement = 'facturada') from b2b_commission_records where statement_id = :'st_c'), 'los movimientos quedan facturados');
select b2b_set_statement_status(:'st_c', 'cobrada', 'Transferencia ficticia');
select test.ok((select bool_and(settlement = 'liquidada') from b2b_commission_records where statement_id = :'st_c'), 'los movimientos quedan liquidados');
select test.throws($$select b2b_set_statement_status('$$ || :'st_c' || $$','anulada','error')$$, 'TRANSICION_INVALIDA', 'una liquidación cobrada no se anula');
reset role;
select test.ok((select count(*) >= 1 from test.mails where to_ = 'dist.c@ficticio.test' and subject like 'Liquidación de comisiones%'), 'el distribuidor recibe el email de la liquidación');

-- Toda tabla b2b_ tiene RLS activado (si falta, un anónimo podría leerla).
select test.ok((select count(*) >= 1 from test.mails where to_ = 'despensa.a@ficticio.test' and subject like 'Tu pedido%'), 'el comercio recibe emails de cambios de su pedido');

-- ---------- P-01: pedidos vencidos sin respuesta ----------------------
-- Simula un pedido sin respuesta con el plazo vencido (se usa el subpedido C si sigue enviado).
update b2b_suborders set status = 'SENT_TO_DISTRIBUTOR', respond_by = now() - interval '1 hour' where id = :'sub_c';
select test.ok(b2b_overdue_sweep() >= 1, 'el barrido encuentra el pedido vencido');
select test.ok(b2b_overdue_sweep() = 0, 'un solo aviso por subpedido');
select test.ok((select count(*) >= 1 from test.mails where to_ = 'dist.c@ficticio.test' and subject like '%sin respuesta'), 'el distribuidor recibe el recordatorio');
select test.ok((select count(*) >= 1 from test.mails where to_ = 'despensa.a@ficticio.test' and subject like '%sigue sin respuesta'), 'el comercio recibe el aviso');
select test.ok((select count(*) >= 1 from test.mails where to_ = 'operador@ficticio.test' and subject like '%vencido'), 'el administrador recibe el aviso');
select test.ok((select count(*) = 1 from cron.job where jobname = 'mayoristas-vencidos'), 'el barrido está programado');
select test.ok((select count(*) = 0 from test.mails where to_ like 'dist%' and subject like 'Tu pedido%'), 'el distribuidor no recibe los emails del comercio');
-- ---------- Catálogo del distribuidor (11-dic-2026) -------------------
reset role;
select id as t_alto from b2b_territories where code = 'PY-10' \gset
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select b2b_find_or_create_brand(:'org_dc', 'Ñandutí Alimentos') as br_new \gset
select test.ok(b2b_find_or_create_brand(:'org_dc', 'ñanduti alimentos') = :'br_new', 'la misma marca escrita distinto no se duplica');
select test.ok(b2b_set_brand_departments(:'org_dc', :'br_new', array[:'t_central']::uuid[]) = 1, 'el distribuidor declara que entrega la marca en Central');
select b2b_create_product(:'org_dc', :'br_new', 'Galletita de prueba', 'almacen', 'Paquete 200 g', 'unidad', 1, '7790000000017', 10::smallint, 5500, 1, 1) as off_new \gset
select test.throws($$select b2b_create_product('$$ || :'org_dc' || $$', '$$ || :'br_new' || $$', 'Otra', 'almacen', 'x', 'unidad', 1, '7790000000017', 10::smallint, 1000)$$, 'YA_PUBLICADO', 'no se publica dos veces el mismo producto');
select test.throws($$select b2b_set_brand_departments('$$ || :'org_dc' || $$', '$$ || :'br_new' || $$', array['$$ || :'t_py' || $$']::uuid[])$$, 'DEPARTAMENTO_INVALIDO', 'solo departamentos');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.throws($$select b2b_create_product('$$ || :'org_dc' || $$', '$$ || :'br_new' || $$', 'X', 'almacen', 'x', 'unidad', 1, null, 10::smallint, 1000)$$, 'NO_PERMITIDO', 'otro distribuidor no carga en mi catálogo');
-- Otro distribuidor puede entregar la misma marca en el mismo departamento (sin exclusividad entre autodeclarados).
select b2b_create_product(:'org_db', :'br_new', 'ignorado', 'almacen', 'ignorado', 'unidad', 1, '7790000000017', 10::smallint, 5300) as off_new_b \gset
select test.ok(b2b_set_brand_departments(:'org_db', :'br_new', array[:'t_central', :'t_alto']::uuid[]) = 2, 'dos distribuidores con la misma marca en Central');
select test.ok((select count(*) = 1 from b2b_variants where barcode = '7790000000017'), 'el código de barras existente reutiliza el producto');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) = 2 from b2b_catalog('00000000-0000-0000-0000-0000000000a2') where offer_id in (:'off_new', :'off_new_b')), 'el comercio de Central ve el producto de los dos distribuidores');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select b2b_set_brand_departments(:'org_db', :'br_new', array[:'t_alto']::uuid[]);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) = 1 from b2b_catalog('00000000-0000-0000-0000-0000000000a2') where offer_id in (:'off_new', :'off_new_b')), 'al quitar Central, ese distribuidor deja de aparecer ahí');
-- Repetir pedido
delete from b2b_cart_items where cart_id in (select id from b2b_carts where branch_id = '00000000-0000-0000-0000-0000000000a1');
select b2b_repeat_order(:'order_id') as rep \gset
select test.ok((:'rep'::jsonb->>'added')::int + (:'rep'::jsonb->>'skipped')::int >= 1, 'repetir pedido recorre los productos del pedido');
select test.ok((select count(*) from b2b_cart_items ci join b2b_carts c on c.id = ci.cart_id where c.branch_id = '00000000-0000-0000-0000-0000000000a1') = (:'rep'::jsonb->>'added')::int, 'repetir pedido carga el carrito de la sucursal');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select test.throws($$select b2b_repeat_order('$$ || :'order_id' || $$')$$, 'NO_PERMITIDO', 'solo el comercio repite su pedido');
-- ---------- Edición, fotos y borrado de productos; catálogo sin precios en revisión ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select b2b_create_product(:'org_dc', :'br_new', 'Yerba de prueba', 'almacen', 'Paquete 500 g', 'unidad', 1, null, 10::smallint, 9000) as off_own \gset
select test.ok((select can_edit_product from b2b_my_offers(:'org_dc') where offer_id = :'off_own'), 'el producto que cargó el distribuidor es editable por él');
select test.ok(not (select can_edit_product from b2b_my_offers(:'org_dc') where offer_id = :'off_new'), 'un producto que también vende otro distribuidor no es editable');
select test.ok(b2b_update_product(:'off_own', :'br_new', 'Yerba mate de prueba', 'Con palo', 'almacen', 'Paquete 1 kg', 'unidad', 1, null, 10::smallint,
  array['00000000-0000-0000-0000-0000000000d3/b2b/foto1.jpg'], 17000, 2, 2, 50, 'YM1', 'publicada'), 'el dueño edita todo el producto');
select test.ok((select name = 'Yerba mate de prueba' and description = 'Con palo' from b2b_products p join b2b_variants v on v.product_id = p.id join b2b_offers o on o.variant_id = v.id where o.id = :'off_own'), 'nombre y descripción actualizados');
select test.ok((select image_path = '00000000-0000-0000-0000-0000000000d3/b2b/foto1.jpg' and presentation = 'Paquete 1 kg' from b2b_variants v join b2b_offers o on o.variant_id = v.id where o.id = :'off_own'), 'fotos y presentación actualizadas');
select test.ok((select base_price = 17000 and stock_qty = 50 and min_qty = 2 from b2b_offers where id = :'off_own'), 'precio y stock actualizados');
select test.throws($$select b2b_update_product('$$ || :'off_own' || $$', '$$ || :'br_new' || $$', 'Yerba', null, 'almacen', 'x', 'unidad', 1, null, 10::smallint,
  array['otro-usuario/b2b/x.jpg'], 17000, 1, 1, null, null, 'publicada')$$, 'FOTO_INVALIDA', 'no se usan fotos de otra carpeta');
select test.ok(not b2b_update_product(:'off_new', :'br_new', 'Otro nombre', null, 'almacen', 'x', 'unidad', 1, null, 10::smallint, '{}', 6000, 1, 1, null, null, 'pausada'),
  'sin ser dueño solo cambia la oferta');
select test.ok((select p.name = 'Galletita de prueba' and o.base_price = 6000 and o.status = 'pausada' from b2b_offers o join b2b_variants v on v.id = o.variant_id join b2b_products p on p.id = v.product_id where o.id = :'off_new'), 'el nombre compartido no cambia, el precio sí');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select test.throws($$select b2b_delete_offer('$$ || :'off_own' || $$')$$, 'NO_PERMITIDO', 'otro distribuidor no borra mis productos');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select b2b_delete_offer(:'off_own') as del \gset
select test.ok((:'del'::jsonb->>'product_deleted')::boolean and (:'del'::jsonb->'images') ? '00000000-0000-0000-0000-0000000000d3/b2b/foto1.jpg', 'borrar un producto propio sin pedidos lo elimina y devuelve sus fotos');
select test.ok((select count(*) = 0 from b2b_products where name = 'Yerba mate de prueba'), 'el producto ya no existe');
-- Comercio en revisión: ve los productos de su departamento sin precio.
reset role;
select org_id as org_a2 from b2b_branches where id = '00000000-0000-0000-0000-0000000000a2' \gset
update b2b_organizations set status = 'pendiente' where id = :'org_a2';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok((select count(*) > 0 and bool_and(unit_price is null) from b2b_catalog('00000000-0000-0000-0000-0000000000a2')), 'comercio en revisión ve el catálogo sin precios');
select test.ok((select count(*) > 0 and bool_and(unit_price is null and description is null or unit_price is null) from b2b_catalog_item('00000000-0000-0000-0000-0000000000a2', (select variant_id from b2b_offers where id = :'off_new_b'))), 'la ficha también sin precio');
reset role;
update b2b_organizations set status = 'aprobada' where id = :'org_a2';
set role authenticated;
select test.ok((select count(*) > 0 and bool_and(unit_price is not null) from b2b_catalog('00000000-0000-0000-0000-0000000000a2')), 'aprobado, vuelve a ver precios');
reset role;
select test.ok((select count(*) = 0 from pg_tables where schemaname = 'public' and tablename like 'b2b\_%' and not rowsecurity), 'todas las tablas b2b_ tienen RLS');
-- Ninguna función b2b_ queda ejecutable por PUBLIC.
select test.ok((select count(*) = 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname like 'b2b\_%' and has_function_privilege('public', p.oid, 'execute')), 'ninguna función b2b_ abierta a PUBLIC');
