"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

/** Buscador con selector Productos | Servicios | Mayoristas integrado: una sola fila, sin barra extra. */
export function HeaderSearch() {
  const path = usePathname();
  const sp = useSearchParams();
  const svc = (path === "/" && sp.get("tipo") === "servicios") || path.startsWith("/pedidos");
  const may = path.startsWith("/mayoristas");
  const mixed = path === "/" && !!sp.get("q") && !sp.get("tipo");
  const seg = (on: boolean) => `rounded-full px-3 py-2 text-[13px] font-semibold whitespace-nowrap ${on ? "bg-lima text-ink" : "text-white/70 hover:text-white"}`;
  return (
    <form action={may ? "/mayoristas/catalogo" : "/"} className="order-last flex h-11 w-full items-center gap-1 rounded-full bg-white/10 p-1 ring-lima transition-shadow focus-within:bg-white/15 has-[input:focus]:ring-2 md:order-none md:w-auto md:flex-1">
      <span className="flex shrink-0 rounded-full bg-black/30 p-0.5">
        <Link href="/" className={seg(!svc && !mixed && !may)} aria-current={!svc && !may ? "page" : undefined}>Productos</Link>
        <Link href="/?tipo=servicios" className={seg(svc)} aria-current={svc ? "page" : undefined}>Servicios</Link>
        <Link href="/mayoristas" className={seg(may)} aria-current={may ? "page" : undefined}>Mayoristas</Link>
      </span>
      <input
        key={`${svc}${may}`}
        name="q"
        defaultValue={sp.get("q") ?? ""}
        aria-label={may ? "Buscar en el catálogo mayorista" : "Buscar productos y servicios"}
        placeholder={may ? "Buscá marcas y productos…" : "Buscá productos y servicios…"}
        className="min-w-0 flex-1 bg-transparent px-2 text-[16px] text-white placeholder:text-white/60 outline-none"
      />
    </form>
  );
}
