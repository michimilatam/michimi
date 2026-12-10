# Michimi Mayoristas (B2B) — decisiones

Registro de decisiones del marketplace B2B multimarcas que vive dentro de Michimi, al lado de Productos y Servicios. Cada entrada dice qué se decidió, quién, y qué consecuencia tiene en el código.

## Decisiones fundacionales (aprobadas por el responsable de producto)

| Dimensión | Decisión | Consecuencia en el código |
|---|---|---|
| Vendedor legal | El distribuidor | Cada `b2b_suborders` tiene un único `distributor_id`, que nunca cambia, y guarda la razón social y el RUC del vendedor en `seller_snapshot`. |
| Precios | Privados | El precio base y las reglas no se leen desde el comercio. El comercio solo recibe su precio resuelto por `b2b_catalog` y `b2b_cart_quote`. |
| Entregas | Independientes | Cada subpedido tiene su envío, fecha estimada, transporte y estado. |
| Cobros | Directos | `b2b_payments.distributor_id` es el beneficiario. Michimi no mueve el dinero de la mercadería. |
| Territorios | Exclusivos | Hay una restricción de exclusión para un mismo territorio y un trigger con candado para territorios anidados (país ⊃ departamento ⊃ distrito). |
| Alcance | Paraguay completo | Se cargan Paraguay, Asunción y los 17 departamentos. La cobertura real se activa con acuerdos. |

## Decisiones de esta implementación

| # | Fecha | Quién | Decisión | Por qué / consecuencia |
|---|---|---|---|---|
| D-01 | 2026-12-10 | Luis Fernando | La sección se llama **Mayoristas**, con rutas `/mayoristas`. | Es la palabra que usan y buscan los comercios. La pestaña aparece junto a Productos y Servicios. |
| D-02 | 2026-12-10 | Claude (propuesta) | Se usa el stack de Michimi (Supabase/Postgres con RLS y RPC, Next.js en Cloudflare Workers) y no NestJS, Redis ni BullMQ. | Sigue siendo un monolito modular y no suma costos. Las reglas críticas viven en la base, que es la seam autoritativa, igual que en el C2C. La spec permite adaptar la estructura con justificación. |
| D-03 | 2026-12-10 | Claude (propuesta) | Las tablas van en el esquema `public` con prefijo `b2b_`. | No hay que exponer esquemas nuevos en el dashboard de Supabase y el C2C no se toca. |
| D-04 | 2026-12-10 | Claude (propuesta) | Una cuenta Michimi puede ser miembro de varias organizaciones B2B. El login es el mismo (Google o email). | Una persona puede vender usado en el C2C y comprar para su despensa con la misma cuenta. |
| D-05 | 2026-12-10 | Claude (propuesta) | El operador es un admin de Michimi (`profiles.is_admin`) o un miembro de una organización `operador` aprobada. | Se reutiliza el panel `/admin` (pestaña Mayoristas). |
| D-06 | 2026-12-10 | Claude (propuesta) | La ubicación de la sucursal la toma el comercio con el GPS y la valida el operador. Moverla anula la validación. | Cumple RET-006. El operador puede ser un cuello de botella al escalar (ver P-10). |
| D-07 | 2026-12-10 | Claude (propuesta) | El territorio de la sucursal es el polígono más chico que la contiene. Si no hay polígonos cargados, se usa el departamento declarado y validado. | Todavía no hay polígonos oficiales de distritos cargados. No se inventaron. |
| D-08 | 2026-12-10 | Claude (propuesta) | Si en el mismo nivel de precedencia hay varias reglas, gana la más específica (oferta, después categoría, después todo el catálogo) y, si empatan, la más barata. | La spec define la precedencia entre niveles, no dentro de un mismo nivel. |
| D-09 | 2026-12-10 | Claude (propuesta) | Se agregó el nivel "promoción general" (`todos`) entre segmento y precio base. | Cubre promociones temporales y descuentos por volumen para todos sin crear un segmento. |
| D-10 | 2026-12-10 | Claude (propuesta) | Una oferta con `price_visibility = solo_clientes` no muestra precio a quien todavía no es cliente del distribuidor. | Cumple "sin precio autorizado no se compra". |
| D-11 | 2026-12-10 | Claude (propuesta) | El checkout exige el hash de la cotización que vio el comprador. Si cambió algo, responde `PRECIO_CAMBIO` y no crea el pedido. | Cumple la regla innegociable 10: el comprador acepta cualquier cambio antes de confirmar. |
| D-12 | 2026-12-10 | Claude (propuesta) | El stock declarado se descuenta al confirmar y se devuelve si el subpedido se rechaza o se cancela. Una oferta sin stock informado (`null`) no se descuenta. | Evita vender lo que el distribuidor declaró que no tiene. |
| D-13 | 2026-12-10 | Claude (propuesta) | La importación de ofertas se hace pegando columnas de Excel o CSV (código; precio; mínimo; múltiplo; stock; tu código) y usa el SKU maestro como clave estable. | Es idempotente: reimportar actualiza y no duplica (DST-010, §7.4). |
| D-14 | 2026-12-10 | Claude (propuesta) | La consulta de RUC solo valida el dígito verificador (módulo 11). La verificación contra la DNIT la hace el operador a mano al aprobar. | El servicio REST de la DNIT pide suscripción y API Key, que hoy no tenemos. El adaptador queda pendiente (P-14). |
| D-15 | 2026-12-10 | Claude (propuesta) | Avisos dentro de la plataforma (`b2b_notifications`) más push web con el `send_push` existente. | Cumple ORD-014 sin depender de WhatsApp. |
| D-16 | 2026-12-10 | Responsable de producto | Un comercio (minorista) sin RUC se registra con su cédula (5 a 9 dígitos, sin dígito verificador). Distribuidoras y marcas siguen con RUC obligatorio. La cédula es única entre comercios y solo la cambia el operador. | Muchos comercios chicos no tienen RUC; migración `20261210030000_b2b_cedula.sql`. |
| D-17 | 2026-12-10 | Claude (propuesta) | El vendedor del distribuidor (`sales_rep` y superiores, permiso `proposals.create`) arma una propuesta de pedido para la sucursal de un cliente existente. El comercio la pasa a su carrito o la descarta; la compra se confirma con el flujo normal (precios y cobertura recalculados). | Respeta que nada se compre sin que el comercio confirme. Migración `20261210070000_b2b_propuestas.sql`. |

## Decisiones pendientes (§30 de la especificación)

Cada una está implementada con un valor por defecto conservador, fácil de cambiar. Hace falta que el responsable de producto las confirme antes de operar con distribuidores reales.

| # | Pregunta | Valor por defecto implementado | Recomendación |
|---|---|---|---|
| P-01 | ¿Tiempo máximo de respuesta del distribuidor? | 24 h configurables por distribuidor (`response_hours`). Al vencer, un barrido cada 30 min avisa una vez al distribuidor, al comercio (puede cancelar) y a los administradores, que ven la lista en el admin. Migración `20261210050000_b2b_vencidos.sql`. | Mantener el aviso. Que el operador escale a las 24 h y que el comercio pueda cancelar sin motivo a las 48 h. |
| P-02 | ¿Cuándo es vinculante el pedido? | Cuando el distribuidor lo acepta. Antes, el comercio puede cancelar con motivo. | Mantener. |
| P-03 | ¿Cancelación antes y después de aceptar? | Antes: comercio, operador o rechazo del distribuidor. Después: solo el distribuidor o el operador, con motivo. | Mantener y publicarlo en los términos. |
| P-04 | ¿Devoluciones, faltantes y dañados? | El comercio pide la devolución hasta 48 h después de la entrega (`b2b_return_hours`), eligiendo productos y cantidades, con motivo. El distribuidor la acepta (`RETURNED`) o la rechaza con motivo. La comisión se revierte en proporción a lo devuelto. Migración `20261210090000_b2b_devoluciones.sql`. | Plazo de 48 h propuesto por Claude; confirmar. |
| P-05 | ¿Aceptación parcial por línea? | **Desactivada.** El distribuidor acepta todo o rechaza. Los faltantes se resuelven con la entrega parcial. | Activarla solo si el comercio confirma el cambio, por la regla 10. |
| P-06 | ¿Base de la comisión? | Lo entregado (cantidad entregada × precio), con IVA incluido y sin envío. Se calcula al entregar. | Confirmado por el responsable de producto (10-dic-2026). |
| P-07 | ¿Quién factura la comisión y cuándo se liquida? | Liquidación mensual automática (día 1, pg_cron) por distribuidor; el operador carga el número de factura de Michimi y el cobro. Migración `20261210080000_b2b_liquidaciones.sql`. | Elegido por el responsable de producto (10-dic-2026). |
| P-08 | ¿Crédito comercial? | Es un medio de pago más, que configura el distribuidor. El riesgo es del distribuidor. | Mantener. |
| P-09 | ¿Qué campos importan los distribuidores? | Ofertas: precio de lista, mínimo, múltiplo, stock y código propio. Precios especiales: para (RUC/cédula, grupo, segmento o todos), producto o categoría, precio fijo o descuento, desde, hasta y nota; reimportar actualiza. | Mantener. |
| P-10 | ¿Exactitud geográfica para activar una sucursal? | Automática si el GPS cae dentro del departamento declarado (límites ADM1 de geoBoundaries, fuente DGEEC 2012, CC BY 4.0, simplificados a ~110 m). Si no coincide o cae fuera, la valida el operador con el motivo a la vista. Migraciones `20261210100000_b2b_limites_departamentos.sql` y `20261210110000_b2b_ubicacion_auto.sql`. | Elegido por el responsable de producto (10-dic-2026). |
| P-11 | ¿Territorios superpuestos o de frontera? | Se resuelven con excepciones que aprueba el operador. | Mantener. |
| P-12 | ¿Qué pasa si vence un acuerdo con un pedido pendiente de aceptación? | El pedido conserva su distribuidor y el distribuidor puede aceptarlo igual (QA-016). | Mantener. |
| P-13 | ¿Canales de notificación del MVP? | Dentro de la plataforma, push web y email (Resend): pedido nuevo y cancelaciones al distribuidor; aceptado, rechazado, despachado, entrega fallida y devuelto al comercio; aprobación, rechazo o suspensión a los dueños. Migración `20261210040000_b2b_emails.sql`. | Mantener. Sumar WhatsApp cuando haya presupuesto. |
| P-14 | ¿Integraciones prioritarias? | Ninguna. RUC y SIFEN quedan como referencia manual. | Primero el RUC de la DNIT, después SIFEN, cuando haya API Key. |
| P-15 | ¿Retención de datos? | Sin borrado automático. Los registros financieros no se borran. | Definirla con asesoría legal (Ley 7593/2025). |
| P-16 | ¿Qué reportes ve cada marca? | Sus acuerdos, su catálogo y la cobertura por departamento: distribuidores autorizados, comercios activos, comercios que le compraron en 90 días y pedidos de cobertura abiertos. Sin ventas por distribuidor. Migración `20261210060000_b2b_cobertura_marca.sql`. | Mantener. |
| P-17 | ¿Marcas no exclusivas? | No. Solo hay excepciones aprobadas. | Mantener. |
| P-18 | ¿Problemas de pago o entrega en un pedido con varios distribuidores? | Cada subpedido sigue su curso. La orden pasa a "requiere atención". | Mantener. |

## Fuera de esta primera entrega

- Aplicación móvil para vendedores de distribuidores (§4.2). Hoy la web es mobile-first y alcanza para el piloto.
- Polígonos de distritos (hoy solo departamentos). Mapa de cobertura del backoffice.
- Adaptadores de la DNIT (RUC) y SIFEN, conectores con ERP y pasarela de pagos.
- Revisión legal y tributaria paraguaya de contratos, términos y política de privacidad (§20).
