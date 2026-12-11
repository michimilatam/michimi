import type { Metadata } from "next";
import Link from "next/link";
import { ORG_KIND_LABEL, ORG_STATUS_LABEL, orgsMenuLabel } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { fmtDate, myOrgs } from "@/lib/b2b";

export const metadata: Metadata = { title: "Panel Mayoristas", robots: { index: false } };

export default async function Panel() {
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  const orgs = await myOrgs(supabase, u.user!.id);
  const { data: avisos } = await supabase.from("b2b_notifications").select("id,title,body,url,created_at,read_at").order("created_at", { ascending: false }).limit(15);

  const links = (o: (typeof orgs)[number]) =>
    o.kind === "minorista" ? [["Catálogo", `/mayoristas/catalogo`], ["Carrito", `/mayoristas/carrito`], ["Mis pedidos", `/mayoristas/pedidos`], ["Sucursales y equipo", `/mayoristas/comercio?org=${o.id}`]]
    : o.kind === "distribuidor" ? [["Pedidos recibidos", `/mayoristas/distribuidor?org=${o.id}`], ["Marcas y zonas", `/mayoristas/distribuidor?org=${o.id}&t=acuerdos`], ["Catálogo/Ofertas", `/mayoristas/distribuidor?org=${o.id}&t=ofertas`], ["Condiciones", `/mayoristas/distribuidor?org=${o.id}&t=condiciones`]]
    : o.kind === "fabricante" ? [["Acuerdos y cobertura", `/mayoristas/marca?org=${o.id}`]]
    : [["Administración", "/admin?t=mayoristas"]];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-bold">Mayoristas</h1>
        {orgs.length > 0 && <Link href="/mayoristas/organizacion" className="btn-ghost h-10 px-4 text-sm">{orgsMenuLabel(orgs.map((o) => o.kind))}</Link>}
      </header>
      {orgs.length === 0 && (
        <div className="rounded-card border border-dashed border-line p-8 text-center">
          <p className="text-ink-soft">Todavía no sos parte de ningún comercio, distribuidora o marca.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/mayoristas/registro?tipo=minorista" className="btn-primary">Registrar mi comercio</Link>
            <Link href="/mayoristas/registro?tipo=distribuidor" className="btn-ghost">Soy distribuidor</Link>
          </div>
        </div>
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {orgs.map((o) => (
          <li key={o.id} className="rounded-card border border-line bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold">{o.trade_name}</h2>
                <p className="text-sm text-ink-soft">{ORG_KIND_LABEL[o.kind]} · {o.legal_name}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${o.status === "aprobada" ? "bg-lima text-ink" : "bg-paper text-ink-soft"}`}>{ORG_STATUS_LABEL[o.status]}</span>
            </div>
            {o.status === "pendiente" && <p className="mt-2 text-sm text-ink-soft">{o.kind === "minorista"
              ? "Estamos revisando los datos. Mientras tanto podés ver en el Catálogo los productos que se entregan en tu departamento (los precios aparecen cuando te aprobemos) y cargar tus locales."
              : `Estamos revisando los datos. Mientras tanto podés cargar sucursales${o.kind === "distribuidor" ? " y preparar tus ofertas" : ""}.`}</p>}
            {o.kind === "minorista" && o.status === "pendiente" && <Link href="/mayoristas/catalogo" className="btn-primary mt-3 h-10 px-4 text-sm">Ver catálogo</Link>}
            {o.status_reason && o.status !== "aprobada" && <p className="mt-2 text-sm text-bad">{o.status_reason}</p>}
            <nav className="mt-3 flex flex-wrap gap-2">
              {links(o).map(([l, h]) => <Link key={h} href={h!} className="rounded-full border border-line px-3 py-1.5 text-sm font-semibold hover:border-ink">{l}</Link>)}
            </nav>
          </li>
        ))}
      </ul>
      {avisos && avisos.length > 0 && (
        <section className="rounded-card border border-line bg-card p-4">
          <h2 className="font-semibold">Avisos</h2>
          <ul className="mt-2 divide-y divide-line">
            {avisos.map((a) => (
              <li key={a.id} className="py-2">
                <Link href={a.url ?? "#"} className="block hover:underline">
                  <span className="font-medium">{a.title}</span> <span className="text-sm text-ink-soft">· {fmtDate(a.created_at)}</span>
                  <span className="block text-sm text-ink-soft">{a.body}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
