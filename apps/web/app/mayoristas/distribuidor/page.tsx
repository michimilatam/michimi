import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PAYMENT_KIND_LABEL, roleLabel, PRICE_SCOPE_LABEL, SUBORDER_LABEL, type PaymentKind, type PriceScope, type SuborderStatus } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { fmtDate, gs, myOrgs } from "@/lib/b2b";
import { RpcAction } from "@/components/b2b/RpcAction";
import { AddMember } from "../comercio/Forms";
import { BrandCoverage, CreateProduct, type Dept, type MyBrand } from "./Catalogo";
import { OfferRow, NewOffer, ImportOffers, ImportPriceRules, NewPriceRule, SettingsForm, PaymentMethodForm, CustomerRow, DeactivateRule, ProposeOrder } from "./Forms";

export const metadata: Metadata = { title: "Portal del distribuidor", robots: { index: false } };

const OPEN: SuborderStatus[] = ["SENT_TO_DISTRIBUTOR", "ACCEPTED", "PREPARING", "READY_FOR_DISPATCH", "DISPATCHED", "IN_DELIVERY", "DELIVERY_FAILED", "RETURN_REQUESTED"];
const DIST_ROLES = [["distributor_admin", "Administrador"], ["sales_manager", "Gerente de ventas"], ["sales_rep", "Vendedor"], ["order_operator", "Operador de pedidos"], ["logistics_operator", "Logística"], ["finance_operator", "Finanzas"], ["catalog_manager", "Catálogo"], ["territory_manager", "Territorios"], ["read_only_user", "Solo lectura"]] as const;

type SP = Promise<{ org?: string; t?: string; estado?: string }>;

export default async function Distribuidor({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  const orgs = (await myOrgs(supabase, u.user!.id)).filter((o) => o.kind === "distribuidor");
  const org = orgs.find((o) => o.id === sp.org) ?? orgs[0];
  if (!org) notFound();
  const t = sp.t ?? "pedidos";
  const has = async (perm: string) => (await supabase.rpc("b2b_has_perm", { p_org: org.id, p_perm: perm })).data === true;
  const tab = (k: string, label: string) => (
    <Link href={`/mayoristas/distribuidor?org=${org.id}&t=${k}`} aria-current={t === k ? "page" : undefined}
      className={`rounded-full px-3 py-1.5 text-sm font-semibold ${t === k ? "bg-ink text-lima" : "border border-line bg-card hover:border-ink"}`}>{label}</Link>
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <Link href="/mayoristas/panel" className="text-sm text-ink-soft hover:underline">← Panel</Link>
          <h1 className="text-2xl font-bold">{org.trade_name}</h1>
        </div>
        {org.status !== "aprobada" && <p className="text-sm text-warn">Tu distribuidora está en revisión: los comercios todavía no ven tus ofertas.</p>}
      </header>
      <nav className="flex flex-wrap gap-2">
        {tab("pedidos", "Pedidos")}{tab("vender", "Vender")}{tab("ofertas", "Ofertas")}{tab("precios", "Precios")}{tab("clientes", "Clientes")}
        {tab("condiciones", "Condiciones")}{tab("acuerdos", "Marcas y zonas")}{tab("comisiones", "Comisiones")}{tab("equipo", "Equipo")}
      </nav>
      {t === "pedidos" && <Pedidos orgId={org.id} estado={sp.estado} />}
      {t === "vender" && <Vender orgId={org.id} canPropose={await has("proposals.create")} />}
      {t === "ofertas" && <Ofertas orgId={org.id} canEdit={await has("catalog.manage")} />}
      {t === "precios" && <Precios orgId={org.id} canEdit={await has("prices.manage")} />}
      {t === "clientes" && <Clientes orgId={org.id} canEdit={await has("customers.manage")} />}
      {t === "condiciones" && <Condiciones orgId={org.id} canEdit={await has("org.manage")} canPay={await has("payments.verify")} />}
      {t === "acuerdos" && <Acuerdos orgId={org.id} canEdit={await has("catalog.manage")} approved={org.status === "aprobada"} />}
      {t === "comisiones" && <Comisiones orgId={org.id} />}
      {t === "equipo" && <Equipo orgId={org.id} canEdit={await has("members.manage")} me={u.user!.id} />}
    </div>
  );
}

const PROPOSAL_LABEL: Record<string, string> = { pendiente: "Esperando al comercio", aceptada: "Pasó al carrito", descartada: "Descartada" };

async function Vender({ orgId, canPropose }: { orgId: string; canPropose: boolean }) {
  const supabase = await supabaseServer();
  const [{ data: branches }, { data: offers }, { data: props }] = await Promise.all([
    canPropose ? supabase.rpc("b2b_customer_branches", { p_distributor: orgId }) : Promise.resolve({ data: [] }),
    supabase.from("b2b_offers").select("id,base_price,min_qty,multiple,variant:b2b_variants(presentation,product:b2b_products(name,brand:b2b_brands(name)))").eq("distributor_id", orgId).eq("status", "publicada"),
    supabase.rpc("b2b_distributor_proposals", { p_distributor: orgId }),
  ]);
  const offerOpts = (offers ?? []).map((o) => {
    const v = o.variant as unknown as { presentation: string; product: { name: string; brand: { name: string } } };
    return { id: o.id, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation}`, price: o.base_price, min_qty: o.min_qty, multiple: o.multiple };
  }).sort((a, b) => a.label.localeCompare(b.label));
  type P = { id: string; number: number; retailer: string; branch: string; status: string; note: string | null; created_at: string; seller: string | null; lines: number };
  return (
    <section className="space-y-4">
      {canPropose
        ? <ProposeOrder orgId={orgId} branches={(branches ?? []) as { branch_id: string; branch_name: string; city: string; trade_name: string }[]} offers={offerOpts} />
        : <p className="text-sm text-ink-soft">Tu rol no puede tomar pedidos para clientes.</p>}
      <h2 className="text-lg font-semibold">Propuestas enviadas</h2>
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {((props ?? []) as P[]).map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span><b>Propuesta {p.number}</b> · {p.retailer} · {p.branch} · {p.lines} productos{p.seller ? ` · por ${p.seller}` : ""} <span className="text-ink-soft">· {fmtDate(p.created_at)}</span>{p.note ? <span className="text-ink-soft"> · “{p.note}”</span> : null}</span>
            <span className="flex items-center gap-2">
              <span className={p.status === "aceptada" ? "text-ok" : p.status === "descartada" ? "text-ink-soft" : "text-warn"}>{PROPOSAL_LABEL[p.status] ?? p.status}</span>
              {canPropose && p.status === "pendiente" && <RpcAction fn="b2b_dismiss_proposal" args={{ p_proposal: p.id }} label="Retirar" tone="bad" done="Retirada" />}
            </span>
          </li>
        ))}
        {(props ?? []).length === 0 && <li className="p-4 text-sm text-ink-soft">Todavía no enviaste propuestas.</li>}
      </ul>
    </section>
  );
}

async function Pedidos({ orgId, estado }: { orgId: string; estado?: string }) {
  const supabase = await supabaseServer();
  let q = supabase.from("b2b_suborders").select("id,status,total,created_at,respond_by,branch_snapshot,order_number").eq("distributor_id", orgId).order("created_at", { ascending: false }).limit(200);
  q = estado === "cerrados" ? q.not("status", "in", `(${OPEN.join(",")})`) : q.in("status", OPEN);
  const { data } = await q;
  return (
    <section className="space-y-2">
      <div className="flex gap-3 text-sm">
        <Link href={`/mayoristas/distribuidor?org=${orgId}`} className={estado !== "cerrados" ? "font-semibold underline" : "text-ink-soft"}>Abiertos</Link>
        <Link href={`/mayoristas/distribuidor?org=${orgId}&estado=cerrados`} className={estado === "cerrados" ? "font-semibold underline" : "text-ink-soft"}>Cerrados</Link>
      </div>
      {(data ?? []).length === 0 && <p className="rounded-card border border-dashed border-line p-8 text-center text-ink-soft">No hay pedidos {estado === "cerrados" ? "cerrados" : "abiertos"}.</p>}
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {(data ?? []).map((s) => {
          const b = s.branch_snapshot as { name: string; city: string; retailer?: { trade_name: string } };
          const late = s.status === "SENT_TO_DISTRIBUTOR" && s.respond_by && new Date(s.respond_by) < new Date();
          return (
            <li key={s.id}>
              <Link href={`/mayoristas/distribuidor/pedidos/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-paper">
                <span><b>Pedido {s.order_number}</b> · {b.retailer?.trade_name} <span className="text-sm text-ink-soft">({b.name}, {b.city}) · {fmtDate(s.created_at)}</span></span>
                <span className="text-right"><span className="block font-semibold tabular-nums">{gs(s.total)}</span>
                  <span className={`text-sm ${late ? "text-bad" : "text-ink-soft"}`}>{SUBORDER_LABEL[s.status as SuborderStatus]}{late ? " · vencido" : ""}</span></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function Ofertas({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const supabase = await supabaseServer();
  const [{ data: offers }, { data: ags }, { data: cats }] = await Promise.all([
    supabase.from("b2b_offers").select("id,base_price,min_qty,multiple,stock_qty,available,status,distributor_sku,price_visibility,lead_days,variant:b2b_variants(master_sku,presentation,barcode,product:b2b_products(name,brand:b2b_brands(name)))").eq("distributor_id", orgId).order("created_at", { ascending: false }),
    supabase.rpc("b2b_distributor_brands", { p_distributor: orgId }),
    supabase.from("b2b_categories").select("slug,label").order("position"),
  ]);
  const myBrands = ((ags ?? []) as MyBrand[]).map((b) => ({ id: b.brand_id, name: b.brand_name }));
  const brandIds = myBrands.map((b) => b.id);
  const { data: variants } = brandIds.length
    ? await supabase.from("b2b_variants").select("id,master_sku,presentation,product:b2b_products!inner(name,brand_id,brand:b2b_brands(name))").eq("status", "activo").in("product.brand_id", brandIds).limit(1000)
    : { data: [] };
  const have = new Set((offers ?? []).map((o) => (o.variant as unknown as { master_sku: string }).master_sku));
  const options = ((variants ?? []) as unknown as { id: string; master_sku: string; presentation: string; product: { name: string; brand: { name: string } } }[])
    .filter((v) => !have.has(v.master_sku)).map((v) => ({ id: v.id, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation} (${v.master_sku})` }));
  return (
    <section className="space-y-3">
      {brandIds.length === 0 && <p className="rounded-card border border-warn bg-card p-4 text-sm">Todavía no cargaste tus marcas. Andá a <a href={`/mayoristas/distribuidor?org=${orgId}&t=acuerdos`} className="underline">Marcas y zonas</a>, agregá las marcas que manejás y marcá los departamentos donde entregás.</p>}
      {canEdit && <CreateProduct orgId={orgId} brands={myBrands} categories={(cats ?? []) as { slug: string; label: string }[]} />}
      {canEdit && options.length > 0 && <NewOffer orgId={orgId} options={options} />}
      {canEdit && <ImportOffers orgId={orgId} />}
      <div className="overflow-x-auto rounded-card border border-line bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-ink-soft"><tr><th className="p-2">Producto</th><th className="p-2">Precio de lista</th><th className="p-2">Mín.</th><th className="p-2">Múlt.</th><th className="p-2">Stock</th><th className="p-2">Estado</th><th /></tr></thead>
          <tbody className="divide-y divide-line">
            {(offers ?? []).map((o) => {
              const v = o.variant as unknown as { master_sku: string; presentation: string; product: { name: string; brand: { name: string } } };
              return <OfferRow key={o.id} canEdit={canEdit} o={{ id: o.id, base_price: o.base_price, min_qty: o.min_qty, multiple: o.multiple, stock_qty: o.stock_qty, status: o.status, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation}`, sku: v.master_sku }} />;
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

async function Precios({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const supabase = await supabaseServer();
  const [{ data: rules }, { data: offers }, { data: customers }, { data: groups }, { data: cats }] = await Promise.all([
    supabase.from("b2b_price_rules").select("id,scope,kind,value,min_qty,starts_at,ends_at,active,label,segment,retailer_id,branch_id,group_id,category,offer:b2b_offers(variant:b2b_variants(presentation,product:b2b_products(name)))").eq("distributor_id", orgId).order("created_at", { ascending: false }),
    supabase.from("b2b_offers").select("id,variant:b2b_variants(master_sku,barcode,presentation,product:b2b_products(name))").eq("distributor_id", orgId),
    supabase.rpc("b2b_my_customers", { p_distributor: orgId }),
    supabase.from("b2b_customer_groups").select("id,name").eq("distributor_id", orgId),
    supabase.from("b2b_categories").select("slug,label").order("position"),
  ]);
  const custName = new Map(((customers ?? []) as { retailer_id: string; trade_name: string }[]).map((c) => [c.retailer_id, c.trade_name]));
  const groupName = new Map((groups ?? []).map((g) => [g.id, g.name]));
  const offerOpts = (offers ?? []).map((o) => { const v = o.variant as unknown as { presentation: string; product: { name: string } }; return { id: o.id, label: `${v.product.name} · ${v.presentation}` }; });
  const describe = (r: { kind: string; value: number }) => r.kind === "precio_fijo" ? gs(r.value) : r.kind === "descuento_pct" ? `−${(r.value / 100).toLocaleString("es-PY")} %` : `−${gs(r.value)}`;
  return (
    <section className="space-y-3">
      <p className="text-sm text-ink-soft">Precedencia: sucursal › cliente › grupo › segmento › promoción general › precio de lista. Solo vos ves estas reglas; cada comercio ve únicamente su precio final.</p>
      {canEdit && <ImportPriceRules orgId={orgId} ctx={{
        customers: ((customers ?? []) as { retailer_id: string; ruc: string | null; ci: string | null }[]).map((c) => ({ retailer_id: c.retailer_id, ruc: c.ruc, ci: c.ci })),
        groups: (groups ?? []).map((g) => ({ id: g.id, name: g.name })),
        offers: (offers ?? []).map((o) => { const v = o.variant as unknown as { master_sku: string; barcode: string | null }; return { id: o.id, sku: v.master_sku, barcode: v.barcode }; }),
        categories: (cats ?? []).map((c) => ({ slug: c.slug, label: c.label })),
      }} />}
      {canEdit && <NewPriceRule orgId={orgId} offers={offerOpts} customers={((customers ?? []) as { retailer_id: string; trade_name: string }[]).map((c) => ({ id: c.retailer_id, label: c.trade_name }))} groups={(groups ?? []).map((g) => ({ id: g.id, label: g.name }))} categories={(cats ?? []).map((c) => ({ id: c.slug, label: c.label }))} />}
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {(rules ?? []).length === 0 && <li className="p-4 text-sm text-ink-soft">Sin reglas: todos ven tu precio de lista.</li>}
        {(rules ?? []).map((r) => {
          const off = r.offer as unknown as { variant: { presentation: string; product: { name: string } } } | null;
          const target = off ? `${off.variant.product.name} · ${off.variant.presentation}` : r.category ? `Categoría ${r.category}` : "Todo el catálogo";
          const who = r.scope === "cliente" ? custName.get(r.retailer_id!) ?? "cliente" : r.scope === "grupo" ? groupName.get(r.group_id!) ?? "grupo" : r.scope === "segmento" ? `segmento ${r.segment}` : r.scope === "sucursal" ? "una sucursal" : "todos";
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><b>{describe(r)}</b> · {target} · {PRICE_SCOPE_LABEL[r.scope as PriceScope]} ({who}){r.min_qty > 1 ? ` · desde ${r.min_qty} u.` : ""}{r.ends_at ? ` · hasta ${fmtDate(r.ends_at)}` : ""}{r.label ? ` · ${r.label}` : ""}{!r.active ? " · inactiva" : ""}</span>
              {canEdit && r.active && <DeactivateRule id={r.id} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function Clientes({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const supabase = await supabaseServer();
  const [{ data: customers }, { data: groups }] = await Promise.all([
    supabase.rpc("b2b_my_customers", { p_distributor: orgId }),
    supabase.from("b2b_customer_groups").select("id,name").eq("distributor_id", orgId).order("name"),
  ]);
  return (
    <section className="space-y-3">
      <p className="text-sm text-ink-soft">Comercios que ya te compraron. Asignales segmento o grupo para darles precios especiales.</p>
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {((customers ?? []) as { retailer_id: string; trade_name: string; legal_name: string; ruc: string | null; ruc_dv: number | null; ci: string | null; segment: string | null; group_id: string | null; blocked: boolean }[]).map((c) => (
          <CustomerRow key={c.retailer_id} orgId={orgId} c={c} groups={groups ?? []} canEdit={canEdit} />
        ))}
        {(customers ?? []).length === 0 && <li className="p-4 text-sm text-ink-soft">Todavía no tenés clientes en Michimi.</li>}
      </ul>
    </section>
  );
}

async function Condiciones({ orgId, canEdit, canPay }: { orgId: string; canEdit: boolean; canPay: boolean }) {
  const supabase = await supabaseServer();
  const [{ data: s }, { data: pm }] = await Promise.all([
    supabase.from("b2b_distributor_settings").select("*").eq("distributor_id", orgId).maybeSingle(),
    supabase.from("b2b_payment_methods").select("id,kind,instructions,active").eq("distributor_id", orgId),
  ]);
  return (
    <section className="space-y-4">
      <SettingsForm orgId={orgId} s={s} canEdit={canEdit} />
      <div className="rounded-card border border-line bg-card p-4">
        <h2 className="font-semibold">Medios de pago</h2>
        <p className="text-sm text-ink-soft">El comercio te paga directo a vos. Michimi no toca el dinero de la mercadería.</p>
        <ul className="mt-2 space-y-1 text-sm">{(pm ?? []).map((m) => <li key={m.id}>{PAYMENT_KIND_LABEL[m.kind as PaymentKind]}{m.instructions ? `: ${m.instructions}` : ""}{m.active ? "" : " (inactivo)"}</li>)}</ul>
        {canPay && <PaymentMethodForm orgId={orgId} />}
      </div>
    </section>
  );
}

async function Acuerdos({ orgId, canEdit, approved }: { orgId: string; canEdit: boolean; approved: boolean }) {
  const supabase = await supabaseServer();
  const [{ data: brands }, { data: depts }] = await Promise.all([
    supabase.rpc("b2b_distributor_brands", { p_distributor: orgId }),
    supabase.from("b2b_territories").select("id,name").eq("level", "departamento").eq("active", true).order("name"),
  ]);
  return <BrandCoverage orgId={orgId} brands={(brands ?? []) as MyBrand[]} depts={(depts ?? []) as Dept[]} canEdit={canEdit} approved={approved} />;
}

async function Comisiones({ orgId }: { orgId: string }) {
  const supabase = await supabaseServer();
  const [{ data }, { data: stmts }] = await Promise.all([
    supabase.from("b2b_commission_records").select("id,amount,base_amount,kind,settlement,created_at,note,rule_snapshot,statement_id").eq("distributor_id", orgId).order("created_at", { ascending: false }).limit(200),
    supabase.from("b2b_commission_statements").select("id,number,period,amount,records,status,invoice_number").eq("distributor_id", orgId).neq("status", "anulada").order("period", { ascending: false }).limit(24),
  ]);
  const total = (data ?? []).filter((c) => c.settlement === "pendiente" && !c.statement_id).reduce((t, c) => t + c.amount, 0);
  const STATUS: Record<string, string> = { abierta: "Por facturar", facturada: "Facturada, por pagar", cobrada: "Pagada" };
  return (
    <section className="space-y-2">
      <p className="text-sm text-ink-soft">Michimi cobra su comisión sobre lo entregado, con IVA incluido y sin el envío. Cada mes recibís una liquidación con su factura.</p>
      {(stmts ?? []).length > 0 && (
        <ul className="divide-y divide-line rounded-card border border-line bg-card">
          {(stmts ?? []).map((st) => (
            <li key={st.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
              <span><b>Liquidación {st.period.slice(5, 7)}/{st.period.slice(0, 4)}</b> · {st.records} movimientos · {STATUS[st.status] ?? st.status}{st.invoice_number ? ` · factura ${st.invoice_number}` : ""}</span>
              <span className="font-semibold tabular-nums">{gs(st.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm">Del mes en curso (todavía sin liquidar): <b>{gs(total)}</b></p>
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {(data ?? []).map((c) => (
          <li key={c.id} className="flex justify-between p-3 text-sm">
            <span>{fmtDate(c.created_at)} · {c.kind === "reverso" ? `Reverso${c.note ? ` (${c.note})` : ""}` : `${((c.rule_snapshot as { pct_bp: number }).pct_bp / 100).toLocaleString("es-PY")} % de ${gs(c.base_amount)}`} · {c.settlement}</span>
            <span className="tabular-nums">{gs(c.amount)}</span>
          </li>
        ))}
        {(data ?? []).length === 0 && <li className="p-4 text-sm text-ink-soft">Sin comisiones todavía.</li>}
      </ul>
    </section>
  );
}

async function Equipo({ orgId, canEdit, me }: { orgId: string; canEdit: boolean; me: string }) {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("b2b_members").select("user_id,role,profile:profiles(display_name)").eq("org_id", orgId);
  return (
    <section className="space-y-3">
      <ul className="divide-y divide-line rounded-card border border-line bg-card">
        {(data ?? []).map((m) => (
          <li key={`${m.user_id}${m.role}`} className="flex items-center justify-between px-4 py-2">
            <span>{(m.profile as unknown as { display_name: string } | null)?.display_name ?? "Usuario"} <span className="text-sm text-ink-soft">· {roleLabel(m.role)}</span></span>
            {canEdit && m.user_id !== me && <RpcAction fn="b2b_remove_member" args={{ p_org: orgId, p_user: m.user_id, p_role: m.role }} label="Quitar" tone="bad" />}
          </li>
        ))}
      </ul>
      {canEdit && <AddMember orgId={orgId} branches={[]} roles={DIST_ROLES} />}
    </section>
  );
}
