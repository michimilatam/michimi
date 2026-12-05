-- Títulos de vitrina que empiezan con un código de barras (EAN): se lo sacamos.
update listings set title = regexp_replace(title, '^\d{8,14}\s+', '')
where web_source is not null and title ~ '^\d{8,14}\s+' and char_length(regexp_replace(title, '^\d{8,14}\s+', '')) >= 6;
update store_products set title = regexp_replace(title, '^\d{8,14}\s+', '')
where title ~ '^\d{8,14}\s+' and char_length(regexp_replace(title, '^\d{8,14}\s+', '')) >= 6;
