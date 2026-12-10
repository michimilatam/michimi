"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, orgDocLabel, parseMoney, parsePriceImportLine, priceRuleKey, type PriceImportContext, PAYMENT_KIND_LABEL, type PaymentKind } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";
import { gs } from "@/lib/b2b";

type Opt = { id: string; label: string };
const money = (v: FormDataEntryValue | null) => parseMoney(String(v ?? ""), "PYG")?.amount ?? null;
const int = (v: FormDataEntryValue | null, d: number) => { const n = Number(String(v ?? "").replace(/\D/g, "")); return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : d; };

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(fn: () => PromiseLike<{ error: { message: string } | null }>, after?: () => void) {
    setBusy(true); setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    after?.();
    router.refresh();
  }
  return { busy, error, save };
}

export function OfferRow({ o, canEdit }: { o: { id: string; base_price: number; min_qty: number; multiple: number; stock_qty: number | null; status: string; label: string; sku: string }; canEdit: boolean }) {
  const [edit, setEdit] = useState(false);
  const { busy, error, save } = useSave();
  if (!edit) {
    return (
      <tr>
        <td className="p-2">{o.label} <span className="block text-xs text-ink-soft">{o.sku}</span></td>
        <td className="p-2 tabular-nums">{gs(o.base_price)}</td><td className="p-2">{o.min_qty}</td><td className="p-2">{o.multiple}</td>
        <td className="p-2">{o.stock_qty ?? "—"}</td><td className="p-2">{o.status}</td>
        <td className="p-2">{canEdit && <button onClick={() => setEdit(true)} className="underline">Editar</button>}</td>
      </tr>
    );
  }
  return (
    <tr>
      <td className="p-2" colSpan={7}>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const price = money(f.get("price"));
          if (!price) return;
          const stock = String(f.get("stock") ?? "").trim();
          save(() => supabaseBrowser().from("b2b_offers").update({
            base_price: price, min_qty: int(f.get("min"), 1), multiple: int(f.get("mult"), 1), stock_qty: stock === "" ? null : int(stock, 0), status: String(f.get("status")),
          }).eq("id", o.id), () => setEdit(false));
        }}>
          <span className="w-full font-medium">{o.label}</span>
          <label className="text-xs">Precio de lista<input name="price" defaultValue={o.base_price.toLocaleString("es-PY")} className="field w-32" /></label>
          <label className="text-xs">Mínimo<input name="min" defaultValue={o.min_qty} className="field w-20" /></label>
          <label className="text-xs">Múltiplo<input name="mult" defaultValue={o.multiple} className="field w-20" /></label>
          <label className="text-xs">Stock (vacío = no informo)<input name="stock" defaultValue={o.stock_qty ?? ""} className="field w-24" /></label>
          <label className="text-xs">Estado<select name="status" defaultValue={o.status} className="field w-auto"><option value="borrador">Borrador</option><option value="publicada">Publicada</option><option value="pausada">Pausada</option></select></label>
          <button disabled={busy} className="btn-primary h-11">Guardar</button>
          <button type="button" onClick={() => setEdit(false)} className="btn-ghost h-11">Cancelar</button>
          {error && <span className="w-full text-bad">{error}</span>}
        </form>
      </td>
    </tr>
  );
}

export function NewOffer({ orgId, options }: { orgId: string; options: Opt[] }) {
  const { busy, error, save } = useSave();
  return (
    <form className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-card p-4" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const price = money(f.get("price"));
      if (!price) return;
      save(() => supabaseBrowser().from("b2b_offers").insert({
        distributor_id: orgId, variant_id: String(f.get("variant")), base_price: price, min_qty: int(f.get("min"), 1), multiple: int(f.get("mult"), 1),
        distributor_sku: String(f.get("sku") ?? "") || null, status: "publicada",
      }), () => form.reset());
    }}>
      <h2 className="w-full font-semibold">Nueva oferta</h2>
      <label className="min-w-64 flex-1 text-xs">Producto del catálogo maestro<select name="variant" required className="field">{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
      <label className="text-xs">Precio de lista (₲, IVA incl.)<input name="price" required className="field w-36" /></label>
      <label className="text-xs">Mínimo<input name="min" defaultValue={1} className="field w-20" /></label>
      <label className="text-xs">Múltiplo<input name="mult" defaultValue={1} className="field w-20" /></label>
      <label className="text-xs">Tu código<input name="sku" className="field w-28" /></label>
      <button disabled={busy} className="btn-primary h-11">Publicar</button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}

/**
 * Importación por planilla (DST-010): pegá filas "código;precio;mínimo;múltiplo;stock;tu código".
 * El código es el SKU maestro o el código de barras. Reimportar actualiza (no duplica).
 */
export function ImportOffers({ orgId }: { orgId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function run(text: string) {
    setBusy(true);
    const sb = supabaseBrowser();
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l) => !/^c[oó]digo/i.test(l));
    const out: string[] = [];
    const codes = rows.map((r) => r.split(/[;\t,]/)[0]!.trim());
    const [{ data: bySku }, { data: byBar }] = await Promise.all([
      sb.from("b2b_variants").select("id,master_sku,barcode").in("master_sku", codes),
      sb.from("b2b_variants").select("id,master_sku,barcode").in("barcode", codes.filter((c) => /^\d{8,14}$/.test(c))),
    ]);
    const find = (c: string) => [...(bySku ?? []), ...(byBar ?? [])].find((v) => v.master_sku === c || v.barcode === c);
    let ok = 0;
    for (const [i, line] of rows.entries()) {
      const [code, price, min, mult, stock, sku] = line.split(/[;\t]/).map((x) => x?.trim() ?? "");
      const v = find(code ?? "");
      const p = parseMoney(price ?? "", "PYG")?.amount;
      if (!v) { out.push(`Fila ${i + 1}: no encontramos el código ${code} en el catálogo maestro.`); continue; }
      if (!p) { out.push(`Fila ${i + 1}: precio inválido.`); continue; }
      const { error } = await sb.from("b2b_offers").upsert({
        distributor_id: orgId, variant_id: v.id, base_price: p, min_qty: Number(min) || 1, multiple: Number(mult) || 1,
        stock_qty: stock ? Number(stock) : null, distributor_sku: sku || null, external_key: v.master_sku, status: "publicada",
      }, { onConflict: "distributor_id,variant_id" });
      if (error) out.push(`Fila ${i + 1}: ${b2bErrorMessage(error.message)}`); else ok++;
    }
    out.unshift(`${ok} de ${rows.length} filas importadas.`);
    setReport(out); setBusy(false);
    router.refresh();
  }
  if (!open) return <button onClick={() => setOpen(true)} className="btn-ghost h-10 px-4 text-sm">Importar desde planilla</button>;
  return (
    <form className="space-y-2 rounded-card border border-line bg-card p-4" onSubmit={(e) => { e.preventDefault(); run(String(new FormData(e.currentTarget).get("csv") ?? "")); }}>
      <h2 className="font-semibold">Importar desde Excel o CSV</h2>
      <p className="text-sm text-ink-soft">Copiá las columnas desde Excel y pegalas: <b>código (SKU maestro o código de barras); precio; mínimo; múltiplo; stock; tu código</b>. Solo código y precio son obligatorios.</p>
      <textarea name="csv" rows={6} className="field h-auto py-2 font-mono text-sm" placeholder={"7840000000001;125.000;1;1;50;A-001"} />
      <div className="flex gap-2"><button disabled={busy} className="btn-primary">{busy ? "Importando…" : "Importar"}</button><button type="button" onClick={() => setOpen(false)} className="btn-ghost">Cerrar</button></div>
      {report.length > 0 && <ul className="text-sm">{report.map((r, i) => <li key={i} className={i === 0 ? "font-semibold" : "text-bad"}>{r}</li>)}</ul>}
    </form>
  );
}

/**
 * Precios especiales por planilla (P-09): "para; producto; precio o descuento; desde; hasta; nota".
 * Reimportar la misma regla (para quién, sobre qué, tipo y desde) actualiza el valor y la fecha en vez de duplicarla.
 */
export function ImportPriceRules({ orgId, ctx }: { orgId: string; ctx: PriceImportContext }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function run(text: string) {
    setBusy(true);
    const sb = supabaseBrowser();
    const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l) => !/^para[;\t]/i.test(l));
    const { data: existing } = await sb.from("b2b_price_rules").select("id,scope,retailer_id,group_id,segment,offer_id,category,kind,min_qty").eq("distributor_id", orgId).eq("active", true);
    const byKey = new Map((existing ?? []).map((r) => [priceRuleKey(r), r.id as string]));
    const out: string[] = [];
    let created = 0, updated = 0;
    for (const [i, line] of rows.entries()) {
      const r = parsePriceImportLine(line, ctx);
      if (typeof r === "string") { out.push(`Fila ${i + 1}: ${r}.`); continue; }
      const id = byKey.get(priceRuleKey(r));
      const { error } = id
        ? await sb.from("b2b_price_rules").update({ value: r.value, ends_at: r.ends_at, label: r.label }).eq("id", id)
        : await sb.from("b2b_price_rules").insert({ distributor_id: orgId, ...r });
      if (error) out.push(`Fila ${i + 1}: ${b2bErrorMessage(error.message)}`);
      else if (id) updated++;
      else { created++; byKey.set(priceRuleKey(r), "nueva"); }
    }
    out.unshift(`${created} reglas nuevas y ${updated} actualizadas, de ${rows.length} filas.`);
    setReport(out); setBusy(false);
    router.refresh();
  }
  if (!open) return <button onClick={() => setOpen(true)} className="btn-ghost h-10 px-4 text-sm">Importar precios desde planilla</button>;
  return (
    <form className="space-y-2 rounded-card border border-line bg-card p-4" onSubmit={(e) => { e.preventDefault(); run(String(new FormData(e.currentTarget).get("csv") ?? "")); }}>
      <h2 className="font-semibold">Importar precios especiales desde Excel o CSV</h2>
      <p className="text-sm text-ink-soft">Copiá las columnas desde Excel y pegalas: <b>para; producto; precio o descuento; desde (unidades); hasta (dd/mm/aaaa); nota</b>.</p>
      <ul className="list-disc pl-5 text-sm text-ink-soft">
        <li><b>Para:</b> RUC o cédula del cliente, <i>grupo Nombre</i>, <i>segmento nombre</i> o <i>todos</i>.</li>
        <li><b>Producto:</b> SKU maestro o código de barras, <i>categoría Nombre</i>, o vacío para todo el catálogo.</li>
        <li><b>Precio o descuento:</b> <i>10%</i>, <i>-5.000</i> (descuento en ₲) o <i>125.000</i> (precio fijo, solo con producto).</li>
      </ul>
      <textarea name="csv" rows={6} className="field h-auto py-2 font-mono text-sm" placeholder={"80012345-6;7840000000001;125.000;6;31/12/2026;Navidad\ngrupo Despensas grandes;categoría Bebidas;5%"} />
      <div className="flex gap-2"><button disabled={busy} className="btn-primary">{busy ? "Importando…" : "Importar"}</button><button type="button" onClick={() => setOpen(false)} className="btn-ghost">Cerrar</button></div>
      {report.length > 0 && <ul className="text-sm">{report.map((r, i) => <li key={i} className={i === 0 ? "font-semibold" : "text-bad"}>{r}</li>)}</ul>}
    </form>
  );
}

export function NewPriceRule({ orgId, offers, customers, groups, categories }: { orgId: string; offers: Opt[]; customers: Opt[]; groups: Opt[]; categories: Opt[] }) {
  const [scope, setScope] = useState("cliente");
  const [kind, setKind] = useState("descuento_pct");
  const { busy, error, save } = useSave();
  return (
    <form className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-card p-4" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const raw = String(f.get("value") ?? "");
      const value = kind === "descuento_pct" ? Math.round(Number(raw.replace(",", ".")) * 100) : money(raw);
      if (!value || value <= 0) return;
      const target = String(f.get("target") ?? "");
      const ends = String(f.get("ends") ?? "");
      save(() => supabaseBrowser().from("b2b_price_rules").insert({
        distributor_id: orgId, scope, kind, value, min_qty: int(f.get("min"), 1),
        retailer_id: scope === "cliente" ? String(f.get("who")) : null, group_id: scope === "grupo" ? String(f.get("who")) : null,
        segment: scope === "segmento" ? String(f.get("who")) : null,
        offer_id: target.startsWith("o:") ? target.slice(2) : null, category: target.startsWith("c:") ? target.slice(2) : null,
        ends_at: ends ? new Date(ends + "T23:59:59-03:00").toISOString() : null, label: String(f.get("label") ?? "") || null,
      }), () => form.reset());
    }}>
      <h2 className="w-full font-semibold">Nueva regla de precio</h2>
      <label className="text-xs">Para<select value={scope} onChange={(e) => setScope(e.target.value)} className="field w-auto">
        <option value="cliente">Un cliente</option><option value="grupo">Un grupo</option><option value="segmento">Un segmento</option><option value="todos">Todos (promoción)</option>
      </select></label>
      {scope === "cliente" && <label className="text-xs">Cliente<select name="who" required className="field w-auto">{customers.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}
      {scope === "grupo" && <label className="text-xs">Grupo<select name="who" required className="field w-auto">{groups.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>}
      {scope === "segmento" && <label className="text-xs">Segmento<input name="who" required className="field w-36" placeholder="despensas" /></label>}
      <label className="text-xs">Sobre<select name="target" className="field w-auto">
        <option value="">Todo el catálogo</option>
        {categories.map((c) => <option key={c.id} value={`c:${c.id}`}>Categoría {c.label}</option>)}
        {offers.map((o) => <option key={o.id} value={`o:${o.id}`}>{o.label}</option>)}
      </select></label>
      <label className="text-xs">Tipo<select value={kind} onChange={(e) => setKind(e.target.value)} className="field w-auto">
        <option value="descuento_pct">Descuento %</option><option value="descuento_monto">Descuento en ₲</option><option value="precio_fijo">Precio fijo (solo un producto)</option>
      </select></label>
      <label className="text-xs">{kind === "descuento_pct" ? "%" : "₲"}<input name="value" required className="field w-28" /></label>
      <label className="text-xs">Desde (unidades)<input name="min" defaultValue={1} className="field w-20" /></label>
      <label className="text-xs">Hasta (opcional)<input name="ends" type="date" className="field w-auto" /></label>
      <label className="text-xs">Nota<input name="label" className="field w-36" /></label>
      <button disabled={busy || (scope === "cliente" && customers.length === 0)} className="btn-primary h-11">Crear</button>
      {scope === "cliente" && customers.length === 0 && <p className="w-full text-sm text-ink-soft">Los clientes aparecen después de su primer pedido.</p>}
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}

export function DeactivateRule({ id }: { id: string }) {
  const { busy, save } = useSave();
  return <button disabled={busy} onClick={() => save(() => supabaseBrowser().from("b2b_price_rules").update({ active: false }).eq("id", id))} className="text-sm text-bad underline">Desactivar</button>;
}

export function CustomerRow({ orgId, c, groups, canEdit }: { orgId: string; c: { retailer_id: string; trade_name: string; legal_name: string; ruc: string | null; ruc_dv: number | null; ci: string | null; segment: string | null; group_id: string | null; blocked: boolean }; groups: { id: string; name: string }[]; canEdit: boolean }) {
  const { busy, error, save } = useSave();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
      <span><b>{c.trade_name}</b> <span className="text-ink-soft">· {c.legal_name} · {orgDocLabel(c)}</span></span>
      {canEdit ? (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save(() => supabaseBrowser().from("b2b_distributor_customers").update({
            segment: String(f.get("segment") ?? "") || null, group_id: String(f.get("group") ?? "") || null, blocked: f.get("blocked") === "on",
          }).eq("distributor_id", orgId).eq("retailer_id", c.retailer_id));
        }}>
          <input name="segment" defaultValue={c.segment ?? ""} placeholder="Segmento" aria-label="Segmento" className="field h-10 w-32" />
          <select name="group" defaultValue={c.group_id ?? ""} aria-label="Grupo" className="field h-10 w-auto"><option value="">Sin grupo</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <label className="flex items-center gap-1"><input type="checkbox" name="blocked" defaultChecked={c.blocked} /> Bloqueado</label>
          <button disabled={busy} className="btn-ghost h-10 px-3">Guardar</button>
          {error && <span className="text-bad">{error}</span>}
        </form>
      ) : <span className="text-ink-soft">{c.segment ?? ""}</span>}
    </li>
  );
}

export function SettingsForm({ orgId, s, canEdit }: { orgId: string; s: { min_order_amount: number; delivery_fee: number; free_delivery_from: number | null; delivery_days: string | null; response_hours: number; notes: string | null } | null; canEdit: boolean }) {
  const { busy, error, save } = useSave();
  return (
    <form className="grid gap-3 rounded-card border border-line bg-card p-4 sm:grid-cols-2" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      save(() => supabaseBrowser().from("b2b_distributor_settings").upsert({
        distributor_id: orgId, min_order_amount: money(f.get("min")) ?? 0, delivery_fee: money(f.get("fee")) ?? 0,
        free_delivery_from: money(f.get("free")), delivery_days: String(f.get("days") ?? "") || null,
        response_hours: int(f.get("hours"), 24), notes: String(f.get("notes") ?? "") || null, updated_at: new Date().toISOString(),
      }));
    }}>
      <h2 className="font-semibold sm:col-span-2">Condiciones de venta</h2>
      <label className="text-sm">Pedido mínimo (₲)<input name="min" defaultValue={s?.min_order_amount?.toLocaleString("es-PY") ?? "0"} disabled={!canEdit} className="field" /></label>
      <label className="text-sm">Costo de envío (₲)<input name="fee" defaultValue={s?.delivery_fee?.toLocaleString("es-PY") ?? "0"} disabled={!canEdit} className="field" /></label>
      <label className="text-sm">Envío gratis desde (₲, opcional)<input name="free" defaultValue={s?.free_delivery_from?.toLocaleString("es-PY") ?? ""} disabled={!canEdit} className="field" /></label>
      <label className="text-sm">Días de reparto<input name="days" defaultValue={s?.delivery_days ?? ""} disabled={!canEdit} placeholder="Lunes a viernes" className="field" /></label>
      <label className="text-sm">Respondo pedidos en (horas)<input name="hours" defaultValue={s?.response_hours ?? 24} disabled={!canEdit} className="field" /></label>
      <label className="text-sm">Nota para comercios<input name="notes" defaultValue={s?.notes ?? ""} disabled={!canEdit} className="field" /></label>
      {canEdit && <button disabled={busy} className="btn-primary sm:col-span-2">Guardar condiciones</button>}
      {error && <p className="text-sm text-bad sm:col-span-2">{error}</p>}
    </form>
  );
}

export function PaymentMethodForm({ orgId }: { orgId: string }) {
  const { busy, error, save } = useSave();
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      save(() => supabaseBrowser().from("b2b_payment_methods").upsert({ distributor_id: orgId, kind: String(f.get("kind")), instructions: String(f.get("instr") ?? "") || null, active: true }, { onConflict: "distributor_id,kind" }), () => form.reset());
    }}>
      <label className="text-xs">Medio<select name="kind" className="field w-auto">{(Object.keys(PAYMENT_KIND_LABEL) as PaymentKind[]).map((k) => <option key={k} value={k}>{PAYMENT_KIND_LABEL[k]}</option>)}</select></label>
      <label className="min-w-48 flex-1 text-xs">Instrucciones<input name="instr" className="field" placeholder="Banco, cuenta, alias o condiciones" /></label>
      <button disabled={busy} className="btn-ghost h-11">Agregar</button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}

/** El vendedor arma un pedido para la sucursal de un cliente. El comercio lo revisa y lo confirma. */
export function ProposeOrder({ orgId, branches, offers }: {
  orgId: string;
  branches: { branch_id: string; branch_name: string; city: string; trade_name: string }[];
  offers: { id: string; label: string; price: number; min_qty: number; multiple: number }[];
}) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, save } = useSave();
  const items = Object.entries(qty).filter(([, q]) => q > 0).map(([offer_id, q]) => ({ offer_id, qty: q }));
  const shown = offers.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase()));
  if (branches.length === 0) return <p className="rounded-card border border-dashed border-line p-6 text-sm text-ink-soft">Tus clientes aparecen acá después de su primer pedido en Michimi.</p>;
  return (
    <form className="space-y-3 rounded-card border border-line bg-card p-4" onSubmit={(e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      save(() => supabaseBrowser().rpc("b2b_propose_order", { p_distributor: orgId, p_branch: String(f.get("branch")), p_items: items, p_note: String(f.get("note") ?? "") }),
        () => { setQty({}); setSent(true); form.reset(); });
    }}>
      <h2 className="font-semibold">Nueva propuesta de pedido</h2>
      <p className="text-sm text-ink-soft">El comercio la recibe por aviso y email, y la pasa a su carrito si le sirve. No se compra nada hasta que él confirma.</p>
      <label className="label" htmlFor="branch">Cliente y sucursal</label>
      <select id="branch" name="branch" required className="field">
        {branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.trade_name} · {b.branch_name} ({b.city})</option>)}
      </select>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar producto" className="field" aria-label="Buscar producto" />
      <ul className="max-h-96 divide-y divide-line overflow-y-auto rounded-card border border-line">
        {shown.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-2 p-2 text-sm">
            <span>{o.label} <span className="text-ink-soft">· {gs(o.price)}{o.min_qty > 1 ? ` · mín. ${o.min_qty}` : ""}{o.multiple > 1 ? ` · de a ${o.multiple}` : ""}</span></span>
            <input type="number" min={0} step={o.multiple} inputMode="numeric" value={qty[o.id] ?? ""} aria-label={`Cantidad de ${o.label}`}
              onChange={(e) => setQty({ ...qty, [o.id]: Math.max(0, Number(e.target.value) || 0) })} className="field h-10 w-24" />
          </li>
        ))}
        {shown.length === 0 && <li className="p-2 text-sm text-ink-soft">Sin productos publicados.</li>}
      </ul>
      <label className="label" htmlFor="note">Nota para el comercio <span className="font-normal">(opcional)</span></label>
      <input id="note" name="note" maxLength={500} className="field" placeholder="Lo de siempre, más la promo de la semana" />
      <button disabled={busy || items.length === 0} className="btn-primary w-full">{busy ? "Enviando…" : `Enviar propuesta (${items.length} productos)`}</button>
      {sent && !error && <p className="text-sm text-ok">Propuesta enviada.</p>}
      {error && <p className="text-sm text-bad">{error}</p>}
    </form>
  );
}
