import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { COUNTRIES, orgDocLabel, RETAIL_TYPES, roleLabel } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { myOrgs } from "@/lib/b2b";
import { BranchForm, EditBranch, OrgForm, AddMember } from "./Forms";
import { RpcAction } from "@/components/b2b/RpcAction";

export const metadata: Metadata = { title: "Mi comercio", robots: { index: false } };

export default async function Comercio({ searchParams }: { searchParams: Promise<{ org?: string; nuevo?: string }> }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  const orgs = (await myOrgs(supabase, u.user!.id)).filter((o) => o.kind === "minorista");
  const org = orgs.find((o) => o.id === sp.org) ?? orgs[0];
  if (!org) notFound();
  const canManage = org.roles.some((r) => ["retailer_owner", "retailer_admin"].includes(r));
  const regions = [...COUNTRIES.PY.regions];
  const [{ data: branches }, { data: members }, { data: full }] = await Promise.all([
    supabase.from("b2b_branches").select("id,name,address,region,city,neighborhood,opening_hours,contact_name,contact_phone,delivery_notes,lat,lng,location_verified_at,location_check,active").eq("org_id", org.id).order("created_at"),
    supabase.from("b2b_members").select("user_id,role,branch_id,profile:profiles(display_name)").eq("org_id", org.id),
    supabase.from("b2b_organizations").select("id,kind,legal_name,trade_name,ruc,ruc_dv,ci,phone,email,retail_type").eq("id", org.id).single(),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <Link href="/mayoristas/panel" className="text-sm text-ink-soft hover:underline">← Panel</Link>
        <h1 className="text-2xl font-bold">{org.trade_name}</h1>
      </header>
      {sp.nuevo && (
        <p className="rounded-card border border-lima-deep bg-card p-4 text-sm">
          Paso 2 de 2 · ¡Listo el registro! Ahora cargá tu local y marcalo en el mapa: con la ubicación sabemos qué distribuidores te llegan y qué precios te tocan.
        </p>
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Mis locales</h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {(branches ?? []).map((b) => (
            <li key={b.id} className="rounded-card border border-line bg-card p-4">
              <p className="font-semibold">{b.name}</p>
              <p className="text-sm text-ink-soft">{b.address} · {b.city}, {b.region}</p>
              <p className={`mt-2 text-sm ${b.location_verified_at ? "text-ok" : "text-warn"}`}>
                {b.location_verified_at ? "Ubicación validada: ya podés comprar." : b.location_check === "otro_departamento" ? `El punto del GPS no cae en ${b.region}. Lo revisamos a mano; si el departamento está mal, corregilo y se valida solo.` : "Ubicación en revisión. Te avisamos cuando puedas comprar."}
              </p>
              {b.location_verified_at && <Link href={`/mayoristas/catalogo?sucursal=${b.id}`} className="mt-2 inline-block text-sm font-semibold underline">Ver catálogo de este local</Link>}
              {canManage && <EditBranch orgId={org.id} regions={regions} branch={b} />}
            </li>
          ))}
        </ul>
        {canManage && <BranchForm orgId={org.id} regions={regions} />}
      </section>
      {full && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Datos del negocio</h2>
          <p className="text-sm text-ink-soft">{full.legal_name} · {orgDocLabel(full)}. Para cambiar la razón social, el RUC o la cédula escribinos: esos datos los revisamos nosotros.</p>
          {canManage ? <OrgForm org={full} retailTypes={RETAIL_TYPES} /> : <p className="text-sm text-ink-soft">Solo el dueño o un administrador puede cambiar estos datos.</p>}
        </section>
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Equipo</h2>
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(members ?? []).map((m) => {
            const p = m.profile as unknown as { display_name: string } | null;
            return (
              <li key={`${m.user_id}${m.role}`} className="flex items-center justify-between gap-2 px-4 py-2">
                <span>{p?.display_name ?? "Usuario"} <span className="text-sm text-ink-soft">· {roleLabel(m.role)}{m.branch_id ? ` (${(branches ?? []).find((b) => b.id === m.branch_id)?.name ?? "un local"})` : ""}</span></span>
                {canManage && m.user_id !== u.user!.id && <RpcAction fn="b2b_remove_member" args={{ p_org: org.id, p_user: m.user_id, p_role: m.role }} label="Quitar" tone="bad" />}
              </li>
            );
          })}
        </ul>
        {canManage && <AddMember orgId={org.id} branches={(branches ?? []).map((b) => ({ id: b.id, name: b.name }))} />}
      </section>
    </div>
  );
}
