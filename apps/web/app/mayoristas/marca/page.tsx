import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { myOrgs } from "@/lib/b2b";
import { AgreementForm } from "@/components/b2b/AgreementForm";
import { RpcAction } from "@/components/b2b/RpcAction";

export const metadata: Metadata = { title: "Portal de marca", robots: { index: false } };

export default async function Marca({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  const orgs = (await myOrgs(supabase, u.user!.id)).filter((o) => o.kind === "fabricante");
  const org = orgs.find((o) => o.id === sp.org) ?? orgs[0];
  if (!org) notFound();
  const [{ data: brands }, { data: dists }, { data: terr }, { data: canManage }, { data: cov }] = await Promise.all([
    supabase.from("b2b_brands").select("id,name,status,b2b_products(id,name,status,b2b_variants(id,presentation,master_sku,status))").eq("manufacturer_id", org.id).order("name"),
    supabase.rpc("b2b_distributors_directory"),
    supabase.from("b2b_territories").select("id,name,level").eq("active", true).order("level").order("name"),
    supabase.rpc("b2b_has_perm", { p_org: org.id, p_perm: "agreements.manage" }),
    supabase.rpc("b2b_brand_coverage", { p_org: org.id }),
  ]);
  type Cov = { territory_id: string; department: string; distributors: number; active_retailers: number; buying_retailers_90d: number; open_requests: number };
  const coverage = (cov ?? []) as Cov[];
  const uncovered = coverage.filter((c) => c.distributors === 0);
  const brandIds = (brands ?? []).map((b) => b.id);
  const { data: ags } = brandIds.length
    ? await supabase.from("b2b_agreements").select("id,brand_id,distributor_id,territory_id,status,starts_on,ends_on,is_exception,exception_reason,approved_at,brand:b2b_brands(name),territory:b2b_territories(name)").in("brand_id", brandIds).order("starts_on", { ascending: false })
    : { data: [] };
  const distName = new Map(((dists ?? []) as { id: string; trade_name: string }[]).map((d) => [d.id, d.trade_name]));

  return (
    <div className="space-y-6">
      <header>
        <Link href="/mayoristas/panel" className="text-sm text-ink-soft hover:underline">← Panel</Link>
        <h1 className="text-2xl font-bold">{org.trade_name}</h1>
        {org.status !== "aprobada" && <p className="text-sm text-warn">Tu marca está en revisión.</p>}
      </header>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Marcas y catálogo maestro</h2>
        {(brands ?? []).length === 0 && <p className="text-sm text-ink-soft">Todavía no hay marcas asociadas. Escribinos para cargar tu catálogo maestro (podemos importarlo desde una planilla).</p>}
        {(brands ?? []).map((b) => (
          <details key={b.id} className="rounded-card border border-line bg-card p-4">
            <summary className="cursor-pointer font-semibold">{b.name} <span className="text-sm font-normal text-ink-soft">· {b.status} · {(b.b2b_products ?? []).length} productos</span></summary>
            <ul className="mt-2 space-y-1 text-sm">
              {(b.b2b_products ?? []).map((p) => (
                <li key={p.id}>{p.name} <span className="text-ink-soft">({p.status})</span>
                  <ul className="pl-4 text-ink-soft">{(p.b2b_variants ?? []).map((v) => <li key={v.id}>{v.presentation} · {v.master_sku}</li>)}</ul>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </section>
      {coverage.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Cobertura por departamento</h2>
          <p className="text-sm text-ink-soft">
            {uncovered.length === 0 ? "Tenés distribuidor en todos los departamentos." : `Sin distribuidor en ${uncovered.length} de ${coverage.length} departamentos: ahí ningún comercio puede comprarte.`}
            {" "}Ves totales por departamento, no las ventas de cada distribuidor.
          </p>
          <div className="overflow-x-auto rounded-card border border-line bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-ink-soft">
                <tr><th className="p-2">Departamento</th><th className="p-2 text-right">Distribuidores</th><th className="p-2 text-right">Comercios activos</th><th className="p-2 text-right">Te compraron (90 días)</th><th className="p-2 text-right">Piden tu marca</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {coverage.map((c) => (
                  <tr key={c.territory_id} className={c.distributors === 0 ? "text-bad" : ""}>
                    <td className="p-2">{c.department}</td>
                    <td className="p-2 text-right">{c.distributors === 0 ? "Sin cobertura" : c.distributors}</td>
                    <td className="p-2 text-right">{c.active_retailers}</td>
                    <td className="p-2 text-right">{c.buying_retailers_90d}</td>
                    <td className={`p-2 text-right ${c.open_requests > 0 ? "font-semibold text-warn" : ""}`}>{c.open_requests}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Distribuidores autorizados</h2>
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(ags ?? []).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><b>{(a.brand as unknown as { name: string }).name}</b> · {distName.get(a.distributor_id) ?? "Distribuidor"} · {(a.territory as unknown as { name: string }).name} · {a.status}{a.is_exception ? ` · excepción${a.approved_at ? " aprobada" : " sin aprobar"}` : " · exclusivo"} · {a.starts_on}{a.ends_on ? ` a ${a.ends_on}` : ""}</span>
              {canManage && a.status === "borrador" && (
                <RpcAction fn="b2b_save_agreement" label="Activar" tone="primary" args={{ p_id: a.id, p_brand: a.brand_id, p_distributor: a.distributor_id, p_territory: a.territory_id, p_starts: a.starts_on, p_ends: a.ends_on, p_status: "activo", p_is_exception: a.is_exception, p_reason: a.exception_reason, p_channel: "tradicional" }} />
              )}
              {canManage && a.status === "activo" && (
                <RpcAction fn="b2b_save_agreement" label="Suspender" tone="bad" args={{ p_id: a.id, p_brand: a.brand_id, p_distributor: a.distributor_id, p_territory: a.territory_id, p_starts: a.starts_on, p_ends: a.ends_on, p_status: "suspendido", p_is_exception: a.is_exception, p_reason: a.exception_reason, p_channel: "tradicional" }} />
              )}
            </li>
          ))}
          {(ags ?? []).length === 0 && <li className="p-4 text-sm text-ink-soft">Sin acuerdos.</li>}
        </ul>
        {canManage && (
          <AgreementForm brands={(brands ?? []).filter((b) => b.status === "activo").map((b) => ({ id: b.id, label: b.name }))}
            distributors={((dists ?? []) as { id: string; trade_name: string }[]).map((d) => ({ id: d.id, label: d.trade_name }))}
            territories={(terr ?? []).map((t) => ({ id: t.id, label: t.level === "pais" ? `${t.name} (todo el país)` : t.name }))} />
        )}
      </section>
    </div>
  );
}
