"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, parseMoney } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";
import { PhotoPicker, UNITS, uploadProductPhotos } from "./Productos";

export type Dept = { id: string; name: string };
export type MyBrand = { brand_id: string; brand_name: string; departments: string[] | null; pending: boolean | null; signed: boolean | null };
type Cat = { slug: string; label: string };

/**
 * Herramienta del distribuidor: qué marcas maneja y en qué departamentos entrega cada una.
 * Los productos de una marca solo los ven los comercios de los departamentos marcados.
 */
export function BrandCoverage({ orgId, brands, depts, canEdit, approved }: { orgId: string; brands: MyBrand[]; depts: Dept[]; canEdit: boolean; approved: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState<MyBrand[]>([]);
  const all = [...brands, ...extra.filter((e) => !brands.some((b) => b.brand_id === e.brand_id))];

  async function addBrand() {
    if (!name.trim()) return;
    setBusy(true); setError(null);
    const { data, error } = await supabaseBrowser().rpc("b2b_find_or_create_brand", { p_distributor: orgId, p_name: name });
    setBusy(false);
    if (error || !data) return setError(b2bErrorMessage(error?.message));
    setExtra([...extra, { brand_id: data as string, brand_name: name.trim(), departments: [], pending: false, signed: false }]);
    setName("");
  }

  return (
    <section className="space-y-3">
      <p className="text-sm text-ink-soft">Marcá en qué departamentos entregás cada marca. Tus productos de esa marca solo los ven los comercios de esos departamentos.</p>
      {!approved && <p className="rounded-card border border-warn bg-card p-3 text-sm">Tu distribuidora está en revisión: lo que cargues queda guardado y se activa cuando la aprobemos.</p>}
      {all.length === 0 && <p className="rounded-card border border-dashed border-line p-6 text-center text-sm text-ink-soft">Todavía no cargaste marcas. Empezá por la que más vendés.</p>}
      {all.map((b) => <BrandRow key={b.brand_id} orgId={orgId} b={b} depts={depts} canEdit={canEdit} onSaved={() => router.refresh()} />)}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-card p-4">
          <label className="min-w-56 flex-1 text-sm font-semibold">Agregar una marca que manejás
            <input value={name} onChange={(e) => setName(e.target.value)} className="field mt-1" placeholder="Ej.: Coca-Cola, Doña Ofelia, Kurosu" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addBrand(); } }} />
          </label>
          <button type="button" onClick={addBrand} disabled={busy || !name.trim()} className="btn-primary">{busy ? "…" : "Agregar marca"}</button>
          {error && <p role="alert" className="w-full text-sm text-bad">{error}</p>}
        </div>
      )}
    </section>
  );
}

function BrandRow({ orgId, b, depts, canEdit, onSaved }: { orgId: string; b: MyBrand; depts: Dept[]; canEdit: boolean; onSaved: () => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set(b.departments ?? []));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirty = [...sel].sort().join() !== [...(b.departments ?? [])].sort().join();
  const toggle = (id: string) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setSel(n); setMsg(null); };
  async function save() {
    setBusy(true); setMsg(null);
    const { error } = await supabaseBrowser().rpc("b2b_set_brand_departments", { p_distributor: orgId, p_brand: b.brand_id, p_departments: [...sel] });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: b2bErrorMessage(error.message) });
    setMsg({ ok: true, text: sel.size ? "Guardado." : "Guardado: esta marca no se muestra en ningún departamento." });
    onSaved();
  }
  return (
    <div className="space-y-2 rounded-card border border-line bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{b.brand_name}</h3>
        <span className="text-sm text-ink-soft">{sel.size === 0 ? "Sin departamentos" : sel.size === depts.length ? "Todo el país" : `${sel.size} departamento${sel.size === 1 ? "" : "s"}`}{b.signed ? " · con acuerdo de la marca" : ""}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {canEdit && <button type="button" onClick={() => setSel(sel.size === depts.length ? new Set() : new Set(depts.map((d) => d.id)))} className="rounded-full border border-ink px-3 py-1 text-sm font-semibold">{sel.size === depts.length ? "Quitar todos" : "Todo el país"}</button>}
        {depts.map((d) => (
          <button key={d.id} type="button" disabled={!canEdit} aria-pressed={sel.has(d.id)} onClick={() => toggle(d.id)}
            className={`rounded-full border px-3 py-1 text-sm ${sel.has(d.id) ? "border-ink bg-ink text-lima" : "border-line bg-paper"}`}>{d.name}</button>
        ))}
      </div>
      {canEdit && dirty && <button type="button" onClick={save} disabled={busy} className="btn-primary h-10 px-4 text-sm">{busy ? "Guardando…" : "Guardar departamentos"}</button>}
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-ok" : "text-bad"}`}>{msg.text}</p>}
    </div>
  );
}


/** El distribuidor carga un producto nuevo a su catálogo: queda publicado al instante. */
export function CreateProduct({ orgId, brands, categories }: { orgId: string; brands: { id: string; name: string }[]; categories: Cat[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  if (!open) return <button onClick={() => setOpen(true)} className="btn-primary">+ Cargar un producto nuevo</button>;
  if (brands.length === 0) return <p className="rounded-card border border-warn bg-card p-4 text-sm">Primero agregá en “Marcas y zonas” la marca del producto y los departamentos donde la entregás.</p>;
  return (
    <form className="space-y-3 rounded-card border border-line bg-card p-4" onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const f = new FormData(form);
      const price = parseMoney(String(f.get("price") ?? ""), "PYG")?.amount;
      if (!price) return setError("Escribí el precio en guaraníes.");
      setBusy(true); setError(null); setOk(false);
      const n = (k: string, d: number) => Number(String(f.get(k) ?? "").replace(/\D/g, "")) || d;
      const args = {
        p_brand: String(f.get("brand")), p_name: String(f.get("name") ?? ""), p_category: String(f.get("category")),
        p_presentation: String(f.get("presentation") ?? ""), p_unit: String(f.get("unit")), p_units_per_pack: n("units", 1),
        p_barcode: String(f.get("barcode") ?? "") || null, p_tax_rate: Number(f.get("tax")), p_price: price,
        p_min: n("min", 1), p_multiple: n("mult", 1), p_sku: String(f.get("sku") ?? "") || null,
      };
      const sb = supabaseBrowser();
      const { data: offerId, error } = await sb.rpc("b2b_create_product", { p_distributor: orgId, ...args });
      if (error || !offerId) { setBusy(false); return setError(b2bErrorMessage(error?.message)); }
      if (files.length) {
        const up = await uploadProductPhotos(files);
        if (up.paths.length) {
          const { p_brand, p_name, p_category, p_presentation, p_unit, p_units_per_pack, p_barcode, p_tax_rate, p_price, p_min, p_multiple, p_sku } = args;
          await sb.rpc("b2b_update_product", { p_offer: offerId, p_brand, p_name, p_description: null, p_category, p_presentation, p_unit, p_units_per_pack,
            p_barcode, p_tax_rate, p_images: up.paths, p_price, p_min, p_multiple, p_stock: null, p_sku, p_status: "publicada" });
        }
      }
      setBusy(false);
      form.reset(); setFiles([]); setOk(true); router.refresh();
    }}>
      <h2 className="font-semibold">Cargar un producto nuevo</h2>
      <p className="text-sm text-ink-soft">Queda publicado al guardar. Lo ven los comercios de los departamentos donde entregás esa marca. Si ponés el código de barras y el producto ya existe en Michimi, usamos ese mismo producto.</p>
      <PhotoPicker kept={kept} setKept={setKept} files={files} setFiles={setFiles} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Marca<select name="brand" required defaultValue="" className="field mt-1"><option value="" disabled>Elegí la marca</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="text-sm font-semibold">Categoría<select name="category" required defaultValue="" className="field mt-1"><option value="" disabled>Elegí la categoría</option>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}</select></label>
        <label className="text-sm font-semibold">Nombre del producto<input name="name" className="field mt-1" placeholder="Gaseosa cola" /></label>
        <label className="text-sm font-semibold">Presentación<input name="presentation" className="field mt-1" placeholder="Botella 2 L" /></label>
        <label className="text-sm font-semibold">Se vende por<select name="unit" className="field mt-1">{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
        <label className="text-sm font-semibold">Unidades por bulto<input name="units" inputMode="numeric" defaultValue={1} className="field mt-1" /></label>
        <label className="text-sm font-semibold">Código de barras <span className="font-normal text-ink-soft">(opcional)</span><input name="barcode" inputMode="numeric" className="field mt-1" placeholder="7790000000017" /></label>
        <label className="text-sm font-semibold">IVA<select name="tax" defaultValue="10" className="field mt-1"><option value="10">10 %</option><option value="5">5 %</option><option value="0">Exento</option></select></label>
        <label className="text-sm font-semibold">Precio de lista ₲ (IVA incluido)<input name="price" required inputMode="numeric" className="field mt-1" placeholder="12.500" /></label>
        <label className="text-sm font-semibold">Tu código <span className="font-normal text-ink-soft">(opcional)</span><input name="sku" className="field mt-1" /></label>
        <label className="text-sm font-semibold">Mínimo por pedido<input name="min" inputMode="numeric" defaultValue={1} className="field mt-1" /></label>
        <label className="text-sm font-semibold">Se vende de a<input name="mult" inputMode="numeric" defaultValue={1} className="field mt-1" /></label>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {ok && <p role="status" className="text-sm text-ok">Producto publicado. Podés cargar otro.</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Publicar producto"}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost">Cerrar</button>
      </div>
    </form>
  );
}
