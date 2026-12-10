import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { ORG_KIND_LABEL, ORG_STATUS_LABEL } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { fmtDate, loadMyOrgs, useLoad, WEB, type MyOrg } from "@/lib/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";

type Aviso = { id: string; title: string; body: string | null; created_at: string };
type Link = [string, () => void];

/** Panel de Mayoristas: un bloque por organización con los accesos que corresponden a su tipo. */
export default function Mayoristas() {
  const { user, ready } = useSession();
  const { data } = useLoad(async () => {
    if (!user) return null;
    const [orgs, { data: avisos }] = await Promise.all([
      loadMyOrgs(user.id),
      supabase.from("b2b_notifications").select("id,title,body,created_at").order("created_at", { ascending: false }).limit(10),
    ]);
    return { orgs, avisos: (avisos ?? []) as Aviso[] };
  }, [user?.id]);

  if (!ready) return null;
  if (!user) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.h1}>Mayoristas</Text>
        <Text style={s.body}>Comercios que compran a distribuidoras con precios mayoristas, en un solo carrito.</Text>
        <Button title="Ingresar" onPress={() => router.push("/ingresar")} />
      </View>
    );
  }
  if (!data) return <View style={s.screen} />;

  const links = (o: MyOrg): Link[] =>
    o.kind === "minorista" ? [["Catálogo", () => router.push("/mayoristas/catalogo")], ["Carrito", () => router.push("/mayoristas/carrito")], ["Mis pedidos", () => router.push("/mayoristas/pedidos")], ["Agregar sucursal", () => router.push(`/mayoristas/sucursal?org=${o.id}`)]]
    : o.kind === "distribuidor" ? [["Pedidos recibidos", () => router.push(`/mayoristas/recibidos?org=${o.id}`)], ["Vender a un cliente", () => router.push(`/mayoristas/vender?org=${o.id}`)], ["Ofertas y precios (web)", () => Linking.openURL(`${WEB}/mayoristas/distribuidor?org=${o.id}&t=ofertas`)]]
    : o.kind === "fabricante" ? [["Acuerdos y cobertura (web)", () => Linking.openURL(`${WEB}/mayoristas/marca?org=${o.id}`)]]
    : [["Administración (web)", () => Linking.openURL(`${WEB}/admin?t=mayoristas`)]];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      {data.orgs.length === 0 && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={s.body}>Todavía no sos parte de ningún comercio, distribuidora o marca.</Text>
          <Button title="Registrar mi comercio" onPress={() => router.push("/mayoristas/registro")} />
          <Button title="Soy distribuidor (web)" kind="ghost" onPress={() => Linking.openURL(`${WEB}/mayoristas/registro?tipo=distribuidor`)} />
        </View>
      )}
      {data.orgs.map((o) => (
        <View key={o.id} style={[s.card, { gap: 8 }]}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={s.h2}>{o.trade_name}</Text>
              <Text style={s.soft}>{ORG_KIND_LABEL[o.kind]} · {o.legal_name}</Text>
            </View>
            <Text style={{ fontWeight: "700", fontSize: 12, color: c.ink, backgroundColor: o.status === "aprobada" ? c.lima : c.paper, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start", overflow: "hidden" }}>{ORG_STATUS_LABEL[o.status]}</Text>
          </View>
          {o.status === "pendiente" && <Text style={s.soft}>Estamos revisando los datos.</Text>}
          {o.status_reason && o.status !== "aprobada" && <Text style={s.error}>{o.status_reason}</Text>}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {links(o).map(([label, go]) => (
              <Pressable key={label} onPress={go} style={{ borderWidth: 1, borderColor: c.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 }}>
                <Text style={{ fontWeight: "600" }}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {data.orgs.length > 0 && !data.orgs.some((o) => o.kind === "minorista") && (
        <Button title="Registrar un comercio" kind="ghost" onPress={() => router.push("/mayoristas/registro")} />
      )}
      {data.avisos.length > 0 && (
        <View style={[s.card, { gap: 8 }]}>
          <Text style={s.h2}>Avisos</Text>
          {data.avisos.map((a) => (
            <View key={a.id}>
              <Text style={{ fontWeight: "600" }}>{a.title} <Text style={s.soft}>· {fmtDate(a.created_at)}</Text></Text>
              {a.body && <Text style={s.soft}>{a.body}</Text>}
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
