import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { isOnlyRetailer, ORG_KIND_LABEL, ORG_STATUS_LABEL } from "@michimi/core";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { fmtDate, loadBranches, loadMyOrgs, useLoad, WEB, type MyOrg } from "@/lib/b2b";
import { Hint } from "@/components/b2b";
import { Button } from "@/components/ui";
import Catalogo from "@/app/mayoristas/catalogo";
import { c, s } from "@/lib/theme";

type Aviso = { id: string; title: string; body: string | null; created_at: string };
type Link = [string, () => void];

const PITCH = "Despensas, autoservicios, supermercados, copetines, comedores y kioscos desde acá pueden hacer su pedido. Los distribuidores autorizados de tu zona te entregan, te facturan y te cobran directamente.";

/** Panel de Mayoristas: un bloque por organización con los accesos que corresponden a su tipo. */
export default function Mayoristas() {
  const { user, ready } = useSession();
  const { data } = useLoad(async () => {
    if (!user) return null;
    const [orgs, branches, { data: avisos }] = await Promise.all([
      loadMyOrgs(user.id),
      loadBranches(),
      supabase.from("b2b_notifications").select("id,title,body,created_at").order("created_at", { ascending: false }).limit(10),
    ]);
    return { orgs, withBranch: new Set(branches.map((b) => b.org_id)), avisos: (avisos ?? []) as Aviso[] };
  }, [user?.id]);

  if (!ready) return null;
  if (!user) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.h1}>Abastecé tu negocio con productos a precio mayorista</Text>
        <Text style={s.body}>{PITCH}</Text>
        <Button title="Ingresar para registrar mi negocio" onPress={() => router.push("/ingresar")} />
      </View>
    );
  }
  if (!data) return <View style={s.screen} />;
  // Un negocio (solo comercio) entra directo a los productos que tiene a disposición; el panel queda para distribuidoras y marcas.
  if (isOnlyRetailer(data.orgs.map((o) => o.kind)) && data.orgs.every((o) => data.withBranch.has(o.id))) return <Catalogo />;

  const links = (o: MyOrg): Link[] =>
    o.kind === "minorista" ? [["Catálogo", () => router.push("/mayoristas/catalogo")], ["Carrito", () => router.push("/mayoristas/carrito")], ["Mis pedidos", () => router.push("/mayoristas/pedidos")], ["Mi negocio y locales", () => router.push(`/mayoristas/organizacion?org=${o.id}`)]]
    : o.kind === "distribuidor" ? [["Pedidos recibidos", () => router.push(`/mayoristas/recibidos?org=${o.id}`)], ["Vender a un cliente", () => router.push(`/mayoristas/vender?org=${o.id}`)], ["Marcas y zonas", () => router.push(`/mayoristas/marcas?org=${o.id}`)], ["Catálogo/Ofertas", () => router.push(`/mayoristas/ofertas?org=${o.id}`)], ["Mi distribuidora", () => router.push(`/mayoristas/organizacion?org=${o.id}`)]]
    : o.kind === "fabricante" ? [["Acuerdos y cobertura (web)", () => Linking.openURL(`${WEB}/mayoristas/marca?org=${o.id}`)], ["Mi marca / importadora", () => router.push(`/mayoristas/organizacion?org=${o.id}`)]]
    : [["Administración (web)", () => Linking.openURL(`${WEB}/admin?t=mayoristas`)]];

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      {data.orgs.length === 0 && (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={s.h2}>Abastecé tu negocio con productos a precio mayorista</Text>
          <Text style={s.body}>{PITCH}</Text>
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
          {o.kind === "minorista" && !data.withBranch.has(o.id) && (
            <Pressable onPress={() => router.push(`/mayoristas/sucursal?org=${o.id}&nuevo=1`)}>
              <Hint tone="box">Te falta cargar tu local. Tocá acá para marcarlo en el mapa: sin local no ves el catálogo.</Hint>
            </Pressable>
          )}
          {o.status === "pendiente" && <Text style={s.soft}>{o.kind === "minorista" ? "Estamos revisando tus datos. Mientras tanto podés ver en el Catálogo los productos que se entregan en tu departamento; los precios aparecen cuando te aprobemos." : "Estamos revisando tus datos. Te avisamos por la app cuando quede aprobado."}</Text>}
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
