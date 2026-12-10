import { ORG_KIND_LABEL, orgDocLabel, type OrgKind } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { fmtDate, gs } from "@/lib/b2b";
import { RpcAction } from "@/components/b2b/RpcAction";
import { AgreementForm } from "@/components/b2b/AgreementForm";
import { NewBrand, NewProduct, NewCommissionRule, CatalogStatus } from "./MayoristasForms";

const STATEMENT_LABEL: Record<string, string> = { abierta: "Por facturar", facturada: "Facturada, por cobrar", cobrada: "Cobrada", anulada: "Anulada" };

/** Backoffice B2B: aprobaciones, ubicaciones, catálogo maestro, acuerdos, cobertura y comisiones. */
export async function Mayoristas() {
  const supabase = await supabaseServer();
  const [orgs, branches, brands, proposed, dists, terr, ags, cov, rules, orders, stmts, late] = await Promise.all([
    supabase.from("b2b_organizations").select("id,kind,legal_name,trade_name,ruc,ruc_dv,ci,ruc_status,phone,email,status,created_at").in("status", ["pendiente"]).order("created_at"),
    supabase.from("b2b_branches").select("id,name,address,city,region,lat,lng,created_at,location_check,org:b2b_organizations(trade_name,status)").is("location_verified_at", null).not("lat", "is", null).order("created_at"),
    supabase.from("b2b_brands").select("id,name,status").order("name"),
    supabase.from("b2b_products").select("id,name,status,brand:b2b_brands(name)").eq("status", "propuesto").limit(100),
    supabase.rpc("b2b_distributors_directory"),
    supabase.from("b2b_territories").select("id,name,level").eq("active", true).order("level").order("name"),
    supabase.from("b2b_agreements").select("id,brand_id,distributor_id,territory_id,starts_on,ends_on,status,is_exception,exception_reason,approved_at,brand:b2b_brands(name),territory:b2b_territories(name),dist:b2b_organizations(trade_name)").order("created_at", { ascending: false }).limit(100),
    supabase.from("b2b_coverage_requests").select("id,note,created_at,status,branch:b2b_branches(name,city,region),brand:b2b_brands(name)").eq("status", "abierta").order("created_at").limit(100),
    supabase.from("b2b_commission_rules").select("id,pct_bp,fixed_amount,starts_on,ends_on,active,distributor_id").order("created_at", { ascending: false }),
    supabase.from("b2b_orders").select("id,total_amount", { count: "exact" }).gte("placed_at", new Date(Date.now() - 30 * 864e5).toISOString()),
    supabase.from("b2b_commission_statements").select("id,number,distributor_id,period,amount,records,status,invoice_number,payment_ref").order("period", { ascending: false }).order("number", { ascending: false }).limit(60),
    supabase.from("b2b_suborders").select("id,order_number,total,respond_by,seller_snapshot,branch_snapshot").eq("status", "SENT_TO_DISTRIBUTOR").lt("respond_by", new Date().toISOString()).order("respond_by").limit(100),
  ]);
  type Late = { id: string; order_number: number; total: number; respond_by: string; seller_snapshot: { trade_name: string; phone?: string | null }; branch_snapshot: { name: string; retailer?: { trade_name: string } } };
  const distOpts = ((dists.data ?? []) as { id: string; trade_name: string }[]).map((d) => ({ id: d.id, label: d.trade_name }));
  const gmv = (orders.data ?? []).reduce((t, o) => t + o.total_amount, 0);
  const distName = new Map(((dists.data ?? []) as { id: string; trade_name: string }[]).map((d) => [d.id, d.trade_name]));
  const py = new Date(Date.now() - 3 * 36e5);
  const prevMonth = new Date(Date.UTC(py.getUTCFullYear(), py.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <p className="text-sm text-ink-soft">Últimos 30 días: {orders.count ?? 0} pedidos · {gs(gmv)} de valor bruto de pedidos (no es ingreso de Michimi).</p>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Pedidos sin respuesta ({late.data?.length ?? 0})</h2>
        <p className="text-sm text-ink-soft">El distribuidor no aceptó ni rechazó a tiempo. Llamalo: un pedido sin respuesta es un comercio que deja de confiar.</p>
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {((late.data ?? []) as Late[]).map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><b>Pedido {s.order_number}</b> · {s.seller_snapshot.trade_name}{s.seller_snapshot.phone ? ` (${s.seller_snapshot.phone})` : ""} → {s.branch_snapshot.retailer?.trade_name ?? s.branch_snapshot.name} · {gs(s.total)} <span className="text-bad">· venció {fmtDate(s.respond_by)}</span></span>
              <RpcAction fn="b2b_suborder_transition" args={{ p_suborder: s.id, p_to: "CANCELLED" }} reasonArg="p_reason" label="Cancelar" tone="bad" done="Cancelado" />
            </li>
          ))}
          {(late.data ?? []).length === 0 && <li className="p-3 text-sm text-ink-soft">Ningún pedido vencido.</li>}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Organizaciones por aprobar ({orgs.data?.length ?? 0})</h2>
        <p className="text-sm text-ink-soft">Verificá el RUC en la consulta pública de la DNIT antes de aprobar. Los comercios con cédula no tienen RUC: revisá que el nombre y el teléfono coincidan.</p>
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(orgs.data ?? []).map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><b>{o.trade_name}</b> · {ORG_KIND_LABEL[o.kind as OrgKind]} · {o.legal_name} · {orgDocLabel(o)} · {o.phone} · {o.email} <span className="text-ink-soft">· {fmtDate(o.created_at)}</span></span>
              <span className="flex flex-wrap gap-2">
                <RpcAction fn="b2b_set_org_status" args={o.ruc ? { p_org: o.id, p_status: "aprobada", p_ruc_status: "verificado" } : { p_org: o.id, p_status: "aprobada" }} label={o.ruc ? "Aprobar (RUC verificado)" : "Aprobar (con cédula)"} tone="primary" done="Aprobada" />
                <RpcAction fn="b2b_set_org_status" args={o.ruc ? { p_org: o.id, p_status: "rechazada", p_ruc_status: "invalido" } : { p_org: o.id, p_status: "rechazada" }} reasonArg="p_reason" label="Rechazar" tone="bad" done="Rechazada" />
              </span>
            </li>
          ))}
          {(orgs.data ?? []).length === 0 && <li className="p-3 text-sm text-ink-soft">Nada pendiente.</li>}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Ubicaciones por validar ({branches.data?.length ?? 0})</h2>
        <p className="text-sm text-ink-soft">Las que caen dentro del departamento declarado se validan solas. Acá quedan las dudosas.</p>
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(branches.data ?? []).map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><b>{(b.org as unknown as { trade_name: string }).trade_name}</b> · {b.name} · {b.address}, {b.city} ({b.region}) ·{" "}
                <a className="underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lng}#map=18/${b.lat}/${b.lng}`}>ver punto en el mapa</a>
                {b.location_check === "otro_departamento" && <span className="text-warn"> · el GPS cae en otro departamento</span>}
                {b.location_check === "sin_limite" && <span className="text-warn"> · el GPS cae fuera de los límites cargados</span>}</span>
              <RpcAction fn="b2b_verify_branch_location" args={{ p_branch: b.id }} label="Validar ubicación" tone="primary" done="Validada" />
            </li>
          ))}
          {(branches.data ?? []).length === 0 && <li className="p-3 text-sm text-ink-soft">Nada pendiente.</li>}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Catálogo maestro</h2>
        <NewBrand />
        <NewProduct brands={(brands.data ?? []).map((b) => ({ id: b.id, label: b.name }))} />
        <ul className="flex flex-wrap gap-2 text-sm">
          {(brands.data ?? []).map((b) => <li key={b.id} className="rounded-full border border-line px-3 py-1">{b.name} · {b.status} {b.status !== "activo" && <CatalogStatus table="b2b_brands" id={b.id} />}</li>)}
        </ul>
        {(proposed.data ?? []).length > 0 && (
          <div className="rounded-card border border-line bg-card p-3 text-sm">
            <p className="font-semibold">Productos propuestos por distribuidores</p>
            <ul>{(proposed.data ?? []).map((p) => <li key={p.id} className="flex items-center justify-between gap-2 py-1">{(p.brand as unknown as { name: string }).name} · {p.name} <CatalogStatus table="b2b_products" id={p.id} /></li>)}</ul>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Acuerdos y exclusividad</h2>
        <AgreementForm brands={(brands.data ?? []).filter((b) => b.status === "activo").map((b) => ({ id: b.id, label: b.name }))} distributors={distOpts}
          territories={(terr.data ?? []).map((t) => ({ id: t.id, label: t.level === "pais" ? `${t.name} (todo el país)` : t.name }))} />
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(ags.data ?? []).map((a) => {
            const base = { p_id: a.id, p_brand: a.brand_id, p_distributor: a.distributor_id, p_territory: a.territory_id, p_starts: a.starts_on, p_ends: a.ends_on, p_is_exception: a.is_exception, p_reason: a.exception_reason, p_channel: "tradicional" };
            return (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <span><b>{(a.brand as unknown as { name: string }).name}</b> · {(a.dist as unknown as { trade_name: string }).trade_name} · {(a.territory as unknown as { name: string }).name} · {a.status}{a.is_exception ? ` · excepción: ${a.exception_reason}` : ""} · {a.starts_on}{a.ends_on ? ` a ${a.ends_on}` : ""}</span>
                <span className="flex flex-wrap gap-2">
                  {a.is_exception && !a.approved_at && <RpcAction fn="b2b_approve_exception" args={{ p_agreement: a.id }} label="Aprobar excepción" />}
                  {a.status === "borrador" && <RpcAction fn="b2b_save_agreement" args={{ ...base, p_status: "activo" }} label="Activar" tone="primary" />}
                  {a.status === "activo" && <RpcAction fn="b2b_save_agreement" args={{ ...base, p_status: "rescindido" }} label="Rescindir" tone="bad" />}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Pedidos de cobertura ({cov.data?.length ?? 0})</h2>
        <ul className="divide-y divide-line rounded-card border border-line bg-card text-sm">
          {(cov.data ?? []).map((c) => {
            const b = c.branch as unknown as { name: string; city: string; region: string };
            return <li key={c.id} className="p-3">{(c.brand as unknown as { name: string } | null)?.name ?? "Cualquier marca"} · {b.name}, {b.city} ({b.region}) · {fmtDate(c.created_at)}{c.note ? ` · ${c.note}` : ""}</li>;
          })}
          {(cov.data ?? []).length === 0 && <li className="p-3 text-ink-soft">Sin pedidos.</li>}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Comisiones</h2>
        <ul className="text-sm">{(rules.data ?? []).map((r) => <li key={r.id}>{(r.pct_bp / 100).toLocaleString("es-PY")} %{r.fixed_amount ? ` + ${gs(r.fixed_amount)}` : ""} · {r.distributor_id ? "un distribuidor" : "general"} · desde {r.starts_on}{r.ends_on ? ` hasta ${r.ends_on}` : ""}{r.active ? "" : " · inactiva"}</li>)}</ul>
        <NewCommissionRule distributors={distOpts} />
        <h3 className="pt-2 font-semibold">Liquidaciones mensuales</h3>
        <p className="text-sm text-ink-soft">Se arman solas el día 1 con lo pendiente hasta fin del mes anterior. Facturá desde tu sistema y cargá acá el número; el distribuidor recibe el aviso y el email.</p>
        <RpcAction fn="b2b_close_commission_month" args={{ p_period: prevMonth }} label={`Liquidar ${prevMonth.slice(5, 7)}/${prevMonth.slice(0, 4)} ahora`} done="Listo" />
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(stmts.data ?? []).map((st) => (
            <li key={st.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><b>Liquidación {st.number}</b> · {distName.get(st.distributor_id) ?? "Distribuidor"} · {st.period.slice(5, 7)}/{st.period.slice(0, 4)} · {st.records} movimientos · <b>{gs(st.amount)}</b> · {STATEMENT_LABEL[st.status] ?? st.status}{st.invoice_number ? ` · factura ${st.invoice_number}` : ""}{st.payment_ref ? ` · cobro ${st.payment_ref}` : ""}</span>
              <span className="flex flex-wrap gap-2">
                {st.status === "abierta" && <RpcAction fn="b2b_set_statement_status" args={{ p_statement: st.id, p_status: "facturada" }} reasonArg="p_ref" reasonLabel="N.º de factura" label="Facturada" tone="primary" done="Facturada" />}
                {st.status === "facturada" && <RpcAction fn="b2b_set_statement_status" args={{ p_statement: st.id, p_status: "cobrada" }} reasonArg="p_ref" reasonLabel="Referencia del cobro" label="Cobrada" tone="primary" done="Cobrada" />}
                {(st.status === "abierta" || st.status === "facturada") && <RpcAction fn="b2b_set_statement_status" args={{ p_statement: st.id, p_status: "anulada" }} reasonArg="p_ref" label="Anular" tone="bad" done="Anulada" />}
              </span>
            </li>
          ))}
          {(stmts.data ?? []).length === 0 && <li className="p-3 text-sm text-ink-soft">Todavía no hay liquidaciones.</li>}
        </ul>
      </section>
    </div>
  );
}
