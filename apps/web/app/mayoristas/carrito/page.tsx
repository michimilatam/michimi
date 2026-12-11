import type { Metadata } from "next";
import Link from "next/link";
import { LINE_PROBLEM_LABEL, PAYMENT_KIND_LABEL, type LineProblem, type PaymentKind } from "@michimi/core";
import { supabaseServer } from "@/lib/supabase/server";
import { gs, myBranches } from "@/lib/b2b";
import { Checkout, RemoveLine } from "./Checkout";
import { RpcAction } from "@/components/b2b/RpcAction";

export const metadata: Metadata = { title: "Carrito mayorista", robots: { index: false } };

interface QLine { offer_id: string; product_name: string; presentation: string; brand_name: string; qty: number; unit_price: number | null; line_total: number; problems: LineProblem[] }
interface QGroup {
  distributor_id: string; trade_name: string; subtotal: number; delivery_fee: number; total: number; min_order_amount: number; min_ok: boolean;
  delivery_days: string | null; lead_days: number; response_hours: number; payment_methods: { kind: PaymentKind; instructions: string | null }[];
  notes: string | null; lines: QLine[]; ok: boolean;
}
interface Quote { branch_ready: boolean; groups: QGroup[]; total: number; ok: boolean; hash: string }

export default async function Carrito({ searchParams }: { searchParams: Promise<{ sucursal?: string; repetido?: string }> }) {
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { branches, current } = await myBranches(supabase, sp.sucursal);
  if (!current) return <p className="text-ink-soft">No tenés sucursales. <Link href="/mayoristas/panel" className="underline">Ir al panel</Link></p>;
  const { data, error } = await supabase.rpc("b2b_cart_quote", { p_branch: current.id });
  const q = data as Quote | null;
  const { data: cart } = await supabase.from("b2b_carts").select("id").eq("branch_id", current.id).maybeSingle();
  const { data: props } = await supabase.rpc("b2b_branch_proposals", { p_branch: current.id });
  type Prop = { id: string; number: number; distributor: string; note: string | null; created_at: string; items: { product: string; presentation: string; brand: string; qty: number }[] };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Carrito</h1>
          <p className="text-sm text-ink-soft">Entrega en <b>{current.name}</b> · {current.address}, {current.city}</p>
        </div>
        {branches.length > 1 && (
          <form className="flex gap-2">
            <select name="sucursal" defaultValue={current.id} className="field w-auto" aria-label="Sucursal">{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <button className="btn-ghost">Cambiar</button>
          </form>
        )}
      </header>
      {sp.repetido && (() => {
        const [a, s] = sp.repetido.split("-").map(Number);
        return (
          <p role="status" className="rounded-card border border-lima-deep bg-card p-3 text-sm">
            {a ? `Cargamos ${a} producto${a === 1 ? "" : "s"} de tu pedido anterior. Revisá cantidades y precios antes de confirmar.` : "No pudimos cargar productos de ese pedido."}
            {s ? ` ${s} ya no ${s === 1 ? "está disponible" : "están disponibles"}.` : ""}
          </p>
        );
      })()}
      {((props ?? []) as Prop[]).map((p) => (
        <section key={p.id} className="rounded-card border-2 border-lima bg-card p-4">
          <h2 className="font-semibold">Propuesta de {p.distributor}</h2>
          <p className="text-sm text-ink-soft">Te la armó su vendedor{p.note ? `: “${p.note}”` : "."} Si la pasás al carrito, revisás precios y confirmás como siempre.</p>
          <ul className="my-2 text-sm">{p.items.map((i, k) => <li key={k}><b>{i.qty}</b> × {i.brand} · {i.product} · {i.presentation}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <RpcAction fn="b2b_accept_proposal" args={{ p_proposal: p.id }} label="Pasar al carrito" tone="primary" done="En el carrito" />
            <RpcAction fn="b2b_dismiss_proposal" args={{ p_proposal: p.id }} label="Descartar" done="Descartada" />
          </div>
        </section>
      ))}
      {error && <p className="text-bad">{error.message}</p>}
      {q && q.groups.length === 0 && (
        <p className="rounded-card border border-dashed border-line p-8 text-center text-ink-soft">
          El carrito está vacío. <Link href={`/mayoristas/catalogo?sucursal=${current.id}`} className="underline">Ver catálogo</Link>
        </p>
      )}
      {q && q.groups.length > 0 && (
        <>
          <p className="text-sm text-ink-soft">
            Tu pedido se divide en <b>{q.groups.length} {q.groups.length === 1 ? "distribuidor" : "distribuidores"}</b>. Cada uno confirma, entrega, factura y cobra su parte por separado.
          </p>
          {q.groups.map((g) => (
            <section key={g.distributor_id} className="rounded-card border border-line bg-card">
              <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-4">
                <h2 className="font-semibold">{g.trade_name}</h2>
                <p className="text-sm text-ink-soft">Responde en hasta {g.response_hours} h · entrega estimada en {g.lead_days} día{g.lead_days === 1 ? "" : "s"}{g.delivery_days ? ` · reparte ${g.delivery_days}` : ""}</p>
              </header>
              <ul className="divide-y divide-line">
                {g.lines.map((l) => (
                  <li key={l.offer_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{l.product_name} <span className="text-ink-soft">· {l.presentation}</span></p>
                      <p className="text-sm text-ink-soft">{l.brand_name} · {l.qty} × {l.unit_price ? gs(l.unit_price) : "sin precio"}</p>
                      {l.problems.map((p) => <p key={p} className="text-sm text-bad">{LINE_PROBLEM_LABEL[p]}</p>)}
                    </div>
                    <p className="font-semibold tabular-nums">{gs(l.line_total)}</p>
                    {cart && <RemoveLine cartId={cart.id} offerId={l.offer_id} />}
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-2 gap-1 border-t border-line p-4 text-sm">
                <dt className="text-ink-soft">Subtotal</dt><dd className="text-right tabular-nums">{gs(g.subtotal)}</dd>
                <dt className="text-ink-soft">Envío</dt><dd className="text-right tabular-nums">{g.delivery_fee ? gs(g.delivery_fee) : "Sin cargo"}</dd>
                <dt className="font-semibold">Total {g.trade_name}</dt><dd className="text-right font-semibold tabular-nums">{gs(g.total)}</dd>
              </dl>
              {!g.min_ok && <p className="px-4 pb-3 text-sm text-bad">Pedido mínimo de este distribuidor: {gs(g.min_order_amount)}.</p>}
              <p className="px-4 pb-4 text-sm text-ink-soft">
                Pagás directo a {g.trade_name}: {g.payment_methods.length ? g.payment_methods.map((m) => PAYMENT_KIND_LABEL[m.kind]).join(", ") : "te informa los medios al aceptar"}.
                {g.notes ? ` ${g.notes}` : ""}
              </p>
            </section>
          ))}
          <div className="rounded-card border border-ink bg-card p-4">
            <p className="flex justify-between text-lg font-bold"><span>Total de todos los pedidos</span><span className="tabular-nums">{gs(q.total)}</span></p>
            {!q.branch_ready && <p className="mt-2 text-sm text-warn">La sucursal todavía no puede comprar: falta validar la ubicación o aprobar el comercio.</p>}
            <Checkout branchId={current.id} hash={q.hash} disabled={!q.ok} />
          </div>
        </>
      )}
    </div>
  );
}
