import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { photoUrl } from "@/lib/photo";
import { type MyOffer } from "../../Productos";
import { EditPage } from "./EditPage";

export const metadata: Metadata = { title: "Editar producto", robots: { index: false } };

/** Ficha de edición de un producto del catálogo del distribuidor. */
export default async function EditarProducto({ params, searchParams }: { params: Promise<{ offer: string }>; searchParams: Promise<{ org?: string }> }) {
  const [{ offer }, sp] = await Promise.all([params, searchParams]);
  if (!sp.org) notFound();
  const supabase = await supabaseServer();
  const [{ data: offers }, { data: brands }, { data: cats }, { data: canEdit }] = await Promise.all([
    supabase.rpc("b2b_my_offers", { p_distributor: sp.org }),
    supabase.rpc("b2b_distributor_brands", { p_distributor: sp.org }),
    supabase.from("b2b_categories").select("slug,label").order("position"),
    supabase.rpc("b2b_has_perm", { p_org: sp.org, p_perm: "catalog.manage" }),
  ]);
  const o = ((offers ?? []) as MyOffer[]).find((x) => x.offer_id === offer);
  if (!o) notFound();
  const back = `/mayoristas/distribuidor?org=${sp.org}&t=ofertas`;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={back} className="text-sm text-ink-soft hover:underline">← Catálogo/Ofertas</Link>
      <header className="flex items-center gap-3">
        {o.images[0] && <img src={photoUrl(o.images[0])} alt="" className="h-16 w-16 rounded-lg border border-line object-cover" />}
        <div>
          <p className="text-sm text-ink-soft">{o.brand_name}</p>
          <h1 className="text-2xl font-bold">{o.product_name} <span className="font-normal text-ink-soft">· {o.presentation}</span></h1>
        </div>
      </header>
      {canEdit === true ? (
        <EditPage o={o} back={back}
          brands={((brands ?? []) as { brand_id: string; brand_name: string }[]).map((b) => ({ id: b.brand_id, label: b.brand_name }))}
          categories={((cats ?? []) as { slug: string; label: string }[]).map((c) => ({ id: c.slug, label: c.label }))} />
      ) : <p className="text-ink-soft">Tu rol no permite editar productos.</p>}
    </div>
  );
}
