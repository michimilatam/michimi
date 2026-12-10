# Michimi Mayoristas (B2B): trazabilidad

Cada requerimiento P0 de la especificación aparece acá con dónde está implementado y qué test lo cubre. Las rutas de la tabla se escriben así:

- **M1** `supabase/migrations/20261210000000_b2b_base.sql`
- **M2** `supabase/migrations/20261210010000_b2b_catalogo.sql`
- **M3** `supabase/migrations/20261210020000_b2b_pedidos.sql`
- **T** `supabase/tests/b2b_test.sql`, que corre con `tools/db-test.sh`
- **C** `packages/core/src/b2b.ts`, con sus tests en `b2b.test.ts`
- **W** `apps/web/app/mayoristas/…` y `apps/web/app/admin/Mayoristas.tsx`

## Casos críticos (§23.1)

| Caso | Estado | Dónde se prueba |
|---|---|---|
| QA-001 RUC válido continúa | ✓ | T: alta con RUC y dígito correcto, queda pendiente |
| QA-002 RUC inválido | ✓ | T y C: dígito o formato inválido se rechaza |
| QA-003 sin GPS validado no compra | ✓ | T: catálogo vacío y `SUCURSAL_NO_LISTA` |
| QA-004 fuera de cobertura no compra | ✓ | T: catálogo, `b2b_coverage`, `SIN_COBERTURA` y `CARRITO_CON_PROBLEMAS` |
| QA-005 precio privado correcto | ✓ | T y C |
| QA-006 no ve el precio de otro comercio | ✓ | T: sin lectura de ofertas ni reglas, `NO_PERMITIDO` y `permission denied` |
| QA-007 exclusividad | ✓ | T: mismo territorio, territorio anidado, excepción sin aprobar y aprobada |
| QA-008 tres distribuidores, tres subpedidos | ✓ | T y C |
| QA-009 un rechazo no cancela los demás | ✓ | T y C |
| QA-010 el pedido conserva el precio | ✓ | T: se cambia el precio, la regla y el acuerdo; el snapshot no cambia y es inmutable |
| QA-011 aislamiento entre distribuidores | ✓ | T: subpedidos, ítems, órdenes, ofertas, precios, clientes, sucursales, pagos y comisiones |
| QA-012 sucursal ajena | ✓ | T: miembro limitado a una sucursal |
| QA-013 pago declarado sin verificar | ✓ | T |
| QA-014 entrega parcial | ✓ | T y C |
| QA-015 idempotencia del checkout | ✓ | T |
| QA-016 vencimiento del acuerdo | ✓ | T |

También se prueba que toda tabla `b2b_` tiene RLS, que ninguna función `b2b_` es ejecutable por PUBLIC, que un anónimo no lee datos comerciales y que la tabla de transiciones de C coincide con la de M3.

## Requerimientos P0

| ID | Implementación |
|---|---|
| AUTH-001/002/003/011 | Cuenta Michimi existente (Supabase Auth, Google o email) |
| AUTH-004/005 | M1 `b2b_add_member` y `b2b_remove_member`, roles y permisos (`b2b_roles`, `b2b_role_permissions`). W: equipo |
| AUTH-007 MFA admins | **Pendiente**: Supabase MFA (TOTP) para `is_admin` |
| AUTH-012 | M1 `b2b_has_perm`, M2 `b2b_can_branch` (sucursal) y RLS en todas las tablas |
| RET-001/002/003 | M1 `b2b_register_org`, `b2b_ruc_dv`. W `/mayoristas/registro` |
| RET-004/005/006 | M2 `b2b_branches`, `b2b_verify_branch_location`. W `/mayoristas/comercio` y admin |
| RET-007 | M1 `b2b_add_member` con sucursal opcional |
| RET-010 | W `/mayoristas/pedidos` |
| RET-015 | M1 `b2b_set_org_status` (suspendida) |
| BRD-001/002/004/005/006 | M2 `b2b_brands`, `b2b_products`, `b2b_variants`. W admin y `/mayoristas/marca` |
| BRD-009/010/011/015 | M2 `b2b_agreements`, `b2b_save_agreement` y auditoría |
| DST-001/002/003/004 | M1 y admin |
| DST-007/008 | M2 acuerdos. W pestaña "Marcas y zonas" |
| DST-009/010 | M2 `b2b_offers`. W ofertas e importación desde planilla |
| DST-012 | M2 `b2b_price_rules` y `b2b_resolve_price`. W precios |
| DST-013/014 | `stock_qty`, `available`, `min_qty`, `multiple` |
| DST-016/017/018/019/020/022 | M3 transiciones, envío, pagos y comisiones. W portal del distribuidor |
| CAT-001/002/003/004/005/007/008/009/010/013/015 | M2 `b2b_catalog`. W `/mayoristas/catalogo` |
| GEO-001 | M1 Paraguay, Asunción y 17 departamentos. **Pendiente**: distritos |
| GEO-002/004/007/008 | M2 `b2b_resolve_territory`, `b2b_authorized`, `b2b_coverage` |
| GEO-003 polígonos | Columna `boundary` con índice GiST. **Pendiente**: cargar datos oficiales |
| GEO-005/006 | M2 restricción de exclusión y `b2b_agreement_guard` |
| ORD-001…015, 018, 019 | M3 `b2b_carts`, `b2b_cart_quote`, `b2b_checkout`, `b2b_suborder_transition`, `b2b_order_rollup`, snapshots y avisos |
| FIN-001/002/004/006/007/008/009/011 | M3 `b2b_payment_methods`, `b2b_declare_payment`, `b2b_review_payment`, `b2b_invoice_refs`, `b2b_commission_*` y reversos |
| LOG-002/003/004/005/007 | M3 envío, fecha estimada y transiciones |
| ADM-002/003/004/005/006/007/008/009/011/012 | W `/admin?t=mayoristas`. M1 `b2b_audit` y triggers de auditoría |

## Cómo correr los tests

```bash
pnpm test                 # dominio compartido (vitest)
tools/db-test.sh          # migraciones + tests SQL en Postgres 16 + PostGIS local y descartable
```

`tools/db-test.sh` necesita `postgresql-16` y `postgresql-16-postgis-3`. Usa un shim mínimo de Supabase (`supabase/tests/supabase_shim.sql`) que nunca se aplica en producción.
