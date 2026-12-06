-- Correcciones por palabras clave obvias en productos de vitrina que la IA chica clasificó mal.
create temp table _reglas (patron text, cat text, sub text, orden int);
insert into _reglas values
 ('\m(tostadora|licuadora|batidora|cafetera|freidora|sandwichera|waflera|exprimidor|pava el[eé]ctrica|hervidor|procesadora|mixer|yogurtera|panificadora)', 'electrodomesticos', 'pequenos-electrodomesticos-de-cocina', 1),
 ('\m(microondas)', 'electrodomesticos', 'microondas', 1),
 ('\m(aspiradora|lustradora|vaporeta)', 'electrodomesticos', 'aspiradoras-y-limpieza', 1),
 ('\m(heladera|freezer|congelador)', 'electrodomesticos', 'heladeras-y-freezers', 1),
 ('\m(lavarropas|secarropas)', 'electrodomesticos', 'lavarropas-y-secarropas', 1),
 ('\m(ventilador|aire acondicionado|split)\M', 'electrodomesticos', 'aires-acondicionados-y-ventiladores', 1),
 ('\m(zapatilla|zapato|sandalia|bota|botin|mocas[ií]n|ojota|chinela)s?\M.*\m(hombre|caballero|masculin)', 'moda', 'calzado-de-hombre', 2),
 ('\m(zapatilla|zapato|sandalia|bota|botin|mocas[ií]n|ojota|chinela)s?\M', 'moda', 'calzado-de-mujer', 3),
 ('\m(remera|camisa|camiseta|pantal[oó]n|bermuda|short|jean|campera|buzo|chomba)s?\M.*\m(hombre|caballero|masculin)', 'moda', 'ropa-de-hombre', 2),
 ('\m(vestido|blusa|pollera|falda|calza|enterito|remera|camisa|pantal[oó]n|jean|short|campera|buzo)s?\M', 'moda', 'ropa-de-mujer', 3);

with elegida as (
  select distinct on (l.id) l.id, r.cat, r.sub
  from listings l join _reglas r on lower(l.title) ~ r.patron
  where l.web_source is not null and l.category in ('muebles', 'herramientas', 'otros')   -- donde cayeron los errores
  order by l.id, r.orden
)
update listings l set category = e.cat, subcategory = e.sub from elegida e where l.id = e.id;

update store_products p set category = l.category, subcategory = l.subcategory
from listings l where p.listing_id = l.id and (p.category, p.subcategory) is distinct from (l.category, l.subcategory);
