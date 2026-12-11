import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { c } from "@/lib/theme";
import { useSession } from "@/lib/useSession";
import { usePush } from "@/lib/push";

export default function Root() {
  const { user } = useSession();
  usePush(user?.id ?? null);
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.ink },
          headerTintColor: "#fff",
          headerTitleStyle: { fontWeight: "700" },
          contentStyle: { backgroundColor: c.paper },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="ingresar" options={{ title: "Ingresar o crear cuenta", presentation: "modal" }} />
        <Stack.Screen name="publicacion/[id]" options={{ title: "Publicación" }} />
        <Stack.Screen name="mensajes/[id]" options={{ title: "Conversación" }} />
        <Stack.Screen name="operacion/[id]" options={{ title: "Operación" }} />
        <Stack.Screen name="perfil/[id]" options={{ title: "Perfil" }} />
        <Stack.Screen name="mayoristas/catalogo" options={{ title: "Catálogo mayorista" }} />
        <Stack.Screen name="mayoristas/carrito" options={{ title: "Carrito" }} />
        <Stack.Screen name="mayoristas/pedidos/index" options={{ title: "Mis pedidos" }} />
        <Stack.Screen name="mayoristas/pedidos/[id]" options={{ title: "Pedido" }} />
        <Stack.Screen name="mayoristas/recibidos/index" options={{ title: "Pedidos recibidos" }} />
        <Stack.Screen name="mayoristas/recibidos/[id]" options={{ title: "Pedido recibido" }} />
        <Stack.Screen name="mayoristas/registro" options={{ title: "Registro de comercio" }} />
        <Stack.Screen name="mayoristas/sucursal" options={{ title: "Mi local" }} />
        <Stack.Screen name="mayoristas/organizacion" options={{ title: "Mis datos" }} />
        <Stack.Screen name="mayoristas/ofertas" options={{ title: "Catálogo/Ofertas" }} />
        <Stack.Screen name="mayoristas/producto" options={{ title: "Producto" }} />
        <Stack.Screen name="mayoristas/producto-editar" options={{ title: "Editar producto" }} />
        <Stack.Screen name="mayoristas/marcas" options={{ title: "Marcas y zonas" }} />
        <Stack.Screen name="mayoristas/vender" options={{ title: "Vender a un cliente" }} />
      </Stack>
    </>
  );
}
