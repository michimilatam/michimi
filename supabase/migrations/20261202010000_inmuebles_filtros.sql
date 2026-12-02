-- Filtros de inmuebles: columnas numéricas calculadas a partir de los datos de detalle (texto libre).
alter table listings add column if not exists dormitorios_n smallint
  generated always as (left(nullif(regexp_replace(coalesce(attributes->>'dormitorios', ''), '[^0-9]', '', 'g'), ''), 3)::smallint) stored;
alter table listings add column if not exists superficie_n integer
  generated always as (left(nullif(regexp_replace(split_part(replace(coalesce(attributes->>'superficie_m2', ''), '.', ''), ',', 1), '[^0-9]', '', 'g'), ''), 9)::integer) stored;
create index if not exists listings_inmuebles_idx on listings (category, dormitorios_n, superficie_n) where category = 'inmuebles';
