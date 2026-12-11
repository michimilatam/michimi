import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { destinoTrasIngreso } from "@/lib/destino";

/** Después de ingresar con contraseña o con Google (botón nativo): decide adónde ir. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const supabase = await supabaseServer();
  return NextResponse.redirect(new URL(await destinoTrasIngreso(supabase, url.searchParams.get("next")), url.origin));
}
