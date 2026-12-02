"use client";
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";

/** Formulario de filtros que se aplica solo al cambiar cualquier opción, sin botón "Aplicar". */
export function AutoFilterForm({ children, className }: { children: ReactNode; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      className={className}
      aria-busy={pending}
      onSubmit={(e) => e.preventDefault()}
      onChange={(e) => {
        const form = e.currentTarget;
        const fd = new FormData(form);
        // Si cambió la categoría, la subcategoría anterior ya no aplica.
        if ((e.target as unknown as HTMLSelectElement).name === "cat") { fd.delete("sub"); fd.delete("op"); fd.delete("dorm"); fd.delete("m2"); }
        const params = new URLSearchParams();
        for (const [k, v] of fd) if (typeof v === "string" && v) params.set(k, v);
        const qs = params.toString();
        start(() => router.replace(qs ? `/?${qs}` : "/", { scroll: false }));
      }}
    >
      {children}
      {pending && <p className="text-xs text-ink-soft" role="status">Filtrando…</p>}
    </form>
  );
}
