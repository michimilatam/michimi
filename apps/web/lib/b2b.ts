import { formatMoney, type OrgKind, type OrgStatus } from "@michimi/core";
import type { supabaseServer } from "@/lib/supabase/server";

type SB = Awaited<ReturnType<typeof supabaseServer>>;

export const gs = (amount: number | null | undefined) => formatMoney({ amount: amount ?? 0, currency: "PYG" });

export interface MyOrg { id: string; kind: OrgKind; trade_name: string; legal_name: string; status: OrgStatus; status_reason: string | null; roles: string[] }

/** Organizaciones B2B de la persona con sus roles (RLS ya filtra). */
export async function myOrgs(supabase: SB, userId: string): Promise<MyOrg[]> {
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

export interface Branch { id: string; org_id: string; name: string; address: string; region: string; city: string; location_verified_at: string | null; territory_id: string | null; active: boolean }

/** Sucursales a las que la persona tiene acceso; la elegida por query o la primera. */
export async function myBranches(supabase: SB, wanted?: string) {
  const { data } = await supabase.from("b2b_branches").select("id,org_id,name,address,region,city,location_verified_at,territory_id,active").eq("active", true).order("created_at");
  const branches = (data ?? []) as Branch[];
  const current = branches.find((b) => b.id === wanted) ?? branches[0] ?? null;
  return { branches, current };
}

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("es-PY", { dateStyle: "short", timeStyle: "short", timeZone: "America/Asuncion" }) : "—";
