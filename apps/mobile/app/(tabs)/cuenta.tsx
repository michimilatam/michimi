import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { ORG_KIND_LABEL, orgsMenuLabel } from "@michimi/core";
import { useSession } from "@/lib/useSession";
import { supabase } from "@/lib/supabase";
import { loadMyOrgs, useLoad, WEB } from "@/lib/b2b";
import { Button } from "@/components/ui";
import { c, s } from "@/lib/theme";
import { unregisterPush } from "@/lib/push";

export default function Cuenta() {
  const { user, ready } = useSession();
  const { data: orgs } = useLoad(async () => (user ? loadMyOrgs(user.id) : []), [user?.id]);
  if (!ready) return null;
  if (!user) {
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.h1}>Tu cuenta</Text>
        <Text style={s.soft}>Ingresá para publicar, ofertar y calificar.</Text>
        <Button title="Ingresar" onPress={() => router.push("/ingresar")} />
      </View>
    );
  }
  const all = orgs ?? [];
  const shops = all.filter((o) => o.kind === "minorista");
  const others = all.filter((o) => o.kind !== "minorista");
  const row = (label: string, sub: string | null, go: () => void) => (
    <Pressable key={label} onPress={go} style={[s.card, { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: "700" }}>{label}</Text>
        {sub && <Text style={s.soft}>{sub}</Text>}
      </View>
      <Text style={{ fontSize: 22, color: c.inkSoft }}>›</Text>
    </Pressable>
  );
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>{(user.user_metadata.full_name as string) ?? user.email}</Text>
      {row("Mi perfil y reputación", null, () => router.push(`/perfil/${user.id}`))}
      {row("Verificar mi identidad", "Se hace en la web", () => Linking.openURL(`${WEB}/verificacion`))}
      {shops.length > 0 && (
        <>
          <Text style={[s.h2, { marginTop: 8 }]}>Mi negocio</Text>
          {row("Carrito", null, () => router.push("/mayoristas/carrito"))}
          {row("Mis pedidos", null, () => router.push("/mayoristas/pedidos"))}
          {row("Catálogo", null, () => router.push("/mayoristas/catalogo"))}
          {shops.map((o) => row(shops.length > 1 ? `Configuración · ${o.trade_name}` : "Configuración", "Mis locales y datos del negocio", () => router.push(`/mayoristas/organizacion?org=${o.id}`)))}
        </>
      )}
      {others.length > 0 && <Text style={[s.h2, { marginTop: 8 }]}>{orgsMenuLabel(others.map((o) => o.kind))} en Mayoristas</Text>}
      {others.map((o) => row(o.trade_name, `${ORG_KIND_LABEL[o.kind]} · Editar datos`, () => router.push(`/mayoristas/organizacion?org=${o.id}`)))}
      {orgs && orgs.length === 0 && <Button title="Registrar mi negocio en Mayoristas" kind="ghost" onPress={() => router.push("/mayoristas/registro")} />}
      <Button title="Cerrar sesión" kind="ghost" onPress={async () => { await unregisterPush(); await supabase.auth.signOut(); }} />
    </ScrollView>
  );
}
