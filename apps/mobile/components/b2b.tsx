import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { b2bErrorMessage, priceLockText, nextSteps, orgDocLabel, parseMoney, returnDeadline, RETURN_HOURS, PAYMENT_KIND_LABEL, PAYMENT_STATUS_LABEL, SUBORDER_LABEL, type PaymentKind, type PaymentStatus, type Side, type SuborderStatus } from "@michimi/core";
import { router } from "expo-router";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, type Branch } from "@/lib/b2b";
import { c, s } from "@/lib/theme";

/** Botón que llama una RPC b2b_. Con `reasonArg` primero pide el motivo (la base lo exige en rechazos y cancelaciones). */
export function RpcButton({ fn, args, label, reasonArg, tone = "ghost", done, onDone }: {
  fn: string; args: Record<string, unknown>; label: string; reasonArg?: string; tone?: "primary" | "ghost" | "bad"; done?: string; onDone?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  async function run() {
    if (reasonArg && !asking) return setAsking(true);
    setBusy(true); setError(null);
    const { error } = await supabase.rpc(fn, reasonArg ? { ...args, [reasonArg]: reason } : args);
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setAsking(false); setOk(true); onDone?.();
  }
  if (ok && done) return <Text style={{ color: c.ok, fontWeight: "600" }}>{done}</Text>;
  return (
    <View style={{ gap: 6 }}>
      {asking && <TextInput autoFocus value={reason} onChangeText={setReason} placeholder="Motivo" style={s.field} />}
      <Pressable accessibilityRole="button" onPress={run} disabled={busy || (asking && !reason.trim())}
        style={({ pressed }) => [s.btn, { height: 42 }, tone === "primary" ? s.btnPrimary : s.btnGhost, { opacity: pressed || busy ? 0.7 : 1 }]}>
        <Text style={[s.btnText, { fontSize: 15 }, tone === "bad" && { color: c.bad }]}>{busy ? "…" : asking ? `Confirmar: ${label.toLowerCase()}` : label}</Text>
      </Pressable>
      {error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

/** Cantidad con − / + respetando mínimo y múltiplo. */
export function Stepper({ value, onChange, min, step }: { value: number; onChange: (v: number) => void; min: number; step: number }) {
  const btn = (t: string, v: number, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => onChange(v)} style={[s.btnGhost, { width: 40, height: 40, borderRadius: 999, alignItems: "center", justifyContent: "center" }]}>
      <Text style={s.btnText}>{t}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {btn("−", Math.max(min, value - step), "Menos")}
      <TextInput value={String(value)} keyboardType="number-pad" accessibilityLabel="Cantidad"
        onChangeText={(t) => onChange(Math.max(0, Number(t.replace(/\D/g, "")) || 0))}
        style={[s.field, { height: 40, width: 60, textAlign: "center", paddingHorizontal: 4 }]} />
      {btn("+", value + step, "Más")}
    </View>
  );
}

/** Chips para elegir sucursal cuando hay más de una. */
export function BranchPicker({ branches, current, onPick }: { branches: Branch[]; current: string | null; onPick: (id: string) => void }) {
  if (branches.length < 2) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {branches.map((b) => (
        <Pressable key={b.id} onPress={() => onPick(b.id)} style={[{ borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 }, b.id === current ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line, backgroundColor: c.card }]}>
          <Text style={{ color: b.id === current ? "#fff" : c.ink, fontWeight: "600" }}>{b.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export interface SuborderData {
  id: string; status: SuborderStatus; delivery_fee: number; total: number; estimated_delivery: string | null; carrier: string | null; tracking_code: string | null;
  reject_reason: string | null; respond_by: string | null; delivered_at: string | null;
  seller_snapshot: { trade_name: string; legal_name: string; ruc: string; ruc_dv: number };
  conditions_snapshot: { payment_methods?: { kind: PaymentKind; instructions: string | null }[] };
  branch_snapshot: { name: string; address: string; city: string; region: string; contact_name?: string | null; contact_phone?: string | null; delivery_notes?: string | null; retailer?: { trade_name: string; legal_name: string; ruc: string | null; ruc_dv: number | null; ci?: string | null } };
  b2b_order_items: { id: string; qty: number; delivered_qty: number | null; return_qty: number | null; returned_qty: number | null; unit_price: number; line_total: number; snapshot: { product_name: string; presentation: string; brand: string } }[];
  b2b_payments: { id: string; amount: number; kind: PaymentKind; status: PaymentStatus; reference: string | null; reject_reason: string | null }[];
}

export const SUBORDER_SELECT = "id,status,delivery_fee,total,estimated_delivery,carrier,tracking_code,reject_reason,respond_by,delivered_at,seller_snapshot,conditions_snapshot,branch_snapshot,b2b_order_items(id,qty,delivered_qty,return_qty,returned_qty,unit_price,line_total,snapshot),b2b_payments(id,amount,kind,status,reference,reject_reason)";

const TONE: Partial<Record<SuborderStatus, string>> = { REJECTED: c.bad, CANCELLED: c.bad, DELIVERY_FAILED: c.bad, DELIVERED: c.ok, RETURNED: c.warn, PARTIALLY_DELIVERED: c.warn };

/**
 * Un subpedido en la app. Los cambios de estado simples van acá; entrega parcial, devoluciones,
 * pagos, facturas y datos de envío siguen en la web (se avisa con el texto del pie).
 */
export function SuborderView({ sub, side, canAct, canPay, onChange }: { sub: SuborderData; side: Side; canAct: boolean; canPay: boolean; onChange: () => void }) {
  const steps = (canAct ? nextSteps(sub.status, side) : []).filter((t) => !(side === "distribuidor" && t.to === "PARTIALLY_DELIVERED") && !(side === "minorista" && t.to === "RETURN_REQUESTED"));
  const verified = sub.b2b_payments.filter((p) => p.status === "VERIFIED").reduce((t, p) => t + p.amount, 0);
  const r = sub.branch_snapshot.retailer;
  return (
    <View style={[s.card, { gap: 8 }]}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={s.h2}>{side === "minorista" ? sub.seller_snapshot.trade_name : r?.trade_name ?? sub.branch_snapshot.name}</Text>
          <Text style={s.soft}>{side === "minorista" ? `Vende y factura: ${sub.seller_snapshot.legal_name} · RUC ${sub.seller_snapshot.ruc}-${sub.seller_snapshot.ruc_dv}` : r ? `${r.legal_name} · ${orgDocLabel(r)}` : ""}</Text>
        </View>
        <Text style={{ fontWeight: "700", color: TONE[sub.status] ?? c.ink }}>{SUBORDER_LABEL[sub.status]}</Text>
      </View>
      {sub.reject_reason && <Text style={s.error}>Motivo: {sub.reject_reason}</Text>}
      {sub.b2b_order_items.map((i) => (
        <View key={i.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <Text style={[s.body, { flex: 1 }]}>
            {i.snapshot.product_name} · {i.snapshot.presentation}
            <Text style={s.soft}>{"\n"}{i.snapshot.brand} · {i.qty} × {gs(i.unit_price)}{i.delivered_qty != null && i.delivered_qty !== i.qty ? ` · entregadas ${i.delivered_qty}` : ""}{i.returned_qty ? ` · devueltas ${i.returned_qty}` : sub.status === "RETURN_REQUESTED" && i.return_qty ? ` · devolución pedida: ${i.return_qty}` : ""}</Text>
          </Text>
          <Text style={[s.body, { fontVariant: ["tabular-nums"] }]}>{gs(i.line_total)}</Text>
        </View>
      ))}
      <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8, gap: 2 }}>
        <Row k="Envío" v={sub.delivery_fee ? gs(sub.delivery_fee) : "Sin cargo"} />
        <Row k="Total" v={gs(sub.total)} bold />
        <Row k="Pagos verificados" v={gs(verified)} />
        {sub.estimated_delivery && <Row k="Entrega estimada" v={new Date(sub.estimated_delivery + "T12:00:00").toLocaleDateString("es-PY")} />}
        {sub.carrier && <Row k="Transporte" v={`${sub.carrier}${sub.tracking_code ? ` · ${sub.tracking_code}` : ""}`} />}
      </View>
      {side === "distribuidor" && (
        <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
          <Text style={{ fontWeight: "600" }}>Entregar en {sub.branch_snapshot.name}</Text>
          <Text style={s.soft}>{sub.branch_snapshot.address}, {sub.branch_snapshot.city} ({sub.branch_snapshot.region})</Text>
          {sub.branch_snapshot.contact_name && <Text style={s.soft}>Contacto: {sub.branch_snapshot.contact_name} {sub.branch_snapshot.contact_phone ?? ""}</Text>}
          {sub.branch_snapshot.delivery_notes && <Text style={s.soft}>Indicaciones: {sub.branch_snapshot.delivery_notes}</Text>}
          {sub.respond_by && sub.status === "SENT_TO_DISTRIBUTOR" && <Text style={{ color: c.warn }}>Respondé antes del {fmtDate(sub.respond_by)}.</Text>}
        </View>
      )}
      {side === "minorista" && (sub.conditions_snapshot.payment_methods ?? []).length > 0 && (
        <Text style={s.soft}>Pagás directo a {sub.seller_snapshot.trade_name}: {(sub.conditions_snapshot.payment_methods ?? []).map((m) => `${PAYMENT_KIND_LABEL[m.kind]}${m.instructions ? ` (${m.instructions})` : ""}`).join(", ")}.</Text>
      )}
      <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8, gap: 6 }}>
        <Text style={{ fontWeight: "600" }}>Pagos (directo a {sub.seller_snapshot.trade_name})</Text>
        {sub.b2b_payments.length === 0 && <Text style={s.soft}>Todavía no hay pagos informados.</Text>}
        {sub.b2b_payments.map((p) => (
          <View key={p.id} style={{ gap: 6 }}>
            <Text style={s.body}>{gs(p.amount)} · {PAYMENT_KIND_LABEL[p.kind]}{p.reference ? ` · ${p.reference}` : ""} <Text style={s.soft}>· {PAYMENT_STATUS_LABEL[p.status]}{p.reject_reason ? ` (${p.reject_reason})` : ""}</Text></Text>
            {side === "distribuidor" && canPay && ["DECLARED", "PROOF_RECEIVED"].includes(p.status) && (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}><RpcButton fn="b2b_review_payment" args={{ p_payment: p.id, p_status: "VERIFIED" }} label="Verificar" tone="primary" onDone={onChange} /></View>
                <View style={{ flex: 1 }}><RpcButton fn="b2b_review_payment" args={{ p_payment: p.id, p_status: "REJECTED" }} label="Rechazar" reasonArg="p_reason" tone="bad" onDone={onChange} /></View>
              </View>
            )}
          </View>
        ))}
        {side === "minorista" && canPay && !["REJECTED", "CANCELLED", "CREATED"].includes(sub.status) && (
          <DeclarePayment suborderId={sub.id} pending={Math.max(sub.total - verified, 0)} methods={(sub.conditions_snapshot.payment_methods ?? []).map((m) => m.kind)} onDone={onChange} />
        )}
      </View>
      {steps.length > 0 && (
        <View style={{ gap: 8 }}>
          {steps.map((t) => (
            <RpcButton key={t.to} fn="b2b_suborder_transition" args={{ p_suborder: sub.id, p_to: t.to }} onDone={onChange}
              label={side === "minorista" && t.to === "DELIVERED" ? "Confirmar que recibí" : sub.status === "RETURN_REQUESTED" ? (t.to === "RETURNED" ? "Aceptar devolución" : "Rechazar devolución") : SUBORDER_LABEL[t.to]}
              reasonArg={t.needsReason ? "p_reason" : undefined} tone={["REJECTED", "CANCELLED", "DELIVERY_FAILED"].includes(t.to) ? "bad" : t.to === "ACCEPTED" ? "primary" : "ghost"} />
          ))}
        </View>
      )}
      {side === "minorista" && canAct && (sub.status === "DELIVERED" || sub.status === "PARTIALLY_DELIVERED") && sub.delivered_at && returnDeadline(sub.delivered_at) > new Date() && (
        <RequestReturn suborderId={sub.id} deadline={returnDeadline(sub.delivered_at).toISOString()} onDone={onChange}
          items={sub.b2b_order_items.map((i) => ({ id: i.id, label: `${i.snapshot.product_name} · ${i.snapshot.presentation}`, max: i.delivered_qty ?? i.qty }))} />
      )}
      {side === "distribuidor" && <Text style={[s.soft, { fontSize: 12 }]}>Entrega parcial, datos de envío y facturas: desde michimi.com.</Text>}
    </View>
  );
}

function Row({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={bold ? { fontWeight: "700" } : s.soft}>{k}</Text>
      <Text style={[{ fontVariant: ["tabular-nums"] }, bold && { fontWeight: "700" }]}>{v}</Text>
    </View>
  );
}

/** El comercio informa un pago hecho directo a la distribuidora; queda "sin verificar" hasta que ella lo confirme. */
function DeclarePayment({ suborderId, pending, methods, onDone }: { suborderId: string; pending: number; methods: PaymentKind[]; onDone: () => void }) {
  const kinds = methods.length ? methods : (Object.keys(PAYMENT_KIND_LABEL) as PaymentKind[]);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(pending ? pending.toLocaleString("es-PY") : "");
  const [kind, setKind] = useState<PaymentKind>(kinds[0]!);
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Pressable onPress={() => setOpen(true)} style={[s.btn, s.btnGhost, { height: 42 }]}><Text style={[s.btnText, { fontSize: 15 }]}>Informar un pago</Text></Pressable>;
  async function send() {
    const m = parseMoney(amount, "PYG");
    if (!m || m.amount <= 0) return setError("Escribí el monto.");
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("b2b_declare_payment", { p_suborder: suborderId, p_amount: m.amount, p_kind: kind, p_reference: ref || null, p_proof_path: null });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setOpen(false); onDone();
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.soft}>Pagaste directo a la distribuidora: contale cuánto y cómo para que lo verifique.</Text>
      <TextInput value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder="Monto (₲)" style={s.field} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {kinds.map((k) => (
          <Pressable key={k} onPress={() => setKind(k)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }, k === kind ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line }]}>
            <Text style={{ color: k === kind ? "#fff" : c.ink }}>{PAYMENT_KIND_LABEL[k]}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput value={ref} onChangeText={setRef} placeholder="Referencia (n.º de transferencia)" style={s.field} />
      {error && <Text style={s.error}>{error}</Text>}
      <Pressable onPress={send} disabled={busy} style={[s.btn, s.btnPrimary, { height: 42, opacity: busy ? 0.7 : 1 }]}><Text style={s.btnText}>{busy ? "…" : "Informar pago"}</Text></Pressable>
    </View>
  );
}

/** Devolución por producto dentro del plazo desde la entrega (P-04). */
function RequestReturn({ suborderId, deadline, items, onDone }: { suborderId: string; deadline: string; items: { id: string; label: string; max: number }[]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = Object.entries(qty).filter(([, q]) => q > 0).map(([item_id, q]) => ({ item_id, qty: q }));
  if (!open) return (
    <View style={{ gap: 4 }}>
      <Pressable onPress={() => setOpen(true)} style={[s.btn, s.btnGhost, { height: 42 }]}><Text style={[s.btnText, { fontSize: 15 }]}>Pedir devolución</Text></Pressable>
      <Text style={[s.soft, { fontSize: 12 }]}>Tenés hasta el {fmtDate(deadline)} ({RETURN_HOURS} h desde la entrega).</Text>
    </View>
  );
  async function send() {
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("b2b_request_return", { p_suborder: suborderId, p_lines: lines, p_reason: reason });
    setBusy(false);
    if (error) return setError(b2bErrorMessage(error.message));
    setOpen(false); onDone();
  }
  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
      <Text style={{ fontWeight: "600" }}>¿Qué devolvés?</Text>
      {items.map((i) => (
        <View key={i.id} style={{ gap: 4 }}>
          <Text style={s.body}>{i.label} <Text style={s.soft}>(recibiste {i.max})</Text></Text>
          <Stepper value={qty[i.id] ?? 0} min={0} step={1} onChange={(v) => setQty({ ...qty, [i.id]: Math.min(i.max, v) })} />
        </View>
      ))}
      <TextInput value={reason} onChangeText={setReason} placeholder="Motivo: dañado, vencido, faltante…" style={s.field} />
      {error && <Text style={s.error}>{error}</Text>}
      <Pressable onPress={send} disabled={busy || lines.length === 0 || !reason.trim()} style={[s.btn, s.btnPrimary, { height: 42, opacity: busy || lines.length === 0 || !reason.trim() ? 0.6 : 1 }]}><Text style={s.btnText}>{busy ? "Enviando…" : "Pedir devolución"}</Text></Pressable>
      <Pressable onPress={() => setOpen(false)}><Text style={[s.soft, { textAlign: "center", textDecorationLine: "underline" }]}>Cancelar</Text></Pressable>
    </View>
  );
}

/** Ayuda corta en lenguaje simple debajo de un campo o al empezar un paso. */
export function Hint({ children, tone = "soft" }: { children: React.ReactNode; tone?: "soft" | "box" | "error" }) {
  if (tone !== "soft") {
    const bad = tone === "error";
    return (
      <View accessibilityRole={bad ? "alert" : undefined} style={{ flexDirection: "row", gap: 8, backgroundColor: bad ? "#fdecea" : "#f3fbd9", borderColor: bad ? c.bad : c.lima, borderWidth: 1, borderRadius: 12, padding: 10 }}>
        <Text style={{ fontSize: 16 }}>{bad ? "⚠️" : "💡"}</Text>
        <Text style={[s.body, { flex: 1 }]}>{children}</Text>
      </View>
    );
  }
  return <Text style={[s.soft, { fontSize: 13 }]}>{children}</Text>;
}

/** Vuelve a cargar al carrito los productos de un pedido anterior (precios y stock se recalculan en el carrito). */
export function RepeatOrder({ orderId, compact = false }: { orderId: string; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true); setError(null);
    const { data, error } = await supabase.rpc("b2b_repeat_order", { p_order: orderId });
    setBusy(false);
    if (error || !data) return setError(b2bErrorMessage(error?.message));
    const r = data as { added: number; skipped: number; branch_id: string };
    router.push(`/mayoristas/carrito?sucursal=${r.branch_id}&repetido=${r.added}-${r.skipped}`);
  }
  return (
    <View style={{ gap: 4, alignSelf: compact ? "flex-start" : "stretch" }}>
      <Pressable accessibilityRole="button" onPress={run} disabled={busy}
        style={({ pressed }) => [compact ? { borderWidth: 1, borderColor: c.ink, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 } : [s.btn, s.btnPrimary], { opacity: pressed || busy ? 0.7 : 1 }]}>
        <Text style={compact ? { fontWeight: "700", color: c.ink } : s.btnText}>{busy ? "Cargando…" : "↻ Repetir este pedido"}</Text>
      </Pressable>
      {error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

/** Aviso de por qué no se ven precios (comercio en revisión o ubicación sin validar). */
export function PriceLock({ approved, located }: { approved: boolean; located: boolean }) {
  const t = priceLockText(approved, located);
  return (
    <View accessibilityRole="summary" style={[s.card, { borderColor: c.warn, gap: 4 }]}>
      <Text style={{ fontWeight: "700" }}>🔒 {t.title}</Text>
      <Text style={s.soft}>{t.body}</Text>
    </View>
  );
}

