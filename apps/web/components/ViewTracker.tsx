"use client";
import { useEffect } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Identificador anónimo del navegador para contar visitas únicas por día. */
export function viewerKey(): string {
  try {
    let k = localStorage.getItem("michimi_vk");
    if (!k) { k = crypto.randomUUID(); localStorage.setItem("michimi_vk", k); }
    return k;
  } catch { return "anon"; }
}
export function trackListing(listingId: string, kind: "view" | "share") {
  supabaseBrowser().rpc("record_listing_event", { p_listing: listingId, p_kind: kind, p_key: viewerKey() }).then(() => {});
}

const BOT = /bot|crawl|spider|slurp|bingpreview|mediapartners|lighthouse|headless|phantom|puppeteer|playwright|selenium|facebookexternalhit|whatsapp|telegram|discord|preview|monitor|uptime|python|curl|wget|httpclient|java\/|go-http/i;

/** ¿Es un robot (buscador, vista previa de links, navegador automatizado)? */
function esRobot(): boolean {
  if (typeof navigator === "undefined") return true;
  if ((navigator as Navigator & { webdriver?: boolean }).webdriver) return true;
  return BOT.test(navigator.userAgent || "");
}

/**
 * Cuenta una visita a la publicación (una por persona por día; el dueño no cuenta).
 * Solo cuenta personas: descarta robots conocidos y exige que la página esté a la vista
 * 2 segundos o que la persona la toque/scrollee (los robots cargan y se van).
 */
export function ViewTracker({ listingId }: { listingId: string }) {
  useEffect(() => {
    if (esRobot()) {
      // No es una visita de una persona, pero se mide aparte en el tablero (robots por día).
      if (typeof navigator !== "undefined") supabaseBrowser().rpc("record_bot_visit", { p_ua: navigator.userAgent || "" }).then(() => {});
      return;
    }
    let hecho = false;
    const contar = () => {
      if (hecho || document.visibilityState !== "visible") return;
      hecho = true;
      limpiar();
      trackListing(listingId, "view");
    };
    const t = window.setTimeout(contar, 2000);
    const eventos = ["scroll", "pointerdown", "keydown", "touchstart"] as const;
    eventos.forEach((e) => window.addEventListener(e, contar, { passive: true, once: true }));
    const vis = () => { if (document.visibilityState === "visible") window.setTimeout(contar, 2000); };
    document.addEventListener("visibilitychange", vis);
    function limpiar() {
      window.clearTimeout(t);
      eventos.forEach((e) => window.removeEventListener(e, contar));
      document.removeEventListener("visibilitychange", vis);
    }
    return limpiar;
  }, [listingId]);
  return null;
}
