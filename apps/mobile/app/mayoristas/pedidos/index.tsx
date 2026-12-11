import { FlatList, Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { ORDER_LABEL, type OrderStatus } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, useLoad } from "@/lib/b2b";
import { Button } from "@/components/ui";
import { RepeatOrder } from "@/components/b2b";
import { s } from "@/lib/theme";

type O = { id: string; number: number; status: OrderStatus; total_amount: number; placed_at: string; branch_snapshot: { name: string }; b2b_suborders: { seller_snapshot: { trade_name: string } }[] };

export default function Pedidos() {
  const { data } = useLoad(async () => {
    const { data } = await supabase.from("b2b_orders").select("id,number,status,total_amount,placed_at,branch_snapshot,b2b_suborders(seller_snapshot)").order("placed_at", { ascending: false }).limit(100);
    return (data ?? []) as unknown as O[];
  }, []);
  if (!data) return <View style={s.screen} />;
  return (
    <FlatList style={s.screen} contentContainerStyle={s.pad} data={data} keyExtractor={(o) => o.id}
      ListHeaderComponent={<Button title="Nuevo pedido" onPress={() => router.push("/mayoristas/catalogo")} />}
      ListEmptyComponent={<Text style={[s.soft, { textAlign: "center", padding: 24 }]}>Todavía no hiciste pedidos.</Text>}
      renderItem={({ item: o }) => (
        <Pressable onPress={() => router.push(`/mayoristas/pedidos/${o.id}`)} style={[s.card, { flexDirection: "row", justifyContent: "space-between", gap: 8 }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: "700" }}>Pedido {o.number}</Text>
            <Text style={s.soft}>{o.branch_snapshot.name} · {fmtDate(o.placed_at)}</Text>
            <Text style={s.soft}>{o.b2b_suborders.map((x) => x.seller_snapshot.trade_name).join(", ")}</Text>
            <View style={{ marginTop: 6 }}><RepeatOrder orderId={o.id} compact /></View>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontWeight: "700", fontVariant: ["tabular-nums"] }}>{gs(o.total_amount)}</Text>
            <Text style={s.soft}>{ORDER_LABEL[o.status]}</Text>
          </View>
        </Pressable>
      )}
    />
  );
}
