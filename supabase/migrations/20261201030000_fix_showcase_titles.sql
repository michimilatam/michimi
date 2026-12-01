-- Arreglo: rpad() recorta los textos más largos que el largo pedido, así que los títulos de vitrina
-- quedaron en 6 letras y algunas descripciones en 20. Se recuperan del catálogo original.
update listings l
set title = left(rpad(trim(p.title), greatest(char_length(trim(p.title)), 6), '.'), 90),
    description = left(case when char_length(trim(coalesce(p.description, ''))) >= 20 then trim(p.description)
                            else rpad(trim(p.title || '. ' || coalesce(p.description, '')),
                                      greatest(char_length(trim(p.title || '. ' || coalesce(p.description, ''))), 20), '.') end, 4000)
from store_products p
where p.listing_id = l.id and l.web_source is not null;
