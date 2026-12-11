import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { b2bErrorMessage, LINE_PROBLEM_LABEL, PAYMENT_KIND_LABEL, type LineProblem, type PaymentKind } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { gs, loadBranches, newKey, useLoad } from "@/lib/b2b";
import { BranchPicker, Hint, RpcButton } from "@/components/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

interface QLine { offer_id: string; product_name: string; presentation: string; brand_name: string; qty: number; unit_price: number | null; line_total: number; problems: LineProblem[] }
interface QGroup {
  distributor_id: string; trade_name: string; subtotal: number; delivery_fee: number; total: number; min_order_amount: number; min_ok: boolean;
  delivery_days: string | null; lead_days: number; response_hours: number; payment_methods: { kind: PaymentKind }[]; notes: string | null; lines: QLine[];
}
interface Quote { branch_ready: boolean; groups: QGroup[]; total: number; ok: boolean; hash: string }
type Prop = { id: string; distributor: string; note: string | null; items: { product: string; presentation: string; brand: string; qty: number }[] };

/** Carrito de la sucursal: propuestas del vendedor, cotización por distribuidor y confirmación con el hash de lo que se ve. */
export default function Carrito() {
  const params = useLocalSearchParams<{ sucursal?: string; repetido?: string }>();
  const [picked, setPicked] = useState<string | undefined>(params.sucursal);
  const [key] = useState(newKey);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, reload } = useLoad(async () => {
    const branches = await loadBranches();
    const current = branches.find((b) => b.id === picked) ?? branches[0] ?? null;
    if (!current) return { branches, current, quote: null, cartId: null, props: [] as Prop[], err: null };
    const [{ data: quote, error: err }, { data: cart }, { data: props }] = await Promise.all([
      supabase.rpc("b2b_cart_quote", { p_branch: current.id }),
      supabase.from("b2b_carts").select("id").eq("branch_id", current.id).maybeSingle(),
      supabase.rpc("b2b_branch_proposals", { p_branch: current.id }),
    ]);
    return { branches, current, quote: quote as Quote | null, cartId: (cart?.id as string | undefined) ?? null, props: (props ?? []) as Prop[], err: err?.message ?? null };
  }, [picked]);

  if (!data) return <View style={s.screen} />;
  const { branches, current, quote: q, cartId, props } = data;
  if (!current) return <View style={[s.screen, s.pad]}><Text style={s.body}>No tenés sucursales.</Text></View>;

  async function confirm() {
    if (!q || !current) return;
    setBusy(true); setError(null);
    const { data: orderId, error } = await supabase.rpc("b2b_checkout", { p_branch: current.id, p_quote_hash: q.hash, p_idempotency_key: key, p_notes: notes || null });
    setBusy(false);
    if (error || !orderId) {
      setError(b2bErrorMessage(error?.message));
      if (error?.message.includes("PRECIO_CAMBIO")) reload();
      return;
    }
    router.replace(`/mayoristas/pedidos/${orderId}`);
  }
  async function remove(offerId: string) {
    if (!cartId) return;
    await supabase.from("b2b_cart_items").delete().eq("cart_id", cartId).eq("offer_id", offerId);
    reload();
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.soft}>Entrega en <Text style={{ fontWeight: "700", color: c.ink }}>{current.name}</Text> · {current.address}, {current.city}</Text>
      <BranchPicker branches={branches} current={current.id} onPick={setPicked} />
      {params.repetido && (() => {
        const [added, skipped] = params.repetido.split("-").map(Number);
        return <Hint tone="box">{`Cargamos ${added} producto${added === 1 ? "" : "s"} de tu pedido anterior.${skipped ? ` ${skipped} ya no está${skipped === 1 ? "" : "n"} disponible${skipped === 1 ? "" : "s"}.` : ""} Revisá cantidades y precios antes de confirmar.`}</Hint>;
      })()}
      {props.map((p) => (
        <View key={p.id} style={[s.card, { borderColor: c.lima, borderWidth: 2, gap: 6 }]}>
          <Text style={s.h2}>Propuesta de {p.distributor}</Text>
          <Text style={s.soft}>Te la armó su vendedor{p.note ? `: “${p.note}”` : "."} Si la pasás al carrito, revisás precios y confirmás como siempre.</Text>
          {p.items.map((i, k) => <Text key={k} style={s.body}><Text style={{ fontWeight: "700" }}>{i.qty}</Text> × {i.brand} · {i.product} · {i.presentation}</Text>)}
          <RpcButton fn="b2b_accept_proposal" args={{ p_proposal: p.id }} label="Pasar al carrito" tone="primary" onDone={reload} />
          <RpcButton fn="b2b_dismiss_proposal" args={{ p_proposal: p.id }} label="Descartar" onDone={reload} />
        </View>
      ))}
      {data.err && <Text style={s.error}>{data.err}</Text>}
      {q && q.groups.length === 0 && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={[s.soft, { textAlign: "center" }]}>El carrito está vacío.</Text>
          <Button title="Ver catálogo" kind="ghost" onPress={() => router.push(`/mayoristas/catalogo?sucursal=${current.id}`)} />
        </View>
      )}
      {q && q.groups.length > 0 && (
        <>
          <Text style={s.soft}>Tu pedido se divide en <Text style={{ fontWeight: "700", color: c.ink }}>{q.groups.length} {q.groups.length === 1 ? "distribuidor" : "distribuidores"}</Text>. Cada uno confirma, entrega, factura y cobra su parte por separado.</Text>
          {q.groups.map((g) => (
            <View key={g.distributor_id} style={[s.card, { gap: 8 }]}>
              <Text style={s.h2}>{g.trade_name}</Text>
              <Text style={s.soft}>Responde en hasta {g.response_hours} h · entrega estimada en {g.lead_days} día{g.lead_days === 1 ? "" : "s"}{g.delivery_days ? ` · reparte ${g.delivery_days}` : ""}</Text>
              {g.lines.map((l) => (
                <View key={l.offer_id} style={{ flexDirection: "row", gap: 8, alignItems: "center", borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: "600" }}>{l.product_name} <Text style={s.soft}>· {l.presentation}</Text></Text>
                    <Text style={s.soft}>{l.brand_name} · {l.qty} × {l.unit_price ? gs(l.unit_price) : "sin precio"}</Text>
                    {l.problems.map((p) => <Text key={p} style={s.error}>{LINE_PROBLEM_LABEL[p]}</Text>)}
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={{ fontWeight: "600", fontVariant: ["tabular-nums"] }}>{gs(l.line_total)}</Text>
                    {cartId && <Pressable onPress={() => remove(l.offer_id)} accessibilityLabel="Quitar del carrito"><Text style={[s.soft, { textDecorationLine: "underline" }]}>Quitar</Text></Pressable>}
                  </View>
                </View>
              ))}
              <View style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
                <Text style={s.soft}>Subtotal {gs(g.subtotal)} · Envío {g.delivery_fee ? gs(g.delivery_fee) : "sin cargo"}</Text>
                <Text style={{ fontWeight: "700" }}>Total {g.trade_name}: {gs(g.total)}</Text>
              </View>
              {!g.min_ok && <Text style={s.error}>Pedido mínimo de este distribuidor: {gs(g.min_order_amount)}.</Text>}
              <Text style={s.soft}>Pagás directo a {g.trade_name}: {g.payment_methods.length ? g.payment_methods.map((m) => PAYMENT_KIND_LABEL[m.kind]).join(", ") : "te informa los medios al aceptar"}.{g.notes ? ` ${g.notes}` : ""}</Text>
            </View>
          ))}
          <View style={[s.card, { borderColor: c.ink, gap: 8 }]}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={s.h2}>Total de todos los pedidos</Text>
              <Text style={[s.h2, { fontVariant: ["tabular-nums"] }]}>{gs(q.total)}</Text>
            </View>
            {!q.branch_ready && <Text style={{ color: c.warn }}>La sucursal todavía no puede comprar: falta validar la ubicación o aprobar el comercio.</Text>}
            <TextInput value={notes} onChangeText={setNotes} placeholder="Nota para los distribuidores (opcional)" style={s.field} />
            {error && <Text style={s.error}>{error}</Text>}
            <Button title={busy ? "Confirmando…" : "Confirmar pedido"} onPress={confirm} disabled={busy || !q.ok} />
            <Text style={[s.soft, { fontSize: 12 }]}>Al confirmar aceptás los precios y condiciones de cada distribuidor que ves arriba.</Text>
          </View>
        </>
      )}
    </ScrollView>
  );
}
