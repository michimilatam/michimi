/**
 * Michimi Mayoristas (B2B): reglas del dominio legibles y testeadas.
 *
 * La base (supabase/migrations/20261210*_b2b_*.sql) es la seam autoritativa: aplica
 * estas mismas reglas con RLS, triggers y RPCs. Acá viven para que la web y la app
 * muestren lo mismo que la base va a aceptar, y para testearlas sin base.
 *
 *   carrito único ─▶ cotización (agrupada por distribuidor) ─▶ checkout
 *        └─▶ 1 orden + 1 subpedido por distribuidor (cada uno con su vendedor legal,
 *            precio congelado, entrega, pago y factura propios)
 */

export type OrgKind = "operador" | "fabricante" | "distribuidor" | "minorista";
export type OrgStatus = "pendiente" | "aprobada" | "suspendida" | "rechazada";

export const ORG_KIND_LABEL: Record<OrgKind, string> = {
  operador: "Operador",
  fabricante: "Marca, importadora o representante",
  distribuidor: "Distribuidor",
  minorista: "Comercio",
};

/** Cómo se nombra "lo mío" en los menús según el tipo: el distribuidor ve "Mi distribuidora", no "Mi negocio". */
export const ORG_MINE_LABEL: Record<OrgKind, string> = {
  operador: "Mi operador",
  fabricante: "Mi marca / importadora",
  distribuidor: "Mi distribuidora",
  minorista: "Mi negocio",
};

/** Cómo se llama el campo "nombre comercial" según el tipo de organización. */
export const ORG_NAME_LABEL: Record<OrgKind, string> = {
  operador: "Nombre",
  fabricante: "Nombre de la marca o importadora",
  distribuidor: "Nombre de la distribuidora",
  minorista: "Nombre del negocio",
};

/** Solo comercios (minoristas): entran directo a ver productos y usan el menú de compra. */
export function isOnlyRetailer(kinds: readonly OrgKind[]): boolean {
  return kinds.length > 0 && kinds.every((k) => k === "minorista");
}

/** Etiqueta del menú para las organizaciones del usuario; si tiene de varios tipos, "Mis organizaciones". */
export function orgsMenuLabel(kinds: readonly OrgKind[]): string | null {
  const set = [...new Set(kinds)];
  if (set.length === 0) return null;
  return set.length === 1 ? ORG_MINE_LABEL[set[0]!] : "Mis organizaciones";
}

export const ORG_STATUS_LABEL: Record<OrgStatus, string> = {
  pendiente: "En revisión",
  aprobada: "Aprobada",
  suspendida: "Suspendida",
  rechazada: "Rechazada",
};

export const RETAIL_TYPES = ["Despensa", "Autoservicio", "Supermercado", "Minimercado", "Copetín", "Comedor", "Kiosco", "Almacén", "Bodega", "Otro"] as const;

// ---------- RUC (Paraguay) ---------------------------------------------
/** Dígito verificador módulo 11 (el mismo que b2b_ruc_dv en la base). */
export function rucCheckDigit(ruc: string): number | null {
  if (!/^\d+$/.test(ruc)) return null;
  let total = 0;
  let k = 2;
  for (let i = ruc.length - 1; i >= 0; i--) {
    total += Number(ruc[i]) * k;
    k = k === 11 ? 2 : k + 1;
  }
  const r = total % 11;
  return r > 1 ? 11 - r : 0;
}

/** "80012345-6" o "80012345 6" → { ruc, dv } si el dígito corresponde. */
export function parseRuc(input: string): { ruc: string; dv: number } | null {
  const m = input.replace(/\./g, "").trim().match(/^(\d{3,9})[-\s]?(\d)$/);
  if (!m) return null;
  const ruc = m[1]!;
  const dv = Number(m[2]);
  return rucCheckDigit(ruc) === dv ? { ruc, dv } : null;
}

/** Cédula de identidad paraguaya: solo números (se aceptan puntos), 5 a 9 dígitos, sin dígito verificador. */
export function parseCi(input: string): string | null {
  const ci = input.replace(/[.\s]/g, "").trim();
  return /^\d{5,9}$/.test(ci) ? ci : null;
}

/** Documento con el que se registró la organización: "RUC 80012345-6" o "CI 1234567". */
export function orgDocLabel(o: { ruc?: string | null; ruc_dv?: number | null; ci?: string | null }): string {
  if (o.ruc) return `RUC ${o.ruc}-${o.ruc_dv ?? "?"}`;
  if (o.ci) return `CI ${o.ci}`;
  return "Sin documento";
}

// ---------- Subpedidos ---------------------------------------------------
export type SuborderStatus =
  | "CREATED" | "SENT_TO_DISTRIBUTOR" | "ACCEPTED" | "PREPARING" | "READY_FOR_DISPATCH" | "DISPATCHED" | "IN_DELIVERY" | "DELIVERED"
  | "REJECTED" | "CANCELLED" | "PARTIALLY_ACCEPTED" | "PARTIALLY_DELIVERED" | "DELIVERY_FAILED" | "RETURN_REQUESTED" | "RETURNED";

export type OrderStatus =
  | "DRAFT" | "VALIDATING" | "AWAITING_CONFIRMATION" | "CONFIRMED" | "PROCESSING" | "PARTIALLY_COMPLETED" | "COMPLETED"
  | "CANCELLED" | "PARTIALLY_CANCELLED" | "REQUIRES_ATTENTION" | "FAILED";

export const SUBORDER_LABEL: Record<SuborderStatus, string> = {
  CREATED: "Creado",
  SENT_TO_DISTRIBUTOR: "Enviado al distribuidor",
  ACCEPTED: "Aceptado",
  PREPARING: "En preparación",
  READY_FOR_DISPATCH: "Listo para despacho",
  DISPATCHED: "Despachado",
  IN_DELIVERY: "En reparto",
  DELIVERED: "Entregado",
  REJECTED: "Rechazado",
  CANCELLED: "Cancelado",
  PARTIALLY_ACCEPTED: "Aceptado en parte",
  PARTIALLY_DELIVERED: "Entregado en parte",
  DELIVERY_FAILED: "Entrega fallida",
  RETURN_REQUESTED: "Devolución pedida",
  RETURNED: "Devuelto",
};

export const ORDER_LABEL: Record<OrderStatus, string> = {
  DRAFT: "Borrador",
  VALIDATING: "Validando",
  AWAITING_CONFIRMATION: "Esperando confirmación",
  CONFIRMED: "Confirmado",
  PROCESSING: "En curso",
  PARTIALLY_COMPLETED: "Resuelto en parte",
  COMPLETED: "Completado",
  CANCELLED: "Cancelado",
  PARTIALLY_CANCELLED: "Cerrado con cancelaciones",
  REQUIRES_ATTENTION: "Requiere atención",
  FAILED: "Falló",
};

export type Side = "distribuidor" | "minorista" | "operador" | "sistema";
export interface Transition { from: SuborderStatus; to: SuborderStatus; side: Side; needsReason: boolean }

/** Copia exacta de b2b_suborder_transitions. Un test compara ambas. */
export const SUBORDER_TRANSITIONS: readonly Transition[] = [
  ["CREATED", "SENT_TO_DISTRIBUTOR", "sistema", false],
  ["SENT_TO_DISTRIBUTOR", "ACCEPTED", "distribuidor", false],
  ["SENT_TO_DISTRIBUTOR", "REJECTED", "distribuidor", true],
  ["SENT_TO_DISTRIBUTOR", "CANCELLED", "minorista", true],
  ["SENT_TO_DISTRIBUTOR", "CANCELLED", "operador", true],
  ["ACCEPTED", "PREPARING", "distribuidor", false],
  ["ACCEPTED", "CANCELLED", "distribuidor", true],
  ["ACCEPTED", "CANCELLED", "operador", true],
  ["PREPARING", "READY_FOR_DISPATCH", "distribuidor", false],
  ["PREPARING", "CANCELLED", "distribuidor", true],
  ["READY_FOR_DISPATCH", "DISPATCHED", "distribuidor", false],
  ["DISPATCHED", "IN_DELIVERY", "distribuidor", false],
  ["DISPATCHED", "DELIVERED", "distribuidor", false],
  ["DISPATCHED", "DELIVERED", "minorista", false],
  ["IN_DELIVERY", "DELIVERED", "distribuidor", false],
  ["IN_DELIVERY", "DELIVERED", "minorista", false],
  ["DISPATCHED", "PARTIALLY_DELIVERED", "distribuidor", true],
  ["IN_DELIVERY", "PARTIALLY_DELIVERED", "distribuidor", true],
  ["DISPATCHED", "DELIVERY_FAILED", "distribuidor", true],
  ["IN_DELIVERY", "DELIVERY_FAILED", "distribuidor", true],
  ["DELIVERY_FAILED", "DISPATCHED", "distribuidor", false],
  ["DELIVERY_FAILED", "CANCELLED", "distribuidor", true],
  ["DELIVERY_FAILED", "CANCELLED", "operador", true],
  ["DELIVERED", "RETURN_REQUESTED", "minorista", true],
  ["PARTIALLY_DELIVERED", "RETURN_REQUESTED", "minorista", true],
  ["RETURN_REQUESTED", "RETURNED", "distribuidor", false],
  ["RETURN_REQUESTED", "DELIVERED", "distribuidor", true],
].map(([from, to, side, needsReason]) => ({ from, to, side, needsReason }) as Transition);

/** Pasos que un lado puede dar desde un estado (para armar los botones). */
export function nextSteps(from: SuborderStatus, side: Side): Transition[] {
  return SUBORDER_TRANSITIONS.filter((t) => t.from === from && t.side === side);
}

/** Plazo para pedir una devolución desde la entrega (igual que b2b_return_hours en la base). */
export const RETURN_HOURS = 48;
export function returnDeadline(deliveredAt: string | Date): Date {
  return new Date(new Date(deliveredAt).getTime() + RETURN_HOURS * 36e5);
}

const DEAD: SuborderStatus[] = ["REJECTED", "CANCELLED"];
const RESOLVED: SuborderStatus[] = ["REJECTED", "CANCELLED", "DELIVERED", "PARTIALLY_DELIVERED", "RETURNED"];
const ATTENTION: SuborderStatus[] = ["DELIVERY_FAILED", "RETURN_REQUESTED"];

/** Estado de la orden a partir de sus subpedidos (igual que b2b_order_rollup). */
export function orderStatusFrom(subs: SuborderStatus[]): OrderStatus {
  const n = subs.length;
  const dead = subs.filter((s) => DEAD.includes(s)).length;
  const done = subs.filter((s) => RESOLVED.includes(s)).length;
  if (n > 0 && dead === n) return "CANCELLED";
  if (n > 0 && done === n) return dead > 0 ? "PARTIALLY_CANCELLED" : "COMPLETED";
  if (subs.some((s) => ATTENTION.includes(s))) return "REQUIRES_ATTENTION";
  if (done > 0) return "PARTIALLY_COMPLETED";
  if (subs.some((s) => s !== "CREATED" && s !== "SENT_TO_DISTRIBUTOR")) return "PROCESSING";
  return "CONFIRMED";
}

// ---------- Motor de precios privados (§8) ------------------------------
export type PriceScope = "sucursal" | "cliente" | "grupo" | "segmento" | "todos";
export type PriceKind = "precio_fijo" | "descuento_pct" | "descuento_monto";

export interface PriceRule {
  id: string;
  scope: PriceScope;
  kind: PriceKind;
  /** ₲ para precio fijo y descuento en monto; puntos básicos para % (1000 = 10 %). */
  value: number;
  minQty: number;
  offerId?: string | null;
  category?: string | null;
  branchId?: string | null;
  retailerId?: string | null;
  groupId?: string | null;
  segment?: string | null;
  startsAt?: Date;
  endsAt?: Date | null;
  active?: boolean;
}

export interface PriceContext {
  offerId: string;
  category: string;
  basePrice: number;
  priceVisibility: "todos" | "solo_clientes";
  branchId: string;
  retailerId: string;
  customer?: { segment?: string | null; groupId?: string | null; blocked?: boolean } | null;
  qty: number;
  now?: Date;
}

export interface ResolvedPrice { unitPrice: number; ruleId: string | null; scope: PriceScope | "base" }

export const PRICE_PRECEDENCE: Record<PriceScope, number> = { sucursal: 1, cliente: 2, grupo: 3, segmento: 4, todos: 5 };

export const PRICE_SCOPE_LABEL: Record<PriceScope | "base", string> = {
  sucursal: "Precio de tu sucursal",
  cliente: "Precio especial para tu comercio",
  grupo: "Precio de tu grupo",
  segmento: "Precio de tu segmento",
  todos: "Promoción",
  base: "Precio de lista",
};

/** Precio que la regla deja para el precio base dado (redondeo al guaraní más cercano). */
export function applyRule(base: number, rule: Pick<PriceRule, "kind" | "value">): number {
  if (rule.kind === "precio_fijo") return rule.value;
  if (rule.kind === "descuento_pct") return base - Math.floor((base * rule.value + 5000) / 10000);
  return base - rule.value;
}

/**
 * Precedencia: sucursal > cliente > grupo > segmento > promoción general > precio base.
 * Empate: gana la más específica (oferta > categoría > todas) y después la más barata.
 * null = el comercio no tiene precio autorizado y no puede comprar.
 */
export function resolvePrice(ctx: PriceContext, rules: PriceRule[]): ResolvedPrice | null {
  if (ctx.customer?.blocked) return null;
  const now = ctx.now ?? new Date();
  const candidates = rules
    .filter((r) => r.active !== false)
    .filter((r) => (!r.startsAt || now >= r.startsAt) && (!r.endsAt || now < r.endsAt))
    .filter((r) => ctx.qty >= r.minQty)
    .filter((r) => (r.offerId ? r.offerId === ctx.offerId : !r.category || r.category === ctx.category))
    .filter((r) => {
      switch (r.scope) {
        case "sucursal": return r.branchId === ctx.branchId;
        case "cliente": return r.retailerId === ctx.retailerId;
        case "grupo": return !!ctx.customer?.groupId && r.groupId === ctx.customer.groupId;
        case "segmento": return !!ctx.customer?.segment && r.segment === ctx.customer.segment;
        default: return true;
      }
    })
    .map((r) => ({ r, price: applyRule(ctx.basePrice, r), spec: r.offerId ? 1 : r.category ? 2 : 3 }))
    .filter((c) => c.price > 0)
    .sort((a, b) => PRICE_PRECEDENCE[a.r.scope] - PRICE_PRECEDENCE[b.r.scope] || a.spec - b.spec || a.price - b.price);
  const best = candidates[0];
  if (best) return { unitPrice: best.price, ruleId: best.r.id, scope: best.r.scope };
  if (ctx.priceVisibility === "solo_clientes" && !ctx.customer) return null;
  return { unitPrice: ctx.basePrice, ruleId: null, scope: "base" };
}

// ---------- Carrito y división por distribuidor -------------------------
export type LineProblem = "SIN_COBERTURA" | "NO_DISPONIBLE" | "SIN_STOCK" | "SIN_PRECIO" | "MINIMO" | "MULTIPLO";

export const LINE_PROBLEM_LABEL: Record<LineProblem, string> = {
  SIN_COBERTURA: "No hay cobertura para tu sucursal",
  NO_DISPONIBLE: "Ya no está disponible",
  SIN_STOCK: "Sin stock suficiente",
  SIN_PRECIO: "No tenés precio habilitado: pedilo al distribuidor",
  MINIMO: "No llega al mínimo",
  MULTIPLO: "La cantidad no respeta el múltiplo",
};

/** Problemas de cantidad: mínimo y múltiplo (ORD-003). */
export function qtyProblems(qty: number, minQty: number, multiple: number): LineProblem[] {
  const p: LineProblem[] = [];
  if (qty < minQty) p.push("MINIMO");
  if (qty % multiple !== 0) p.push("MULTIPLO");
  return p;
}

/** La cantidad válida más cercana hacia arriba. */
export function roundQty(qty: number, minQty: number, multiple: number): number {
  const q = Math.max(qty, minQty, 1);
  return Math.ceil(q / multiple) * multiple;
}

export interface CartLine { offerId: string; distributorId: string; qty: number; unitPrice: number }
export interface DistributorTerms { minOrderAmount: number; deliveryFee: number; freeDeliveryFrom?: number | null }
export interface SuborderDraft { distributorId: string; lines: CartLine[]; subtotal: number; deliveryFee: number; total: number; minOk: boolean }

/** Agrupa el carrito en un subpedido por distribuidor con su envío y pedido mínimo (ORD-006). */
export function splitByDistributor(lines: CartLine[], terms: Record<string, DistributorTerms | undefined>): SuborderDraft[] {
  const groups = new Map<string, CartLine[]>();
  for (const l of lines) groups.set(l.distributorId, [...(groups.get(l.distributorId) ?? []), l]);
  return [...groups.entries()].map(([distributorId, ls]) => {
    const t = terms[distributorId] ?? { minOrderAmount: 0, deliveryFee: 0 };
    const subtotal = ls.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    const deliveryFee = t.freeDeliveryFrom != null && subtotal >= t.freeDeliveryFrom ? 0 : t.deliveryFee;
    return { distributorId, lines: ls, subtotal, deliveryFee, total: subtotal + deliveryFee, minOk: subtotal >= t.minOrderAmount };
  });
}

// ---------- Comisiones (§10.5) -------------------------------------------
/** Comisión del marketplace: porcentaje (puntos básicos) + fijo, redondeada al guaraní. */
export function commission(base: number, pctBp: number, fixed = 0): number {
  return Math.floor((base * pctBp + 5000) / 10000) + fixed;
}

// ---------- Pagos ---------------------------------------------------------
export type PaymentKind = "transferencia" | "qr" | "efectivo_contra_entrega" | "pos" | "enlace_pago" | "credito";
export type PaymentStatus = "DECLARED" | "PROOF_RECEIVED" | "VERIFIED" | "REJECTED" | "REFUNDED";

export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  transferencia: "Transferencia",
  qr: "QR",
  efectivo_contra_entrega: "Efectivo contra entrega",
  pos: "POS del distribuidor",
  enlace_pago: "Enlace de pago",
  credito: "Crédito del distribuidor",
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  DECLARED: "Declarado (sin verificar)",
  PROOF_RECEIVED: "Comprobante recibido (sin verificar)",
  VERIFIED: "Verificado por el distribuidor",
  REJECTED: "Rechazado",
  REFUNDED: "Reintegrado",
};

/** Errores de las RPC (prefijo antes de ":") → texto para el usuario. */
export const B2B_ERRORS: Record<string, string> = {
  NO_PERMITIDO: "No tenés permiso para hacer esto.",
  SIN_SESION: "Ingresá a tu cuenta para continuar.",
  RUC_DV: "El dígito verificador no corresponde a ese RUC.",
  RUC_FORMATO: "Escribí el RUC sin puntos y el dígito verificador aparte.",
  RUC_DUPLICADO: "Ese RUC ya está registrado.",
  CI_FORMATO: "Escribí la cédula solo con números (5 a 9 dígitos).",
  CI_DUPLICADA: "Esa cédula ya está registrada como comercio.",
  CI_BLOQUEADA: "La cédula solo la cambia Michimi. Escribinos si hay un error.",
  SUCURSAL_NO_LISTA: "La sucursal necesita la ubicación validada y el comercio aprobado para comprar.",
  CARRITO_VACIO: "El carrito está vacío.",
  CARRITO_CON_PROBLEMAS: "Hay productos con problemas en el carrito.",
  PRECIO_CAMBIO: "Cambiaron precios o condiciones. Revisá el resumen y confirmá de nuevo.",
  TRANSICION_INVALIDA: "Ese cambio de estado no está permitido.",
  MOTIVO_REQUERIDO: "Escribí el motivo.",
  EXCLUSIVIDAD: "Ya hay un distribuidor exclusivo para esa marca en ese territorio.",
  SIN_CUENTA: "Esa persona tiene que crear su cuenta en Michimi primero.",
  NO_ES_CLIENTE: "Esa sucursal no es de un cliente tuyo.",
  OFERTA_AJENA: "Hay productos que no son ofertas tuyas o cantidades inválidas.",
  PROPUESTA_VACIA: "Elegí al menos un producto.",
  PROPUESTA_CERRADA: "Esa propuesta ya se usó o se descartó.",
  PLAZO_DEVOLUCION: "Pasó el plazo de 48 horas desde la entrega para pedir la devolución.",
  DEVOLUCION_EXCEDE: "No podés devolver más de lo que recibiste.",
  DEVOLUCION_VACIA: "Elegí al menos un producto para devolver.",
  MARCA_NOMBRE: "Escribí el nombre de la marca.",
  DEPARTAMENTO_INVALIDO: "Elegí departamentos de la lista.",
  PRECIO_INVALIDO: "Escribí el precio en guaraníes.",
  CODIGO_BARRAS: "Revisá el código de barras: tiene entre 8 y 14 números y no puede ser de otro producto.",
  PRODUCTO_NOMBRE: "Escribí el nombre del producto.",
  PRESENTACION: "Escribí la presentación, por ejemplo “Botella 2 L” o “Caja x 12”.",
  YA_PUBLICADO: "Ese producto ya está en tu catálogo.",
  NO_ES_DISTRIBUIDOR: "Solo una distribuidora puede hacer esto.",
  ESTADO_INVALIDO: "Elegí si el producto queda publicado o pausado.",
  CATEGORIA_INVALIDA: "Elegí una categoría de la lista.",
  MARCA_NO_TUYA: "Primero agregá esa marca en “Marcas y zonas”.",
  DEMASIADAS_FOTOS: "Hasta 8 fotos por producto.",
  FOTO_INVALIDA: "Una de las fotos no se pudo usar. Subila de nuevo.",
};

/** Nombre en castellano de cada rol (mismo texto que la tabla b2b_roles). */
export const ROLE_LABEL: Record<string, string> = {
  super_admin: "Administrador general", operations_admin: "Operaciones", commercial_admin: "Comercial", support_agent: "Soporte",
  finance_analyst: "Finanzas", catalog_analyst: "Catálogo", read_only_auditor: "Auditor (solo lectura)",
  brand_owner: "Dueño de marca", brand_manager: "Gerente de marca", brand_analyst: "Analista", brand_catalog_editor: "Editor de catálogo",
  distributor_owner: "Dueño", distributor_admin: "Administrador", sales_manager: "Gerente de ventas", sales_rep: "Vendedor",
  order_operator: "Operador de pedidos", logistics_operator: "Logística", finance_operator: "Finanzas", catalog_manager: "Catálogo",
  territory_manager: "Territorios", read_only_user: "Solo lectura",
  retailer_owner: "Dueño", retailer_admin: "Administrador", branch_manager: "Encargado de local", buyer: "Comprador", branch_viewer: "Solo lectura del local",
};
export const roleLabel = (role: string) => ROLE_LABEL[role] ?? role;

export function b2bErrorMessage(raw: string | undefined | null): string {
  if (!raw) return "Algo salió mal. Probá de nuevo.";
  const code = Object.keys(B2B_ERRORS).find((k) => raw.includes(k));
  return code ? B2B_ERRORS[code]! : raw.split(":").slice(1).join(":").trim() || raw;
}

// ---------- Importación de precios especiales por planilla ----------------
/**
 * Columnas: para; producto; precio o descuento; desde (unidades); hasta (dd/mm/aaaa); nota.
 * - para: RUC (80012345-6) o cédula del cliente, "grupo <nombre>", "segmento <nombre>" o "todos".
 * - producto: SKU maestro o código de barras de una oferta tuya, "categoría <nombre>", o vacío (todo el catálogo).
 * - precio o descuento: "10%" (descuento), "-5.000" (descuento en ₲) o "125.000" (precio fijo, solo con producto).
 */
export interface PriceImportContext {
  customers: { retailer_id: string; ruc: string | null; ci: string | null }[];
  groups: { id: string; name: string }[];
  offers: { id: string; sku: string; barcode: string | null }[];
  categories: { slug: string; label: string }[];
}
export interface PriceImportRow {
  scope: Exclude<PriceScope, "sucursal">; retailer_id: string | null; group_id: string | null; segment: string | null;
  offer_id: string | null; category: string | null; kind: PriceKind; value: number; min_qty: number; ends_at: string | null; label: string | null;
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function parsePriceImportLine(line: string, ctx: PriceImportContext): PriceImportRow | string {
  const [para = "", prod = "", val = "", desde = "", hasta = "", nota = ""] = line.split(/[;\t]/).map((x) => x.trim());
  const row: PriceImportRow = { scope: "todos", retailer_id: null, group_id: null, segment: null, offer_id: null, category: null,
    kind: "descuento_pct", value: 0, min_qty: 1, ends_at: null, label: nota || null };

  // Para quién
  const p = norm(para);
  if (p === "todos" || p === "") row.scope = "todos";
  else if (p.startsWith("grupo ")) {
    const g = ctx.groups.find((x) => norm(x.name) === p.slice(6).trim());
    if (!g) return `no existe el grupo "${para.slice(6).trim()}"`;
    row.scope = "grupo"; row.group_id = g.id;
  } else if (p.startsWith("segmento ")) {
    row.scope = "segmento"; row.segment = para.slice(9).trim();
  } else {
    const digits = para.replace(/[.\s]/g, "");
    const ruc = digits.match(/^(\d{3,9})-?\d$/)?.[1];
    const c = ctx.customers.find((x) => (x.ruc && (x.ruc === digits || x.ruc === ruc)) || (x.ci && x.ci === digits));
    if (!c) return `"${para}" no es un cliente tuyo (RUC o cédula), ni grupo, segmento o todos`;
    row.scope = "cliente"; row.retailer_id = c.retailer_id;
  }

  // Sobre qué
  const q = norm(prod);
  if (q.startsWith("categoria ")) {
    const name = q.slice(10).trim();
    const cat = ctx.categories.find((x) => norm(x.label) === name || x.slug === name);
    if (!cat) return `no existe la categoría "${prod.slice(10).trim()}"`;
    row.category = cat.slug;
  } else if (q) {
    const o = ctx.offers.find((x) => x.sku === prod || x.barcode === prod);
    if (!o) return `el producto ${prod} no está entre tus ofertas`;
    row.offer_id = o.id;
  }

  // Precio o descuento
  const v = val.replace(/\s/g, "");
  if (/%$/.test(v)) {
    const pct = Number(v.slice(0, -1).replace(",", "."));
    if (!(pct > 0 && pct <= 90)) return "el descuento tiene que estar entre 0 y 90 %";
    row.kind = "descuento_pct"; row.value = Math.round(pct * 100);
  } else {
    const amount = Number(v.replace(/^-/, "").replace(/\./g, ""));
    if (!/^-?[\d.]+$/.test(v) || !(amount > 0)) return `"${val}" no es un precio ni un descuento`;
    if (v.startsWith("-")) { row.kind = "descuento_monto"; row.value = amount; }
    else { if (!row.offer_id) return "un precio fijo necesita un producto"; row.kind = "precio_fijo"; row.value = amount; }
  }

  if (desde) { const n = Number(desde); if (!Number.isInteger(n) || n < 1) return "\"desde\" tiene que ser un número de unidades"; row.min_qty = n; }
  if (hasta) {
    const m = hasta.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return "la fecha \"hasta\" va como dd/mm/aaaa";
    const d = new Date(`${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}T23:59:59-03:00`);
    if (Number.isNaN(d.getTime())) return "la fecha \"hasta\" no existe";
    row.ends_at = d.toISOString();
  }
  return row;
}

/** Misma regla (para quién, sobre qué, tipo y desde cuántas unidades): reimportar la actualiza en vez de duplicarla. */
export function priceRuleKey(r: { scope: string; retailer_id: string | null; group_id: string | null; segment: string | null; offer_id: string | null; category: string | null; kind: string; min_qty: number }): string {
  return [r.scope, r.retailer_id, r.group_id, r.segment && norm(r.segment), r.offer_id, r.category, r.kind, r.min_qty].join("|");
}

/** Mensajes de Supabase Auth en castellano simple (web y app). */
export function authErrorMessage(raw: string | undefined | null): string {
  const m = (raw ?? "").toLowerCase();
  if (m.includes("invalid login credentials")) return "El correo o la contraseña no coinciden. Si entraste antes con Google, usá el botón de Google.";
  if (m.includes("already registered") || m.includes("already been registered")) return "Ese correo ya tiene cuenta: tocá “Ya tengo cuenta” o recuperá tu contraseña.";
  if (m.includes("email not confirmed")) return "Todavía no confirmaste tu correo: buscá el mensaje que te mandamos y tocá el enlace.";
  if (m.includes("password should be at least") || m.includes("weak password")) return "La contraseña tiene que tener al menos 6 letras o números.";
  if (m.includes("same password") || m.includes("different from the old")) return "La contraseña nueva tiene que ser distinta de la anterior.";
  if (m.includes("rate limit") || m.includes("too many")) return "Hiciste muchos intentos seguidos. Esperá unos minutos y probá de nuevo.";
  if (m.includes("invalid email") || m.includes("unable to validate email")) return "Revisá el correo: parece que está mal escrito.";
  return "No pudimos completar el ingreso. Probá de nuevo.";
}

// ---------- Catálogo sin precios --------------------------------------
/**
 * Por qué un comercio ve el catálogo sin precios. Mientras el comercio está en revisión o la ubicación
 * del local no está validada, ve los productos de su departamento pero no los precios ni puede pedir.
 */
export function priceLockText(approved: boolean, located: boolean): { title: string; body: string } {
  if (!approved) {
    return {
      title: "Tu comercio está en revisión",
      body: "Mientras revisamos tus datos ves los productos que se entregan en tu departamento, sin precios. "
        + "Cuando lo aprobemos vas a ver el precio que te hace cada distribuidor y vas a poder hacer pedidos. Te avisamos apenas quede aprobado."
        + (located ? "" : " También falta validar la ubicación de tu local en el mapa."),
    };
  }
  return {
    title: "Falta validar la ubicación de tu local",
    body: "Los precios dependen de dónde está tu local. Cuando validemos su ubicación en el mapa vas a ver los precios y vas a poder hacer pedidos. "
      + "Revisá que el punto del mapa esté justo en tu local.",
  };
}
