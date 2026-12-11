import type { Metadata } from "next";
import Link from "next/link";
import { PRICE_SCOPE_LABEL, roundQty, type PriceScope } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { gs, myBranches } from "@/lib/b2b";
import { photoUrl } from "@/lib/photo";
import { PriceLock } from "./PriceLock";
import { AddToCart, AskCoverage } from "./AddToCart";

export const metadata: Metadata = { title: "Catálogo mayorista", robots: { index: false } };

interface Row {
  offer_id: string; variant_id: string; product_name: string; presentation: string; units_per_pack: number; image_path: string | null; category: string;
  brand_id: string; brand_name: string; distributor_name: string; unit_price: number | null; price_scope: string | null;
  min_qty: number; multiple: number; available: boolean; stock_qty: number | null; lead_days: number;
}

type SP = Promise<{ sucursal?: string; q?: string; cat?: string; marca?: string }>;

export default async function Catalogo({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { branches, current } = await myBranches(supabase, sp.sucursal);
  if (!current) {
    return (
      <div className="rounded-card border border-dashed border-line p-8 text-center">
        <p className="text-ink-soft">Para ver el catálogo cargá primero tu local con su dirección: así sabemos en qué departamento estás y qué distribuidores te entregan.</p>
        <Link href="/mayoristas/comercio" className="btn-primary mt-4">Cargar mi local</Link>
      </div>
    );
  }
  const [{ data: cats }, catalog, coverage, { data: cart }, { data: org }] = await Promise.all([
    supabase.from("b2b_categories").select("slug,label").order("position"),
    supabase.rpc("b2b_catalog", { p_branch: current.id, p_q: sp.q || null, p_category: sp.cat || null, p_brand: sp.marca || null, p_limit: 120 }),
    supabase.rpc("b2b_coverage", { p_branch: current.id }),
    supabase.from("b2b_carts").select("id,b2b_cart_items(offer_id,qty)").eq("branch_id", current.id).maybeSingle(),
    supabase.from("b2b_organizations").select("status").eq("id", current.org_id).maybeSingle(),
  ]);
  const approved = org?.status === "aprobada";
  const priced = approved && !!current.location_verified_at;
  const rows = (catalog.data ?? []) as Row[];
  const inCart = new Map(((cart?.b2b_cart_items ?? []) as { offer_id: string; qty: number }[]).map((i) => [i.offer_id, i.qty]));
  const uncovered = ((coverage.data ?? []) as { brand_id: string; brand_name: string; covered: boolean }[]).filter((b) => !b.covered);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Catálogo mayorista</h1>
          <p className="text-sm text-ink-soft">Precios y marcas para <b>{current.name}</b> ({current.city}). Cambian según la sucursal.</p>
        </div>
        <Link href={`/mayoristas/carrito?sucursal=${current.id}`} className="btn-primary h-10 px-4 text-sm">Carrito{inCart.size ? ` (${inCart.size})` : ""}</Link>
      </header>

      <form className="flex flex-wrap gap-2">
        {branches.length > 1 && (
          <select name="sucursal" defaultValue={current.id} className="field w-auto" aria-label="Sucursal">
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        {branches.length === 1 && <input type="hidden" name="sucursal" value={current.id} />}
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Producto, marca o código de barras" className="field min-w-0 flex-1" aria-label="Buscar" />
        <select name="cat" defaultValue={sp.cat ?? ""} className="field w-auto" aria-label="Categoría">
          <option value="">Todas las categorías</option>
          {(cats ?? []).map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
        </select>
        <button className="btn-ghost">Buscar</button>
      </form>

      {!priced && <PriceLock approved={approved} located={!!current.location_verified_at} />}

      {rows.length === 0 && (
        <p className="rounded-card border border-dashed border-line p-8 text-center text-ink-soft">
          {sp.q || sp.cat ? "No encontramos productos con esa búsqueda para tu sucursal." : `Todavía ningún distribuidor cargó productos para ${current.region}. Apenas uno lo haga, los vas a ver acá.`}
        </p>
      )}

      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {rows.map((r) => (
          <li key={r.offer_id} className="flex flex-wrap items-center gap-3 p-3">
            <Link href={`/mayoristas/catalogo/${r.variant_id}?sucursal=${current.id}`} className="shrink-0">
              {r.image_path ? <img src={photoUrl(r.image_path)} alt="" className="h-16 w-16 rounded-lg border border-line object-cover" />
                : <span className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-line text-[10px] text-ink-soft">Sin foto</span>}
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={`/mayoristas/catalogo/${r.variant_id}?sucursal=${current.id}`} className="font-semibold hover:underline">{r.product_name} <span className="font-normal text-ink-soft">· {r.presentation}</span></Link>
              <p className="text-sm text-ink-soft">
                {r.brand_name} · Distribuye <b>{r.distributor_name}</b> · Llega en {r.lead_days === 0 ? "el día" : `${r.lead_days} día${r.lead_days > 1 ? "s" : ""}`}
                {r.min_qty > 1 || r.multiple > 1 ? ` · Mínimo ${r.min_qty}${r.multiple > 1 ? `, de a ${r.multiple}` : ""}` : ""}
              </p>
            </div>
            <div className="text-right">
              {r.unit_price != null ? (
                <>
                  <p className="text-lg font-bold tabular-nums">{gs(r.unit_price)}</p>
                  <p className="text-xs text-ink-soft">{PRICE_SCOPE_LABEL[r.price_scope as PriceScope | "base"] ?? ""}</p>
                </>
              ) : <Link href={`/mayoristas/catalogo/${r.variant_id}?sucursal=${current.id}`} className="text-sm text-ink-soft underline">🔒 {approved ? "Precio al validar tu local" : "Precio al aprobarte"}</Link>}
            </div>
            {r.unit_price == null ? null : r.available ? (
              <AddToCart branchId={current.id} offerId={r.offer_id} min={r.min_qty} multiple={r.multiple}
                initial={inCart.get(r.offer_id) ?? roundQty(r.min_qty, r.min_qty, r.multiple)} inCart={inCart.has(r.offer_id)} />
            ) : <span className="text-sm text-warn">Sin stock</span>}
          </li>
        ))}
      </ul>

      {priced && uncovered.length > 0 && (
        <section className="rounded-card border border-line bg-card p-4">
          <h2 className="font-semibold">Marcas sin cobertura en tu zona</h2>
          <p className="text-sm text-ink-soft">Todavía no hay un distribuidor autorizado para tu sucursal. Pedila y le avisamos a la marca.</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {uncovered.map((b) => <li key={b.brand_id}><AskCoverage branchId={current.id} brandId={b.brand_id} name={b.brand_name} /></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
