import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { myOrgs } from "@/lib/b2b";
import { Registro } from "./Registro";

export const metadata: Metadata = { title: "Registro en Mayoristas", robots: { index: false } };

/** Quien ya tiene un negocio registrado no vuelve a ver el registro: va a su panel. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { tipo } = await searchParams;
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  if (u.user && (await myOrgs(supabase, u.user.id)).length > 0) redirect("/mayoristas/panel");
  const kind = tipo === "distribuidor" || tipo === "fabricante" ? tipo : "minorista";
  return <Registro kind={kind} />;
}
