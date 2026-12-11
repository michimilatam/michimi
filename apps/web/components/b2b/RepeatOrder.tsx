"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { b2bErrorMessage } from "@michimi/core";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Vuelve a cargar al carrito los productos de un pedido anterior (precios y stock se recalculan ahí). */
export function RepeatOrder({ orderId, compact = false }: { orderId: string; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(e: React.MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    setBusy(true); setError(null);
    const { data, error } = await supabaseBrowser().rpc("b2b_repeat_order", { p_order: orderId });
    setBusy(false);
    if (error || !data) return setError(b2bErrorMessage(error?.message));
    const r = data as { added: number; skipped: number; branch_id: string };
    router.push(`/mayoristas/carrito?sucursal=${r.branch_id}&repetido=${r.added}-${r.skipped}`);
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" onClick={run} disabled={busy} className={compact ? "rounded-full border border-ink px-3 py-1 text-sm font-semibold hover:bg-ink hover:text-lima" : "btn-primary"}>
        {busy ? "Cargando…" : "↻ Repetir este pedido"}
      </button>
      {error && <span role="alert" className="text-sm text-bad">{error}</span>}
    </span>
  );
}
