import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ORG_KIND_LABEL, ORG_STATUS_LABEL, orgDocLabel, orgsMenuLabel, RETAIL_TYPES } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { myOrgs } from "@/lib/b2b";
import { OrgForm } from "../comercio/Forms";

export const metadata: Metadata = { title: "Mis datos en Mayoristas", robots: { index: false } };

/** Desde el menú de la cuenta: editar los datos de cada organización (comercio, distribuidora o marca) registrada en Mayoristas. */
export default async function Organizacion() {
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) redirect("/ingresar?next=/mayoristas/organizacion");
  const orgs = await myOrgs(supabase, u.user.id);
  if (orgs.length === 0) redirect("/mayoristas/registro?tipo=minorista");
  const [{ data: rows }, perms] = await Promise.all([
    supabase.from("b2b_organizations").select("id,kind,legal_name,trade_name,ruc,ruc_dv,ci,phone,email,retail_type").in("id", orgs.map((o) => o.id)),
    Promise.all(orgs.map(async (o) => [o.id, (await supabase.rpc("b2b_has_perm", { p_org: o.id, p_perm: "org.manage" })).data === true] as const)),
  ]);
  const canManage = new Map(perms);
  return (
    <div className="space-y-6">
      <header>
        <Link href="/mayoristas/panel" className="text-sm text-ink-soft hover:underline">← Panel de Mayoristas</Link>
        <h1 className="text-2xl font-bold">{orgsMenuLabel(orgs.map((o) => o.kind))}</h1>
      </header>
      {orgs.map((o) => {
        const r = (rows ?? []).find((x) => x.id === o.id);
        if (!r) return null;
        const admin = canManage.get(o.id) === true;
        return (
          <section key={o.id} className="space-y-3 rounded-card border border-line bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold">{o.trade_name} <span className="text-sm font-normal text-ink-soft">· {ORG_KIND_LABEL[o.kind]}</span></h2>
              <span className="text-sm text-ink-soft">{ORG_STATUS_LABEL[o.status]}</span>
            </div>
            <p className="text-sm text-ink-soft">{r.legal_name} · {orgDocLabel(r)}. Para cambiar la razón social, el RUC o la cédula escribinos.</p>
            {admin ? <OrgForm org={r} retailTypes={RETAIL_TYPES} /> : <p className="text-sm text-ink-soft">Solo el dueño o un administrador puede cambiar estos datos.</p>}
            {o.kind === "minorista" && <Link href={`/mayoristas/comercio?org=${o.id}`} className="btn-ghost inline-flex">Mis locales, ubicación en el mapa y equipo</Link>}
            {o.kind === "distribuidor" && <Link href={`/mayoristas/distribuidor?org=${o.id}&t=condiciones`} className="btn-ghost inline-flex">Condiciones de venta y medios de pago</Link>}
          </section>
        );
      })}
    </div>
  );
}
