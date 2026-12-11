import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { destinoTrasIngreso } from "@/lib/destino";

/** Vuelta de Google OAuth / enlace de correo (confirmación o nueva contraseña): canjea el code por una sesión. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(await destinoTrasIngreso(supabase, url.searchParams.get("next")), url.origin));
  }
  return NextResponse.redirect(new URL("/ingresar?error=1", url.origin));
}
