/// <reference types="node" />
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  b2bErrorMessage, commission, nextSteps, orgDocLabel, orderStatusFrom, parseCi, parsePriceImportLine, parseRuc, priceRuleKey, returnDeadline, qtyProblems, resolvePrice, roundQty, rucCheckDigit,
  splitByDistributor, SUBORDER_TRANSITIONS, type PriceContext, type PriceRule,
} from "./b2b";

const ctx: PriceContext = {
  offerId: "o1", category: "bebidas", basePrice: 120_000, priceVisibility: "todos",
  branchId: "b1", retailerId: "r1", customer: { segment: "despensas", groupId: "g1" }, qty: 1,
};
const rule = (r: Partial<PriceRule> & Pick<PriceRule, "scope" | "kind" | "value">): PriceRule => ({ id: `${r.scope}-${r.kind}-${r.value}`, minQty: 1, ...r });

describe("RUC", () => {
  it("rechaza el dígito equivocado y acepta el correcto", () => {
    const dv = rucCheckDigit("1234567")!;
    expect(parseRuc(`1234567-${dv}`)).toEqual({ ruc: "1234567", dv });
    expect(parseRuc(`1.234.567-${(dv + 1) % 10}`)).toBeNull();
  });
  it("solo dígitos", () => { expect(rucCheckDigit("12a")).toBeNull(); });
  it("resto 0 o 1 da dígito 0", () => {
    // Recorremos RUC hasta encontrar uno con resto 0/1 y verificamos la regla.
    for (let n = 100; n < 300; n++) {
      const s = String(n);
      let t = 0, k = 2;
      for (let i = s.length - 1; i >= 0; i--) { t += Number(s[i]) * k; k = k === 11 ? 2 : k + 1; }
      if (t % 11 <= 1) { expect(rucCheckDigit(s)).toBe(0); return; }
    }
  });
});

describe("motor de precios privados", () => {
  it("QA-005: precio especial de cliente", () => {
    expect(resolvePrice(ctx, [rule({ scope: "cliente", kind: "precio_fijo", value: 110_000, retailerId: "r1", offerId: "o1" })]))
      .toEqual({ unitPrice: 110_000, ruleId: "cliente-precio_fijo-110000", scope: "cliente" });
  });
  it("QA-006: la regla de otro cliente no aplica", () => {
    expect(resolvePrice(ctx, [rule({ scope: "cliente", kind: "precio_fijo", value: 1, retailerId: "otro", offerId: "o1" })])?.unitPrice).toBe(120_000);
  });
  it("sucursal gana a cliente aunque sea más cara", () => {
    const r = resolvePrice(ctx, [
      rule({ scope: "cliente", kind: "precio_fijo", value: 100_000, retailerId: "r1", offerId: "o1" }),
      rule({ scope: "sucursal", kind: "precio_fijo", value: 115_000, branchId: "b1", offerId: "o1" }),
    ]);
    expect(r?.scope).toBe("sucursal");
    expect(r?.unitPrice).toBe(115_000);
  });
  it("en el mismo nivel gana la regla de la oferta sobre la de categoría", () => {
    const r = resolvePrice(ctx, [
      rule({ scope: "segmento", kind: "descuento_pct", value: 2000, segment: "despensas", category: "bebidas" }),
      rule({ scope: "segmento", kind: "descuento_pct", value: 500, segment: "despensas", offerId: "o1" }),
    ]);
    expect(r?.unitPrice).toBe(114_000);
  });
  it("descuento por volumen solo desde la cantidad mínima", () => {
    const vol = rule({ scope: "todos", kind: "descuento_pct", value: 1000, minQty: 24 });
    expect(resolvePrice({ ...ctx, qty: 12 }, [vol])?.unitPrice).toBe(120_000);
    expect(resolvePrice({ ...ctx, qty: 24 }, [vol])?.unitPrice).toBe(108_000);
  });
  it("reglas vencidas o inactivas no cuentan", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    expect(resolvePrice({ ...ctx, now }, [
      rule({ scope: "todos", kind: "descuento_monto", value: 10_000, endsAt: new Date("2026-12-01") }),
      rule({ scope: "todos", kind: "descuento_monto", value: 20_000, active: false }),
    ])?.unitPrice).toBe(120_000);
  });
  it("sin precio autorizado no se compra", () => {
    expect(resolvePrice({ ...ctx, customer: null, priceVisibility: "solo_clientes" }, [])).toBeNull();
    expect(resolvePrice({ ...ctx, customer: { blocked: true } }, [])).toBeNull();
  });
  it("nunca deja un precio en cero o negativo", () => {
    expect(resolvePrice(ctx, [rule({ scope: "todos", kind: "descuento_monto", value: 200_000 })])?.scope).toBe("base");
  });
});

describe("carrito", () => {
  it("mínimos y múltiplos", () => {
    expect(qtyProblems(7, 6, 6)).toEqual(["MULTIPLO"]);
    expect(qtyProblems(3, 6, 6)).toEqual(["MINIMO", "MULTIPLO"]);
    expect(roundQty(7, 6, 6)).toBe(12);
    expect(roundQty(1, 1, 1)).toBe(1);
  });
  it("QA-008: tres distribuidores, tres subpedidos con su envío", () => {
    const subs = splitByDistributor(
      [
        { offerId: "a", distributorId: "A", qty: 2, unitPrice: 110_000 },
        { offerId: "b", distributorId: "B", qty: 3, unitPrice: 50_000 },
        { offerId: "c", distributorId: "C", qty: 24, unitPrice: 9_000 },
        { offerId: "d", distributorId: "A", qty: 1, unitPrice: 30_000 },
      ],
      { A: { minOrderAmount: 100_000, deliveryFee: 15_000, freeDeliveryFrom: 500_000 }, C: { minOrderAmount: 300_000, deliveryFee: 0 } },
    );
    expect(subs).toHaveLength(3);
    expect(subs.find((s) => s.distributorId === "A")).toMatchObject({ subtotal: 250_000, deliveryFee: 15_000, total: 265_000, minOk: true });
    expect(subs.find((s) => s.distributorId === "C")?.minOk).toBe(false);
  });
});

describe("subpedidos", () => {
  it("QA-009: un rechazo no cancela los demás", () => {
    expect(orderStatusFrom(["REJECTED", "SENT_TO_DISTRIBUTOR", "SENT_TO_DISTRIBUTOR"])).toBe("PARTIALLY_COMPLETED");
  });
  it("QA-014: entrega parcial y rechazo cierran con cancelaciones", () => {
    expect(orderStatusFrom(["RETURNED", "REJECTED", "PARTIALLY_DELIVERED"])).toBe("PARTIALLY_CANCELLED");
    expect(orderStatusFrom(["DELIVERED", "DELIVERED"])).toBe("COMPLETED");
    expect(orderStatusFrom(["REJECTED", "CANCELLED"])).toBe("CANCELLED");
    expect(orderStatusFrom(["ACCEPTED", "SENT_TO_DISTRIBUTOR"])).toBe("PROCESSING");
    expect(orderStatusFrom(["DELIVERY_FAILED", "DELIVERED"])).toBe("REQUIRES_ATTENTION");
  });
  it("ORD-012: no hay saltos", () => {
    expect(nextSteps("SENT_TO_DISTRIBUTOR", "distribuidor").map((t) => t.to)).toEqual(["ACCEPTED", "REJECTED"]);
    expect(nextSteps("SENT_TO_DISTRIBUTOR", "minorista").map((t) => t.to)).toEqual(["CANCELLED"]);
    expect(nextSteps("ACCEPTED", "minorista")).toEqual([]);
  });
  it("la tabla de transiciones es la misma que la de la base", () => {
    const sql = readFileSync(fileURLToPath(new URL("../../../supabase/migrations/20261210020000_b2b_pedidos.sql", import.meta.url)), "utf8");
    const block = sql.split("insert into b2b_suborder_transitions values")[1]!.split(";")[0]!;
    const rows = [...block.matchAll(/\('(\w+)','(\w+)','(\w+)',(true|false)\)/g)].map((m) => `${m[1]}>${m[2]}>${m[3]}>${m[4]}`);
    expect(rows.sort()).toEqual(SUBORDER_TRANSITIONS.map((t) => `${t.from}>${t.to}>${t.side}>${t.needsReason}`).sort());
  });
});

describe("comisiones y errores", () => {
  it("2 % de 1.000.000 = 20.000", () => { expect(commission(1_000_000, 200)).toBe(20_000); });
  it("redondea al guaraní", () => { expect(commission(1_234, 250)).toBe(31); });
  it("traduce errores de la base", () => {
    expect(b2bErrorMessage("PRECIO_CAMBIO: cambiaron precios")).toMatch(/Revisá el resumen/);
    expect(b2bErrorMessage("ALGO_NUEVO: detalle")).toBe("detalle");
  });
});

describe("cédula", () => {
  it("acepta solo números, con o sin puntos", () => {
    expect(parseCi("3.456.789")).toBe("3456789");
    expect(parseCi("12a45")).toBeNull();
    expect(parseCi("1234")).toBeNull();
  });
  it("muestra RUC si hay, si no la cédula", () => {
    expect(orgDocLabel({ ruc: "1234567", ruc_dv: 1, ci: null })).toBe("RUC 1234567-1");
    expect(orgDocLabel({ ruc: null, ci: "3456789" })).toBe("CI 3456789");
  });
});

describe("importación de precios especiales", () => {
  const ctx = {
    customers: [{ retailer_id: "r1", ruc: "1234567", ci: null }, { retailer_id: "r2", ruc: null, ci: "3456789" }],
    groups: [{ id: "g1", name: "Despensas grandes" }],
    offers: [{ id: "o1", sku: "MF-001", barcode: "7840000000001" }],
    categories: [{ slug: "bebidas", label: "Bebidas" }],
  };
  it("lee cliente por RUC con DV, precio fijo y fecha", () => {
    expect(parsePriceImportLine("1234567-1;7840000000001;125.000;6;31/12/2026;Navidad", ctx)).toMatchObject({
      scope: "cliente", retailer_id: "r1", offer_id: "o1", kind: "precio_fijo", value: 125000, min_qty: 6, label: "Navidad",
    });
  });
  it("lee cliente por cédula, grupo, segmento y todos", () => {
    expect(parsePriceImportLine("3.456.789;;10%", ctx)).toMatchObject({ scope: "cliente", retailer_id: "r2", kind: "descuento_pct", value: 1000 });
    expect(parsePriceImportLine("grupo despensas grandes;categoría bebidas;-5.000", ctx)).toMatchObject({ scope: "grupo", group_id: "g1", category: "bebidas", kind: "descuento_monto", value: 5000 });
    expect(parsePriceImportLine("segmento kioscos;MF-001;5%", ctx)).toMatchObject({ scope: "segmento", segment: "kioscos" });
    expect(parsePriceImportLine("todos;;3,5%", ctx)).toMatchObject({ scope: "todos", value: 350 });
  });
  it("explica cada error", () => {
    expect(parsePriceImportLine("999999;;10%", ctx)).toMatch(/no es un cliente/);
    expect(parsePriceImportLine("todos;;125.000", ctx)).toMatch(/necesita un producto/);
    expect(parsePriceImportLine("todos;XX;10%", ctx)).toMatch(/no está entre tus ofertas/);
    expect(parsePriceImportLine("todos;;95%", ctx)).toMatch(/entre 0 y 90/);
    expect(parsePriceImportLine("todos;;10%;;2026-12-31", ctx)).toMatch(/dd\/mm\/aaaa/);
  });
  it("la clave ignora valor y fechas", () => {
    const a = parsePriceImportLine("todos;;10%", ctx);
    const b = parsePriceImportLine("todos;;20%;;31/12/2026", ctx);
    expect(typeof a !== "string" && typeof b !== "string" && priceRuleKey(a) === priceRuleKey(b)).toBe(true);
  });
});

describe("plazo de devolución", () => {
  it("vence 48 h después de la entrega", () => {
    expect(returnDeadline("2026-12-10T12:00:00Z").toISOString()).toBe("2026-12-12T12:00:00.000Z");
  });
});
