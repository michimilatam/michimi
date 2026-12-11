import { priceLockText } from "@michimi/core";

/** Aviso de por qué no se ven precios (comercio en revisión o ubicación sin validar). */
export function PriceLock({ approved, located }: { approved: boolean; located: boolean }) {
  const t = priceLockText(approved, located);
  return (
    <div role="status" className="rounded-card border border-warn bg-card p-4 text-sm">
      <p className="font-semibold">🔒 {t.title}</p>
      <p className="mt-1 text-ink-soft">{t.body}</p>
    </div>
  );
}
