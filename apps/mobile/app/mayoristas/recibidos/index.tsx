import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SUBORDER_LABEL, type SuborderStatus } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { fmtDate, gs, useLoad } from "@/lib/b2b";
import { c, s } from "@/lib/theme";

const OPEN: SuborderStatus[] = ["SENT_TO_DISTRIBUTOR", "ACCEPTED", "PREPARING", "READY_FOR_DISPATCH", "DISPATCHED", "IN_DELIVERY", "DELIVERY_FAILED", "RETURN_REQUESTED"];
type Sub = { id: string; status: SuborderStatus; total: number; created_at: string; respond_by: string | null; order_number: number; branch_snapshot: { name: string; city: string; retailer?: { trade_name: string } } };

/** Pedidos que recibe la distribuidora, abiertos o cerrados. */
export default function Recibidos() {
  const { org } = useLocalSearchParams<{ org: string }>();
  const [closed, setClosed] = useState(false);
  const { data } = useLoad(async () => {
    let q = supabase.from("b2b_suborders").select("id,status,total,created_at,respond_by,branch_snapshot,order_number").eq("distributor_id", org).order("created_at", { ascending: false }).limit(200);
    q = closed ? q.not("status", "in", `(${OPEN.join(",")})`) : q.in("status", OPEN);
    return ((await q).data ?? []) as unknown as Sub[];
  }, [org, closed]);
  const tab = (label: string, on: boolean, v: boolean) => (
    <Pressable onPress={() => setClosed(v)} style={{ paddingVertical: 6 }}>
      <Text style={on ? { fontWeight: "700", textDecorationLine: "underline" } : s.soft}>{label}</Text>
    </Pressable>
  );
  return (
    <FlatList style={s.screen} contentContainerStyle={s.pad} data={data ?? []} keyExtractor={(x) => x.id}
      ListHeaderComponent={<View style={{ flexDirection: "row", gap: 16 }}>{tab("Abiertos", !closed, false)}{tab("Cerrados", closed, true)}</View>}
      ListEmptyComponent={data ? <Text style={[s.soft, { textAlign: "center", padding: 24 }]}>No hay pedidos {closed ? "cerrados" : "abiertos"}.</Text> : undefined}
      renderItem={({ item: x }) => {
        const late = x.status === "SENT_TO_DISTRIBUTOR" && x.respond_by && new Date(x.respond_by) < new Date();
        return (
          <Pressable onPress={() => router.push(`/mayoristas/recibidos/${x.id}`)} style={[s.card, { flexDirection: "row", justifyContent: "space-between", gap: 8 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: "700" }}>Pedido {x.order_number} · {x.branch_snapshot.retailer?.trade_name}</Text>
              <Text style={s.soft}>{x.branch_snapshot.name}, {x.branch_snapshot.city} · {fmtDate(x.created_at)}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ fontWeight: "700", fontVariant: ["tabular-nums"] }}>{gs(x.total)}</Text>
              <Text style={late ? { color: c.bad } : s.soft}>{SUBORDER_LABEL[x.status]}{late ? " · vencido" : ""}</Text>
            </View>
          </Pressable>
        );
      }}
    />
  );
}
