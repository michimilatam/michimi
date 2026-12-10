import Link from "next/link";
import { nextSteps, orgDocLabel, returnDeadline, PAYMENT_KIND_LABEL, PAYMENT_STATUS_LABEL, SUBORDER_LABEL, type PaymentKind, type PaymentStatus, type Side, type SuborderStatus } from "@michimi/core";
import { fmtDate, gs } from "@/lib/b2b";
import { RpcAction } from "./RpcAction";
import { DeclarePayment } from "./DeclarePayment";
import { RequestReturn } from "./RequestReturn";

export interface SuborderData {
  id: string; status: SuborderStatus; subtotal: number; delivery_fee: number; total: number; estimated_delivery: string | null;
  carrier: string | null; tracking_code: string | null; reject_reason: string | null; respond_by: string | null; delivered_at: string | null;
  seller_snapshot: { trade_name: string; legal_name: string; ruc: string; ruc_dv: number; phone?: string | null };
  conditions_snapshot: { payment_methods?: { kind: PaymentKind; instructions: string | null }[] };
  branch_snapshot: { name: string; address: string; city: string; region: string; contact_name?: string | null; contact_phone?: string | null; delivery_notes?: string | null; lat?: number; lng?: number; retailer?: { trade_name: string; legal_name: string; ruc: string | null; ruc_dv: number | null; ci?: string | null } };
  b2b_order_items: { id: string; qty: number; delivered_qty: number | null; return_qty: number | null; returned_qty: number | null; unit_price: number; line_total: number; price_scope: string; snapshot: { product_name: string; presentation: string; brand: string; master_sku: string; distributor_sku?: string | null; barcode?: string | null } }[];
  b2b_suborder_history: { id: number; to_status: SuborderStatus; side: string; reason: string | null; at: string }[];
  b2b_payments: { id: string; amount: number; kind: PaymentKind; status: PaymentStatus; reference: string | null; declared_at: string; reject_reason: string | null }[];
  b2b_invoice_refs: { id: string; number: string; timbrado: string | null; issued_on: string }[];
}

export const SUBORDER_SELECT = "id,status,subtotal,delivery_fee,total,estimated_delivery,carrier,tracking_code,reject_reason,respond_by,delivered_at,seller_snapshot,conditions_snapshot,branch_snapshot,b2b_order_items(id,qty,delivered_qty,return_qty,returned_qty,unit_price,line_total,price_scope,snapshot),b2b_suborder_history(id,to_status,side,reason,at),b2b_payments(id,amount,kind,status,reference,declared_at,reject_reason),b2b_invoice_refs(id,number,timbrado,issued_on)";

const TONE: Partial<Record<SuborderStatus, string>> = { REJECTED: "text-bad", CANCELLED: "text-bad", DELIVERY_FAILED: "text-bad", DELIVERED: "text-ok", RETURNED: "text-warn", PARTIALLY_DELIVERED: "text-warn" };
const NEEDS_LOGISTICS = new Set<SuborderStatus>(["DISPATCHED", "IN_DELIVERY", "DELIVERED", "PARTIALLY_DELIVERED", "DELIVERY_FAILED"]);

/** Un subpedido visto por el comercio o por el distribuidor (los botones dependen del lado). */
export function SuborderCard({ s, side, canAct, canPay, children }: { s: SuborderData; side: Side; canAct: boolean; canPay: boolean; children?: React.ReactNode }) {
  const steps = canAct ? nextSteps(s.status, side) : [];
  const verified = s.b2b_payments.filter((p) => p.status === "VERIFIED").reduce((t, p) => t + p.amount, 0);
  const history = [...s.b2b_suborder_history].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <section className="rounded-card border border-line bg-card">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-4">
        <div>
          <h2 className="font-semibold">{side === "minorista" ? s.seller_snapshot.trade_name : s.branch_snapshot.retailer?.trade_name ?? s.branch_snapshot.name}</h2>
          <p className="text-xs text-ink-soft">
            {side === "minorista"
              ? `Vende y factura: ${s.seller_snapshot.legal_name} · RUC ${s.seller_snapshot.ruc}-${s.seller_snapshot.ruc_dv}`
              : `${s.branch_snapshot.retailer?.legal_name ?? ""} · ${s.branch_snapshot.retailer ? orgDocLabel(s.branch_snapshot.retailer) : ""}`}
          </p>
        </div>
        <span className={`font-semibold ${TONE[s.status] ?? ""}`}>{SUBORDER_LABEL[s.status]}</span>
      </header>
      {s.reject_reason && <p className="px-4 pt-3 text-sm text-bad">Motivo: {s.reject_reason}</p>}
      <ul className="divide-y divide-line">
        {s.b2b_order_items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3 px-4 py-2 text-sm">
            <span>
              {i.snapshot.product_name} · {i.snapshot.presentation} <span className="text-ink-soft">({i.snapshot.brand}{side === "distribuidor" && i.snapshot.distributor_sku ? ` · ${i.snapshot.distributor_sku}` : ""})</span>
              <span className="block text-ink-soft">{i.qty} × {gs(i.unit_price)}{i.delivered_qty != null && i.delivered_qty !== i.qty ? ` · entregadas ${i.delivered_qty}` : ""}{i.returned_qty ? ` · devueltas ${i.returned_qty}` : s.status === "RETURN_REQUESTED" && i.return_qty ? ` · devolución pedida: ${i.return_qty}` : ""}</span>
            </span>
            <span className="tabular-nums">{gs(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-2 gap-1 border-t border-line p-4 text-sm">
        <dt className="text-ink-soft">Envío</dt><dd className="text-right tabular-nums">{s.delivery_fee ? gs(s.delivery_fee) : "Sin cargo"}</dd>
        <dt className="font-semibold">Total</dt><dd className="text-right font-semibold tabular-nums">{gs(s.total)}</dd>
        <dt className="text-ink-soft">Pagos verificados</dt><dd className="text-right tabular-nums">{gs(verified)}</dd>
        {s.estimated_delivery && <><dt className="text-ink-soft">Entrega estimada</dt><dd className="text-right">{new Date(s.estimated_delivery + "T12:00:00").toLocaleDateString("es-PY")}</dd></>}
        {s.carrier && <><dt className="text-ink-soft">Transporte</dt><dd className="text-right">{s.carrier}{s.tracking_code ? ` · ${s.tracking_code}` : ""}</dd></>}
      </dl>
      {side === "distribuidor" && (
        <div className="border-t border-line p-4 text-sm">
          <p className="font-semibold">Entregar en {s.branch_snapshot.name}</p>
          <p className="text-ink-soft">{s.branch_snapshot.address}, {s.branch_snapshot.city} ({s.branch_snapshot.region})</p>
          {s.branch_snapshot.contact_name && <p className="text-ink-soft">Contacto: {s.branch_snapshot.contact_name} {s.branch_snapshot.contact_phone ?? ""}</p>}
          {s.branch_snapshot.delivery_notes && <p className="text-ink-soft">Indicaciones: {s.branch_snapshot.delivery_notes}</p>}
          {s.branch_snapshot.lat != null && (
            <a className="underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${s.branch_snapshot.lat}&mlon=${s.branch_snapshot.lng}#map=18/${s.branch_snapshot.lat}/${s.branch_snapshot.lng}`}>Ver en el mapa</a>
          )}
          {s.respond_by && s.status === "SENT_TO_DISTRIBUTOR" && <p className="mt-1 text-warn">Respondé antes del {fmtDate(s.respond_by)}.</p>}
        </div>
      )}
      {steps.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-line p-4">
          {steps.filter((t) => !(side === "distribuidor" && t.to === "PARTIALLY_DELIVERED") && !(side === "minorista" && t.to === "RETURN_REQUESTED")).map((t) => (
            <RpcAction key={t.to} fn="b2b_suborder_transition" args={{ p_suborder: s.id, p_to: t.to }}
              label={side === "minorista" && t.to === "DELIVERED" ? "Confirmar que recibí" : s.status === "RETURN_REQUESTED" ? (t.to === "RETURNED" ? "Aceptar devolución" : "Rechazar devolución") : SUBORDER_LABEL[t.to]}
              reasonArg={t.needsReason ? "p_reason" : undefined} tone={["REJECTED", "CANCELLED", "DELIVERY_FAILED"].includes(t.to) ? "bad" : t.to === "ACCEPTED" ? "primary" : "ghost"} />
          ))}
        </div>
      )}
      {side === "minorista" && canAct && (s.status === "DELIVERED" || s.status === "PARTIALLY_DELIVERED") && s.delivered_at && returnDeadline(s.delivered_at) > new Date() && (
        <RequestReturn suborderId={s.id} deadline={returnDeadline(s.delivered_at).toISOString()}
          items={s.b2b_order_items.map((i) => ({ id: i.id, label: `${i.snapshot.product_name} · ${i.snapshot.presentation}`, max: i.delivered_qty ?? i.qty }))} />
      )}
      {children}
      <div className="space-y-2 border-t border-line p-4 text-sm">
        <p className="font-semibold">Pagos (directo a {s.seller_snapshot.trade_name})</p>
        {s.conditions_snapshot.payment_methods && s.conditions_snapshot.payment_methods.length > 0 && side === "minorista" && (
          <ul className="text-ink-soft">{s.conditions_snapshot.payment_methods.map((m) => <li key={m.kind}>{PAYMENT_KIND_LABEL[m.kind]}{m.instructions ? `: ${m.instructions}` : ""}</li>)}</ul>
        )}
        {s.b2b_payments.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{gs(p.amount)} · {PAYMENT_KIND_LABEL[p.kind]}{p.reference ? ` · ${p.reference}` : ""} <span className="text-ink-soft">· {PAYMENT_STATUS_LABEL[p.status]}{p.reject_reason ? ` (${p.reject_reason})` : ""}</span></span>
            {side === "distribuidor" && canPay && ["DECLARED", "PROOF_RECEIVED"].includes(p.status) && (
              <span className="flex gap-2">
                <RpcAction fn="b2b_review_payment" args={{ p_payment: p.id, p_status: "VERIFIED" }} label="Verificar" tone="primary" />
                <RpcAction fn="b2b_review_payment" args={{ p_payment: p.id, p_status: "REJECTED" }} label="Rechazar" reasonArg="p_reason" tone="bad" />
              </span>
            )}
          </div>
        ))}
        {canPay && !["REJECTED", "CANCELLED", "CREATED"].includes(s.status) && <DeclarePayment suborderId={s.id} pending={Math.max(s.total - verified, 0)} methods={(s.conditions_snapshot.payment_methods ?? []).map((m) => m.kind)} />}
        {s.b2b_invoice_refs.length > 0 && (
          <p className="text-ink-soft">Factura: {s.b2b_invoice_refs.map((f) => `${f.number}${f.timbrado ? ` (timbrado ${f.timbrado})` : ""}`).join(", ")}</p>
        )}
      </div>
      <details className="border-t border-line p-4 text-sm">
        <summary className="cursor-pointer text-ink-soft">Historial</summary>
        <ol className="mt-2 space-y-1">
          {history.map((h) => <li key={h.id}>{fmtDate(h.at)} · {SUBORDER_LABEL[h.to_status]} <span className="text-ink-soft">({h.side}){h.reason ? ` — ${h.reason}` : ""}</span></li>)}
        </ol>
      </details>
      {side === "minorista" && <p className="px-4 pb-4 text-xs text-ink-soft">¿Un problema con este pedido? Escribinos desde <Link href="/mayoristas/panel" className="underline">el panel</Link>.</p>}
    </section>
  );
}

export { NEEDS_LOGISTICS };
