"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage, parseMoney } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";
import { gs } from "@/lib/b2b";
import { photoUrl } from "@/lib/photo";
import { isImageFile, prepareImage } from "@/lib/image";

export interface MyOffer {
  offer_id: string; variant_id: string; product_name: string; description: string | null; category: string;
  brand_id: string; brand_name: string; presentation: string; unit: string; units_per_pack: number; barcode: string | null;
  tax_rate: number; images: string[]; master_sku: string; distributor_sku: string | null; base_price: number;
  min_qty: number; multiple: number; stock_qty: number | null; status: string; can_edit_product: boolean;
}
type Opt = { id: string; label: string };

export const UNITS = ["unidad", "pack", "caja", "fardo", "bolsa", "kg", "litro", "docena", "display"] as const;
export const MAX_FOTOS = 8;
const STATUS_LABEL: Record<string, string> = { publicada: "Publicada", pausada: "Pausada", borrador: "Borrador" };
const money = (v: string) => parseMoney(v, "PYG")?.amount ?? null;
const int = (v: string, d: number) => { const n = Number(v.replace(/\D/g, "")); return v.trim() !== "" && Number.isFinite(n) ? n : d; };

/** Sube las fotos a la carpeta del usuario (listing-photos/<uid>/b2b/...) y devuelve las rutas. */
export async function uploadProductPhotos(files: File[]): Promise<{ paths: string[]; failed: number }> {
  const sb = supabaseBrowser();
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return { paths: [], failed: files.length };
  const paths: string[] = [];
  let failed = 0;
  for (const f of files) {
    const path = `${u.user.id}/b2b/${crypto.randomUUID()}.jpg`;
    const up = await sb.storage.from("listing-photos").upload(path, f, { contentType: "image/jpeg", cacheControl: "31536000" });
    if (up.error) failed++; else paths.push(path);
  }
  return { paths, failed };
}

/** Selector de fotos: muestra las actuales (se pueden quitar o pasar a primera) y las nuevas a subir. */
export function PhotoPicker({ kept, setKept, files, setFiles }: { kept: string[]; setKept: (v: string[]) => void; files: File[]; setFiles: (v: File[]) => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(0);
  const room = MAX_FOTOS - kept.length - files.length;
  async function add(list: FileList | null) {
    if (!list) return;
    setErr(null);
    const picked = Array.from(list).filter(isImageFile).slice(0, room);
    if (picked.length < list.length) setErr(`Solo imágenes, hasta ${MAX_FOTOS} fotos por producto.`);
    setBusy((n) => n + picked.length);
    const out: File[] = [];
    for (const f of picked) {
      try { out.push(await prepareImage(f)); } catch { setErr(`No pudimos leer "${f.name}". Probá con otra foto.`); }
      setBusy((n) => n - 1);
    }
    setFiles([...files, ...out]);
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Fotos <span className="font-normal text-ink-soft">(la primera es la que ven en el catálogo)</span></p>
      <div className="flex flex-wrap gap-2">
        {kept.map((p, i) => (
          <div key={p} className="relative">
            <img src={photoUrl(p)} alt="" className="h-20 w-20 rounded-lg border border-line object-cover" />
            <button type="button" aria-label="Quitar foto" onClick={() => setKept(kept.filter((x) => x !== p))} className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-ink text-xs text-white">✕</button>
            {i > 0 && <button type="button" onClick={() => setKept([p, ...kept.filter((x) => x !== p)])} className="absolute bottom-0 left-0 right-0 rounded-b-lg bg-ink/70 text-[11px] text-white">Primera</button>}
          </div>
        ))}
        {files.map((f, i) => (
          <div key={`${f.name}-${i}`} className="relative">
            <img src={URL.createObjectURL(f)} alt="" className="h-20 w-20 rounded-lg border border-lima object-cover" />
            <button type="button" aria-label="Quitar foto" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-ink text-xs text-white">✕</button>
          </div>
        ))}
        {room > 0 && (
          <label className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-ink text-center text-xs font-semibold">
            {busy ? "…" : "+ Agregar fotos"}
            <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </label>
        )}
      </div>
      {err && <p role="alert" className="text-sm text-bad">{err}</p>}
    </div>
  );
}

/** Catálogo del distribuidor: filtros por marca, categoría y texto; editar todo y borrar. */
export function ProductList({ offers, brands, categories, canEdit }: { offers: MyOffer[]; brands: Opt[]; categories: Opt[]; canEdit: boolean }) {
  const [brand, setBrand] = useState("");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const catLabel = useMemo(() => new Map(categories.map((c) => [c.id, c.label])), [categories]);
  const usedBrands = useMemo(() => [...new Map(offers.map((o) => [o.brand_id, o.brand_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [offers]);
  const usedCats = useMemo(() => [...new Set(offers.map((o) => o.category))], [offers]);
  const shown = offers.filter((o) => (!brand || o.brand_id === brand) && (!cat || o.category === cat)
    && (!q || `${o.product_name} ${o.presentation} ${o.brand_name} ${o.barcode ?? ""} ${o.distributor_sku ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar producto, código o SKU" className="field min-w-0 flex-1" aria-label="Buscar" />
        <select value={brand} onChange={(e) => setBrand(e.target.value)} className="field w-auto" aria-label="Marca">
          <option value="">Todas las marcas</option>
          {usedBrands.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="field w-auto" aria-label="Categoría">
          <option value="">Todas las categorías</option>
          {usedCats.map((c) => <option key={c} value={c}>{catLabel.get(c) ?? c}</option>)}
        </select>
      </div>
      <p className="text-sm text-ink-soft">{shown.length} de {offers.length} producto{offers.length === 1 ? "" : "s"}</p>
      {offers.length === 0 && <p className="rounded-card border border-dashed border-line p-6 text-center text-sm text-ink-soft">Todavía no tenés productos en tu catálogo.</p>}
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {shown.map((o) => <ProductRow key={o.offer_id} o={o} brands={brands} categories={categories} catLabel={catLabel.get(o.category) ?? o.category} canEdit={canEdit} />)}
      </ul>
    </section>
  );
}

function ProductRow({ o, brands, categories, catLabel, canEdit }: { o: MyOffer; brands: Opt[]; categories: Opt[]; catLabel: string; canEdit: boolean }) {
  const [mode, setMode] = useState<"ver" | "editar" | "borrar">("ver");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true); setError(null);
    const sb = supabaseBrowser();
    const { data, error } = await sb.rpc("b2b_delete_offer", { p_offer: o.offer_id });
    if (error) { setBusy(false); return setError(b2bErrorMessage(error.message)); }
    const imgs = ((data as { images?: string[] } | null)?.images ?? []);
    if (imgs.length) await sb.storage.from("listing-photos").remove(imgs);   // solo borra las que subió este usuario
    setBusy(false);
    router.refresh();
  }

  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-3">
        {o.images[0] ? <img src={photoUrl(o.images[0])} alt="" className="h-14 w-14 rounded-lg border border-line object-cover" />
          : <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-line text-[10px] text-ink-soft">Sin foto</div>}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{o.product_name} <span className="font-normal text-ink-soft">· {o.presentation}</span></p>
          <p className="text-sm text-ink-soft">{o.brand_name} · {catLabel} · {o.distributor_sku || o.master_sku}{o.barcode ? ` · ${o.barcode}` : ""}</p>
        </div>
        <div className="text-right text-sm">
          <p className="text-base font-bold tabular-nums">{gs(o.base_price)}</p>
          <p className="text-ink-soft">mín. {o.min_qty}{o.multiple > 1 ? ` de a ${o.multiple}` : ""} · stock {o.stock_qty ?? "—"}</p>
          <p className={o.status === "publicada" ? "text-ok" : "text-warn"}>{STATUS_LABEL[o.status] ?? o.status}</p>
        </div>
        {canEdit && mode === "ver" && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode("editar")} className="btn-ghost h-10 px-4 text-sm">Editar</button>
            <button type="button" onClick={() => setMode("borrar")} className="btn-ghost h-10 px-4 text-sm text-bad">Borrar</button>
          </div>
        )}
      </div>
      {mode === "borrar" && (
        <div className="flex flex-wrap items-center gap-2 rounded-card border border-bad p-3 text-sm">
          <span className="flex-1">¿Borrar “{o.product_name}” de tu catálogo? Los comercios dejan de verlo. Los pedidos anteriores no cambian.</span>
          <button type="button" onClick={remove} disabled={busy} className="btn-base bg-bad text-white">{busy ? "Borrando…" : "Sí, borrar"}</button>
          <button type="button" onClick={() => setMode("ver")} className="btn-ghost">Cancelar</button>
          {error && <p role="alert" className="w-full text-bad">{error}</p>}
        </div>
      )}
      {mode === "editar" && <EditProduct o={o} brands={brands} categories={categories} onDone={() => { setMode("ver"); router.refresh(); }} onCancel={() => setMode("ver")} />}
    </li>
  );
}

function EditProduct({ o, brands, categories, onDone, onCancel }: { o: MyOffer; brands: Opt[]; categories: Opt[]; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({
    name: o.product_name, description: o.description ?? "", category: o.category, brand: o.brand_id, presentation: o.presentation, unit: o.unit,
    units: String(o.units_per_pack), barcode: o.barcode ?? "", tax: String(o.tax_rate), price: o.base_price.toLocaleString("es-PY"),
    min: String(o.min_qty), mult: String(o.multiple), stock: o.stock_qty == null ? "" : String(o.stock_qty), sku: o.distributor_sku ?? "",
    status: o.status === "pausada" ? "pausada" : "publicada",
  });
  const [kept, setKept] = useState<string[]>(o.images);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const own = o.can_edit_product;
  const brandOpts = brands.some((b) => b.id === o.brand_id) ? brands : [{ id: o.brand_id, label: o.brand_name }, ...brands];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const price = money(f.price);
    if (!price) return setError("Escribí el precio en guaraníes.");
    setBusy(true); setError(null);
    let images = kept;
    if (own && files.length) {
      const up = await uploadProductPhotos(files);
      images = [...kept, ...up.paths];
      if (up.failed) setError(`${up.failed} foto${up.failed > 1 ? "s" : ""} no se pudo subir.`);
    }
    const { error } = await supabaseBrowser().rpc("b2b_update_product", {
      p_offer: o.offer_id, p_brand: f.brand, p_name: f.name, p_description: f.description, p_category: f.category,
      p_presentation: f.presentation, p_unit: f.unit, p_units_per_pack: int(f.units, 1), p_barcode: f.barcode || null,
      p_tax_rate: Number(f.tax), p_images: images, p_price: price, p_min: int(f.min, 1), p_multiple: int(f.mult, 1),
      p_stock: f.stock.trim() === "" ? null : int(f.stock, 0), p_sku: f.sku || null, p_status: f.status,
    });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    const removed = o.images.filter((p) => !images.includes(p));
    if (own && removed.length) await supabaseBrowser().storage.from("listing-photos").remove(removed);
    onDone();
  }

  const dis = !own;
  return (
    <form onSubmit={save} className="space-y-3 rounded-card border border-line bg-paper p-4">
      {!own && <p className="rounded-card border border-warn bg-card p-3 text-sm">Este producto también lo vende otro distribuidor o lo administra la marca: podés cambiar tu precio, stock, mínimo y estado. Nombre, fotos y datos del producto no.</p>}
      {own && <PhotoPicker kept={kept} setKept={setKept} files={files} setFiles={setFiles} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Nombre del producto<input value={f.name} onChange={set("name")} disabled={dis} className="field mt-1" /></label>
        <label className="text-sm font-semibold">Presentación<input value={f.presentation} onChange={set("presentation")} disabled={dis} className="field mt-1" /></label>
        <label className="text-sm font-semibold">Marca<select value={f.brand} onChange={set("brand")} disabled={dis} className="field mt-1">{brandOpts.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
        <label className="text-sm font-semibold">Categoría<select value={f.category} onChange={set("category")} disabled={dis} className="field mt-1">{categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
        <label className="text-sm font-semibold sm:col-span-2">Descripción <span className="font-normal text-ink-soft">(opcional)</span><textarea value={f.description} onChange={set("description")} disabled={dis} rows={2} className="field mt-1 h-auto py-2" /></label>
        <label className="text-sm font-semibold">Se vende por<select value={f.unit} onChange={set("unit")} disabled={dis} className="field mt-1">{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
        <label className="text-sm font-semibold">Unidades por bulto<input value={f.units} onChange={set("units")} disabled={dis} inputMode="numeric" className="field mt-1" /></label>
        <label className="text-sm font-semibold">Código de barras<input value={f.barcode} onChange={set("barcode")} disabled={dis} inputMode="numeric" className="field mt-1" /></label>
        <label className="text-sm font-semibold">IVA<select value={f.tax} onChange={set("tax")} disabled={dis} className="field mt-1"><option value="10">10 %</option><option value="5">5 %</option><option value="0">Exento</option></select></label>
        <label className="text-sm font-semibold">Precio de lista ₲ (IVA incluido)<input value={f.price} onChange={set("price")} inputMode="numeric" className="field mt-1" /></label>
        <label className="text-sm font-semibold">Stock <span className="font-normal text-ink-soft">(vacío = no informo)</span><input value={f.stock} onChange={set("stock")} inputMode="numeric" className="field mt-1" /></label>
        <label className="text-sm font-semibold">Mínimo por pedido<input value={f.min} onChange={set("min")} inputMode="numeric" className="field mt-1" /></label>
        <label className="text-sm font-semibold">Se vende de a<input value={f.mult} onChange={set("mult")} inputMode="numeric" className="field mt-1" /></label>
        <label className="text-sm font-semibold">Tu código <span className="font-normal text-ink-soft">(opcional)</span><input value={f.sku} onChange={set("sku")} className="field mt-1" /></label>
        <label className="text-sm font-semibold">Estado<select value={f.status} onChange={set("status")} className="field mt-1"><option value="publicada">Publicada (los comercios la ven)</option><option value="pausada">Pausada (no la ven)</option></select></label>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar cambios"}</button>
        <button type="button" onClick={onCancel} className="btn-ghost">Cancelar</button>
      </div>
    </form>
  );
}
