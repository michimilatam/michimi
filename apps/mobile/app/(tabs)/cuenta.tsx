import { Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { ORG_KIND_LABEL, orgsMenuLabel } from "@michimi/core";
import { useSession } from "@/lib/useSession";
import { supabase } from "@/lib/supabase";
import { loadMyOrgs, useLoad } from "@/lib/b2b";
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
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>{(user.user_metadata.full_name as string) ?? user.email}</Text>
      <Button title="Ver mi perfil y reputación" kind="ghost" onPress={() => router.push(`/perfil/${user.id}`)} />
      {(orgs ?? []).length > 0 && <Text style={[s.h2, { marginTop: 8 }]}>{orgsMenuLabel((orgs ?? []).map((o) => o.kind))} en Mayoristas</Text>}
      {(orgs ?? []).map((o) => (
        <Pressable key={o.id} onPress={() => router.push(`/mayoristas/organizacion?org=${o.id}`)} style={[s.card, { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: "700" }}>{o.trade_name}</Text>
            <Text style={s.soft}>{ORG_KIND_LABEL[o.kind]} · {o.kind === "minorista" ? "Editar datos y locales" : "Editar datos"}</Text>
          </View>
          <Text style={{ fontSize: 22, color: c.inkSoft }}>›</Text>
        </Pressable>
      ))}
      {orgs && orgs.length === 0 && <Button title="Registrar mi negocio en Mayoristas" kind="ghost" onPress={() => router.push("/mayoristas/registro")} />}
      <Button title="Cerrar sesión" kind="ghost" onPress={async () => { await unregisterPush(); await supabase.auth.signOut(); }} />
    </ScrollView>
  );
}
