import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { destinoTrasIngreso } from "@/lib/destino";
import { IngresarForm } from "./Form";

export const metadata: Metadata = { title: "Ingresar o crear cuenta", robots: { index: false } };

/** Con la sesión abierta no se muestra ingresar ni registrarse: va directo a donde corresponde. */
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const supabase = await supabaseServer();
  const { data: u } = await supabase.auth.getUser();
  if (u.user) redirect(await destinoTrasIngreso(supabase, next ?? null));
  return <IngresarForm />;
}
