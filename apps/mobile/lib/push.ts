import { useEffect } from "react";
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { supabase } from "./supabase";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let current: string | null = null;

/**
 * Pide permiso, obtiene el token de Expo y lo guarda para la cuenta. Sin projectId de EAS
 * (falta `eas init`) o en un emulador no hay token: la app sigue funcionando sin push.
 */
export async function registerPush(): Promise<string | null> {
  if (!Device.isDevice) return null;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "Avisos", importance: Notifications.AndroidImportance.HIGH });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return null;
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;
  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await supabase.rpc("register_push_device", { p_token: token, p_platform: Platform.OS === "ios" ? "ios" : "android" });
    current = token;
    return token;
  } catch {
    return null;
  }
}

/** Al cerrar sesión el celular deja de recibir los avisos de esa cuenta. */
export async function unregisterPush() {
  if (current) await supabase.rpc("unregister_push_device", { p_token: current });
  current = null;
}

/** Los avisos traen la ruta de la web; acá se traduce a la pantalla de la app. */
export function appRoute(url: string | undefined): string | null {
  if (!url) return null;
  let m: RegExpMatchArray | null;
  if ((m = url.match(/^\/mayoristas\/distribuidor\/pedidos\/([\w-]+)/))) return `/mayoristas/recibidos/${m[1]}`;
  if ((m = url.match(/^\/mayoristas\/pedidos\/([\w-]+)/))) return `/mayoristas/pedidos/${m[1]}`;
  if (url.startsWith("/mayoristas/carrito")) return "/mayoristas/carrito";
  if (url.startsWith("/mayoristas")) return "/mayoristas";
  if ((m = url.match(/^\/mensajes\/([\w-]+)/))) return `/mensajes/${m[1]}`;
  if ((m = url.match(/^\/operacion\/([\w-]+)/))) return `/operacion/${m[1]}`;
  return null;
}

/** Registra el celular cuando hay sesión y abre la pantalla correcta al tocar un aviso. */
export function usePush(userId: string | null) {
  useEffect(() => { if (userId) registerPush(); }, [userId]);
  useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      const to = appRoute(r?.notification.request.content.data?.url as string | undefined);
      if (to) router.push(to);
    };
    Notifications.getLastNotificationResponseAsync().then(open);
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
}
