-- El script local (clave secreta) puede corregir la categoría de las publicaciones de vitrina.
grant select, update on listings to service_role;
grant select, update on store_products to service_role;
-- Aplicado por Luis Fernando (1-dic): lectura de todas las tablas para el script local.
grant select on all tables in schema public to service_role;
