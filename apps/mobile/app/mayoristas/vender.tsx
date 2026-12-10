import { useState } from "react";
import { ScrollView, Pressable, Text, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { b2bErrorMessage } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, useLoad } from "@/lib/b2b";
import { RpcButton, Stepper } from "@/components/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

type CB = { branch_id: string; branch_name: string; city: string; trade_name: string };
type Offer = { id: string; label: string; price: number; min_qty: number; multiple: number };
type P = { id: string; number: number; retailer: string; branch: string; status: string; note: string | null; created_at: string; seller: string | null; lines: number };
const PROPOSAL_LABEL: Record<string, string> = { pendiente: "Esperando al comercio", aceptada: "Pasó al carrito", descartada: "Descartada" };

/**
 * El vendedor de la distribuidora arma un pedido para un cliente en la calle. El comercio lo recibe
 * como propuesta y lo pasa a su carrito: no se compra nada hasta que él confirma.
 */
export default function Vender() {
  const { org } = useLocalSearchParams<{ org: string }>();
  const [branch, setBranch] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { data, reload } = useLoad(async () => {
    const { data: canPropose } = await supabase.rpc("b2b_has_perm", { p_org: org, p_perm: "proposals.create" });
    const [{ data: branches }, { data: offers }, { data: props }] = await Promise.all([
      canPropose ? supabase.rpc("b2b_customer_branches", { p_distributor: org }) : Promise.resolve({ data: [] }),
      supabase.from("b2b_offers").select("id,base_price,min_qty,multiple,variant:b2b_variants(presentation,product:b2b_products(name,brand:b2b_brands(name)))").eq("distributor_id", org).eq("status", "publicada"),
      supabase.rpc("b2b_distributor_proposals", { p_distributor: org }),
    ]);
    const opts: Offer[] = (offers ?? []).map((o) => {
      const v = o.variant as unknown as { presentation: string; product: { name: string; brand: { name: string } } };
      return { id: o.id as string, label: `${v.product.brand.name} · ${v.product.name} · ${v.presentation}`, price: o.base_price as number, min_qty: o.min_qty as number, multiple: o.multiple as number };
    }).sort((a, b) => a.label.localeCompare(b.label));
    return { canPropose: canPropose === true, branches: (branches ?? []) as CB[], offers: opts, props: (props ?? []) as P[] };
  }, [org]);

  if (!data) return <View style={s.screen} />;
  const items = Object.entries(qty).filter(([, q]) => q > 0).map(([offer_id, q]) => ({ offer_id, qty: q }));
  const shown = data.offers.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase())).slice(0, 80);
  const target = branch ?? data.branches[0]?.branch_id ?? null;

  async function send() {
    if (!target) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("b2b_propose_order", { p_distributor: org, p_branch: target, p_items: items, p_note: note });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: b2bErrorMessage(error.message) });
    setQty({}); setNote(""); setMsg({ ok: true, text: "Propuesta enviada." }); reload();
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      {!data.canPropose && <Text style={s.soft}>Tu rol no puede tomar pedidos para clientes.</Text>}
      {data.canPropose && data.branches.length === 0 && <Text style={[s.card, s.soft]}>Tus clientes aparecen acá después de su primer pedido en Michimi.</Text>}
      {data.canPropose && data.branches.length > 0 && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={s.h2}>Nueva propuesta de pedido</Text>
          <Text style={s.soft}>El comercio la recibe por aviso y email, y la pasa a su carrito si le sirve.</Text>
          <Text style={{ fontWeight: "600" }}>Cliente y sucursal</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {data.branches.map((b) => {
              const on = b.branch_id === target;
              return (
                <Pressable key={b.branch_id} onPress={() => setBranch(b.branch_id)} style={[{ borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }, on ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.line }]}>
                  <Text style={{ color: on ? "#fff" : c.ink }}>{b.trade_name} · {b.branch_name} ({b.city})</Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput value={filter} onChangeText={setFilter} placeholder="Buscar producto" style={s.field} />
          {shown.map((o) => (
            <View key={o.id} style={{ borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8, gap: 6 }}>
              <Text style={s.body}>{o.label}</Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={s.soft}>{gs(o.price)}{o.min_qty > 1 ? ` · mín. ${o.min_qty}` : ""}{o.multiple > 1 ? ` · de a ${o.multiple}` : ""}</Text>
                <Stepper value={qty[o.id] ?? 0} min={0} step={o.multiple} onChange={(v) => setQty({ ...qty, [o.id]: v })} />
              </View>
            </View>
          ))}
          {shown.length === 0 && <Text style={s.soft}>Sin productos publicados.</Text>}
          <TextInput value={note} onChangeText={setNote} maxLength={500} placeholder="Nota para el comercio (opcional)" style={s.field} />
          <Button title={busy ? "Enviando…" : `Enviar propuesta (${items.length} productos)`} onPress={send} disabled={busy || items.length === 0} />
          {msg && <Text style={msg.ok ? { color: c.ok } : s.error}>{msg.text}</Text>}
        </View>
      )}
      <Text style={s.h2}>Propuestas enviadas</Text>
      {data.props.length === 0 && <Text style={s.soft}>Todavía no enviaste propuestas.</Text>}
      {data.props.map((p) => (
        <View key={p.id} style={[s.card, { gap: 6 }]}>
          <Text style={{ fontWeight: "700" }}>Propuesta {p.number} · {p.retailer} · {p.branch}</Text>
          <Text style={s.soft}>{p.lines} productos{p.seller ? ` · por ${p.seller}` : ""} · {fmtDate(p.created_at)}{p.note ? ` · “${p.note}”` : ""}</Text>
          <Text style={{ color: p.status === "aceptada" ? c.ok : p.status === "descartada" ? c.inkSoft : c.warn, fontWeight: "600" }}>{PROPOSAL_LABEL[p.status] ?? p.status}</Text>
          {data.canPropose && p.status === "pendiente" && <RpcButton fn="b2b_dismiss_proposal" args={{ p_proposal: p.id }} label="Retirar" tone="bad" onDone={reload} />}
        </View>
      ))}
    </ScrollView>
  );
}
