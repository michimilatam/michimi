import { isOnlyRetailer, type OrgKind } from "@michimi/core";
import type { supabaseServer } from "@/lib/supabase/server";

type SB = Awaited<ReturnType<typeof supabaseServer>>;

/**
 * Adónde va alguien después de ingresar: si venía a una página, a esa; si no, quien tiene
 * un comercio entra directo a ver productos (catálogo), quien tiene distribuidora o marca a su panel
 * y el resto a la portada.
 */
export async function destinoTrasIngreso(supabase: SB, next: string | null): Promise<string> {
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (safe !== "/" && !safe.startsWith("/ingresar")) return safe;
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return "/";
  const { data } = await supabase.from("b2b_members").select("org:b2b_organizations(kind)").eq("user_id", u.user.id);
  const kinds = ((data ?? []) as unknown as { org: { kind: OrgKind } | null }[]).flatMap((m) => (m.org ? [m.org.kind] : []));
  if (kinds.length === 0) return "/";
  return isOnlyRetailer(kinds) ? "/mayoristas/catalogo" : "/mayoristas/panel";
}
