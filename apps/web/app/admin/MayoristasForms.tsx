"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, parseMoney } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

type Opt = { id: string; label: string };
const slugify = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(fn: () => PromiseLike<{ error: { message: string } | null }>, after?: () => void) {
    setBusy(true); setError(null);
    const { error } = await fn();
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    after?.(); router.refresh();
  }
  return { busy, error, save };
}

export function NewBrand() {
  const { busy, error, save } = useSave();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault(); const form = e.currentTarget; const name = String(new FormData(form).get("name") ?? "").trim();
      if (name) save(() => supabaseBrowser().from("b2b_brands").insert({ name, slug: slugify(name), status: "activo" }), () => form.reset());
    }}>
      <label className="text-xs">Nueva marca<input name="name" className="field w-56" /></label>
      <button disabled={busy} className="btn-ghost h-11">Crear marca</button>
      {error && <span className="text-sm text-bad">{error}</span>}
    </form>
  );
}

const UNITS = ["unidad", "pack", "caja", "fardo", "bolsa", "kg", "litro", "docena", "display"];

/** Producto maestro + su primera presentación, ya activos. */
export function NewProduct({ brands }: { brands: Opt[] }) {
  const { busy, error, save } = useSave();
  const [cats, setCats] = useState<Opt[] | null>(null);
  if (!cats) {
    supabaseBrowser().from("b2b_categories").select("slug,label").order("position").then(({ data }) => setCats((data ?? []).map((c) => ({ id: c.slug, label: c.label }))));
    return null;
  }
  return (
    <form className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-card p-3" onSubmit={(e) => {
      e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
      save(async () => {
        const sb = supabaseBrowser();
        const { data: p, error } = await sb.from("b2b_products").insert({ brand_id: String(f.get("brand")), name: String(f.get("name")), category: String(f.get("cat")), status: "activo" }).select("id").single();
        if (error || !p) return { error: error ?? { message: "No se pudo crear" } };
        return sb.from("b2b_variants").insert({
          product_id: p.id, master_sku: String(f.get("sku")), presentation: String(f.get("pres")), unit: String(f.get("unit")),
          units_per_pack: Number(f.get("upp")) || 1, barcode: String(f.get("barcode") ?? "") || null, tax_rate: Number(f.get("iva")), status: "activo",
        });
      }, () => form.reset());
    }}>
      <p className="w-full text-sm font-semibold">Nuevo producto</p>
      <label className="text-xs">Marca<select name="brand" className="field w-auto">{brands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <label className="text-xs">Nombre<input name="name" required className="field w-48" /></label>
      <label className="text-xs">Categoría<select name="cat" className="field w-auto">{cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
      <label className="text-xs">Presentación<input name="pres" required className="field w-36" placeholder="Pack 6 x 2 L" /></label>
      <label className="text-xs">Unidad<select name="unit" className="field w-auto">{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
      <label className="text-xs">Unid./pack<input name="upp" defaultValue={1} className="field w-16" /></label>
      <label className="text-xs">SKU maestro<input name="sku" required pattern="[A-Za-z0-9._\-]{2,40}" className="field w-32" /></label>
      <label className="text-xs">Código de barras<input name="barcode" pattern="[0-9]{8,14}" className="field w-36" /></label>
      <label className="text-xs">IVA<select name="iva" defaultValue="10" className="field w-auto"><option value="10">10 %</option><option value="5">5 %</option><option value="0">Exento</option></select></label>
      <button disabled={busy} className="btn-ghost h-11">Crear</button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}

export function CatalogStatus({ table, id }: { table: "b2b_brands" | "b2b_products"; id: string }) {
  const { busy, save } = useSave();
  return <button disabled={busy} onClick={() => save(() => supabaseBrowser().from(table).update({ status: "activo" }).eq("id", id))} className="text-sm underline">Activar</button>;
}

export function NewCommissionRule({ distributors }: { distributors: Opt[] }) {
  const { busy, error, save } = useSave();
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
      const pct = Math.round(Number(String(f.get("pct") ?? "0").replace(",", ".")) * 100);
      save(() => supabaseBrowser().from("b2b_commission_rules").insert({
        distributor_id: String(f.get("dist") ?? "") || null, pct_bp: pct, fixed_amount: parseMoney(String(f.get("fixed") ?? ""), "PYG")?.amount ?? 0,
        starts_on: String(f.get("starts")), ends_on: String(f.get("ends") ?? "") || null,
      }), () => form.reset());
    }}>
      <label className="text-xs">Para<select name="dist" className="field w-auto"><option value="">Todos (general)</option>{distributors.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></label>
      <label className="text-xs">%<input name="pct" required className="field w-20" placeholder="2" /></label>
      <label className="text-xs">Fijo por pedido (₲)<input name="fixed" className="field w-28" /></label>
      <label className="text-xs">Desde<input name="starts" type="date" required className="field w-auto" /></label>
      <label className="text-xs">Hasta<input name="ends" type="date" className="field w-auto" /></label>
      <button disabled={busy} className="btn-ghost h-11">Crear regla</button>
      {error && <p className="w-full text-sm text-bad">{error}</p>}
    </form>
  );
}
