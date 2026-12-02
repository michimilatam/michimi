-- Nueva categoría: Inmuebles y terrenos (campos: operación, superficie, dormitorios, baños).
update categories set position = position + 1 where position >= 9 and slug <> 'inmuebles';
insert into categories (slug, label, required_fields, position) values ('inmuebles', 'Inmuebles y terrenos', '{}', 9)
on conflict (slug) do nothing;
insert into subcategories (category, slug, label, position) values
  ('inmuebles', 'casas', 'Casas', 1),
  ('inmuebles', 'departamentos', 'Departamentos', 2),
  ('inmuebles', 'duplex', 'Dúplex', 3),
  ('inmuebles', 'terrenos-y-lotes', 'Terrenos y lotes', 4),
  ('inmuebles', 'quintas-y-casas-de-fin-de-semana', 'Quintas y casas de fin de semana', 5),
  ('inmuebles', 'campos-y-estancias', 'Campos y estancias', 6),
  ('inmuebles', 'locales-comerciales', 'Locales comerciales', 7),
  ('inmuebles', 'oficinas', 'Oficinas', 8),
  ('inmuebles', 'depositos-y-galpones', 'Depósitos y galpones', 9),
  ('inmuebles', 'alquiler-temporario', 'Alquiler temporario', 10)
on conflict (category, slug) do nothing;
