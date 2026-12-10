import { ScrollView, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { supabase } from "@/lib/supabase";
import { fmtDate, useLoad } from "@/lib/b2b";
import { SUBORDER_SELECT, SuborderView, type SuborderData } from "@/components/b2b";
import { s } from "@/lib/theme";

/** Pedido recibido por la distribuidora: aceptar, rechazar y avanzar estados según su permiso. */
export default function Recibido() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, reload } = useLoad(async () => {
    const { data } = await supabase.from("b2b_suborders").select(`${SUBORDER_SELECT},distributor_id,created_at,order_number`).eq("id", id).maybeSingle();
    if (!data) return { x: null, canAct: false, canPay: false };
    const x = data as unknown as SuborderData & { distributor_id: string; created_at: string; order_number: number };
    const perm = async (p: string) => (await supabase.rpc("b2b_has_perm", { p_org: x.distributor_id, p_perm: p })).data === true;
    const [process, logistics, payments] = await Promise.all([perm("suborders.process"), perm("logistics.manage"), perm("payments.verify")]);
    return { x, canAct: process || logistics, canPay: payments };
  }, [id]);
  if (!data) return <View style={s.screen} />;
  if (!data.x) return <View style={[s.screen, s.pad]}><Text style={s.body}>No encontramos ese pedido.</Text></View>;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <View>
        <Text style={s.h1}>Pedido {data.x.order_number}</Text>
        <Text style={s.soft}>{fmtDate(data.x.created_at)}</Text>
      </View>
      <SuborderView sub={data.x} side="distribuidor" canAct={data.canAct} canPay={data.canPay} onChange={reload} />
    </ScrollView>
  );
}
