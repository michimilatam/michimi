import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { formatMoney, type OrgKind, type OrgStatus } from "@michimi/core";
import { supabase } from "./supabase";

/** Mismas reglas que la web (apps/web/lib/b2b.ts): la base filtra por RLS, acá solo se muestra. */
export const WEB = "https://www.michimi.com";
export const gs = (amount: number | null | undefined) => formatMoney({ amount: amount ?? 0, currency: "PYG" });
export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("es-PY", { dateStyle: "short", timeStyle: "short", timeZone: "America/Asuncion" }) : "—";

/** Clave de idempotencia del checkout: una por pantalla, así un doble toque no duplica el pedido. */
export const newKey = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;

export interface MyOrg { id: string; kind: OrgKind; trade_name: string; legal_name: string; status: OrgStatus; status_reason: string | null; roles: string[] }
export interface Branch { id: string; org_id: string; name: string; address: string; city: string; location_verified_at: string | null }

export async function loadMyOrgs(userId: string): Promise<MyOrg[]> {
  const { data } = await supabase.from("b2b_members").select("role, org:b2b_organizations(id,kind,trade_name,legal_name,status,status_reason)").eq("user_id", userId);
  const map = new Map<string, MyOrg>();
  for (const m of (data ?? []) as unknown as { role: string; org: Omit<MyOrg, "roles"> | null }[]) {
    if (!m.org) continue;
    const o = map.get(m.org.id) ?? { ...m.org, roles: [] };
    o.roles.push(m.role);
    map.set(o.id, o);
  }
  return [...map.values()].sort((a, b) => a.trade_name.localeCompare(b.trade_name));
}

export async function loadBranches(): Promise<Branch[]> {
  const { data } = await supabase.from("b2b_branches").select("id,org_id,name,address,city,location_verified_at").eq("active", true).order("created_at");
  return (data ?? []) as Branch[];
}

/** Carga al entrar a la pantalla y cada vez que vuelve al frente; `reload` para refrescar tras una acción. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [tick, setTick] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { let alive = true; fn().then((d) => alive && setData(d)); return () => { alive = false; }; }, [...deps, tick]));
  return { data, reload: () => setTick((t) => t + 1) };
}
