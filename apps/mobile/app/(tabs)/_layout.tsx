import { useEffect, useState } from "react";
import { Tabs, router } from "expo-router";
import { Text, type ColorValue } from "react-native";
import { c } from "@/lib/theme";
import { useSession } from "@/lib/useSession";
import { useUnread } from "@/lib/useUnread";
import { loadMyOrgs } from "@/lib/b2b";

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

/** Una vez por apertura de la app: quien tiene un negocio en Mayoristas entra directo ahí. */
let sentToB2b: string | null = null;

export default function TabsLayout() {
  const { user } = useSession();
  const unread = useUnread(user?.id ?? null);
  const [b2b, setB2b] = useState(false);
  useEffect(() => {
    if (!user) { setB2b(false); return; }
    loadMyOrgs(user.id).then((orgs) => {
      const has = orgs.length > 0;
      setB2b(has);
      if (has && sentToB2b !== user.id) { sentToB2b = user.id; router.navigate("/mayoristas"); }
    });
  }, [user?.id]);

  const mayoristas = <Tabs.Screen key="mayoristas" name="mayoristas" options={{ title: "Mayoristas", tabBarIcon: icon("▦") }} />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: c.ink },
        headerTintColor: "#fff",
        tabBarActiveTintColor: c.ink,
        tabBarInactiveTintColor: c.inkSoft,
        tabBarStyle: { borderTopColor: c.line },
      }}
    >
      {b2b && mayoristas}
      <Tabs.Screen name="index" options={{ title: "Explorar", tabBarIcon: icon("⌕") }} />
      <Tabs.Screen name="publicar" options={{ title: "Vender", tabBarIcon: icon("＋") }} />
      {!b2b && mayoristas}
      <Tabs.Screen name="mensajes" options={{ title: "Mensajes", tabBarIcon: icon("✉"), tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined, tabBarBadgeStyle: { backgroundColor: c.lima, color: c.ink, fontWeight: "700" } }} />
      <Tabs.Screen name="cuenta" options={{ title: "Cuenta", tabBarIcon: icon("◉") }} />
    </Tabs>
  );
}
