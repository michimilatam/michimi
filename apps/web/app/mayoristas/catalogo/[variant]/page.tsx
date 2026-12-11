import type { Metadata } from "next";
import Link from "next/link";
import { PRICE_SCOPE_LABEL, roundQty, type PriceScope } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { gs, myBranches } from "@/lib/b2b";
import { photoUrl } from "@/lib/photo";
import { AddToCart } from "../AddToCart";
import { PriceLock } from "../PriceLock";

export const metadata: Metadata = { title: "Producto mayorista", robots: { index: false } };

interface Item {
  offer_id: string; variant_id: string; product_name: string; presentation: string; unit: string; units_per_pack: number; barcode: string | null;
  category: string; brand_name: string; distributor_name: string; unit_price: number | null; price_scope: string | null;
  min_qty: number; multiple: number; available: boolean; lead_days: number; description: string | null; images: string[] | null; image_path: string | null; tax_rate: number;
}

/** Ficha del producto para la sucursal: fotos, datos y cada distribuidor que lo entrega, con su precio o por qué no se ve. */
export default async function Producto({ params, searchParams }: { params: Promise<{ variant: string }>; searchParams: Promise<{ sucursal?: string }> }) {
  const [{ variant }, sp] = await Promise.all([params, searchParams]);
  const supabase = await supabaseServer();
  const { current } = await myBranches(supabase, sp.sucursal);
  if (!current) return <p className="text-ink-soft">Necesitás un comercio registrado para ver productos mayoristas.</p>;
  const [{ data }, { data: org }, { data: cart }] = await Promise.all([
    supabase.rpc("b2b_catalog_item", { p_branch: current.id, p_variant: variant }),
    supabase.from("b2b_organizations").select("status").eq("id", current.org_id).maybeSingle(),
    supabase.from("b2b_carts").select("b2b_cart_items(offer_id,qty)").eq("branch_id", current.id).maybeSingle(),
  ]);
  const rows = (data ?? []) as Item[];
  const back = <Link href={`/mayoristas/catalogo?sucursal=${current.id}`} className="text-sm text-ink-soft hover:underline">← Catálogo</Link>;
  if (rows.length === 0) return <div className="space-y-3">{back}<p className="rounded-card border border-dashed border-line p-8 text-center text-ink-soft">Este producto no se entrega en tu departamento o ya no está publicado.</p></div>;
  const p = rows[0]!;
  const approved = org?.status === "aprobada";
  const priced = approved && !!current.location_verified_at;
  const imgs = (p.images?.length ? p.images : p.image_path ? [p.image_path] : []);
  const inCart = new Map(((cart?.b2b_cart_items ?? []) as { offer_id: string; qty: number }[]).map((i) => [i.offer_id, i.qty]));

  return (
    <div className="space-y-4">
      {back}
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2">
          {imgs.length ? (
            <>
              <img src={photoUrl(imgs[0]!)} alt={p.product_name} className="aspect-square w-full rounded-card border border-line bg-card object-contain" />
              {imgs.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {imgs.slice(1).map((x) => <a key={x} href={photoUrl(x)} target="_blank" rel="noopener"><img src={photoUrl(x)} alt="" className="h-20 w-20 rounded-lg border border-line object-cover" /></a>)}
                </div>
              )}
            </>
          ) : <div className="flex aspect-square w-full items-center justify-center rounded-card border border-dashed border-line text-ink-soft">Sin foto</div>}
        </div>
        <div className="space-y-3">
          <p className="text-sm font-semibold text-ink-soft">{p.brand_name}</p>
          <h1 className="text-2xl font-bold">{p.product_name}</h1>
          <p className="text-lg">{p.presentation}</p>
          {p.description && <p className="whitespace-pre-line text-ink-soft">{p.description}</p>}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-ink-soft">Se vende por</dt><dd>{p.unit}{p.units_per_pack > 1 ? ` de ${p.units_per_pack} unidades` : ""}</dd>
            {p.barcode && <><dt className="text-ink-soft">Código de barras</dt><dd className="tabular-nums">{p.barcode}</dd></>}
            <dt className="text-ink-soft">IVA</dt><dd>{p.tax_rate === 0 ? "Exento" : `${p.tax_rate} %`}</dd>
          </dl>
          {!priced && <PriceLock approved={approved} located={!!current.location_verified_at} />}
          <h2 className="pt-2 font-semibold">Quién te lo entrega en {current.name}</h2>
          <ul className="divide-y divide-line rounded-card border border-line bg-card">
            {rows.map((r) => (
              <li key={r.offer_id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{r.distributor_name}</p>
                  <p className="text-sm text-ink-soft">Llega en {r.lead_days === 0 ? "el día" : `${r.lead_days} día${r.lead_days > 1 ? "s" : ""}`}
                    {r.min_qty > 1 || r.multiple > 1 ? ` · Mínimo ${r.min_qty}${r.multiple > 1 ? `, de a ${r.multiple}` : ""}` : ""}</p>
                </div>
                {r.unit_price != null ? (
                  <>
                    <div className="text-right">
                      <p className="text-lg font-bold tabular-nums">{gs(r.unit_price)}</p>
                      <p className="text-xs text-ink-soft">{PRICE_SCOPE_LABEL[r.price_scope as PriceScope | "base"] ?? ""}</p>
                    </div>
                    {r.available ? <AddToCart branchId={current.id} offerId={r.offer_id} min={r.min_qty} multiple={r.multiple}
                      initial={inCart.get(r.offer_id) ?? roundQty(r.min_qty, r.min_qty, r.multiple)} inCart={inCart.has(r.offer_id)} />
                      : <span className="text-sm text-warn">Sin stock</span>}
                  </>
                ) : <span className="text-sm text-ink-soft">🔒 {approved ? "Precio al validar tu local" : "Precio al aprobarte"}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
