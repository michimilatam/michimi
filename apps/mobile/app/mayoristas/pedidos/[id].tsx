import { ScrollView, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { ORDER_LABEL, type OrderStatus } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, useLoad } from "@/lib/b2b";
import { RepeatOrder, SUBORDER_SELECT, SuborderView, type SuborderData } from "@/components/b2b";
import { s } from "@/lib/theme";

type O = { id: string; number: number; status: OrderStatus; total_amount: number; placed_at: string; notes: string | null; branch_id: string; branch_snapshot: { name: string; address: string; city: string }; b2b_suborders: SuborderData[] };

/** Pedido del comercio: un bloque por distribuidor; "Confirmar que recibí" y cancelar se hacen desde acá. */
export default function Pedido() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, reload } = useLoad(async () => {
    const { data: o } = await supabase.from("b2b_orders").select(`id,number,status,total_amount,placed_at,notes,branch_id,branch_snapshot,b2b_suborders(${SUBORDER_SELECT})`).eq("id", id).maybeSingle();
    if (!o) return { o: null, canAct: false, canPay: false };
    const [{ data: canAct }, { data: canPay }] = await Promise.all([
      supabase.rpc("b2b_can_branch", { p_branch: o.branch_id, p_perm: "orders.place" }),
      supabase.rpc("b2b_can_branch", { p_branch: o.branch_id, p_perm: "payments.declare" }),
    ]);
    return { o: o as unknown as O, canAct: canAct === true, canPay: canPay === true };
  }, [id]);
  if (!data) return <View style={s.screen} />;
  const { o, canAct, canPay } = data;
  if (!o) return <View style={[s.screen, s.pad]}><Text style={s.body}>No encontramos ese pedido.</Text></View>;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <View>
        <Text style={s.h1}>Pedido {o.number}</Text>
        <Text style={{ fontWeight: "700" }}>{ORDER_LABEL[o.status]}</Text>
        <Text style={s.soft}>{fmtDate(o.placed_at)} · {o.branch_snapshot.name}, {o.branch_snapshot.address}, {o.branch_snapshot.city} · Total {gs(o.total_amount)}</Text>
        {o.notes && <Text style={s.soft}>Nota: {o.notes}</Text>}
      </View>
      {canAct && <RepeatOrder orderId={o.id} />}
      <Text style={s.soft}>Cada distribuidor maneja su parte por separado: puede que lleguen en días distintos.</Text>
      {o.b2b_suborders.map((x) => <SuborderView key={x.id} sub={x} side="minorista" canAct={canAct} canPay={canPay} onChange={reload} />)}
    </ScrollView>
  );
}
