import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// "/mayoristas/" con barra: la portada /mayoristas es pública (SEO); todo lo de adentro pide sesión.
const PRIVATE = ["/publicar", "/mensajes", "/operacion", "/mayoristas/", "/cuenta"];

/** Refresca la sesión de Supabase en cada request y protege rutas privadas. */
export async function proxy(request: NextRequest) {
  // Un solo dominio: michimi.com → www.michimi.com (evita contenido duplicado y que los buscadores rastreen todo dos veces).
  const host = request.headers.get("host") ?? "";
  if (host === "michimi.com") {
    const url = request.nextUrl.clone();
    url.host = "www.michimi.com";
    url.port = "";
    return NextResponse.redirect(url, 301);
  }
  const path0 = request.nextUrl.pathname;
  // Sin sesión de Supabase no hay nada que refrescar: ahorramos CPU en visitas anónimas y bots.
  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-"));
  if (!hasSession) {
    if (PRIVATE.some((p) => path0.startsWith(p))) {
      const url = request.nextUrl.clone();
      url.pathname = "/ingresar";
      url.searchParams.set("next", path0);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );
  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  if (!data.user && PRIVATE.some((p) => path.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/ingresar";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon|icons|.*\\.(?:png|svg|ico|jpg|webp)$).*)"],
};
