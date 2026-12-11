import type { supabaseServer } from "@/lib/supabase/server";

type SB = Awaited<ReturnType<typeof supabaseServer>>;

/**
 * Adónde va alguien después de ingresar: si venía a una página, a esa; si no, quien tiene
 * un negocio en Mayoristas entra directo a su panel y el resto a la portada.
 */
export async function destinoTrasIngreso(supabase: SB, next: string | null): Promise<string> {
  const safe = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (safe !== "/" && !safe.startsWith("/ingresar")) return safe;
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return "/";
  const { count } = await supabase.from("b2b_members").select("org_id", { count: "exact", head: true }).eq("user_id", u.user.id);
  return count ? "/mayoristas/panel" : "/";
}
